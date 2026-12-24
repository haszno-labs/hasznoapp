import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUIET_MS, WAITING_MS, createStuck, type Stuck } from './stuck'

const STEP = 5000
/** Looks every few seconds on a fake clock; gives back what was reported. */
function watch(stuck: ReturnType<typeof createStuck>, from: number, ms: number, state: string, screen: (at: number) => string, changed = 0): Stuck['kind'][] {
  const said: Stuck['kind'][] = []
  for (let at = from; at <= from + ms; at += STEP) {
    const s = stuck.look('a', { at, state, screen: screen(at), changed })
    if (s) said.push(s.kind)
  }
  return said
}
const spinning = (at: number): string => `⏺ Bash(pnpm build)\n  ⎿  Running… (${at / 1000}s)\n✻ Thinking… (esc to interrupt · ${at / 1000}s · ↓ ${at} tokens)\n  12:0${at % 7}  ${at % 90}%`

test('a screen where only spinners and clocks move is quiet after ten minutes, said once', () => {
  const stuck = createStuck()
  assert.deepEqual(watch(stuck, 0, QUIET_MS - STEP, 'working', spinning), [])
  assert.deepEqual(watch(stuck, QUIET_MS, QUIET_MS, 'working', spinning), ['quiet'])
  assert.equal(stuck.current('a')?.kind, 'quiet')
  // It moves, then stands again: said again.
  assert.deepEqual(watch(stuck, 2 * QUIET_MS + STEP, QUIET_MS, 'working', () => 'new output'), ['quiet'])
})

test('new output, a changed file count or a gap in the looks is movement', () => {
  const stuck = createStuck()
  assert.deepEqual(watch(stuck, 0, 2 * QUIET_MS, 'working', (at) => `✓ test ${at}`), [])
  let n = 0
  for (let at = 0; at < 3 * QUIET_MS; at += 60_000) assert.equal(stuck.look('b', { at, state: 'working', screen: 's', changed: n++ }), null)
  stuck.look('c', { at: 0, state: 'working', screen: 's' })
  assert.equal(stuck.look('c', { at: 2 * QUIET_MS, state: 'working', screen: 's' }), null)
})

test('waiting for the owner is said after twenty minutes; idle never', () => {
  const stuck = createStuck()
  assert.deepEqual(watch(stuck, 0, WAITING_MS - STEP, 'question', () => 'Do you want to proceed?'), [])
  assert.deepEqual(watch(stuck, WAITING_MS, WAITING_MS, 'question', () => 'Do you want to proceed?'), ['waiting'])
  assert.deepEqual(watch(createStuck(), 0, 3 * WAITING_MS, 'idle', () => 'done'), [])
})

test('the same error three times, once per try', () => {
  const stuck = createStuck()
  const attempt = (n: number): string => Array.from({ length: n }, (_, i) => `⏺ Update(a.ts)\n⏺ Bash(pnpm test)\n  ⎿  Error: cannot find module './x' (${i + 1}.2s)`).join('\n')
  const look = (at: number, n: number): Stuck | null => stuck.look('a', { at, state: 'working', screen: attempt(n) })
  assert.equal(look(0, 2), null)
  assert.equal(look(5000, 3)?.kind, 'repeat')
  assert.equal(look(10_000, 4), null)
  // Scrolled: two left, then three again. The same loop, not news.
  assert.equal(look(15_000, 2), null)
  assert.equal(look(20_000, 3), null)
  // Gone and back: it moved in between.
  stuck.look('a', { at: 25_000, state: 'working', screen: 'all good' })
  assert.equal(look(30_000, 3)?.kind, 'repeat')
  assert.doesNotMatch(stuck.current('a')!.line, /module/)
})

test('no false alarm: many errors of one run, different errors, a test run again after edits, clean summaries', () => {
  const quiet = (screen: string): void => assert.equal(createStuck().look('a', { at: 0, state: 'working', screen }), null, screen)
  quiet('⏺ Bash(tsc)\n  error TS1: something is wrong\n  error TS1: something is wrong\n  error TS1: something is wrong')
  quiet('⏺ a\n  Error at line 12 of x\n⏺ b\n  Error at line 40 of x\n⏺ c\n  Error at line 77 of x')
  quiet('⏺ Bash(pnpm test)\n⏺ Update(a.ts)\n⏺ Bash(pnpm test)\n⏺ Update(a.ts)\n⏺ Bash(pnpm test)')
  quiet('⏺ a\n  Found 0 errors.\n⏺ b\n  Found 0 errors.\n⏺ c\n  Found 0 errors.')
  assert.equal(createStuck().look('a', { at: 0, state: 'working', screen: '⏺ Bash(pnpm test)\n⏺ Bash(pnpm test)\n⏺ Bash(pnpm test)' })?.kind, 'repeat')
})

test('memory is kept for a hundred agents at most', () => {
  const stuck = createStuck()
  for (let i = 0; i < 250; i++) stuck.look(`a${i}`, { at: i, state: 'idle', screen: 'x' })
  assert.equal(stuck.size(), 100)
  stuck.forget('a249')
  assert.equal(stuck.size(), 99)
})
