import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueAgent, BlueMessage, BlueRun } from './types'
import { elapsed, languageName, nowOf, pageTitle, repeats, standing, turns } from './renderer/blue/talk'
import { groupRecipes, RECIPES } from './renderer/blue/ready-recipes'

const at = (minute: number): string => `2026-12-28T09:${String(minute).padStart(2, '0')}:00.000Z`
const said = (minute: number, from: string, to: string, text = 'szöveg'): BlueMessage => ({ at: at(minute), from, to, kind: 'message', text })
const save = (minute: number, from: string, text: string): BlueMessage => ({ at: at(minute), from, to: 'blue', kind: 'save', text })
const agent = (id: string, name: string, page: string | null, state: BlueAgent['state']): BlueAgent => ({ id, name, page, state, pane: null })
const run = (o: Partial<BlueRun> = {}): BlueRun => ({ id: 'r', goal: 'g', createdAt: at(0), state: 'running', shop: null, summary: null, agents: [agent('blue', 'BLUE', null, 'idle'), agent('w1', 'Tálak oldal', 'talak', 'done')], messages: [], survey: false, shopOnly: false, sawMachine: false, draft: null, ...o })

test('steps and answers stand in the order they happened', () => {
  const talk = turns([said(1, 'owner', 'blue'), said(2, 'blue', 'owner'), said(3, 'blue', 'w1'), save(4, 'w1', 'talak'), said(5, 'blue', 'owner'), said(6, 'machine', 'blue'), said(7, 'w1', 'blue')])
  assert.deepEqual(talk.map((t) => [t.ask?.at, t.parts.map((p) => 'steps' in p ? p.steps.map((m) => m.at) : p.answer.at)]), [[at(1), [at(2), [at(3), at(4)], at(5)]], [at(6), [[at(7)]]]])
  // What comes before the first request has a turn of its own.
  assert.deepEqual(turns([said(1, 'blue', 'owner')]).map((t) => [t.ask, t.parts.length]), [[null, 1]])
  assert.deepEqual(turns([]), [])
})

test('what goes on now is the newest step in plain words, or what began after it', () => {
  const r = run()
  assert.deepEqual(nowOf(r, []), { title: 'BLUE dolgozik', text: '' })
  assert.deepEqual(nowOf(r, [said(1, 'blue', 'w1', 'Kezdd el')]), { title: 'BLUE írt neki: Tálak oldal', text: 'Kezdd el' })
  assert.deepEqual(nowOf(r, [said(1, 'w1', 'blue', 'Kész')]), { title: 'Tálak oldal írt BLUE-nak', text: 'Kész' })
  assert.deepEqual(nowOf(r, [save(1, 'w1', 'talak')]), { title: 'Tálak oldal: vázlat mentve', text: '' })
  assert.deepEqual(nowOf(r, [save(1, 'blue', 'home')]), { title: 'BLUE: vázlat mentve', text: 'Főoldal' })
  const ideas = { topic: 'Tavasz', state: 'running' as const, startedAt: at(5), endedAt: null, thinkers: [], choosing: 'waiting' as const, list: [] }
  assert.equal(nowOf({ ...r, ideas }, [save(4, 'w1', 'talak')]).title, 'Ötleteket gyűjt')
  assert.equal(nowOf({ ...r, ideas }, [save(6, 'w1', 'talak')]).title, 'Tálak oldal: vázlat mentve')
  assert.equal(nowOf({ ...r, ideas: { ...ideas, state: 'done' } }, []).title, 'BLUE dolgozik')
})

test('where BLUE stands: what needs the owner first, a card only while somebody works', () => {
  const calm = { starts: [], asks: [] }
  const of = (r: BlueRun, s: Parameters<typeof standing>[0] = calm): unknown[] => { const x = standing(s, r); return [x.word, x.tone, x.busy] }
  const blue = (state: BlueAgent['state'], other: BlueAgent['state'] = 'done'): BlueAgent[] => [agent('blue', 'BLUE', null, state), agent('w1', 'Tálak oldal', 'talak', other)]
  const ask = { id: 'a', kind: 'message' as const, agent: 'x', to: 'X', text: 't' }
  const start = { id: 's', agent: 'blue', name: 'BLUE', text: '', folder: null, home: false }
  assert.deepEqual(of(run()), ['Várakozik', 'quiet', false])
  assert.deepEqual(of(run({ agents: blue('working') })), ['Dolgozik…', 'quiet', true])
  // BLUE rests while its team works.
  assert.deepEqual(of(run({ agents: blue('idle', 'working') })), ['Dolgozik…', 'quiet', true])
  assert.deepEqual(of(run({ agents: blue('waiting') })), ['Rád vár', 'wait', false])
  assert.deepEqual(of(run({ agents: blue('working') }), { starts: [], asks: [ask] }), ['A válaszodra vár', 'wait', false])
  assert.deepEqual(of(run({ agents: blue('stopped') }), { starts: [], asks: [ask] }), ['BLUE leállt', 'bad', false])
  assert.deepEqual(of(run(), { starts: [{ ...start, kind: 'trust' }], asks: [] }), ['Még nem indult el, rád vár', 'wait', false])
  assert.deepEqual(of(run(), { starts: [{ ...start, kind: 'none' }], asks: [] }), ['BLUE nem indult el', 'bad', false])
  assert.deepEqual(of(run({ state: 'finished' })), ['Kész', 'quiet', false])
  assert.deepEqual(of(run({ state: 'finished', survey: true })), ['Átnézte a webshopod', 'quiet', false])
  assert.deepEqual(of(run({ survey: true })), ['Átnézi a webshopod, semmin nem változtat', 'quiet', true])
  assert.deepEqual(of(run({ drafts: true })), ['Időzített feladaton dolgozik, csak vázlatot menthet', 'quiet', true])
})

test('names, times and languages are the owner’s words', () => {
  assert.deepEqual(['home', 'talak', 'ismeretlen'].map((p) => pageTitle(run(), p)), ['Főoldal', 'Tálak oldal', 'ismeretlen'])
  assert.deepEqual([-5, 42_900, 304_000, 4_320_000, NaN].map(elapsed), ['0 mp', '42 mp', '5 p 4 mp', '1 ó 12 p', '0 mp'])
  assert.deepEqual(['ts', 'TSX', 'sh', 'zig', '', 'constructor'].map(languageName), ['TypeScript', 'TypeScript', 'Bash', 'zig', 'Kód', 'constructor'])
})

test('the recipes stand in groups, the own ones first, and a short list keeps their order', () => {
  const own = [{ id: 'x', title: 'Saját', task: 't' }]
  assert.deepEqual(groupRecipes(own).flatMap((g) => g.rows.map((r) => r.id)), ['x', ...RECIPES.map((r) => r.id)])
  assert.deepEqual(groupRecipes([]).map((g) => g.rows.length), [3, 3, 3])
  assert.deepEqual(groupRecipes(own, 5).map((g) => [g.title, g.rows.length]), [['Saját receptek', 1], ['Rendelések és vevők', 3], ['Készlet, árak, forgalom', 1]])
})

test('the same words of the app several times in a row are drawn once, at the last time', () => {
  const fail = (minute: number): BlueMessage => said(minute, 'app', 'owner', 'BLUE megállt')
  const messages = [fail(1), said(2, 'owner', 'blue'), fail(3), fail(4), said(5, 'blue', 'owner'), fail(6)]
  const { hidden, times } = repeats(messages)
  assert.deepEqual(messages.filter((m) => !hidden.has(m)), [messages[1], messages[3], messages[4], messages[5]])
  assert.equal(times.get(messages[3]!), 3)
  assert.equal(times.size, 1)
  // BLUE may well say the same twice; that is its answer.
  assert.equal(repeats([said(1, 'blue', 'owner'), said(2, 'blue', 'owner')]).hidden.size, 0)
})
