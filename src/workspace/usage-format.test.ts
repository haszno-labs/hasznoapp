import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ProviderUsage, UsageWindow } from './types'
import { SOURCE, fullest, levelOf, limitName, shownText, stateOf, whenText } from './renderer/usage/format'

const now = new Date(2026, 11, 28, 10, 24).getTime()
const at = (day: number, h: number, m = 0): string => new Date(2026, 11, day, h, m).toISOString()
const win = (usedPct: number, resetsAt: string | null = null): UsageWindow => ({ label: '5 óra', usedPct, resetsAt })
const usage = (state: ProviderUsage['state'], ...windows: UsageWindow[]): ProviderUsage => ({ provider: 'claude', state, plan: null, windows, measuredAt: at(28, 10) })

test('when: today, the day of this week, else the date', () => {
  assert.equal(whenText(at(28, 20, 17), now), 'ma 20:17')
  assert.match(whenText(at(30, 18, 17), now), /^szerda 18:17$/)
  assert.match(whenText(at(35, 18, 17), now), /^jan\. 4\. 18:17$/)
  // What is past is never "this" Friday.
  assert.match(whenText(at(25, 9, 5), now), /^dec\. 25\. 0?9:05$/)
  assert.equal(whenText(null, now), '')
  assert.equal(whenText('rossz', now), '')
})

test('it warns from 70 and from 90; the credits from their own', () => {
  assert.deepEqual([0, 69, 70, 89, 90, 100].map((n) => levelOf(n)), ['calm', 'calm', 'warn', 'warn', 'bad', 'bad'])
  assert.deepEqual([79, 80, 95].map((n) => levelOf(n, 80, 95)), ['calm', 'warn', 'bad'])
})

test('a limit that has renewed since says nothing', () => {
  assert.equal(fullest(usage('ok', win(20), win(83)), now)?.usedPct, 83)
  assert.equal(fullest(usage('ok', win(83, at(28, 9)), win(20)), now)?.usedPct, 20)
  assert.equal(fullest(usage('ok', win(83, at(28, 9))), now), null)
  assert.equal(stateOf(usage('limited', win(100, at(28, 9)), win(20)), now), 'ok')
  assert.equal(stateOf(usage('limited', win(100, at(28, 12))), now), 'limited')
  assert.equal(stateOf(usage('signed-out'), now), 'signed-out')
})

test('the words of the card', () => {
  assert.equal(limitName('5 óra'), '5 órás keret')
  assert.equal(limitName('7 nap'), 'Heti keret')
  assert.equal(limitName('30 nap'), '30 nap')
  assert.equal(shownText(win(42.4), 'used'), '42% felhasználva')
  assert.equal(shownText(win(42.4), 'left'), '58% maradt')
  assert.doesNotMatch(SOURCE.claude.measured, /Codex/)
})
