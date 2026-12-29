import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CodeScreen } from '../workspace/main/blue/control'
import { markdown } from './markdown'
import { agentSummary } from './swarm'
import { plain, width } from './text'
import { itemsOf, paper, placeholder, statusRow } from './view'

const bare = (rows: string[]): string[] => rows.map(plain)
const at = new Date(Date.UTC(2026, 11, 29, 12)).toISOString()
const SCREEN: CodeScreen = { run: 'r', state: 'waiting', shop: null, context: null, asks: [], messages: [], steps: [], agents: [] }
const said = (text: string, columns: number): string[] => bare(paper(itemsOf({ ...SCREEN, messages: [{ at, from: 'app', text }] }, columns, Date.parse(at)), columns, Date.parse(at)))

test('BLUE stopped with an error: it is not said to wait, and the box says what to do', () => {
  for (const [trouble, long, short] of [
    ['signin', '✕ BLUE megállt: a Claude Code nincs bejelentkezve', '✕ nincs bejelentkezve'],
    ['limit', '✕ BLUE megállt: elfogyott a Claude-keret', '✕ elfogyott a Claude-keret'],
    ['other', '✕ BLUE megállt hibával', '✕ BLUE megállt hibával']
  ] as const) {
    const s = { ...SCREEN, trouble }
    assert.ok(plain(statusRow(s, false, 80)).startsWith(long), plain(statusRow(s, false, 80)))
    assert.ok(plain(statusRow(s, false, 30)).startsWith(short), plain(statusRow(s, false, 30)))
    assert.doesNotMatch(plain(statusRow(s, false, 120)), /rád vár/)
    assert.notEqual(placeholder(s), placeholder(SCREEN))
    for (const columns of [16, 30, 40, 60, 120]) assert.ok(width(statusRow(s, false, columns)) <= columns, `${columns}`)
  }
})

test('an error of the app is a card with the next step on its own row; other words of it stay quiet', () => {
  const text = 'BLUE megállt, mert elfogyott a Claude-előfizetésed kerete. A Claude Code üzenete: „Limit reached. Ha resets 3pm”. Ha a keret megújult, írj neki újra.'
  const rows = said(text, 60)
  assert.match(rows[1]!, /^┏━ ✕ BLUE megállt ━+┓$/)
  assert.match(rows[2]!, /^┃ Elfogyott a Claude-előfizetésed kerete\./)
  assert.match(rows.find((r) => r.includes('→'))!, /^┃ → Ha a keret megújult/)
  assert.match(said('BLUE hiba miatt megállt. Ha nem folytatja magától, írj neki újra.', 60).join('\n'), /✕ BLUE hiba miatt megállt[^]*→ Ha nem folytatja/)
  for (const columns of [30, 40, 60, 110]) for (const row of said(text, columns)) assert.ok(width(row) <= columns, `${columns}: ${row}`)
  for (const row of said(text, 24)) assert.ok(width(row) <= 24, row)
  assert.deepEqual(said('Saját munkafa készült.', 60), ['', '▪  Saját munkafa készült.'])
})

test('numbered steps of several rows stand apart, short ones together', () => {
  assert.deepEqual(bare(markdown('1. egy\n2. kettő', 30)), ['1. egy', '2. kettő'])
  assert.deepEqual(bare(markdown('1. egy hosszabb lépés, amely eltörik\n2. kettő', 24)), ['1. egy hosszabb lépés,', '   amely eltörik', '', '2. kettő'])
})

test('who waits for the owner stands first; a narrow window drops whole parts', () => {
  const agents: CodeScreen['agents'] = (['working', 'waiting', 'idle'] as const).map((state) => ({ id: null, name: state, project: null, state }))
  assert.deepEqual(bare(agentSummary({ ...SCREEN, agents }, 40)), ['! 1 rád vár · Ügynökök: 3 · 1 dolgozik'])
  assert.deepEqual(bare(agentSummary({ ...SCREEN, agents: agents.slice(0, 1) }, 40)), ['Ügynökök: 1 · 1 dolgozik · /agents'])
})
