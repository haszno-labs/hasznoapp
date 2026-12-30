import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { folderChecker } from './machine-folder'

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
  git('remote', 'set-url', '--push', 'origin', 'git@github.com:someone/else.git')
  await failure(folder, /nem egyezik/)
  assert.equal(probes, 3)
})
