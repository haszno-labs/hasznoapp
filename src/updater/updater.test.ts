import * as path from 'node:path'
// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.)
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { buildLinuxInstallCommand, shellQuote } from './linux-install-command'
import { readLinuxPackageType, parsePackageTypeMarker } from './linux-package-type'
import { backoffDelayMs, createScheduler, RETRY_BASE_MS, RETRY_MAX_MS } from './scheduling'

const H = 60 * 60 * 1000, TEN = 10 * 60 * 1000
const all = (name: string): string => `/usr/bin/${name}`

test('backoff: 1h, 2h, 4h, capped 6h', () => {
  assert.equal(RETRY_BASE_MS, TEN)
  assert.equal(RETRY_MAX_MS, 6 * H)
  assert.deepEqual([1, 2, 3, 6, 7, 100, 1e9].map(backoffDelayMs), [TEN, 2 * TEN, 4 * TEN, 32 * TEN, 6 * H, 6 * H, 6 * H])
  assert.equal(backoffDelayMs(0), TEN)
})

test('scheduler: first check 10s, hourly after success, backoff after failure, stop clears', async () => {
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = []
  const results = [false, false, true]
  let checks = 0
  const s = createScheduler({
    canCheck: () => true,
    runCheck: async () => results[checks++] ?? true,
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false }
      timers.push(t)
      return t
    },
    clearTimer: (h) => {
      ;(h as { cleared: boolean }).cleared = true
    }
  })
  const fire = async (): Promise<void> => {
    const t = timers[timers.length - 1]
    t.fn()
    await new Promise((r) => setImmediate(r))
  }
  s.start()
  assert.equal(timers[0].ms, 10_000)
  await fire()
  assert.equal(timers[1].ms, TEN)
  await fire()
  assert.equal(timers[2].ms, 2 * TEN)
  await fire()
  assert.equal(timers[3].ms, TEN)
  s.stop()
  assert.equal(timers[3].cleared, true)
})

test('scheduler: skips run when canCheck is false', async () => {
  let ran = 0
  const timers: (() => void)[] = []
  const s = createScheduler({
    canCheck: () => false,
    runCheck: async () => {
      ran++
      return true
    },
    setTimer: (fn) => {
      timers.push(fn)
      return {}
    },
    clearTimer: () => {}
  })
  s.start()
  timers[0]()
  await new Promise((r) => setImmediate(r))
  assert.equal(ran, 0)
})

test('shellQuote handles spaces and apostrophes', () => {
  assert.equal(shellQuote('/tmp/a b.deb'), `'/tmp/a b.deb'`)
  assert.equal(shellQuote(`/tmp/it's.deb`), `'/tmp/it'\\''s.deb'`)
})

test('deb command: sudo + apt, no -y, quoted path', () => {
  const r = buildLinuxInstallCommand('deb', `/home/u/My Dir/it's.deb`, all)
  assert.ok(r.ok)
  assert.equal(
    r.command,
    `/usr/bin/sudo /usr/bin/apt -o Binary::file::APT::Sandbox::User=root install -- '/home/u/My Dir/it'\\''s.deb'`
  )
  assert.ok(!/\s-y\b/.test(r.command))
})

test('deb falls back to dpkg; rpm prefers zypper then dnf/yum/rpm', () => {
  const only = (n: string) => (name: string) => (name === 'sudo' || name === n ? `/usr/bin/${name}` : null)
  const d = buildLinuxInstallCommand('deb', '/x.deb', only('dpkg'))
  assert.ok(d.ok && d.command === `/usr/bin/sudo /usr/bin/dpkg -i -- '/x.deb'`)
  const z = buildLinuxInstallCommand('rpm', '/x.rpm', all)
  assert.ok(z.ok && z.command.startsWith('/usr/bin/sudo /usr/bin/zypper '))
  const dn = buildLinuxInstallCommand('rpm', '/x.rpm', only('dnf'))
  assert.ok(dn.ok && dn.command === `/usr/bin/sudo /usr/bin/dnf install --nogpgcheck '/x.rpm'`)
  const rp = buildLinuxInstallCommand('rpm', '/x.rpm', only('rpm'))
  assert.ok(rp.ok && rp.command === `/usr/bin/sudo /usr/bin/rpm -Uvh '/x.rpm'`)
})

test('install command rejections', () => {
  assert.deepEqual(buildLinuxInstallCommand('deb', 'rel/x.deb', all), { ok: false, reason: 'invalid-package-path' })
  assert.deepEqual(buildLinuxInstallCommand('deb', '-evil.deb', all), { ok: false, reason: 'invalid-package-path' })
  assert.deepEqual(buildLinuxInstallCommand('deb', '/x.deb', (n) => (n === 'sudo' ? null : `/usr/bin/${n}`)), {
    ok: false,
    reason: 'no-sudo'
  })
  assert.deepEqual(buildLinuxInstallCommand('deb', '/x.deb', (n) => (n === 'sudo' ? '/usr/bin/sudo' : null)), {
    ok: false,
    reason: 'no-package-manager'
  })
})

test('package type marker parsing and fallbacks', () => {
  assert.equal(parsePackageTypeMarker(' AppImage\n'), 'AppImage')
  assert.equal(parsePackageTypeMarker('deb'), 'deb')
  assert.equal(parsePackageTypeMarker('rpm\n'), 'rpm')
  assert.equal(parsePackageTypeMarker('snap'), null)

  const marker = (v: string) => (f: string) => {
    assert.equal(f, path.join('/res', 'package-type')) // Windows: \res\package-type
    return v
  }
  assert.equal(readLinuxPackageType({ resourcesPath: '/res', env: {}, readFile: marker('deb') }), 'deb')
  // Marker wins over APPIMAGE env.
  assert.equal(readLinuxPackageType({ resourcesPath: '/res', env: { APPIMAGE: '/a' }, readFile: marker('rpm') }), 'rpm')
  const missing = (): string => {
    throw new Error('ENOENT')
  }
  assert.equal(readLinuxPackageType({ resourcesPath: '/res', env: { APPIMAGE: '/a' }, readFile: missing }), 'AppImage')
  assert.equal(readLinuxPackageType({ resourcesPath: '/res', env: {}, readFile: missing }), 'unknown')
  assert.equal(readLinuxPackageType({ resourcesPath: '/res', env: {}, readFile: marker('junk') }), 'unknown')
})

// ---- createUpdater with a fake electron-updater (no 'electron' import) ----
import { EventEmitter } from 'node:events'
import type { AppUpdater } from 'electron-updater'
import { createUpdater } from './index'
import { macDownloadUrl } from './mac-download'
import type { LinuxPackageType, UpdateStatus } from './types'

class FakeAutoUpdater extends EventEmitter {
  autoDownload = true
  autoInstallOnAppQuit = false
  checks = 0
  downloads = 0
  quits = 0
  onCheck: () => void = () => {}
  async checkForUpdates(): Promise<null> {
    this.checks++
    this.onCheck()
    return null
  }
  async downloadUpdate(): Promise<string[]> {
    this.downloads++
    return []
  }
  quitAndInstall(): void {
    this.quits++
  }
}

function setup(packageType: LinuxPackageType = 'AppImage', autoDownload = false, restart = () => {}) {
  const fake = new FakeAutoUpdater()
  const updater = createUpdater({
    isPackaged: true,
    packageType,
    loadAutoUpdater: () => fake as unknown as AppUpdater,
    autoDownload: () => autoDownload,
    restart,
    log: () => {}
  })
  const seen: UpdateStatus[] = []
  updater.onStatus((s) => seen.push(s))
  return { fake, updater, seen }
}

test('updater: newer version is detected while an older one is announced, without flashing "checking"', async () => {
  const { fake, updater, seen } = setup()
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  assert.deepEqual(updater.getStatus(), { state: 'available', version: '1.1.0' })
  seen.length = 0
  fake.onCheck = () => fake.emit('update-available', { version: '1.2.0' })
  await updater.checkNow()
  assert.equal(fake.checks, 2)
  assert.deepEqual(updater.getStatus(), { state: 'available', version: '1.2.0' })
  assert.ok(!seen.some((s) => s.state === 'checking'))
})

test('updater: user-initiated failed check surfaces the error', async () => {
  const { fake, updater } = setup()
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  fake.onCheck = () => fake.emit('error', new Error('offline'))
  await updater.checkNow()
  assert.equal(updater.getStatus().state, 'error')
})

test('updater: installAfterDownload is reset after a download', async () => {
  const { fake, updater } = setup('AppImage')
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  updater.download()
  fake.emit('update-downloaded', { version: '1.1.0', downloadedFile: '/tmp/a.AppImage' })
  const first = updater.getStatus()
  assert.equal(first.state === 'downloaded' && first.installing, true)
  // A later download that the user did not click must not auto-restart.
  fake.emit('update-available', { version: '1.2.0' })
  fake.emit('update-downloaded', { version: '1.2.0', downloadedFile: '/tmp/b.AppImage' })
  const second = updater.getStatus()
  assert.equal(second.state, 'downloaded')
  assert.equal(second.state === 'downloaded' && second.installing, undefined)
})

test('updater: user-initiated check re-emits downloaded and downloading status', async () => {
  const { fake, updater, seen } = setup('deb')
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  updater.download()
  fake.emit('download-progress', { percent: 40 })
  seen.length = 0
  await updater.checkNow()
  assert.equal(seen.length, 1)
  assert.equal(seen[0].state, 'downloading')
  fake.emit('update-downloaded', { version: '1.1.0', downloadedFile: '/tmp/Haszno_1.1.0_amd64.deb' })
  seen.length = 0
  const checksBefore = fake.checks
  await updater.checkNow()
  assert.equal(fake.checks, checksBefore)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].state, 'downloaded')
})

test('updater: quitAndInstall can be retried after an error', async () => {
  const { fake, updater } = setup('AppImage')
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  fake.emit('update-downloaded', { version: '1.1.0', downloadedFile: '/tmp/a.AppImage' })
  updater.quitAndInstall()
  updater.quitAndInstall()
  assert.equal(fake.quits, 1)
  fake.emit('error', new Error('quit failed'))
  fake.emit('update-downloaded', { version: '1.1.0', downloadedFile: '/tmp/a.AppImage' })
  updater.quitAndInstall()
  assert.equal(fake.quits, 2)
  updater.stop()
})

test('updater: a check in flight does not undo a download the user started', async () => {
  const { fake, updater } = setup()
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  let finishCheck: () => void = () => {}
  fake.checkForUpdates = async function (this: FakeAutoUpdater) {
    this.checks++
    await new Promise<void>((r) => { finishCheck = r })
    this.emit('update-available', { version: '1.1.0' })
    return null
  }
  const pending = updater.checkNow()
  updater.download()
  assert.equal(updater.getStatus().state, 'downloading')
  finishCheck()
  await pending
  assert.equal(updater.getStatus().state, 'downloading')
  assert.equal(fake.downloads, 1)
})

test('updater: an error that is both emitted and thrown is handled once', async () => {
  const { fake, updater, seen } = setup()
  fake.checkForUpdates = async function (this: FakeAutoUpdater) {
    this.checks++
    const err = new Error('offline')
    this.emit('error', err)
    throw err
  }
  await updater.checkNow()
  assert.equal(seen.filter((s) => s.state === 'error').length, 1)
})

test('updater: a check failing while a download runs keeps the download state', async () => {
  const { fake, updater } = setup()
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  let failCheck: () => void = () => {}
  fake.checkForUpdates = async function (this: FakeAutoUpdater) {
    this.checks++
    await new Promise<void>((r) => { failCheck = r })
    const err = new Error('offline')
    this.emit('error', err)
    throw err
  }
  const pending = updater.checkNow()
  updater.download()
  failCheck()
  await pending
  assert.equal(updater.getStatus().state, 'downloading')
  fake.emit('update-downloaded', { version: '1.1.0', downloadedFile: '/tmp/x.AppImage' })
  const st = updater.getStatus()
  assert.equal(st.state === 'downloaded' && st.installing, true)
})

test('updater: a failed download is reported once, as user-initiated', async () => {
  const { fake, updater, seen } = setup()
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  fake.downloadUpdate = async function (this: FakeAutoUpdater) {
    this.downloads++
    const err = new Error('disk full')
    this.emit('error', err)
    throw err
  }
  seen.length = 0
  updater.download()
  await new Promise((r) => setImmediate(r))
  const errors = seen.filter((s) => s.state === 'error')
  assert.equal(errors.length, 1)
  assert.equal(errors[0].state === 'error' && errors[0].userInitiated, true)
})

test('updater: a download failure is reported even while a background check is in flight', async () => {
  const { fake, updater } = setup()
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  let finishCheck: () => void = () => {}
  fake.checkForUpdates = async function (this: FakeAutoUpdater) {
    this.checks++
    await new Promise<void>((r) => { finishCheck = r })
    return null
  }
  let failDownload: (e: Error) => void = () => {}
  fake.downloadUpdate = async function (this: FakeAutoUpdater) {
    this.downloads++
    await new Promise<void>((_r, rej) => { failDownload = rej })
    return []
  }
  const pending = updater.checkNow()
  updater.download()
  const err = new Error('disk full')
  fake.emit('error', err)
  failDownload(err)
  await new Promise((r) => setImmediate(r))
  assert.equal(updater.getStatus().state, 'error')
  finishCheck()
  await pending
  assert.equal(updater.getStatus().state, 'error')
})

/** What the hourly check does: the first timer of the scheduler. */
function background(updater: ReturnType<typeof createUpdater>, t: TestContext): () => Promise<void> {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  updater.start()
  let first = true
  return async () => {
    t.mock.timers.tick(first ? 10_000 : TEN)
    first = false
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
  }
}

test('updater: automatic download is quiet, waits for the restart, and works on Windows too', async (t) => {
  for (const type of ['AppImage', 'nsis'] as const) {
    const { fake, updater, seen } = setup(type, true)
    fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
    await background(updater, t)()
    fake.emit('download-progress', { percent: 40 })
    assert.equal(fake.downloads, 1)
    assert.ok(seen.filter((s) => s.state === 'downloading').every((s) => s.state === 'downloading' && s.quiet))
    assert.ok(!seen.some((s) => s.state === 'available'))
    fake.emit('update-downloaded', { version: '1.1.0', downloadedFile: '/tmp/x' })
    // No restart by itself here: that is auto-restart's decision.
    assert.deepEqual([updater.getStatus(), fake.quits], [{ state: 'downloaded', version: '1.1.0', packageType: type }, 0])
    assert.equal(fake.autoInstallOnAppQuit, true)
    updater.quitAndInstall()
    assert.equal(fake.quits, 1)
    updater.stop()
    t.mock.timers.reset()
  }
})

test('updater: a failed automatic download is quiet and tried again at the next check', async (t) => {
  const { fake, updater } = setup('AppImage', true)
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  const check = background(updater, t)
  await check()
  fake.emit('error', new Error('offline'))
  const st = updater.getStatus()
  assert.equal(st.state === 'error' && !st.userInitiated, true)
  await check()
  assert.equal(fake.downloads, 2)
  updater.stop()
})

test('updater: a check asked for during a quiet download shows it', async (t) => {
  const { fake, updater } = setup('AppImage', true)
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await background(updater, t)()
  await updater.checkNow()
  const st = updater.getStatus()
  assert.deepEqual([st.state, 'quiet' in st], ['downloading', false])
  updater.stop()
})

test('updater: a failed install is shown, also after a quiet download', async (t) => {
  const { fake, updater } = setup('AppImage', true)
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await background(updater, t)()
  fake.emit('update-downloaded', { version: '1.1.0', downloadedFile: '/tmp/a.AppImage' })
  // electron-updater catches the failure itself and only emits it.
  fake.quitAndInstall = () => void fake.emit('error', new Error('EACCES'))
  updater.quitAndInstall()
  const st = updater.getStatus()
  assert.equal(st.state === 'error' && st.userInitiated, true)
  updater.stop()
})

test('updater: an installed update is never installed twice, only restarted', async (t) => {
  let restarts = 0
  const { fake, updater } = setup('AppImage', true, () => void restarts++)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  fake.emit('update-downloaded', { version: '1.1.0', downloadedFile: '/tmp/a.AppImage' })
  updater.quitAndInstall()
  t.mock.timers.tick(45_000)
  updater.quitAndInstall()
  assert.deepEqual([fake.quits, restarts], [1, 1])
  updater.stop()
})

test('updater: a .deb is not downloaded by itself', async () => {
  const { fake, updater } = setup('deb', true)
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  assert.deepEqual([fake.downloads, updater.getStatus().state], [0, 'available'])
})

test('macDownloadUrl: the Apple build also for an Intel app under Rosetta', () => {
  const base = 'https://haszno.com/api/desktop/download/'
  assert.equal(macDownloadUrl('arm64', false, '1.1.0'), `${base}mac-arm`)
  assert.equal(macDownloadUrl('x64', true, '1.1.0'), `${base}mac-arm`)
  assert.equal(macDownloadUrl('x64', false, '1.1.0'), `${base}mac-intel`)
  assert.equal(macDownloadUrl('arm64', false, '1.2.0-beta.1'), 'https://github.com/haszno-labs/hasznoapp/releases/tag/v1.2.0-beta.1')
})

test('updater: with manualDownload the button opens the installer and nothing is downloaded', async () => {
  const fake = new FakeAutoUpdater()
  let opened = 0
  const updater = createUpdater({
    isPackaged: true,
    packageType: 'unknown',
    loadAutoUpdater: () => fake as unknown as AppUpdater,
    manualDownload: () => void opened++,
    log: () => {}
  })
  fake.onCheck = () => fake.emit('update-available', { version: '1.1.0' })
  await updater.checkNow()
  updater.download()
  updater.download()
  assert.equal(opened, 2)
  assert.equal(fake.downloads, 0)
  assert.deepEqual(updater.getStatus(), { state: 'available', version: '1.1.0', manual: true })
})
