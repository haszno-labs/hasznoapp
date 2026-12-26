import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drawingDpi, leavesOut, paperOf, printRuns, readPageSize } from './layout'

const mm = (width: number, height: number) => ({ width: (width / 25.4) * 72, height: (height / 25.4) * 72 })

test('the paper is the page, in microns', () => {
  assert.deepEqual(paperOf(mm(105, 148)), { pageSize: { width: 105_000, height: 148_000 }, landscape: false })
  assert.deepEqual(paperOf(mm(210, 297)), { pageSize: { width: 210_000, height: 297_000 }, landscape: false })
})

test('a page wider than high is a turned sheet, unless it fits across a roll of labels', () => {
  assert.deepEqual(paperOf(mm(148, 105)), { pageSize: { width: 105_000, height: 148_000 }, landscape: true })
  assert.deepEqual(paperOf(mm(152.4, 101.6)), { pageSize: { width: 101_600, height: 152_400 }, landscape: true })
  assert.deepEqual(paperOf(mm(100, 50)), { pageSize: { width: 100_000, height: 50_000 }, landscape: false })
  assert.deepEqual(paperOf(mm(105, 74)), { pageSize: { width: 105_000, height: 74_000 }, landscape: false })
})

test('labels are drawn in 600 dpi, big sheets in 300', () => {
  assert.deepEqual([mm(105, 148), mm(100, 150), mm(148, 210), mm(210, 297), mm(297, 420)].map(drawingDpi), [600, 600, 600, 300, 300])
})

test('neighbours of one size are one print job, in the order of the file', () => {
  const a6 = mm(105, 148), a4 = mm(210, 297)
  assert.deepEqual(printRuns([a6, a6, a4, a6]).map(({ from, count }) => [from, count]), [[0, 2], [2, 1], [3, 1]])
  // Rounded differently by two tools, still the same paper.
  assert.equal(printRuns([{ width: 297.638, height: 419.528 }, { width: 297.6381, height: 419.5279 }]).length, 1)
})

test('a size that is no size is refused', () => {
  assert.deepEqual(readPageSize({ width: 298, height: 420, more: 1 }), { width: 298, height: 420 })
  for (const bad of [null, {}, { width: 298 }, { width: '298', height: 420 }, { width: NaN, height: 420 }, { width: 10, height: 420 }, { width: 298, height: 9000 }]) {
    assert.throws(() => readPageSize(bad), /out of range/)
  }
})

test('what pdf.js says about a page that is not whole, and about one it could repair', () => {
  for (const said of [
    'Warning: Unable to decode image "img_p0_1": "JpegError: unexpected marker ffff".', "Warning: Dependent image isn't ready yet",
    'Warning: JpegImage.parse - reached the end of the image data without finding an EOI marker (0xFFD9).',
    'Warning: Found EOI marker (0xFFD9) while parsing scan data -- ignoring the rest of the image data.', 'Warning: decodeScan - unexpected MCU data, current marker is: ffd9',
    'Info: Bad encoding in flate stream', 'Warning: Invalid stream: "FormatError: Unknown compression method in flate stream: 32, 32"',
    'Warning: Empty "FlateDecode" stream.', 'Warning: Filter "NopeDecode" is not supported.', 'Warning: Skipping command re: expected 4 args, but received 1 args.',
    'Warning: Unknown command "r".', 'Warning: getOperatorList - ignoring XObject: "x".', 'Warning: handleTilingType - ignoring pattern: "x".',
    'Warning: loadFont - translateFont failed: "FormatError: FontFile is empty".', 'Warning: Font "F1" is not available.',
    'Warning: FormatError: Could not fix indexToLocFormat: -32257', 'Warning: Error during font loading: FontFile is empty'
  ]) assert.equal(leavesOut(said), true, said)
  for (const said of [
    'Warning: Indexing all PDF objects', 'Info: (while reading XRef): FormatError: Invalid XRef stream header', 'Info: graphic state operator SA',
    'Info: TT: CALL empty stack (or invalid entry).', 'Warning: TT: undefined function: 12', 'Info: Bad length "12" in stream.',
    'Info: Inconsistent font file Type/SubType, expected: Type1/undefined but found: Type1/Type1C.', "Warning: Incorrect 'loca' table length -- attempting to fix it.",
    'Warning: getTransferableImage - failed: "EncodingError: Failed to decode frame at index 0".', 'Warning: decodeScan - excessive MCU data, current marker is: ffd9',
    'Warning: PDFImage - using the Width/Height of the image data, rather than the image dictionary.', 'Warning: readToUnicode - ignoring ToUnicode data: "x".',
    'Warning: Cannot load system font: Helvetica, installing it could help to improve PDF rendering.'
  ]) assert.equal(leavesOut(said), false, said)
})
