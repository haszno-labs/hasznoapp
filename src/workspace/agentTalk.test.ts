import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueChat, BlueChatItem } from './types'
import { askedOf, dayName, daysOf, joined, nameOfTool, planNow, planOf, reasonOf, rowsOf, stillWrong, withEarlier, type Tool } from './renderer/blue/agent-talk'
import { filesOf, summaryOf, turnsOf } from './renderer/blue/turnFiles'

let n = 0
const tool = (name: string, title = '', more: Partial<Tool> = {}): Tool => ({ id: `t${++n}`, kind: 'tool', tool: name, title, state: 'done', ...more })
const said = (id: string, kind: 'owner' | 'blue' | 'agent', more: { text?: string; at?: string } = {}): BlueChatItem => ({ id, kind, text: id, ...more })
const chat = (items: BlueChatItem[], more: Partial<BlueChat> = {}): BlueChat => ({ source: 'record', items, ...more })
const ids = (c: BlueChat): string => c.items.map((i) => i.id).join(' ')
const file = '0123456789ab', other = 'ffffffffffff'
const edit = (title: string, key: string | undefined, added = 1, removed = 1, more: Partial<Tool> = {}): Tool => tool('Edit', title, { input: '-a\n+b', added, removed, ...(key && { file: key }), ...more })

test('a look that brings nothing new is the same chat, and what did not change is the same object', () => {
  const a = chat([said('a', 'owner'), said('b', 'agent')], { more: true, before: 'm1' })
  assert.equal(joined(a, structuredClone(a), true), a)
  const more = joined(a, chat([said('a', 'owner'), said('b', 'agent', { text: 'még' }), said('c', 'agent')], { more: true, before: 'm1' }), true)
  assert.equal(more.items[0], a.items[0])
  assert.notEqual(more.items[1], a.items[1])
  assert.equal(ids(more), 'a b c')
})

test('earlier ones stay above the newest look, with the mark of the oldest', () => {
  const a = withEarlier(chat([said('c', 'agent'), said('d', 'agent')], { more: true, before: 'm2' }), 'm2', chat([said('a', 'owner'), said('b', 'agent'), said('c', 'agent')], { more: true, before: 'm1' }))
  assert.equal(ids(a), 'a b c d')
  const next = joined(a, chat([said('d', 'agent'), said('e', 'agent')], { more: true, before: 'm3' }), true)
  assert.deepEqual([ids(next), next.before, next.more], ['a b c d e', 'm1', true])
  // The page came late: the chat has another beginning by now.
  assert.equal(withEarlier(a, 'm2', chat([said('x', 'owner')])), a)
  assert.deepEqual(withEarlier(a, 'm1', chat([])), { source: 'record', items: a.items })
})

test('another conversation replaces the one before, and a very long one is cut only at its end', () => {
  const a = chat([said('a', 'owner'), said('b', 'agent')])
  assert.equal(ids(joined(a, chat([said('x', 'owner')]), false)), 'x')
  const long = chat(Array.from({ length: 700 }, (_, i) => said(`${i}`, 'agent'))), next = chat([said('699', 'agent'), said('700', 'agent')], { more: true, before: 'm' })
  assert.equal(joined(long, next, false).items.length, 701)
  assert.equal(ids(joined(long, next, true)), '699 700')
})

test('a step keeps its words when the app leaves them out later, but not when it has changed', () => {
  const full = tool('Bash', 'ls', { id: 's', input: 'ls', output: 'a' }), bare = tool('Bash', 'ls', { id: 's' })
  assert.equal(joined(chat([full]), chat([bare]), true).items[0], full)
  const failed = tool('Bash', 'ls', { id: 's', state: 'failed' })
  assert.equal(joined(chat([full]), chat([failed]), true).items[0], failed)
})

test('tools in a row are one row, and those at work stand apart while the agent works', () => {
  const items = [said('o', 'owner'), tool('Read', 'a'), tool('Read', 'b'), said('a', 'agent'), said('p', 'owner'), tool('Bash', 'x'), tool('Bash', 'y', { state: 'working' })]
  const { rows, now } = rowsOf(items, true)
  assert.deepEqual(rows.map((r) => 'tools' in r ? r.tools.length : `${r.item.id}${r.last ? '!' : ''}`), ['o', 2, 'a!', 'p', 1])
  assert.deepEqual(now.map((t) => t.title), ['y'])
  assert.equal(rowsOf(items, false).now.length, 0)
  const end = (live: boolean): boolean => { const r = rowsOf([said('a', 'agent')], live).rows[0]!; return 'item' in r && r.last }
  assert.deepEqual([end(true), end(false)], [false, true])
})

test('days: only where another one begins, and none for a conversation of today', () => {
  const now = new Date(2026, 11, 28, 12), at = (d: number, h = 9): string => new Date(2026, 11, d, h).toISOString()
  const row = (id: string, d: number): BlueChatItem => said(id, 'agent', { at: at(d) })
  assert.deepEqual([...daysOf(rowsOf([row('a', 28), row('b', 28)], false).rows, now).keys()], [])
  assert.deepEqual([...daysOf(rowsOf([row('a', 26), row('b', 26), row('c', 27), said('x', 'agent'), row('d', 28)], false).rows, now).keys()], ['a', 'c', 'd'])
  assert.deepEqual([dayName(at(28), now), dayName(at(27), now)], ['Ma', 'Tegnap'])
  assert.match(dayName(at(20), now), /^december 20\., vasárnap$/)
})

test('a row of tools in a few words', () => {
  const run = (k: number): Tool[] => Array.from({ length: k }, () => tool('Bash', 'ls'))
  assert.equal(summaryOf([edit('a.ts', file), edit('b.ts', other), ...run(3)]), '2 fájl szerkesztve, 3 parancs')
  assert.equal(summaryOf([...run(12), edit('a.ts', file), edit('a.ts', file)]), '1 fájl szerkesztve, 12 parancs')
  // Of a name alone nobody knows whether it is one file.
  assert.equal(summaryOf([edit('a.ts', undefined), edit('a.ts', undefined), tool('Read', 'a.ts')]), '2 szerkesztés, 1 fájl elolvasva')
  assert.equal(summaryOf([...run(3), tool('Read', 'a.ts'), tool('Grep', 'x'), edit('a.ts', file)]), '1 fájl szerkesztve, még 5 lépés')
  assert.equal(summaryOf([tool('TodoWrite'), ...run(1)]), '1 parancs futtatva')
  assert.equal(summaryOf([tool('TodoWrite'), tool('TaskCreate', 'x')]), 'Teendők frissítve')
})

test('the names of tools as a person reads them', () => {
  assert.deepEqual(['mcp__haszno__list_orders', 'mcp__Haszno_MCP__haszno_list_orders', 'mcp__claude_ai_Google_Drive__search_files', 'mcp__0b3c1d2e-aaaa-4bbb-8ccc-0123456789ab__send', 'ReadNotifications', 'AskUserQuestion', 'constructor', 'exec_command'].map(nameOfTool),
    ['haszno · list orders', 'Haszno · list orders', 'Google Drive · search files', 'send', 'Read notifications', 'Kérdés neked', 'constructor', 'Parancs'])
})

test('what went wrong is told only while nothing has made up for it', () => {
  assert.equal(reasonOf('Exit code 2\nsrc/a.ts(12,4): error TS2322: rossz típus'), 'error TS2322: rossz típus')
  assert.equal(reasonOf('0 errors\nminden jó'), '')
  const bad = tool('Bash', 'x', { state: 'failed' })
  assert.deepEqual(stillWrong([bad, tool('Bash', 'x')]), [])
  assert.deepEqual(stillWrong([tool('Bash', 'x'), bad]), [bad])
})

test('the newest to-do list, while something is still to be done', () => {
  const list = (input: string): Tool => tool('TodoWrite', '', { input })
  assert.deepEqual(planOf(list('[x] egy\n[>] kettő\n[ ] három\n…')), { todos: [{ text: 'egy', state: 'done' }, { text: 'kettő', state: 'now' }, { text: 'három', state: 'todo' }], cut: true })
  assert.equal(planOf(tool('Bash', '', { input: '[x] nem lista' })), null)
  assert.equal(planNow([list('[ ] régi'), list('[x] kész')]), null)
  assert.equal(planNow([list('[ ] egy'), said('a', 'agent')])?.todos.length, 1)
})

test('a question that stands, with what can be chosen', () => {
  const ask = (title: string, input: string, state: Tool['state'] = 'working'): Tool => tool('AskUserQuestion', title, { input, state })
  assert.deepEqual(askedOf(ask('Merre?', '- Balra: rövidebb: 2 km\n- Jobbra\ntovább')), [{ text: 'Merre?', options: [{ label: 'Balra', note: 'rövidebb: 2 km' }, { label: 'Jobbra', note: 'tovább' }] }])
  assert.deepEqual(askedOf(ask('Merre? (+1)', 'Merre?\n- Balra\nMikor?\n- Ma')), [{ text: 'Merre?', options: [{ label: 'Balra', note: '' }] }, { text: 'Mikor?', options: [{ label: 'Ma', note: '' }] }])
  assert.deepEqual(askedOf(ask('Merre?', '')), [{ text: 'Merre?', options: [] }])
  assert.equal(askedOf(ask('Merre?', '- Balra', 'done')), null)
})

test('the edits of a turn stand under its last answer, once it is over', () => {
  const items = [said('o1', 'owner'), edit('a.ts', file), said('a1', 'agent'), edit('b.ts', other), said('a2', 'agent'), said('b1', 'blue'), edit('c.ts', other), said('a3', 'agent')]
  const turns = (all: BlueChatItem[], over: boolean): Record<string, string> => Object.fromEntries([...turnsOf(all, over, false)].map(([id, t]) => [id, t.tools.map((x) => x.title).join()]))
  assert.deepEqual(turns(items, true), { a2: 'a.ts,b.ts', a3: 'c.ts' })
  assert.deepEqual(turns(items, false), { a2: 'a.ts,b.ts' })
  assert.deepEqual(turns([said('o', 'owner'), edit('a.ts', file), said('s', 'owner', { text: '[Request interrupted by user]' })], true), { s: 'a.ts' })
  const early = turnsOf([said('o1', 'owner'), edit('a.ts', file), said('o2', 'owner'), said('a1', 'agent')], true, false).get('a1')!
  assert.deepEqual([early.tools.length, early.early], [0, true])
  assert.equal(turnsOf([edit('a.ts', file), said('a1', 'agent')], true, true).get('a1')!.cut, true)
  assert.equal(turnsOf([tool('Agent', 'x', { helpers: true }), said('a1', 'agent')], true, false).get('a1')!.helped, true)
})

test('each file once with the sum of its lines, and nothing claimed that is not known', () => {
  const rows = (...tools: Tool[]): string[] => filesOf({ tools, cut: false }).files.map(({ name, folder, others, edits, lines }) => [name, folder, others && `+${others}`, edits && `${edits}×`, lines && `+${lines.added} −${lines.removed}`].filter(Boolean).join(' '))
  assert.deepEqual(rows(edit('a.ts', file, 10, 2), edit('b.ts', other, 1, 0), edit('a.ts', file, 8, 2)), ['a.ts +18 −4', 'b.ts +1 −0'])
  assert.deepEqual(rows(edit('a.ts', file, 1, 1, { folder: 'src' }), edit('a.ts', other, 1, 1, { folder: 'lib' })), ['a.ts src +1 −1', 'a.ts lib +1 −1'])
  assert.deepEqual(rows(edit('a.ts', file), edit('a.ts', undefined)), ['a.ts 2×'])
  assert.deepEqual(rows(tool('apply_patch', 'a.ts (+1)', { added: 2, removed: 1, input: 'a.ts:\n-régi\n+új\nb.ts:\n+egy' })), ['a.ts +1 −1', 'b.ts +1 −0'])
  const cut = tool('apply_patch', 'a.ts (+2)', { added: 20, removed: 1, input: 'a.ts:\n+új…' })
  assert.deepEqual(rows(cut), ['a.ts +2 +20 −1'])
  assert.equal(filesOf({ tools: [cut], cut: false }).n, 3)
  assert.equal(filesOf({ tools: [edit('a.ts', file)], cut: true }).n, null)
  assert.deepEqual(filesOf({ tools: [tool('Write', 'a.ts', { added: 2, removed: 0, input: 'egy\nkettő' })], cut: false }).files[0], { key: 'a.ts', name: 'a.ts', lines: { added: 2, removed: 0 }, texts: ['+egy\n+kettő'], short: false })
  assert.equal(filesOf({ tools: [edit('a.ts', file, 12, 1)], cut: false }).files[0]!.short, true)
})

test('pages with nothing to show are not walked again after the next look', () => {
  const look = chat([said('a', 'owner'), said('b', 'agent')], { more: true, before: 'm2' })
  const back = withEarlier(look, 'm2', chat([], { more: true, before: 'm1' }))
  assert.equal(joined(back, structuredClone(look), true), back)
  const more = joined(back, chat([said('a', 'owner'), said('b', 'agent'), said('c', 'agent')], { more: true, before: 'm2' }), true)
  assert.deepEqual([more.before, ids(more)], ['m1', 'a b c'])
  const start = withEarlier(back, 'm1', chat([]))
  assert.equal(joined(start, structuredClone(look), true), start)
  // No way back is not kept: the next look may have found one.
  const lost = withEarlier(look, 'm2', chat([], { more: true }))
  assert.equal(joined(lost, structuredClone(look), true).before, 'm2')
})
