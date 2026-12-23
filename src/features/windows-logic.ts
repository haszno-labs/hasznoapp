// Pure helpers of the Windows integration (no electron import, so node:test can load them).
import { PROTOCOL } from './deeplinks-logic'
import { NAV_PAGES } from './palette-logic'

/** Must equal appId in electron-builder.yml: the installer's shortcut carries it, and toasts are matched by it. */
export const APP_ID = 'com.haszno.app'

export function badgeLabel(count: number): string {
  if (!Number.isFinite(count) || count < 1) return ''
  return count > 9 ? '9+' : String(Math.floor(count))
}

export function badgeDescription(count: number): string {
  return badgeLabel(count) ? `${Math.floor(count)} olvasatlan üzenet` : ''
}

// 3×5 font, one string per glyph, row by row.
const GLYPHS: Record<string, string> = {
  '1': '010110010010111',
  '2': '111001111100111',
  '3': '111001111001111',
  '4': '101101111001001',
  '5': '111100111001111',
  '6': '111100111101111',
  '7': '111001001001001',
  '8': '111101111101111',
  '9': '111101111001111',
  '+': '000010111010000'
}

const RED = [0x20, 0x2d, 0xd9] // BGR
const LOGICAL_SIZE = 16

/** Round red badge with a white label, as a premultiplied BGRA bitmap of 16×16 points at the given scale. */
export function badgeBitmap(label: string, scale: 1 | 2): { width: number; height: number; buffer: Buffer } {
  const size = LOGICAL_SIZE * scale
  const buffer = Buffer.alloc(size * size * 4)
  const r = size / 2
  const samples = 4
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inside = 0
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          if (Math.hypot(x + (sx + 0.5) / samples - r, y + (sy + 0.5) / samples - r) <= r) inside++
        }
      }
      const a = inside / (samples * samples)
      buffer.set([...RED.map((c) => Math.round(c * a)), Math.round(255 * a)], (y * size + x) * 4)
    }
  }

  // One character gets square cells; two get narrow ones, so "9+" still fits in the circle.
  const cellW = (label.length === 1 ? 2 : 1) * scale
  const cellH = 2 * scale
  const left = (size - (label.length * 4 - 1) * cellW) >> 1
  const top = (size - 5 * cellH) >> 1
  for (let i = 0; i < label.length; i++) {
    const glyph = GLYPHS[label[i]] ?? ''
    for (let bit = 0; bit < glyph.length; bit++) {
      if (glyph[bit] !== '1') continue
      const x0 = left + (i * 4 + (bit % 3)) * cellW
      const y0 = top + Math.floor(bit / 3) * cellH
      for (let y = y0; y < y0 + cellH; y++) {
        buffer.fill(0xff, (y * size + x0) * 4, (y * size + x0 + cellW) * 4)
      }
    }
  }
  return { width: size, height: size, buffer }
}

const JUMP_PATHS = ['/app/rendelesek', '/app/uzenetek', '/app/termekek']

/** Jump list tasks: each starts the app with a haszno:// link, which the running instance receives and opens. */
export function jumpTasks(execPath: string): Array<{
  program: string
  arguments: string
  title: string
  description: string
  iconPath: string
  iconIndex: number
}> {
  return JUMP_PATHS.flatMap((path) => NAV_PAGES.filter((p) => p.path === path)).map((p) => ({
    program: execPath,
    arguments: `${PROTOCOL}://${p.path.slice(1)}`,
    title: p.title,
    description: `${p.title} megnyitása`,
    iconPath: execPath,
    iconIndex: 0
  }))
}
