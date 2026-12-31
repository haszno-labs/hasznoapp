import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cloudTest, remoteFix, repairRequest, workTree } from '../../../blue-code/project'
import { projectEdits } from './project-edit'

test('worktree, cloud revision checks and independent approvals', { skip: process.platform === 'win32' }, async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'blue-project-')))
  const root = join(home, 'shop'), old = { HOME: process.env.HOME, PATH: process.env.PATH }
  t.after(() => { Object.assign(process.env, old); rmSync(home, { recursive: true, force: true }) })
  process.env.HOME = home
  process.env.PATH = home + ':' + old.PATH
  mkdirSync(root)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root })
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'test')
  git('commit', '-qm', 'one', '--allow-empty')
  git('remote', 'add', 'origin', root)
  const push = () => git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  push()
  git('branch', '--set-upstream-to=origin/main')
  writeFileSync(join(home, 'gx'), '#!/bin/sh\ngit worktree add -q -b agent/test "$8/isolated" HEAD\n', { mode: 0o700 })
  const folder = await workTree(root, 'test')
  assert.equal(folder, join(home, 'BLUE-worktrees', 'isolated'))
  const session = projectEdits(folder)
  const create = (path: string) => session.prepare({ action: 'edit', path, before: '', after: 'a' })
  const a = await create('a.ts'), b = await create('b.ts')
  await a.apply!(() => true)
  await b.apply!(() => true)
  assert.equal(session.stats().files, 2)
  writeFileSync(join(root, 'a'), 'x')
  await assert.rejects(remoteFix(root, 'test'), /commit/)
  git('add', 'a')
  git('commit', '-qm', 'two')
  await assert.rejects(remoteFix(root, 'test'), /push/)
  push()
  writeFileSync(join(home, 'fcc-worker'), '#!/bin/sh\necho failure >&2\nexit 1\n', { mode: 0o700 })
  assert.match(await remoteFix(root, 'test'), /failure/)
  // What the loop of /fix --auto sends (blue-code/fix-loop.ts): never the raw log.
  const red = await cloudTest(root, 'test')
  assert.equal(red.code, 1)
  const auto = repairRequest(red.code, red.log)
  assert.match(auto, /edit_machine/)
  assert.doesNotMatch(auto, /failure/)
  writeFileSync(join(home, 'fcc-worker'), '#!/bin/sh\ntouch changed\n')
  await assert.rejects(remoteFix(root, 'test'), /commit/)
})
