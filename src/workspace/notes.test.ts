import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueMemory, BlueRun, BlueState } from './types'
import { missing, outcome, undoWarning } from './renderer/blue/model'
import { allowDrafts, appendHeard, daysText, editSchedule, firstScreen, NEW_SCHEDULE, mayTakeFocus, otherHits, ruleText, scheduleShop, sortMemories, toggleDay } from './renderer/blue/notes'

const run = { id: 'r1', goal: 'Árak', createdAt: '2026-12-23T10:00:00Z', state: 'finished' as const, shop: null, summary: null, agents: [], messages: [], survey: false, shopOnly: false, sawMachine: false, draft: null }
const base: BlueState = {
  supported: true, tmux: true, claude: true, access: 'write', account: 'a', starting: false, run: null, past: [run], brain: { model: 'opus', effort: 'medium' }, looksOnly: false, machine: true, machineFree: false, machineAuto: false, machineAccounts: false, machinePhone: false, machinePhoneWords: false, machinePhonePicks: false, machineAnswers: false, machineTerminal: false, goals: '', goalsLoaded: '', answers: [], asks: [], starts: [], tidy: null,
  suggestions: [{ id: 's1', at: '2026-12-24T06:00:00Z', shop: null, page: null, title: 'Képek', why: 'Nagyok.', task: 'Kicsinyítsd.', sawMachine: false }],
  daily: false, phone: { on: false, link: 'off', note: null, address: '' }, attachCommand: '', memories: [], rules: [], offers: [], schedules: [], recipes: [], digest: null, limit: null, mini: false, awake: true
}
const agent = { id: 'w1', title: 'bolt', where: '~/bolt', kind: 'question' as const, text: 'Mehet?' }

test('without a summary "Ma" is whole', () => {
  const { parts, items } = firstScreen(base, [agent])
  assert.deepEqual(parts, [])
  assert.deepEqual(items.map((i) => i.kind), ['waiting', 'suggestion', 'last'])
})
test('nothing is said twice', () => {
  const digest = {
    done: [{ id: 'r1', kind: 'run' as const, text: 'Elkészült' }],
    waiting: [{ id: 'w1', kind: 'agent' as const, text: 'Kérdez' }],
    next: [{ id: 's1', kind: 'suggestion' as const, text: 'Javaslat' }]
  }
  const { parts, items } = firstScreen({ ...base, digest }, [agent])
  assert.deepEqual(parts.map((p) => p.key), ['done', 'waiting'])
  assert.deepEqual(items.map((i) => i.kind), ['suggestion'])
  // An agent the summary does not know of is still announced.
  assert.equal(firstScreen({ ...base, digest }, [agent, { ...agent, id: 'w2' }]).items[0]?.kind, 'waiting')
})
test('rules, days, notes, dictation and history', () => {
  assert.equal(ruleText({ action: 'start', program: 'claude', ownTree: true }), 'Új Claude Code ügynök indítása saját munkafában')
  assert.equal(ruleText({ action: 'start', program: 'claude' }), 'Új Claude Code ügynök indítása közvetlenül a mappában')
  assert.equal(ruleText({ action: 'message', program: 'codex' }), 'Üzenet egy BLUE által indított Codex ügynöknek')
  assert.equal(daysText([1, 2, 3, 4, 5]), 'hétköznap')
  assert.equal(daysText([0, 1]), 'hétfő, vasárnap')
  assert.equal(daysText([0, 1, 2, 3, 4, 5, 6]), 'minden nap')
  assert.deepEqual(toggleDay(toggleDay([1], 0), 1), [0])
  const note = (id: string, day: number, state: BlueMemory['state']): BlueMemory => ({ id, at: `2026-12-${day}T00:00:00Z`, kind: 'project', text: id, project: null, state })
  assert.deepEqual(sortMemories([note('old', 10, 'kept'), note('new', 20, 'kept'), note('ask', 11, 'proposed')]).map((m) => m.id), ['ask', 'new', 'old'])
  assert.equal(appendHeard('Nézd meg ', ' a kosarat. '), 'Nézd meg a kosarat.')
  assert.equal(appendHeard('', 'kosár'), 'kosár')
  assert.equal(appendHeard('abc', '  '), 'abc')
  assert.equal(appendHeard('abcd', 'ef', 5), 'abcd ')
  assert.deepEqual(otherHits([{ id: 'r1', at: '', goal: '', extracts: [] }, { id: 'x', at: '', goal: '', extracts: [] }], new Set(['r1'])).map((h) => h.id), ['x'])
})

test('a new proposal goes under the ones already waiting, not under the pointer', () => {
  const note = (id: string, day: number, state: BlueMemory['state']): BlueMemory => ({ id, at: `2026-12-${day}T00:00:00Z`, kind: 'project', text: id, project: null, state })
  assert.deepEqual(sortMemories([note('later', 22, 'proposed'), note('old', 10, 'kept'), note('first', 11, 'proposed'), note('new', 20, 'kept')]).map((m) => m.id), ['first', 'later', 'new', 'old'])
})
test('a timed task says its shop unless it is the only listed one', () => {
  const a = { slug: 'a', name: 'A bolt' }, b = { slug: 'b', name: 'B bolt' }
  assert.equal(scheduleShop(null, [a, b]), null)
  assert.equal(scheduleShop('a', [a]), null)
  assert.equal(scheduleShop('b', [a]), 'b')
  assert.equal(scheduleShop('b', []), 'b')
  assert.equal(scheduleShop('b', [a, b]), 'B bolt')
})
test('dictated text takes the focus only from nowhere or from its own form', () => {
  const form = { contains: (n: string) => n === 'mic' }
  assert.equal(mayTakeFocus('body', 'body', form), true)
  assert.equal(mayTakeFocus(null, 'body', form), true)
  assert.equal(mayTakeFocus('mic', 'body', form), true)
  assert.equal(mayTakeFocus('other field', 'body', form), false)
  assert.equal(mayTakeFocus('other field', 'body', null), false)
})

test('a refused key is told as such, and connecting again is offered', () => {
  const none: BlueState = { ...base, supported: true, tmux: true, claude: true, access: 'none' }
  assert.equal(missing(none)?.connect, 'Összekötés')
  assert.deepEqual([missing({ ...none, keyTrouble: 'revoked' })?.connect, missing({ ...none, access: 'write', keyTrouble: 'again' })], ['Összekötés újra', null])
  assert.match(missing({ ...none, keyTrouble: 'unreadable' })!.title, /nem olvasható/)
  assert.match(missing({ ...none, keyTrouble: 'revoked' })!.text, /megmaradnak/)
  assert.match(missing({ ...none, keyTrouble: 'revoked', keyForgets: true })!.text, /nem jelennek meg/)
})

test('the yes to drafts goes with the text and the webshop it was given for', () => {
  const allowed = editSchedule({ ...NEW_SCHEDULE, title: 'Reggel', task: 'Nézd át', shop: 'bolt' }, { drafts: true })
  assert.equal(NEW_SCHEDULE.drafts, false)
  assert.equal(allowed.drafts, true)
  assert.equal(editSchedule(allowed, { title: 'Este', time: '20:00', days: [1] }).drafts, true)
  assert.equal(editSchedule(allowed, { task: 'Nézd át!' }).drafts, false)
  assert.equal(editSchedule(allowed, { shop: 'masik' }).drafts, false)
  assert.equal(editSchedule(editSchedule(allowed, { task: 'Nézd át!' }), { drafts: true }).drafts, true)
})
test('the yes to drafts always names its webshop: the only one by itself, of more the owner picks', () => {
  const bolt = { slug: 'bolt', name: 'Bolt' }, masik = { slug: 'masik', name: 'Másik' }, none = { ...NEW_SCHEDULE, title: 'Reggel', task: 'Nézd át' }
  assert.deepEqual([allowDrafts(none, [bolt]), allowDrafts(none, [bolt, masik]), allowDrafts({ ...none, shop: 'masik' }, [bolt, masik]), allowDrafts(none, [])].map((x) => [x.drafts, x.shop]), [[true, 'bolt'], [true, null], [true, 'masik'], [true, null]])
  // Picking it completes the yes; picking another one afterwards takes it back.
  const picked = editSchedule(allowDrafts(none, [bolt, masik]), { shop: 'bolt' })
  assert.deepEqual([picked.drafts, editSchedule(picked, { shop: 'masik' }).drafts, editSchedule(picked, { shop: null }).drafts], [true, false, false])
})
test('a draft of the night asks for a look until it was looked at or taken back, a day at most', () => {
  const at = '2026-12-24T08:00:00.000Z', soon = Date.parse(at) + 3_600_000, later = Date.parse(at) + 25 * 3_600_000
  const night: BlueRun = { id: 'a1', goal: 'g', createdAt: at, state: 'finished', shop: 'bolt', summary: null, agents: [], messages: [{ at, from: 'blue', to: 'owner', kind: 'save', text: 'home' }], survey: true, scheduled: true, drafts: true, shopOnly: true, sawMachine: false,
    draft: { slug: 'bolt', webshopId: 3, before: 7, after: 8, undone: false } }
  assert.deepEqual([outcome(night, soon), outcome({ ...night, state: 'stopped' }, soon), outcome(night, later), outcome({ ...night, state: 'stopped' }, later)], ['Vázlat kész, nézd át', 'Félbemaradt vázlat, nézd át', 'Kész', 'Leállítva'])
  assert.deepEqual([outcome({ ...night, seen: true }, soon), outcome({ ...night, draft: { ...night.draft!, undone: true } }, soon)], ['Kész', 'Kész'])
  // Going back says beforehand when it takes the owner's own save along.
  assert.match(undoWarning({ ...night, draft: { ...night.draft!, mixed: true } }), /te is mentettél a vázlatba: a visszavonás azt is elvinné/)
  assert.doesNotMatch(undoWarning(night), /te mentett/)
  assert.match(undoWarning({ draft: night.draft }), /az is, amit közben te mentettél/)
})
test('a drafted run in the summary is not told again as the last one', () => {
  const digest = { waiting: [{ id: 'r1', kind: 'draft' as const, text: 'Vázlat kész, nézd át' }] }
  assert.deepEqual(firstScreen({ ...base, digest }, []).items.map((i) => i.kind), ['suggestion'])
})
