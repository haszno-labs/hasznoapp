import test from 'node:test'
import assert from 'node:assert/strict'
import { phoneUrl, qrMatrix, qrPath } from './qr'

const rows = (m: boolean[][]): string => m.map((r) => r.map((on) => on ? '#' : '.').join('')).join('\n')

// Drawn by the npm package „qrcode” 1.5 (byte mode, level M), and read back with jsQR.
test('qr: the squares are those of an independent encoder', () => {
  assert.equal(rows(qrMatrix('https://haszno.com/app/blue')), `
#######.......#..####.#######
#.....#.##...#....##..#.....#
#.###.#..##....#....#.#.###.#
#.###.#...##.#..#.###.#.###.#
#.###.#.#.#.##..#.##..#.###.#
#.....#..##...###..#..#.....#
#######.#.#.#.#.#.#.#.#######
..........##...#.#.#.........
#.#.#.#....#....##......#..#.
##.#....#.#.##.##...###..#..#
###..##..#....###....#....###
.#.###.##..####.##.#.####..#.
#.#.####...##.##.#..####.#.##
###........#..##.##.###..#..#
.#...#####..##.......#.#.#.##
#.#.##....#....#.##.#.##.#.#.
.##.########....##.##.##.#.##
.#..#....###.#.###...##..##.#
#.#######.#...###....#.##..##
.#..##..#######.########.#.#.
#..#..#.##....##..#######....
........#.#.#.##...##...#.###
#######..#...#...#.##.#.##.##
#.....#....##..#....#...##..#
#.###.#.#...#...#...#####....
#.###.#...##...###..#..##.#..
#.###.#.#.#.##.##.##...###..#
#.....#..#####..######.#...#.
#######.####.#.#..####.....##`.trim())
  assert.equal(rows(qrMatrix('a')), `
#######..#.##.#######
#.....#.#.##..#.....#
#.###.#.##.#..#.###.#
#.###.#.#.##..#.###.#
#.###.#..#..#.#.###.#
#.....#...##..#.....#
#######.#.#.#.#######
........##...........
#.....#.#.##.##..###.
#..##......###.###..#
..#.###..##.#.##.....
.#.#.#.##..#####.#.#.
##.#..####.##########
........##..#.....#.#
#######..###.#..####.
#.....#...#...#...###
#.###.#..###.#..###..
#.###.#..#.#####.#...
#.###.#..#.###.###.##
#.....#...######.#...
#######.#.#.#..#..##.`.trim())
})

test('qr: each length finds its size, and one that does not fit is refused', () => {
  const size = (n: number): number => qrMatrix('x'.repeat(n)).length
  assert.deepEqual([14, 15, 26, 27, 42, 43, 62, 63, 84, 85, 106].map(size), [21, 25, 25, 29, 29, 33, 33, 37, 37, 41, 41])
  assert.throws(() => qrMatrix('x'.repeat(107)))
  // Four squares of quiet edge on each side.
  const { size: whole, path } = qrPath('a')
  assert.equal(whole, 29)
  assert.match(path, /^M4 4h1v1h-1z/)
})

test('qr: the address for the phone carries nothing but the address', () => {
  assert.equal(phoneUrl('https://haszno.com'), 'https://haszno.com/app/blue')
  const strange = new URL(phoneUrl('https://user:secret@haszno.com/app?token=abc#key'))
  assert.deepEqual([strange.href, strange.search, strange.hash, strange.username, strange.password], ['https://haszno.com/app/blue', '', '', '', ''])
})
