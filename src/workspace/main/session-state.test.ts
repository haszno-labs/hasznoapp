import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Race } from '../types'
import { launchArgs, parseRaces, parseSavedTerminals, raceSlug, stringifyRaces, stringifySavedTerminals, type SavedTerminal } from './session-state'

const id = '0b0f3c1e-1111-4222-8333-123456789abc'
const good: SavedTerminal = { worktreeId: 'w', path: process.cwd(), kind: 'claude', title: 'Claude Code', sessionId: id }

test('terminals: round trip, and bad entries are dropped', () => {
  assert.deepEqual(parseSavedTerminals(stringifySavedTerminals([good, { ...good, sessionId: null }])), [good, { ...good, sessionId: null }])
  for (const bad of ['', 'null', '[]', '3', '{"version":2,"terminals":[]}', '{"version":1,"terminals":{}}']) assert.deepEqual(parseSavedTerminals(bad), [])
  const hostile = [null, [], 3, { ...good, worktreeId: '' }, { ...good, path: 'rel' }, { ...good, kind: 'rm' }, { ...good, title: 'a\u001b[2J' }, { ...good, title: 'x'.repeat(81) }, { ...good, sessionId: '; rm' }, { ...good, sessionId: id.toUpperCase() }, good]
  assert.deepEqual(parseSavedTerminals(JSON.stringify({ version: 1, terminals: hostile })), [good])
  assert.equal(parseSavedTerminals(stringifySavedTerminals(Array.from({ length: 30 }, () => good))).length, 24)
})

test('launch words', () => {
  const o = { resume: false, sessionId: id, settingsFile: "/a b/it's.json", hasPrompt: true }
  assert.deepEqual(launchArgs('claude', o), ['claude', '--settings', `'/a b/it'\\''s.json'`, '--session-id', id, '"$HASZNO_PROMPT"'])
  assert.deepEqual(launchArgs('claude', { ...o, resume: true, settingsFile: null }), ['claude', '--resume', id])
  assert.deepEqual(launchArgs('codex', o), ['codex', '"$HASZNO_PROMPT"'])
  assert.deepEqual(launchArgs('codex', { ...o, resume: true }), ['codex', 'resume', '--last'])
  assert.deepEqual(launchArgs('shell', o), [])
})

test('slug', () => {
  assert.equal(raceSlug('Nagyobb kosár gomb!'), 'nagyobb-kosar-gomb')
  assert.equal(raceSlug('  ???  '), 'verseny')
  assert.equal(raceSlug('Legyen feltűnőbb a kosár gomb a termékoldalon'), 'legyen-feltunobb-a-kosar-gomb-a')
  assert.equal(raceSlug('x'.repeat(90)), 'x'.repeat(32))
})

test('races: round trip, and bad ones are dropped', () => {
  const race: Race = { id: 'r', projectId: 'p', goal: 'cél', createdAt: '2026-12-15T12:00:00.000Z', entries: [{ worktreeId: 'a', branch: 'x', kind: 'claude' }], winnerId: 'a' }
  const hostile = [null, { ...race, winnerId: 'b' }, { ...race, entries: [] }, { ...race, entries: [null] }, { ...race, entries: [{ ...race.entries[0], kind: 'sh' }] }, { ...race, createdAt: 'tegnap' }, { ...race, goal: '' }, race]
  assert.deepEqual(parseRaces(JSON.stringify({ version: 1, races: hostile })), [race])
  assert.deepEqual(parseRaces(stringifyRaces([race])), [race])
  assert.deepEqual(parseRaces('x'), [])
})
