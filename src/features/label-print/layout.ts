// Sizes for printing a label's pages as pictures. Pure: used by the page that draws them and by the app.

/** One page as it is read: its rotation is already applied. In points (1/72 inch). */
export interface PageSize { width: number; height: number }

const PER_INCH = 72
const MICRONS_PER_INCH = 25_400
/** A label printer's head is not wider than 4.25 inches. */
const WIDEST_ROLL = 108_500
/** A software canvas of this size still takes under 100 MB. */
const MAX_PIXELS = 20_000_000
/** Half an inch up to A3: nothing else is a label or a sheet of them. */
const MIN_POINTS = 36
const MAX_POINTS = 1192

export const MAX_PAGES = 200

/** The page comes from a file nobody checked, through a window that read it. */
export function readPageSize(v: unknown): PageSize {
  const { width, height } = (v ?? {}) as Partial<PageSize>
  for (const n of [width, height]) {
    if (typeof n !== 'number' || !(n >= MIN_POINTS && n <= MAX_POINTS)) throw new Error('page size out of range')
  }
  return { width: width!, height: height! }
}

/**
 * Dots per inch the page is drawn in. Label printers have 203 or 300: twice as many keep every edge of a barcode
 * within half a dot of its place. Bigger sheets come in 300, which is what their printers get from a viewer too.
 */
export function drawingDpi(p: PageSize): number {
  return (p.width * p.height * 600 * 600) / (PER_INCH * PER_INCH) <= MAX_PIXELS ? 600 : 300
}

export interface Paper { pageSize: { width: number; height: number }; landscape: boolean }

/**
 * The paper to ask the printer for, in microns. A page wider than high is turned (as drivers name their sheets
 * upright), except when it fits across a roll of labels as it is: 100 × 50 mm is a label of its own, not a turned one.
 */
export function paperOf(p: PageSize): Paper {
  const width = Math.round((p.width / PER_INCH) * MICRONS_PER_INCH)
  const height = Math.round((p.height / PER_INCH) * MICRONS_PER_INCH)
  return width > height && width > WIDEST_ROLL
    ? { pageSize: { width: height, height: width }, landscape: true }
    : { pageSize: { width, height }, landscape: false }
}

export interface Run { from: number; count: number; paper: Paper }

/** A print job has one paper size: neighbours of the same size go together, the order stays. */
export function printRuns(pages: readonly PageSize[]): Run[] {
  const runs: Run[] = []
  pages.forEach((page, i) => {
    const paper = paperOf(page), last = runs.at(-1)
    if (last && JSON.stringify(last.paper) === JSON.stringify(paper)) last.count++
    else runs.push({ from: i, count: 1, paper })
  })
  return runs
}

/**
 * What pdf.js says when a page is not whole: it leaves the damaged part out, paints it grey or draws a barcode's font as
 * letters, and goes on. What it repairs without a loss (a wrong table of contents, odd fonts) is not here.
 */
const LEFT_OUT = [
  /unable to decode|image isn't ready|JpegImage\.parse|rest of the image|unexpected MCU|image dimensions|marker not found|EI marker/i,
  /in flate stream|Invalid stream|Empty ".*" stream|Filter ".*" is/,
  /Unknown command|Skipping command|Malformed dictionary|Unterminated|Barcodes are not/,
  / - ignoring (?!ToUnicode|(additional )?invalid char)|Unsupported \/S?Mask/,
  /^Warning: \w*Error: |translateFont failed|font loading|Failed to (parse|compile|load) font|Font file is empty|"[^"]*" is not available|Type1Font|Type3 glyph/
]
export const leavesOut = (said: string): boolean => LEFT_OUT.some((what) => what.test(said))
