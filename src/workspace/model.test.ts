import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Project, TerminalInfo, Worktree } from './types'
import { ageText, emptyTabs, filterWorktrees, paletteItems, splitWorktrees, tabReducer } from './renderer/shell/model'

const project: Project = { id: 'p', name: 'bolt', path: '/bolt' }
const wt = (branch: string, day = 1, isMain = false): Worktree => ({ id: branch, projectId: 'p', branch, path: `/${branch}`, isMain, locked: false, lastCommitAt: `2026-12-${String(day).padStart(2, '0')}T00:00:00Z`, changes: null })
const term = (id: string, worktreeId = 'main'): TerminalInfo => ({ id, worktreeId, kind: 'shell', title: id, running: true, activity: 'idle', agent: false })

test('age is short and never negative', () => {
  const now = Date.parse('2026-12-15T12:00:00Z')
  assert.deepEqual(['2026-12-15T12:05:00Z', '2026-12-15T11:55:00Z', '2026-12-15T09:00:00Z', '2026-12-04T12:00:00Z', null, 'rossz'].map((x) => ageText(x, now)), ['most', '5 p', '3 ó', '11 n', '', ''])
})
test('hides old worktrees but never the main, selected or busy one', () => {
  const all = [wt('main', 1, true), ...Array.from({ length: 10 }, (_, i) => wt(`a${i}`, i + 2))]
  const { shown, hidden } = splitWorktrees(all, new Set(['a0']), 'a1')
  assert.deepEqual(shown.map((w) => w.id), ['main', 'a0', 'a1', 'a5', 'a6', 'a7', 'a8', 'a9'])
  assert.equal(hidden.length, 3)
})
test('search ignores accents; the palette offers a new worktree only for a new name', () => {
  const worktrees = [wt('fix/oauth'), wt('feat/auth-uj'), wt('feat/árak')]
  assert.deepEqual(filterWorktrees(worktrees, 'ARAK feat').map((w) => w.id), ['feat/árak'])
  const ids = (query: string): string[] => paletteItems({ query, projects: [project], worktrees, actions: [], currentProject: project }).map((i) => i.id)
  assert.deepEqual(ids('auth'), ['w:feat/auth-uj', 'w:fix/oauth', 'create'])
  assert.deepEqual(ids('fix/oauth'), ['w:fix/oauth'])
})
test('a closed pane leaves its neighbour, a closed tab selects the next one', () => {
  let s = tabReducer(emptyTabs, { type: 'restore', terminals: [term('1'), term('2'), term('3', 'x')] })
  s = tabReducer(s, { type: 'split', tabId: '2', terminal: term('4'), direction: 'column' })
  assert.deepEqual(s.tabs.main?.[1]?.terminals, ['2', '4'])
  s = tabReducer(s, { type: 'closed', terminalId: '2' })
  assert.deepEqual(s.tabs.main?.[1]?.terminals, ['4'])
  s = tabReducer(s, { type: 'closed', terminalId: '4' })
  assert.equal(s.active.main, '1')
  s = tabReducer(s, { type: 'closed', terminalId: '1' })
  assert.deepEqual([s.tabs.main, s.active.main, s.active.x], [[], undefined, '3'])
})
test('a terminal opened again only comes to the front, also from a split', () => {
  let s = tabReducer(emptyTabs, { type: 'restore', terminals: [term('1'), term('2')] })
  s = tabReducer(s, { type: 'split', tabId: '1', terminal: term('3'), direction: 'row' })
  s = tabReducer(s, { type: 'open', terminal: term('3') })
  assert.deepEqual([s.tabs.main?.map((t) => t.id), s.active.main], [['1', '2'], '1'])
})
