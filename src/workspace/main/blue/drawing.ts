// What BLUE draws itself: a picture or an animation in HTML, SVG and CSS. It is drawn by the app in a hidden window without
// scripts and without a network, so nothing in it can run or carry anything out. The window is in stage.ts.
import type { Recording } from './video'

export interface Drawing {
  /** The inside of the body: HTML, SVG and CSS. A picture stands in it as picture:<name>. */
  html: string
  width: number
  height: number
  /** Name → data: address. */
  pictures: Readonly<Record<string, string>>
  /** The longest side of the finished picture; LONGEST_MAX when it says nothing. */
  longest?: number
}
/** What the app saw in the finished drawing, for BLUE. wrong: such a drawing is not worth showing. */
export interface Faults { wrong: string[]; notes: string[] }

/** Draws one at a time. Both reject when the drawing takes too long, and once `may` no longer holds. */
export interface Stage {
  /** A JPEG of the drawing at rest (an animation stands at its end). */
  still(d: Drawing, may: () => boolean): Promise<Faults & { jpeg: Buffer }>
  /** Every frame at its own time, however long it takes to draw: ready for Film. With something wrong: only a few of them. */
  play(d: Drawing, ms: number, may: () => boolean): Promise<Faults & Pick<Recording, 'frames' | 'ms'>>
}

/** In CSS pixels, and few of them: the same picture is as wide as a phone, and what is small here cannot be read there. */
export const SIZES = { landscape: { width: 960, height: 540 }, square: { width: 720, height: 720 }, portrait: { width: 720, height: 900 }, tall: { width: 720, height: 1280 } } as const
export type Size = keyof typeof SIZES
export const isSize = (v: unknown): v is Size => typeof v === 'string' && Object.hasOwn(SIZES, v)
export const HTML_MAX = 60_000
/** So many products may give their photo to one drawing. */
export const PRODUCTS_MAX = 4
/** With its pictures in their places. Four photos as a phone takes them fit; the stage makes them smaller. */
const PAGE_MAX = 40_000_000
/** Of an animation. A longer one takes minutes to draw and loses its sharpness in the size a phone gets. */
export const SECONDS_MIN = 2
export const SECONDS_MAX = 15

/** The width at which a phone shows it, and what can just be read there. */
const PHONE_WIDTH = 360, PHONE_TEXT = 8
/** The smallest text that can be read on a phone, in the drawing's own pixels. */
export const smallestText = (width: number): number => Math.ceil(PHONE_TEXT * width / PHONE_WIDTH)

// What cannot work in a drawing is refused here with a reason, so that BLUE can draw it another way. This keeps nothing out:
// the window does that (stage.ts).
const NOT_DRAWN = /<(script|link|iframe|object|embed|video|audio|canvas)\b/i
// All of this runs in the app's main process: no two \s* may stand side by side, or a long gap takes seconds.
const FAR = /(?:\b(?:src|srcset|poster|xlink:href)\s*=|<(?:image|use|feimage)\b[^<>]*\shref\s*=|\burl\()\s*(?:(?:["']|&quot;)\s*)?((?:https?:)?\/\/[^\s"'<>)&]{0,80})/i
/** picture:<name> where an address stands. */
const PLACE = /((?:\b(?:src|href)\s*=|\burl\()\s*(?:(?:["']|&quot;|&#39;)\s*)?)picture:([\w-]*)/gi
const DATA = /^data:image\/(?:jpeg|png|webp|gif|avif);base64,[A-Za-z0-9+/]+=*$/

/** Why this cannot be drawn, for BLUE; null: it can. */
export function whyNot(d: Drawing): string | null {
  if (!d.html.trim()) return 'html is required: what stands in the frame, as inline HTML, SVG and CSS.'
  if (d.html.length > HTML_MAX) return `html is too long: ${d.html.length} characters, at most ${HTML_MAX}. Draw less, or give repeated shapes once with <defs> and <use href="#…">.`
  const tag = NOT_DRAWN.exec(d.html)?.[1]?.toLowerCase()
  if (tag) return `Without <${tag}>: nothing runs in a drawing and nothing is loaded. Draw it with inline HTML, SVG and CSS; for movement CSS @keyframes or SVG <animate>. The font is there already.`
  const far = FAR.exec(d.html)?.[1] ?? /@import\b/i.exec(d.html)?.[0]
  if (far) return `Nothing is loaded from an address, so this would stay empty: ${far}. Draw it, or use a picture of a product: put its id into products and write picture:p<id> where the address would stand.`
  const names = Object.keys(d.pictures)
  const placed = [...d.html.matchAll(PLACE)].map((m) => m[2]!)
  const strange = placed.find((n) => !Object.hasOwn(d.pictures, n))
  if (strange !== undefined) return `There is no picture „${strange}”. ${names.length ? `There are: ${names.join(', ')}.` : 'Give the ids of the products in products; the picture of product 12 is then picture:p12.'}`
  // Counted, not put together: one photo in a thousand places would fill the memory.
  if (placed.reduce((sum, n) => sum + d.pictures[n]!.length, d.html.length) > PAGE_MAX) return 'The pictures are too big together. Use fewer of them, and each one once.'
  return null
}

/** The html with the pictures in their places. */
export const withPictures = (d: Pick<Drawing, 'html' | 'pictures'>): string => d.html.replace(PLACE, (_all, before: string, name: string) => {
  const data = Object.hasOwn(d.pictures, name) ? d.pictures[name]! : ''
  // It goes into the middle of an attribute or a style.
  if (!DATA.test(data)) throw new Error(`The picture ${name} cannot be used.`)
  return before + data
})

/** sandbox: no scripts, no forms, no way out, and an origin of its own. */
export const POLICY = 'default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:; form-action \'none\'; base-uri \'none\'; frame-ancestors \'none\'; sandbox'
/** The empty page the drawing is put into. Every animation waits: the stage sets the time of each frame. */
export const BOARD = `<!doctype html><html lang="hu"><head><meta charset="utf-8"><style>
*, *::before, *::after { box-sizing: border-box; animation-play-state: paused !important }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; color-scheme: light }
body { background: #fff; color: #0f172a; font: 400 22px/1.4 Inter, "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif }
</style></head><body></body></html>`

type Box = readonly [number, number, number, number]
/** One text of the drawing at one moment, in CSS pixels of the frame. */
export interface Word { /** The same text has the same number at every moment. */ id: number; text: string; /** Its letters are this high, as drawn. */ px: number; /** Each of its lines: left, top, right, bottom. */ lines: readonly Box[]; /** Not wholly to be seen: over the edge of the frame, or of a box that cuts it off. */ cut: boolean }

const quoted = (words: readonly Word[], add: (w: Word) => string = () => ''): string => [...new Set(words.map((w) => `„${w.text.length > 40 ? `${w.text.slice(0, 39)}…` : w.text}”${add(w)}`))].slice(0, 5).join(', ')
const area = ([l, t, r, b]: Box): number => Math.max(0, r - l) * Math.max(0, b - t)
const meet = (a: Box, b: Box): boolean => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]) > 0.25 * Math.min(area(a), area(b))

/** What is wrong with the texts. moments: the drawing at rest, or several moments of an animation. */
export function readable(moments: readonly (readonly Word[])[], width: number): Faults {
  const all = moments.flat(), whole = new Set(all.filter((w) => !w.cut).map((w) => w.id))
  const cut = [...new Map(all.filter((w) => !whole.has(w.id)).map((w) => [w.id, w])).values()]
  const least = smallestText(width)
  const small = [...new Map(all.filter((w) => w.px < least - 0.5).map((w) => [w.id, w])).values()]
  // Of an animation the end: on the way texts may pass over each other.
  const last = moments.at(-1) ?? []
  const over = last.flatMap((a, i) => last.slice(i + 1).filter((b) => a.lines.some((x) => b.lines.some((y) => meet(x, y)))).map((b) => [a, b]))
  return {
    wrong: cut.length ? [`Text is cut off${moments.length > 1 ? ' at every moment looked at' : ''}, by the edge of the frame or of its own box: ${quoted(cut)}. Make it smaller, shorter or give it room. Text that is only decoration and may be cut gets aria-hidden="true".`] : [],
    notes: [
      ...(small.length ? [`Too small to read on a phone (at least ${least}px in this size): ${quoted(small, (w) => ` ${Math.round(w.px)}px`)}.`] : []),
      ...(over.length ? [`Texts lie on each other: ${over.slice(0, 3).map((pair) => quoted(pair)).join('; ')}.`] : [])
    ]
  }
}
