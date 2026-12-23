// Unread badge drawn onto the tray icon (pure, no electron import). Linux trays have no badge API.
// Bitmaps are premultiplied BGRA, 4 bytes per pixel, as nativeImage.toBitmap() returns them on Linux.

/** 3×5 pixel glyphs, one row per entry, bit 2 = left column. */
const GLYPHS: Record<string, number[]> = {
  '0': [7, 5, 5, 5, 7],
  '1': [2, 6, 2, 2, 7],
  '2': [7, 1, 7, 4, 7],
  '3': [7, 1, 7, 1, 7],
  '4': [5, 5, 7, 1, 1],
  '5': [7, 4, 7, 1, 7],
  '6': [7, 4, 7, 5, 7],
  '7': [7, 1, 1, 1, 1],
  '8': [7, 5, 7, 5, 7],
  '9': [7, 5, 7, 1, 7],
  '+': [0, 2, 7, 2, 0]
}

const RED = [0x26, 0x26, 0xdc] // B, G, R
const WHITE = [0xff, 0xff, 0xff]

/** '' (no badge), '1'…'9' or '9+'. */
export function badgeLabel(count: number): string {
  const n = Number.isFinite(count) ? Math.floor(count) : 0
  if (n <= 0) return ''
  return n > 9 ? '9+' : String(n)
}

/** A copy of the icon with a red badge in its top-right corner; unchanged copy at 0. */
export function drawBadge(icon: Uint8Array, width: number, height: number, count: number): Buffer {
  const out = Buffer.from(icon)
  const label = badgeLabel(count)
  if (!label) return out

  /** Source-over of an opaque colour with the given coverage (premultiplied, so all four channels blend alike). */
  const paint = (x: number, y: number, bgr: number[], cover: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height || cover <= 0) return
    const i = (y * width + x) * 4
    for (let c = 0; c < 4; c++) {
      const src = c === 3 ? 255 : bgr[c]
      out[i + c] = Math.round(src * cover + out[i + c] * (1 - cover))
    }
  }

  const unit = Math.max(1, Math.floor(height / 12)) // one glyph pixel: 2 at 24 px, 4 at 48 px
  const textWidth = (label.length * 4 - 1) * unit
  const size = Math.round((height * 2) / 3)
  const radius = size / 2
  const pill = Math.min(width, Math.max(size, textWidth + 2 * unit))
  const left = width - pill

  // Anti-aliased pill: distance from the pixel centre to the segment between the two end circles.
  for (let y = 0; y < size; y++) {
    for (let x = left; x < width; x++) {
      const cx = x + 0.5
      const nearest = Math.max(left + radius, Math.min(width - radius, cx))
      const dist = Math.hypot(cx - nearest, y + 0.5 - radius)
      paint(x, y, RED, Math.min(1, radius + 0.5 - dist))
    }
  }

  // Digits on whole pixels, so they stay sharp.
  const textLeft = left + Math.floor((pill - textWidth) / 2)
  const textTop = Math.floor((size - 5 * unit) / 2)
  ;[...label].forEach((ch, index) => {
    GLYPHS[ch].forEach((bits, row) => {
      for (let col = 0; col < 3; col++) {
        if (!(bits & (4 >> col))) continue
        for (let dy = 0; dy < unit; dy++) {
          for (let dx = 0; dx < unit; dx++) {
            paint(textLeft + (index * 4 + col) * unit + dx, textTop + row * unit + dy, WHITE, 1)
          }
        }
      }
    })
  })
  return out
}
