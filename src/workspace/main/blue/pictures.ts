// The pictures and videos BLUE puts into the chat: how big a picture may be, and the files they are kept in, beside the saved runs.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import type { BlueMessage } from '../../types'

/** In one run; the oldest gives way. The phone's state may carry as many. Room for two full messages of the owner and some of BLUE's. */
export const PICTURES_MAX = 12
/** Beside the first one, in one message of the owner. */
export const EXTRAS_MAX = 4
/** Of these, the ones the app adds by itself after a check. */
export const CHECK_PICTURES_MAX = 2
export const LONGEST_MAX = 1600
/** Of a screenshot for the owner: a phone's screen at three points to a pixel is 2436 high. */
export const SHARP_MAX = 3000
/** Haszno takes 600 000 characters of base64, which is 450 000 bytes. */
export const BYTES_MAX = 440_000
/** How many points to a CSS pixel a screenshot for the owner gets: as many as a phone's or a good monitor's screen has, unless the picture gets too long. */
export const sharpness = (width: number, height: number, mobile: boolean): number => Math.min(mobile ? 3 : 2, SHARP_MAX / Math.max(width, height))
/** Of the capture itself; fitPicture takes away what is too much. */
export const SHARP_QUALITY = 80
export const CAPTION_MAX = 200

/** Width and height from the header of a JPEG, or null when it is none. */
export function jpegSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null
  for (let at = 2; at + 9 <= b.length;) {
    if (b[at] !== 0xff) return null
    const marker = b[at + 1]
    if (marker === 0xff) { at++; continue } // a fill byte
    // Start of frame, whatever the coding; C4, C8 and CC are something else.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: b.readUInt16BE(at + 5), width: b.readUInt16BE(at + 7) }
    const length = b.readUInt16BE(at + 2)
    if (length < 2) return null
    at += 2 + length
  }
  return null
}

/** Of a PNG or a WebP too, from its header; null for anything else. */
export function pictureSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 30) return null
  let size: { width: number; height: number } | null = null
  if (b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n') size = { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
  else if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16)
    if (kind === 'VP8X') size = { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) }
    else if (kind === 'VP8L') { const bits = b.readUInt32LE(21); size = { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) } }
    else if (kind === 'VP8 ') size = { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
  } else size = jpegSize(b)
  return size && size.width > 0 && size.height > 0 ? size : null
}

const fits = (b: Buffer, most: number): boolean => {
  const size = jpegSize(b)
  return !!size && size.width > 0 && size.height > 0 && Math.max(size.width, size.height) <= most && b.length <= BYTES_MAX
}
/** Gives the picture again with at most this longest side and this quality. */
export type Smaller = (jpeg: Buffer, longest: number, quality: number) => Buffer | null
/** A sharp one gives up quality before size, but not so much that small letters get blots; then it is taken smaller. */
const SHARP_STEPS = [[SHARP_MAX, 70], [SHARP_MAX, 55], [2400, 60], [2000, 60]] as const
/** The picture within the limits, smaller if it must be; null when it is no JPEG or stays too big. most: SHARP_MAX for a screenshot. */
export function fitPicture(jpeg: Buffer, smaller?: Smaller, most: typeof LONGEST_MAX | typeof SHARP_MAX = LONGEST_MAX): Buffer | null {
  if (!jpegSize(jpeg)) return null
  if (fits(jpeg, most)) return jpeg
  for (const [longest, quality] of [...(most === SHARP_MAX ? SHARP_STEPS : []), [LONGEST_MAX, 70], [LONGEST_MAX, 50], [1280, 50], [1024, 45], [800, 40]]) {
    const next = smaller?.(jpeg, longest, quality)
    if (next && fits(next, most)) return next
  }
  return null
}

type Pictured = Pick<BlueMessage, 'picture' | 'pictures'>
/** All of a message, in the order the owner chose them. */
export const picturesOf = (m: Pictured): string[] => m.picture ? [m.picture, ...m.pictures ?? []] : []
/** The newest messages with at most so many pictures in all. Those of one message stay or go together. */
export function newestPictured<T extends Pictured>(messages: readonly T[], max: number): Set<T> {
  const kept = new Set<T>()
  let n = 0
  for (const m of messages.filter((x) => x.picture).reverse()) {
    n += picturesOf(m).length
    if (n > max) break
    kept.add(m)
  }
  return kept
}

const RUN = /^[0-9a-f-]{1,60}$/
export const PICTURE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** dir/<run>/<picture>.jpg, or .mp4 for a video; readable by this user only. Tidying up never fails a run. */
export function createPictures(dir: string, log: (message: string, err?: unknown) => void) {
  const file = (run: string, id: string, video: boolean): string => {
    if (!RUN.test(run) || !PICTURE_ID.test(id)) throw new Error('Not the name of a picture.')
    return path.join(dir, run, `${id}.${video ? 'mp4' : 'jpg'}`)
  }
  function removeOthers(folder: string, kept: ReadonlySet<string>): void {
    let names: string[]
    try { names = readdirSync(folder) } catch { return } // none yet
    for (const name of names) {
      if (kept.has(name)) continue
      try { rmSync(path.join(folder, name), { recursive: true, force: true }) } catch (err) { log('blue: pictures', err) }
    }
  }
  return {
    save(run: string, id: string, jpeg: Buffer, video = false): void {
      const to = file(run, id, video)
      mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 })
      writeFileSync(to, jpeg, { mode: 0o600 })
    },
    read(run: string, id: string, video = false): Buffer | null {
      try { return readFileSync(file(run, id, video)) } catch { return null }
    },
    /** Only these of the run's pictures stay. */
    only(run: string, ids: readonly string[]): void {
      if (RUN.test(run)) removeOthers(path.join(dir, run), new Set(ids.flatMap((id) => [`${id}.jpg`, `${id}.mp4`])))
    },
    /** Only the pictures of these runs stay. */
    keepRuns: (runs: readonly string[]): void => removeOthers(dir, new Set(runs))
  }
}
