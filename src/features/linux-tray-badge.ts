// Electron glue: the unread badge on the Linux tray icon.
import { nativeImage, type NativeImage, type Tray } from 'electron'
import { badgeLabel, drawBadge } from './linux-badge-logic'

const painted = new WeakMap<Tray, string>()

/** The icon at 24 px (1×) and 48 px (2×), with the badge. */
function badged(source: NativeImage, count: number): NativeImage {
  const out = nativeImage.createEmpty()
  for (const size of [24, 48]) {
    const bitmap = source.resize({ width: size, height: size }).toBitmap()
    const png = nativeImage.createFromBitmap(drawBadge(bitmap, size, size, count), { width: size, height: size }).toPNG()
    out.addRepresentation({ scaleFactor: size / 24, buffer: png })
  }
  return out
}

export function paintTrayBadge(tray: Tray, iconPath: string, count: number): void {
  const label = badgeLabel(count)
  if ((painted.get(tray) ?? '') === label) return // polled often: only redraw on a change
  const source = nativeImage.createFromPath(iconPath)
  if (source.isEmpty()) return
  tray.setImage(label ? badged(source, count) : source.resize({ width: 24, height: 24 }))
  painted.set(tray, label)
}
