// What the owner reads on the phone when something they allowed at another agent did not happen, and what may be tried again.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueAsk } from '../../types'
import { createMachine } from './machine'
import { agent, mockClock, rig, skip, tick, until, type Rig } from './rig.test'
import { because, reasonOf, staysOpen, whyOf, type Why } from './sent'

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ONE = 'tmux:default:%1', TOLD = 'Nézd át a kosarat'
let commands = 1
/** The yes on the phone, and what the phone hears. */
async function allow(t: TestContext, r: Rig, ask: string): Promise<{ ok: boolean; error?: string }> {
  const id = uuid(commands++)
  r.knobs.inbox.push({ id, kind: 'answer', text: 'yes', shop: null, ask })
  await until(t, () => r.phone.acks.some((a) => a.id === id))
  return r.phone.acks.find((a) => a.id === id)!
}
async function link(t: TestContext, r: Rig): Promise<void> {
  r.knobs.agents = [agent(1, { title: 'TITOK-cim', folder: '/home/x/TITOK-mappa' })]
  await r.call('blue.machinePhone', true)
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
}
const written = async (r: Rig): Promise<BlueAsk> => { await r.tool('message_machine', { id: ONE, text: TOLD }); return (await r.state()).asks[0]! }
const failed = (why: Why): Error => because(why, new Error('TITOK-cim: /home/x/TITOK-mappa'))

test('each known reason has its own words, for a message and for the rest', () => {
  assert.equal(whyOf(new Error('x')), null)
  assert.equal(reasonOf(Object.assign(new Error('x'), { why: 'toString' }), 'message'), null)
  // The first reason holds.
  assert.equal(whyOf(because('unseen', failed('gone'))), 'gone')
  assert.deepEqual((['gone', 'question', 'unseen', 'left', 'unsure', 'stopped', 'browser', 'scrolls', 'idle', 'changed', 'works'] as const).filter((w) => staysOpen(failed(w))), ['question', 'unseen', 'scrolls'])
})

for (const [why, words, open] of [
  ['gone', /már nem fut, így az üzenet nem ment el/, false],
  ['question', /épp kérdez valamit.*Előbb arra válaszolj, utána próbáld újra/, true],
  ['unseen', /nem éri el azt az ablakot.*egy perc múlva/, true],
  ['left', /elküldetlenül ott maradhatott.*nem küldi el újra/, false],
  ['unsure', /Nem biztos, hogy az üzenet odaért.*nem küldi el újra/, false],
  ['mailed', /következő lépésénél még megkaphatja, ne küldd újra/, false],
  [null, /^Nem sikerült: Üzenet egy másik ügynöknek\. Nézd meg a gépnél\.$/, false]
] as const) {
  test(`a message the owner allowed on the phone did not go (${why ?? 'not known'}): the reason, and ${open ? 'the ask stays' : 'it is not sent again'}`, { skip }, (t) => rig(t, false, async (r) => {
    await link(t, r)
    const { id } = await written(r)
    r.knobs.refusal = why ? failed(why) : new Error('TITOK-cim: /home/x/TITOK-mappa')
    const { ok, error } = await allow(t, r, id)
    assert.equal(ok, false)
    assert.match(error!, words)
    assert.doesNotMatch(error!, /TITOK/)
    assert.deepEqual([(await r.state()).asks.map((a) => a.id), r.did('send').length], [open ? [id] : [], 1])
    if (why === 'left') assert.match(r.told(), /ezért ne küldd újra/)
    if (why === 'unsure') assert.match(r.told(), /Nem biztos, hogy az üzenet megérkezett .*mielőtt újra küldöd/)
    if (why === 'mailed') assert.match(r.told(), /Nem biztos, hogy az üzenet megérkezett .*következő lépésénél még megkaphatja, ne küldd újra/)
    if (open) {
      assert.match(r.told(), /nyitva maradt a tulajdonosnál/)
      await until(t, () => r.phone.state?.asks.some((a) => a.id === id) === true)
      r.knobs.refusal = undefined
      assert.equal((await allow(t, r, id)).ok, true)
      assert.deepEqual([r.did('send').length, (await r.state()).asks], [2, []])
    }
    await r.call('blue.phone', false)
  }))
}

test('a message BLUE may send without asking did not go: it is told what may be there, and not to send it again', { skip }, (t) => rig(t, true, async (r) => {
  for (const [why, words, not] of [
    ['left', /^Az üzenet nem ment el .*Lehet, hogy mégis ott van, ezért ne küldd újra, hanem szólj a tulajdonosnak/, /Nem biztos/],
    ['mailed', /^Nem biztos, hogy az üzenet megérkezett .*következő lépésénél még megkaphatja, ne küldd újra/, /paneljét/],
    ['unsure', /^Nem biztos, hogy az üzenet megérkezett .*Nézd meg a paneljét, mielőtt újra küldöd/, /következő lépésénél/]
  ] as const) {
    r.knobs.refusal = because(why, new Error('paste-buffer failed'))
    const said = await r.tool('message_machine', { id: ONE, text: TOLD })
    assert.equal(said.isError, true)
    assert.match(said.content[0]!.text!, words)
    assert.doesNotMatch(said.content[0]!.text!, not)
  }
  assert.deepEqual([r.did('send').length, (await r.state()).asks], [3, []])
}))

test('the agent that ended, or gave its panel to another one, before the yes', { skip }, (t) => rig(t, false, async (r) => {
  await link(t, r)
  for (const there of [[], [agent(1, { pid: 77 })]]) {
    r.knobs.agents = [agent(1)]
    const { id } = await written(r)
    r.knobs.agents = there
    assert.match((await allow(t, r, id)).error!, /már nem fut/)
  }
  assert.equal(r.did('send').length, 0)
  await r.call('blue.phone', false)
}))

test('a stop, an answer or closing that did not happen says why too, and one that somebody scrolls away can be allowed again', { skip }, (t) => rig(t, false, async (r) => {
  await link(t, r)
  for (const [why, words, open] of [['idle', /nem dolgozik/, false], ['scrolls', /épp görget/, true]] as const) {
    await r.tool('interrupt_machine', { id: ONE })
    const { id } = (await r.state()).asks[0]!
    r.knobs.refusal = failed(why)
    const { error } = await allow(t, r, id)
    assert.match(error!, words)
    assert.doesNotMatch(error!, /TITOK/)
    assert.equal((await r.state()).asks.length, open ? 1 : 0)
    r.knobs.refusal = undefined
    if (open) assert.equal((await allow(t, r, id)).ok, true)
  }
  assert.equal(r.did('interrupt').length, 1)
  await r.call('blue.phone', false)
}))

test('a message to the agent browser: its window is gone, or nobody knows whether it arrived', { skip }, (t) => rig(t, false, async (r) => {
  await link(t, r)
  const spaces = (...ids: number[]): void => writeFileSync(path.join(r.box, 'spaces.json'), JSON.stringify({ spaces: ids.map((id) => ({ id, name: 'TITOK-ablak' })) }))
  r.knobs.ego = true
  for (const [there, words] of [[[], /már nem fut/], [[7], /Nem biztos, hogy az üzenet odaért/]] as const) {
    spaces(7)
    await r.tool('message_browser', { id: 7, text: TOLD })
    const { id } = (await r.state()).asks[0]!
    spaces(...there)
    writeFileSync(path.join(r.box, 'deaf'), '')
    const { error } = await allow(t, r, id)
    assert.match(error!, words)
    assert.doesNotMatch(error!, /TITOK/)
    assert.deepEqual((await r.state()).asks, [])
  }
  await r.call('blue.phone', false)
}))

test('a message that waits for a busy panel goes on waiting while the agent asks something, and goes once', { skip }, (t) => rig(t, true, async (r) => {
  mockClock(t)
  r.knobs.busy = 1
  assert.match((await r.tool('message_machine', { id: ONE, text: TOLD })).content[0]!.text!, /^Queued/)
  r.knobs.refusal = failed('question')
  await tick(t, 15_000)
  await tick(t, 15_000)
  assert.equal(r.did('send').length, 3)
  r.knobs.refusal = undefined
  await tick(t, 15_000)
  await tick(t, 60_000)
  assert.equal(r.did('send').length, 4)
  assert.doesNotMatch(r.told(), /nem ment el/)
}))

const tmux = ((): string | null => { try { return execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim() } catch { return null } })()
test('the reasons as real panels and fcc-worker give them', { skip: tmux ? false : 'no tmux here' }, async () => {
  const box = mkdtempSync(path.join(tmpdir(), 'hs-')), sockets = path.join(box, 's')
  mkdirSync(sockets, { mode: 0o700 })
  const program = (dir: string, name: string, body: string): string => { mkdirSync(path.join(box, dir), { recursive: true }); const f = path.join(box, dir, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f }
  const rule = '─'.repeat(20), input = `printf '${rule}\\n❯ \\n${rule}\\n\\033[2A\\033[2C'`
  const asks = program('a', 'claude', `printf 'Do you want to proceed?\\n❯ 1. Yes\\n  2. No\\n'; read -r l`)
  // Its input line never shows what is typed.
  const deaf = program('b', 'claude', `stty -echo; ${input}; read -r l; echo KAPTAM; read -r l`)
  const fcc = program('c', 'fcc-worker', `[ "$1" = status ] || exit 1; echo "w-1  running  [kimi] Feladat"; echo "w-2  done  [kimi] Feladat"`)
  const on = (...args: string[]): string => execFileSync(tmux!, ['-u', '-S', path.join(sockets, 'default'), ...args], { encoding: 'utf8' })
  try {
    on('-f', '/dev/null', 'new-session', '-d', '-s', 'a', '-x', '120', '-y', '30', '-c', box, asks)
    on('new-window', '-d', '-t', 'a', deaf)
    const m = createMachine({ tmux, fcc, env: { PATH: process.env.PATH ?? '' }, ownSocket: 'haszno-blue', socketDir: sockets })
    for (let i = 0; i < 100 && !(on('capture-pane', '-p', '-t', '%0').includes('2. No') && on('capture-pane', '-p', '-t', '%1').includes('❯')); i++) await new Promise((done) => setTimeout(done, 100))
    const why = (id: string, alive?: () => boolean): Promise<Why | null> => m.send(id, TOLD, alive).then(() => null, whyOf)
    assert.deepEqual([await why('tmux:default:%0'), await why('tmux:default:%1'), await why('tmux:default:%9'), await why('fcc:w-1'), await why('fcc:w-2'), await why('tmux:default:%0', () => false)],
      ['question', 'left', 'gone', 'unsure', 'gone', 'stopped'])
    assert.doesNotMatch(on('capture-pane', '-p', '-t', '%1'), /KAPTAM/)
  } finally {
    try { on('kill-server') } catch { /* already gone */ }
    rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})
