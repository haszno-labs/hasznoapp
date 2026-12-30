import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { folderChecker, probeFailure } from './machine-folder'

test('folder, registration, git, expected remote and permission are checked in order without revealing the URL', async t => {
  const box = realpathSync(mkdtempSync(path.join(tmpdir(), 'blue-folder-')))
  t.after(() => rmSync(box, { recursive: true, force: true }))
  const folder = path.join(box, 'project'), other = path.join(box, 'other')
  const known = [{ path: folder }]
  let probes = 0, permission: 'denied' | 'allowed' | 'unknown' = 'denied'
  const check = folderChecker(async () => known, { PATH: process.env.PATH, HOME: box }, async url => {
    probes++
    assert.deepEqual(url, { host: 'github.com', repo: 'owner/shop', ssh: false })
    return permission
  })
  const task = 'A gomb javítása'
  const failure = async (at: string, match: RegExp) => {
    const result = await check({ folder: at, task })
    assert.ok('error' in result)
    assert.match(result.error, match)
  }
  await failure(folder, /nem található/)
  mkdirSync(folder)
  mkdirSync(other)
  await failure(other, /engedélyezett/)
  await failure(folder + '/../other', /engedélyezett/)
  const link = path.join(folder, 'link')
  symlinkSync(other, link, 'dir')
  known.push({ path: link })
  await failure(link, /engedélyezett/)
  await failure(folder, /Git-tároló/)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: 'pipe' })
  git('init', '-q')
  assert.match(JSON.stringify(await check({ folder, task })), /csak helyben/)
  assert.ok('error' in await check({ folder, task, push: true }))
  git('remote', 'add', 'origin', 'https://alice:secret-password@github.com/owner/shop.git')
  assert.ok('error' in await check({ folder, task, repo: 'owner/different' }))
  assert.ok('error' in await check({ folder, task: 'Javítsd a https://github.com/other/shop tárolót' }))
  assert.equal(probes, 0)
  await failure(folder, /nem tölthetsz fel/)
  permission = 'unknown'
  const offline = await check({ folder, task, repo: 'owner/shop' })
  assert.ok('warning' in offline && offline.uncertain)
  assert.match(offline.warning, /nem tudtam ellenőrizni/)
  assert.doesNotMatch(JSON.stringify(offline), /alice|secret-password|github/)
  permission = 'allowed'
  const allowed = await check({ folder, task })
  assert.ok('identity' in allowed && !allowed.uncertain)
  git('remote', 'set-url', 'origin', 'https://github.com/Owner/Shop.git')
  git('remote', 'set-url', '--push', 'origin', 'https://github.com/owner/shop.git')
  const mixed = await check({ folder, task, repo: 'OWNER/SHOP' })
  assert.ok('identity' in mixed && !mixed.uncertain)
  git('remote', 'set-url', '--push', 'origin', 'git@github.com:someone/else.git')
  await failure(folder, /nem egyezik/)
  assert.equal(probes, 4)
})

test('only a repository-wide refusal proves denial across identities', () => {
  for (const reason of ['Permission denied (publickey)', 'Authentication failed', 'HTTP 403: API rate limit exceeded', 'HTTP 404', 'Access denied', 'Permission to team/shop.git denied to user', 'Write access to repository not granted'])
    assert.equal(probeFailure(reason), 'unknown')
  assert.equal(probeFailure('Repository marked as read only'), 'denied')
})

test('repository hints exclude paths and references, and unsupported URLs never reach the probe', async t => {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'blue-remote-')))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: 'pipe' })
  git('init', '-q')
  git('remote', 'add', 'origin', 'https://github.com/team/shop.git')
  let probes = 0
  const check = folderChecker(async () => [{ path: folder }], { PATH: process.env.PATH }, async () => { probes++; return 'allowed' })
  for (const task of ['repo other/shop', 'repo: team/next.js', 'repo: team/pelda.hu', 'repo: team/other.git', 'repo: https://github.com/team/other.git', 'repo https://github.com/team/other/'])
    assert.ok('error' in await check({ folder, task }))
  assert.ok('identity' in await check({ folder, repo: 'team/shop', task: 'repo other/shop https://github.com/upstream/shop/issues/1' }))
  for (const task of ['repo src/cart.ts', 'src/cart.ts repository', 'repo src/lib/cart', 'See https://github.com/upstream/shop/issues/1', 'See https://github.com/upstream/shop'])
    assert.ok('identity' in await check({ folder, task }))
  assert.equal(probes, 6)
  for (const raw of ['git@github-work:team/shop.git', 'ssh://git@host:2222/team/shop.git', 'alice@host:team/shop.git', '/tmp/bare.git', 'https://alice:secret-password@host:8443/team/shop.git']) {
    git('remote', 'set-url', 'origin', raw)
    for (const task of ['Fix', 'repo: team/shop.git']) {
      const result = await check({ folder, task })
      assert.ok('warning' in result && result.warning && result.uncertain)
      assert.match(result.warning, /egyezését/)
      assert.doesNotMatch(JSON.stringify(result), /secret-password|alice|host|bare|github-work/)
    }
  }
  git('remote', 'set-url', 'origin', 'https://github.com/team/shop.git')
  for (const name of ['shop', 'mirror']) git('remote', 'set-url', '--add', '--push', 'origin', 'git@github.com:team/' + name)
  const multiple = await check({ folder, task: 'Fix' })
  assert.ok('warning' in multiple && multiple.uncertain)
  assert.equal(probes, 6)
})

test('a copied worktree pointer, subfolder, symlink or unregistered common directory grants no access', async t => {
  const box = realpathSync(mkdtempSync(path.join(tmpdir(), 'blue-linked-')))
  t.after(() => rmSync(box, { recursive: true, force: true }))
  const root = path.join(box, 'root'), tree = path.join(box, 'tree'), copy = path.join(box, 'copy')
  mkdirSync(root)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
  git('init', '-q')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'init', '--allow-empty')
  git('worktree', 'add', '-q', '--detach', tree)
  mkdirSync(copy)
  copyFileSync(path.join(tree, '.git'), path.join(copy, '.git'))
  mkdirSync(path.join(tree, 'sub'))
  symlinkSync(tree, path.join(root, 'link'), 'dir')
  const known = [{ path: tree }]
  // Simulate pre-2.36 Git while keeping real worktree metadata and pointer checks.
  const env = { PATH: process.env.PATH }
  if (process.platform !== 'win32') {
    writeFileSync(path.join(box, 'git'), `#!/bin/sh
case " $* " in *" worktree list "*" -z "*) exit 129 ;; esac
PATH="\${PATH#*:}" exec git "$@"
`, { mode: 0o755 })
    env.PATH = box + path.delimiter + process.env.PATH
  }
  const check = folderChecker(async () => known, env)
  assert.ok('error' in await check({ folder: tree, task: 'Fix' }))
  known.push({ path: root })
  assert.ok('identity' in await check({ folder: tree, task: 'Fix' }))
  for (const folder of [copy, path.join(tree, 'sub'), path.join(root, 'link')])
    assert.ok('error' in await check({ folder, task: 'Fix' }))
  const second = path.join(box, 'second')
  git('worktree', 'add', '-q', '--detach', second)
  copyFileSync(path.join(tree, '.git'), path.join(second, '.git'))
  assert.ok('error' in await check({ folder: second, task: 'Fix' }))
})
