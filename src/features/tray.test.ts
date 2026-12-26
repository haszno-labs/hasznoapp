import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDesktopEntry, formatForints, isLaunchedHidden, normalizeBadge, parseTodaySummary, quoteExecArg, todayStatsLabel, trayTooltip } from './tray-helpers'
import { buildTrayMenu } from './tray-menu'

test('isLaunchedHidden', () => {
  assert.equal(isLaunchedHidden(['/x/haszno', '--hidden']), true)
  assert.equal(isLaunchedHidden(['/x/haszno']), false)
  assert.equal(isLaunchedHidden([]), false)
})

test('trayTooltip', () => {
  assert.equal(trayTooltip(0), 'Haszno')
  assert.equal(trayTooltip(-3), 'Haszno')
  assert.equal(trayTooltip(NaN), 'Haszno')
  assert.equal(trayTooltip(3), 'Haszno — 3 új')
  assert.equal(normalizeBadge(2.7), 2)
})

test('quoteExecArg', () => {
  assert.equal(quoteExecArg('/opt/Haszno/haszno'), '/opt/Haszno/haszno')
  assert.equal(quoteExecArg('/home/a b/Haszno.AppImage'), '"/home/a b/Haszno.AppImage"')
  assert.equal(quoteExecArg('/a/$b c'), '"/a/\\\\$b c"')
  assert.equal(quoteExecArg('/a/100%'), '/a/100%%')
  assert.equal(quoteExecArg('a"b'), '"a\\\\"b"')
})

test('buildDesktopEntry', () => {
  const e = buildDesktopEntry('/home/u/My Apps/Haszno.AppImage')
  assert.match(e, /^\[Desktop Entry\]\n/)
  assert.match(e, /\nExec="\/home\/u\/My Apps\/Haszno\.AppImage" --hidden\n/)
  assert.match(e, /\nX-GNOME-Autostart-enabled=true\n/)
  assert.match(e, /\nType=Application\n/)
})

test('formatForints', () => {
  assert.equal(formatForints(0), '0 Ft')
  assert.equal(formatForints(123), '123 Ft')
  assert.equal(formatForints(1234), '1 234 Ft')
  assert.equal(formatForints(12345), '12 345 Ft')
  assert.equal(formatForints(123456), '123 456 Ft')
  assert.equal(formatForints(1234567), '1 234 567 Ft')
  assert.equal(formatForints(-1234567), '-1 234 567 Ft')
  assert.equal(formatForints(1234.56), '1 235 Ft') // rounds
  assert.equal(formatForints(NaN), '0 Ft')
  assert.equal(formatForints(Infinity), '0 Ft')
})

test('parseTodaySummary accepts only a well-formed answer', () => {
  assert.deepEqual(parseTodaySummary({ day: '2026-12-18', orders: 3, totalGross: 45990 }), { orders: 3, totalGross: 45990 })
  assert.deepEqual(parseTodaySummary({ orders: 0, totalGross: 0 }), { orders: 0, totalGross: 0 })
  assert.equal(parseTodaySummary(null), null)
  assert.equal(parseTodaySummary([]), null)
  assert.equal(parseTodaySummary({ orders: '3', totalGross: 1 }), null)
  assert.equal(parseTodaySummary({ orders: 1.5, totalGross: 1 }), null)
  assert.equal(parseTodaySummary({ orders: 1, totalGross: -5 }), null)
  assert.equal(parseTodaySummary({ error: 'Bejelentkezés szükséges' }), null)
})

test('a member who may not see the revenue gets the orders only, not 0 Ft', () => {
  const s = parseTodaySummary({ day: '2026-12-18', orders: 3, totalGross: 0, revenueHidden: true })
  assert.deepEqual(s, { orders: 3, totalGross: null })
  assert.equal(todayStatsLabel(s!), 'Ma: 3 rendelés')
})

test('todayStatsLabel keeps the noun singular after a number', () => {
  assert.equal(todayStatsLabel({ orders: 1, totalGross: 4990 }), 'Ma: 1 rendelés · 4 990 Ft')
  assert.equal(todayStatsLabel({ orders: 3, totalGross: 1234567 }), 'Ma: 3 rendelés · 1 234 567 Ft')
  assert.equal(todayStatsLabel({ orders: 0, totalGross: 0 }), 'Ma: 0 rendelés · 0 Ft')
})

test('buildTrayMenu layout without stats', () => {
  const calls: string[] = []
  const t = buildTrayMenu(
    {
      showWindow: () => calls.push('show'),
      quit: () => calls.push('quit'),
      ownSettings: () => [{ label: 'own' }],
      todayStats: () => null,
    },
    [{ label: 'extra' }],
  )
  assert.deepEqual(t.map((i) => i.label ?? i.type), ['Haszno megnyitása', 'separator', 'Beállítások', 'separator', 'Kilépés'])
  const sub = t[2].submenu as { label: string }[]
  assert.deepEqual(sub.map((i) => i.label), ['own', 'extra'])
  ;(t[0].click as () => void)()
  ;(t[4].click as () => void)()
  assert.deepEqual(calls, ['show', 'quit'])
})

test('buildTrayMenu layout with stats', () => {
  const calls: string[] = []
  const t = buildTrayMenu(
    {
      showWindow: () => calls.push('show'),
      quit: () => calls.push('quit'),
      ownSettings: () => [{ label: 'own' }],
      todayStats: () => 'Ma: 3 rendelés · 1 234 567 Ft',
    },
    [{ label: 'extra' }],
  )
  // First item is the disabled stats item, then separator, then the rest
  assert.deepEqual(t.map((i) => (i.label ?? i.type) + (i.enabled === false ? ' (disabled)' : '')), [
    'Ma: 3 rendelés · 1 234 567 Ft (disabled)',
    'separator',
    'Haszno megnyitása',
    'separator',
    'Beállítások',
    'separator',
    'Kilépés',
  ])
  assert.equal(t[0].enabled, false)
  const sub = t[4].submenu as { label: string }[]
  assert.deepEqual(sub.map((i) => i.label), ['own', 'extra'])
})
