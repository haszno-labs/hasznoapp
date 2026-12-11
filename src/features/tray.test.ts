import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDesktopEntry, isLaunchedHidden, normalizeBadge, quoteExecArg, trayTooltip } from './tray-helpers'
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

test('buildTrayMenu layout', () => {
  const calls: string[] = []
  const t = buildTrayMenu(
    { showWindow: () => calls.push('show'), quit: () => calls.push('quit'), ownSettings: () => [{ label: 'own' }] },
    [{ label: 'extra' }],
  )
  assert.deepEqual(t.map((i) => i.label ?? i.type), ['Haszno megnyitása', 'separator', 'Beállítások', 'separator', 'Kilépés'])
  const sub = t[2].submenu as { label: string }[]
  assert.deepEqual(sub.map((i) => i.label), ['own', 'extra'])
  ;(t[0].click as () => void)()
  ;(t[4].click as () => void)()
  assert.deepEqual(calls, ['show', 'quit'])
})
