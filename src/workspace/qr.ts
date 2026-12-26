// A QR code of a short address (ISO/IEC 18004): bytes, error correction M, versions 1 to 6, which hold 106 bytes.
// Own code, because the whole of a library would come along for one picture. Pure: main windows and the renderer draw from it.

/** Per version: error correction words in a block, and the data words of each block. */
const BLOCKS: readonly (readonly [number, readonly number[]])[] = [
  [10, [16]], [16, [28]], [26, [44]], [18, [32, 32]], [24, [43, 43]], [16, [27, 27, 27, 27]]
]
const QUIET = 4

/** The field GF(256) of x⁸+x⁴+x³+x²+1. */
const EXP: number[] = [], LOG: number[] = []
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x
  LOG[x] = i
  x = x << 1 ^ (x & 128 ? 0x11d : 0)
}
const times = (a: number, b: number): number => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0

function correction(data: readonly number[], n: number): number[] {
  let gen = [1]
  for (let i = 0; i < n; i++) gen = [...gen, 0].map((c, k) => c ^ (k ? times(gen[k - 1], EXP[i]) : 0))
  const rest: number[] = Array(n).fill(0)
  for (const byte of data) {
    const lead = byte ^ rest.shift()!
    rest.push(0)
    for (let k = 0; k < n; k++) rest[k] ^= times(gen[k + 1], lead)
  }
  return rest
}

/** The words as they are drawn: the blocks' data in turns, then their correction in turns. */
function words(bytes: Uint8Array, [ecc, sizes]: (typeof BLOCKS)[number]): number[] {
  const room = sizes.reduce((a, b) => a + b, 0)
  const bits: number[] = []
  const put = (v: number, n: number): void => { for (let i = n - 1; i >= 0; i--) bits.push(v >> i & 1) }
  put(4, 4)
  put(bytes.length, 8)
  for (const b of bytes) put(b, 8)
  put(0, Math.min(4, room * 8 - bits.length))
  while (bits.length % 8) bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2))
  for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad)
  let at = 0
  const blocks = sizes.map((n) => data.slice(at, at += n))
  const checks = blocks.map((b) => correction(b, ecc))
  const inTurns = (rows: number[][]): number[] => rows[0].flatMap((_, i) => rows.map((r) => r[i]))
  return [...inTurns(blocks), ...inTurns(checks)]
}

const MASKS: readonly ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2 === 0, (r, c) => r * c % 2 + r * c % 3 === 0,
  (r, c) => (r * c % 2 + r * c % 3) % 2 === 0, (r, c) => ((r + c) % 2 + r * c % 3) % 2 === 0
]

/** How badly a picture reads: long runs, blocks, what looks like a finder, and an uneven share of dark. */
function penalty(m: boolean[][]): number {
  const n = m.length
  let sum = 0, dark = 0
  for (const at of [(a: number, b: number) => m[a][b], (a: number, b: number) => m[b][a]]) {
    for (let a = 0; a < n; a++) {
      let line = ''
      for (let b = 0; b < n; b++) line += at(a, b) ? '1' : '0'
      for (const run of line.match(/0{5,}|1{5,}/g) ?? []) sum += run.length - 2
      sum += 40 * [...line.matchAll(/(?=10111010000|00001011101)/g)].length
    }
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (m[r][c]) dark++
    if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) sum += 3
  }
  return sum + 10 * Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n))
}

/** The squares of the code, true = dark, without the quiet edge. Throws when the text is too long. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text)
  const at = BLOCKS.findIndex(([, sizes]) => bytes.length + 2 <= sizes.reduce((a, b) => a + b, 0))
  if (at < 0) throw new Error('Too long for a QR code.')
  const n = 21 + at * 4
  const m: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false))
  const fixed = m.map((row) => [...row])
  const set = (r: number, c: number, on: boolean): void => {
    if (r < 0 || c < 0 || r >= n || c >= n) return
    m[r][c] = on
    fixed[r][c] = true
  }
  const square = (r: number, c: number, size: number, light: number): void => {
    for (let y = -size; y <= size; y++) for (let x = -size; x <= size; x++) set(r + y, c + x, !(Math.max(Math.abs(x), Math.abs(y)) === light || Math.max(Math.abs(x), Math.abs(y)) === 4))
  }
  for (let i = 0; i < n; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  for (const [r, c] of [[3, 3], [3, n - 4], [n - 4, 3]]) square(r, c, 4, 2)
  if (at) square(n - 7, n - 7, 2, 1)
  /** Level M is 00, so the format is the mask alone. */
  const format = (mask: number, into: (r: number, c: number, on: boolean) => void): void => {
    let rest = mask << 10
    for (let i = 14; i >= 10; i--) if (rest >> i & 1) rest ^= 0x537 << i - 10
    const bits = (mask << 10 | rest) ^ 0x5412
    for (let i = 0; i < 15; i++) {
      const on = (bits >> i & 1) === 1
      into(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, on)
      into(8, i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i, on)
    }
    into(n - 8, 8, true)
  }
  format(0, set)

  const all = words(bytes, BLOCKS[at])
  let i = 0
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--
    for (let k = 0; k < n; k++) for (const c of [right, right - 1]) {
      const r = up ? n - 1 - k : k
      if (fixed[r][c]) continue
      m[r][c] = ((all[i >> 3] ?? 0) >> 7 - (i & 7) & 1) === 1
      i++
    }
  }
  const tries = MASKS.map((mask, k) => {
    const out = m.map((row, r) => row.map((on, c) => fixed[r][c] ? on : on !== mask(r, c)))
    format(k, (r, c, on) => { out[r][c] = on })
    return { out, bad: penalty(out) }
  })
  return tries.reduce((best, t) => t.bad < best.bad ? t : best).out
}

/** As one SVG path in a square of `size`, the quiet edge a camera needs included. */
export function qrPath(text: string): { size: number; path: string } {
  const m = qrMatrix(text)
  let path = ''
  m.forEach((row, r) => row.forEach((on, c) => { if (on) path += `M${c + QUIET} ${r + QUIET}h1v1h-1z` }))
  return { size: m.length + QUIET * 2, path }
}

/** BLUE on the phone. Built from the origin alone: no query, no sign-in and no key can get into the picture. */
export const phoneUrl = (origin: string): string => new URL('/app/blue', new URL(origin).origin).href
