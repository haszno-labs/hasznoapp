// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildLinuxInstallCommand, shellQuote } from './linux-install-command'
import { readLinuxPackageType, parsePackageTypeMarker } from './linux-package-type'
import { backoffDelayMs, createScheduler, RETRY_BASE_MS, RETRY_MAX_MS } from './scheduling'

const H = 60 * 60 * 1000
const all = (name: string): string => `/usr/bin/${name}`

test('backoff: 1h, 2h, 4h, capped 6h', () => {
  assert.equal(RETRY_BASE_MS, H)
  assert.equal(RETRY_MAX_MS, 6 * H)
  assert.deepEqual([1, 2, 3, 4, 5, 100, 1e9].map(backoffDelayMs), [H, 2 * H, 4 * H, 6 * H, 6 * H, 6 * H, 6 * H])
  assert.equal(backoffDelayMs(0), H)
})

test('scheduler: first check 10s, 24h after success, backoff after failure, stop clears', async () => {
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
  assert.equal(timers[1].ms, H)
  await fire()
  assert.equal(timers[2].ms, 2 * H)
  await fire()
  assert.equal(timers[3].ms, 24 * H)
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
    assert.equal(f, '/res/package-type')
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
