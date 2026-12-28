// Several pictures on one sheet, side by side or under each other, each with its name above it: phone and desktop, before and
// after, the steps of something, two shops. Pure; the drawing's window puts it on paper (stage.ts).
import type { Drawing } from './drawing'
import { SHARP_MAX } from './pictures'

export const SHOTS_MIN = 2
export const SHOTS_MAX = 5
export const LABEL_MAX = 24
export interface Shot { label: string; /** data: address */ data: string; width: number; height: number; /** How wide the page itself was, in CSS pixels. */ page: number }
export interface Sheet extends Drawing { /** Of the picture whose letters come out smallest: points of the sheet for each CSS pixel of its page. */ least: number }
/** Below this a page's ordinary small text can no longer be read, not even enlarged. */
export const LEAST = 0.9

/** In CSS pixels; the window draws it twice as sharp. */
const SHARP = 2, LONGEST = SHARP_MAX / SHARP
const GAP = 16, TEXT = 20, LINE = 26

// The colon too: a label must never read as the place of a picture (withPictures in drawing.ts).
const escaped = (t: string): string => t.replace(/[&<>"':]/g, (c) => `&#${c.charCodeAt(0)};`)
/** So many lines a label may need in this width; a letter of this size is hardly ever wider than 12 pixels. */
const linesIn = (label: string, width: number): number => {
  const fits = Math.max(1, Math.floor(width / 12))
  let lines = 1, used = 0
  for (const word of label.split(' ')) {
    const more = used ? used + 1 + word.length : word.length
    if (more <= fits) { used = more; continue }
    if (used) lines++
    lines += Math.ceil(word.length / fits) - 1
    used = word.length % fits || fits
  }
  return lines
}

/** All of them as high as each other in a row, or as wide as each other in a column, whichever shows them bigger; none bigger than it was taken. */
export function sheetOf(shots: readonly Shot[]): Sheet {
  const n = shots.length, ratios = shots.map((s) => s.width / s.height)
  const place = (row: boolean) => {
    // Along the sheet the pictures take what the gaps leave; the labels are counted once the widths are known.
    let head = LINE, side = 0
    for (let i = 0; i < 3; i++) {
      const wide = LONGEST - GAP * ((row ? n : 1) + 1), high = LONGEST - (GAP + head + 6) * (row ? 1 : n) - GAP
      side = row ? Math.min(high, wide / ratios.reduce((a, b) => a + b, 0), ...shots.map((s) => s.height / SHARP)) : Math.min(wide, high / ratios.reduce((a, b) => a + 1 / b, 0), ...shots.map((s) => s.width / SHARP))
      head = LINE * Math.max(...shots.map((s, j) => linesIn(s.label, row ? side * ratios[j]! : side)))
    }
    const boxes = ratios.map((r) => row ? { w: Math.max(1, Math.floor(side * r)), h: Math.max(1, Math.floor(side)) } : { w: Math.max(1, Math.floor(side)), h: Math.max(1, Math.floor(side / r)) })
    return { row, head, boxes, area: boxes.reduce((a, b) => a + b.w * b.h, 0) }
  }
  const inRow = place(true), inColumn = place(false)
  const { row, head, boxes } = inColumn.area > inRow.area ? inColumn : inRow
  const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0)
  // Even numbers: the window takes no half pixels.
  const even = (x: number): number => Math.ceil(x / 2) * 2
  const width = even(row ? sum(boxes.map((b) => b.w)) + GAP * (n + 1) : boxes[0]!.w + 2 * GAP)
  const height = even(row ? boxes[0]!.h + head + 6 + 2 * GAP : sum(boxes.map((b) => b.h + head + 6 + GAP)) + GAP)
  return {
    width, height, longest: SHARP_MAX, least: Math.min(...boxes.map((b, i) => b.w * SHARP / shots[i]!.page)), pictures: Object.fromEntries(shots.map((s, i) => [`s${i}`, s.data])),
    html: `<style>body{background:#f8fafc;display:flex;flex-direction:${row ? 'row' : 'column'};gap:${GAP}px;padding:${GAP}px}
figure{margin:0;flex:none;position:relative}figure+figure::before{content:"";position:absolute;background:#94a3b8;${row ? `left:-${GAP / 2 + 1}px;top:0;bottom:0;width:1px` : `top:-${GAP / 2 + 1}px;left:0;right:0;height:1px`}}figcaption{height:${head}px;margin-bottom:6px;display:flex;align-items:flex-end;font-weight:600;font-size:${TEXT}px;line-height:${LINE}px;overflow-wrap:anywhere;color:#0f172a}
img{display:block}</style>${shots.map((s, i) =>
    `<figure style="width:${boxes[i]!.w}px"><figcaption>${escaped(s.label)}</figcaption><img src="picture:s${i}" alt="" width="${boxes[i]!.w}" height="${boxes[i]!.h}"></figure>`).join('')}`
  }
}
