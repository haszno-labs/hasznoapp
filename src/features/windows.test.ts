import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { toHttpsUrl } from './deeplinks-logic'
import { APP_ID, badgeBitmap, badgeDescription, badgeLabel, jumpTasks } from './windows-logic'

test('app id equals the installer appId', () => {
  const yml = fs.readFileSync(path.join(__dirname, '../../electron-builder.yml'), 'utf8')
  assert.equal(/^appId:\s*(\S+)/m.exec(yml)?.[1], APP_ID)
})

test('badge label and description', () => {
  assert.deepEqual([0, -1, NaN, 1, 9, 10, 250].map(badgeLabel), ['', '', '', '1', '9', '9+', '9+'])
  assert.equal(badgeDescription(0), '')
  assert.equal(badgeDescription(12), '12 olvasatlan üzenet')
})

test('badge bitmap: transparent corners, red circle, white label, both scales', () => {
  for (const scale of [1, 2] as const) {
    for (const label of ['1', '8', '9+']) {
      const { width, height, buffer } = badgeBitmap(label, scale)
      assert.equal(width, 16 * scale)
      assert.equal(height, 16 * scale)
      assert.equal(buffer.length, width * height * 4)
      const pixel = (x: number, y: number): number[] => [...buffer.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]
      assert.deepEqual(pixel(0, 0), [0, 0, 0, 0])
      assert.deepEqual(pixel(width - 1, height - 1), [0, 0, 0, 0])
      assert.deepEqual(pixel(width / 2, 1), [0x20, 0x2d, 0xd9, 255])
      let white = 0
      for (let i = 0; i < buffer.length; i += 4) if (buffer.readUInt32LE(i) === 0xffffffff) white++
      assert.ok(white > 0, label)
    }
  }
  assert.notDeepEqual(badgeBitmap('1', 1).buffer, badgeBitmap('2', 1).buffer)
})

test('jump list tasks open allow-listed pages through haszno:// links', () => {
  const tasks = jumpTasks('C:\\Haszno\\Haszno.exe')
  assert.deepEqual(tasks.map((t) => t.title), ['Rendelések', 'Üzenetek', 'Termékek és árazás'])
  assert.deepEqual(tasks.map((t) => toHttpsUrl(t.arguments, 'https://haszno.com')), [
    'https://haszno.com/app/rendelesek',
    'https://haszno.com/app/uzenetek',
    'https://haszno.com/app/termekek'
  ])
  assert.ok(tasks.every((t) => t.program === 'C:\\Haszno\\Haszno.exe'))
})
