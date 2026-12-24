import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDictation, type DictationStep } from './renderer/blue/dictation'
import type { Recording } from './renderer/blue/record'

const settle = (): Promise<void> => new Promise((done) => setImmediate(done))

function box() {
  const b = { steps: [] as DictationStep[], texts: [] as string[], problems: [] as unknown[], recordings: 0, cancelled: 0, grant: (): void => undefined }
  const mic = createDictation({
    missing: async () => null,
    record: (onEnd) => new Promise<Recording>((done) => {
      b.grant = () => {
        b.recordings++
        done({ stop: async () => { onEnd(); return new Uint8Array() }, cancel: () => { b.cancelled++; onEnd() } })
      }
    }),
    transcribe: async () => 'Szia',
    step: (s) => { b.steps.push(s) },
    text: (t) => { b.texts.push(t) },
    problem: (p) => { if (p !== null) b.problems.push(p) }
  })
  return { b, mic }
}

test('press records, the next press writes it down', async () => {
  const { b, mic } = box()
  mic.press()
  mic.press()
  await settle()
  b.grant()
  await settle()
  mic.press()
  await settle()
  assert.deepEqual(b.steps, ['starting', 'recording', 'reading', 'idle'])
  assert.deepEqual(b.texts, ['Szia'])
  assert.equal(b.recordings, 1)
})

test('leaving the screen stops the microphone and keeps nothing', async () => {
  const { b, mic } = box()
  mic.press()
  await settle()
  b.grant()
  await settle()
  mic.cancel()
  await settle()
  assert.equal(b.cancelled, 1)
  assert.equal(b.steps.at(-1), 'idle')
  assert.deepEqual(b.texts, [])
})

test('leaving while the microphone is still being asked for stops it as soon as it is there', async () => {
  const { b, mic } = box()
  mic.press()
  await settle()
  mic.cancel()
  b.grant()
  await settle()
  assert.equal(b.cancelled, 1)
  assert.deepEqual(b.steps, ['starting', 'idle'])
  assert.deepEqual(b.problems, [])
})
