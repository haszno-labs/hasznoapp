import test from 'node:test'
import assert from 'node:assert/strict'
import { canInstallDeb, debInstallStep, debPendingDir, installDeb, type DebDeps } from './linux-deb-install'
import type { UpdateStatus } from './types'

const dir = '/home/u/.cache/hasznoapp-updater/pending'
const file = `${dir}/Haszno-0.7.0-amd64.deb`
const ok: DebDeps = { pendingDir: dir, exists: () => true, isRegularFile: () => true, hash: async () => 'good' }

test('debPendingDir follows XDG_CACHE_HOME', () => {
  assert.equal(debPendingDir({}, '/home/u'), dir)
  assert.equal(debPendingDir({ XDG_CACHE_HOME: '/c' }, '/home/u'), '/c/hasznoapp-updater/pending')
})

test('canInstallDeb accepts only our own regular file in the updater cache', () => {
  assert.equal(canInstallDeb(file, ok), true)
  assert.equal(canInstallDeb(`${dir}/Haszno-0.7.0-beta.1-amd64.deb`, ok), true)
  assert.equal(canInstallDeb('/tmp/Haszno-0.7.0-amd64.deb', ok), false)
  assert.equal(canInstallDeb(`${dir}/../pending/Haszno-0.7.0-amd64.deb`, ok), false)
  assert.equal(canInstallDeb(`${dir}/evil.deb`, ok), false)
  assert.equal(canInstallDeb('Haszno-0.7.0-amd64.deb', ok), false)
  assert.equal(canInstallDeb(file, { ...ok, isRegularFile: () => false }), false)
  assert.equal(canInstallDeb(file, { ...ok, exists: (f) => f !== '/usr/bin/pkexec' }), false)
})

test('installDeb runs pkexec apt-get and maps the exit code', async () => {
  const calls: [string, string[]][] = []
  const withCode = (code: number): DebDeps => ({
    ...ok,
    run: async (f, args) => {
      calls.push([f, args])
      return code
    }
  })
  assert.equal(await installDeb(file, 'good', withCode(0)), 'installed')
  assert.deepEqual(calls[0], ['/usr/bin/pkexec', ['/usr/bin/apt-get', 'install', '-y', '--', file]])
  assert.equal(await installDeb(file, 'good', withCode(126)), 'cancelled')
  assert.equal(await installDeb(file, 'good', withCode(127)), 'failed')
  assert.equal(await installDeb(file, 'good', withCode(100)), 'failed')
  calls.length = 0
  assert.equal(await installDeb('/tmp/x.deb', 'good', withCode(0)), 'failed')
  assert.equal(await installDeb(file, 'other', withCode(0)), 'failed') // changed since the download
  assert.equal(await installDeb(file, undefined, withCode(0)), 'failed')
  assert.equal(calls.length, 0)
})

test('debInstallStep: install, then restart; a failure keeps the command', async () => {
  const start = { state: 'downloaded', version: '0.7.0', packageType: 'deb', installCommand: 'cmd', canInstall: true } as const
  const seen: UpdateStatus[] = []
  const push = (s: UpdateStatus): void => void seen.push(s)
  await debInstallStep(start, file, push, { install: async () => 'installed' })
  assert.deepEqual(seen.map((s) => s.state === 'downloaded' && [!!s.installing, !!s.installed]), [[true, false], [false, true]])

  let restarts = 0
  const done = seen[1] as Extract<UpdateStatus, { state: 'downloaded' }>
  await debInstallStep(done, file, push, { install: async () => 'failed', restart: () => void restarts++ })
  assert.equal(restarts, 1)

  seen.length = 0
  await debInstallStep(start, file, push, { install: async () => 'cancelled' })
  const failed = seen[1] as Extract<UpdateStatus, { state: 'downloaded' }>
  assert.equal(failed.installError, 'A telepítés megszakadt.')
  assert.equal(failed.installCommand, 'cmd')

  seen.length = 0
  await debInstallStep({ ...start, installing: true }, file, push, { install: async () => 'installed' })
  assert.equal(seen.length, 0)
})
