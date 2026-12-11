// Saved window bounds are only reused when the window would be properly visible on a current display
// (a monitor was unplugged, resolution changed, or the window was dragged mostly off-screen).
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Pixels of the title bar / window that must be on a display for the saved position to count as visible. */
const MIN_VISIBLE_W = 200
const MIN_VISIBLE_H = 80

function overlap(a: Rect, b: Rect): { w: number; h: number } {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return { w: Math.max(0, w), h: Math.max(0, h) }
}

/**
 * Returns bounds safe to restore: the saved ones if the window's whole width fits and its top (title bar) lies on a
 * display work area; otherwise only the size (clamped to the largest work area) so the OS centres the window.
 */
export function restorableBounds(
  saved: Partial<Rect>,
  workAreas: Rect[],
  minSize: { width: number; height: number }
): Partial<Rect> {
  const { x, y, width, height } = saved
  if (![width, height].every((n) => typeof n === 'number' && Number.isFinite(n))) return {}
  const biggest = workAreas.reduce<Rect | null>((m, a) => (!m || a.width * a.height > m.width * m.height ? a : m), null)
  const w = Math.max(minSize.width, Math.min(width as number, biggest?.width ?? (width as number)))
  const h = Math.max(minSize.height, Math.min(height as number, biggest?.height ?? (height as number)))
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return { width: w, height: h }
  }
  const win: Rect = { x, y, width: w, height: h }
  const titleBar: Rect = { x, y, width: w, height: Math.min(h, MIN_VISIBLE_H) }
  const onScreen = workAreas.some((area) => {
    const all = overlap(win, area)
    const top = overlap(titleBar, area)
    // The whole width must be on this display (no part hanging off the left/right edge), and the title bar visible.
    return all.w >= Math.min(w, area.width) && top.w >= MIN_VISIBLE_W && top.h >= Math.min(MIN_VISIBLE_H, h)
  })
  return onScreen ? win : { width: w, height: h }
}
