export const LONGEST_MAX = 1600
/** Of a screenshot for the owner: a phone's screen at three points to a pixel is 2436 high. */
export const SHARP_MAX = 3000
/** Haszno takes 600 000 characters of base64, which is 450 000 bytes. */
export const BYTES_MAX = 440_000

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
