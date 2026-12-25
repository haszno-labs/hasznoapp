import assert from 'node:assert/strict'
import { test } from 'node:test'
import { judge, judgeSpace, lookAtPane, parseProc, readProcs, type Opened, type Proc } from './space-owner'

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222'
const T = 1_800_000_000_000, MIN = 60_000
const pane = { id: '%7', socket: '/tmp/tmux-1000/default' }
const space: Opened = { session: A, pane, createdAt: T, reused: false }
const proc = (pid: number, more: Partial<Proc> = {}): Proc => ({ pid, parent: 1, startedAt: T - 60 * MIN, kind: 'other', sessions: [], pane: null, ...more })
/** An agent in a panel, and one of its helpers that names its session. */
const agent = (pid: number, session: string | null, more: Partial<Proc> = {}): Proc[] =>
  [proc(pid, { kind: 'claude', pane, ...more }), ...(session ? [proc(pid + 1, { ...more, kind: 'other', parent: pid, sessions: [session], pane: more.pane === undefined ? pane : more.pane })] : [])]
const shell = proc(5, { kind: 'shell', pane })
const there = { startedAt: T - 90 * MIN }
const state = (procs: Proc[] | null, look: Parameters<typeof judge>[2], s = space): string => judge(s, procs, look).state

test('its agent runs: alive, wherever the panel is', () => {
  assert.equal(state([shell, ...agent(10, A)], there), 'alive')
  assert.equal(state(agent(10, A, { pane: null }), 'gone'), 'alive')
  // Taken up again in another panel, later.
  assert.equal(state(agent(10, A, { pane: { ...pane, id: '%9' }, startedAt: T + MIN }), 'gone'), 'alive')
  // After /clear the same agent has another session.
  assert.equal(state([shell, ...agent(10, B)], there), 'alive')
  // A script of that session works in the browser right now.
  assert.equal(state([proc(10, { kind: 'ego', sessions: [A] })], 'gone'), 'alive')
})

test('the panel is closed and the session ended: left behind', () => {
  const v = judge(space, agent(10, B, { pane: { ...pane, id: '%8' } }), 'gone')
  assert.deepEqual(v, { state: 'orphan', why: 'Az ügynök panelje bezárult, és a munkamenete sem fut.' })
  assert.equal(state([], 'gone', { ...space, session: null }), 'orphan')
})

test('the agent has left its panel, the shell is still there: left behind', () => {
  assert.equal(state([shell], there), 'orphan')
  assert.equal(state([shell, ...agent(10, B, { startedAt: T + MIN })], there), 'orphan')
})

test('tmux gave the same number out again: the new agent there is not its owner', () => {
  const again = { startedAt: T + 10 * MIN }
  const newcomer = [proc(5, { kind: 'shell', pane, startedAt: T + 10 * MIN }), ...agent(10, B, { startedAt: T + 11 * MIN })]
  const v = judge(space, newcomer, again)
  assert.equal(v.state, 'orphan')
  assert.match(v.why, /másik panel kapta meg/)
  assert.equal(state(newcomer, again, { ...space, session: null }), 'unknown', 'nothing says it is not the same agent again')
  // …but when it has taken the old session up, it is.
  assert.equal(state(agent(10, A, { startedAt: T + 11 * MIN }), again), 'alive')
  // The same number on another tmux server says nothing of this one.
  assert.equal(state(agent(10, B, { pane: { ...pane, socket: '/tmp/tmux-1000/other' } }), 'gone'), 'orphan')
})

test('another agent may have worked in it since: unknown, whoever opened it', () => {
  const reused = { ...space, reused: true }
  assert.equal(state([], 'gone', reused), 'unknown')
  assert.equal(state([shell], there, reused), 'unknown')
  assert.equal(state(agent(10, A), 'gone', reused), 'alive')
})

test('with a list of its users a space is left behind only when all of them are gone', async () => {
  const one = (session: string | null, id: string | null, at = T) => ({ session, pane: id ? { ...pane, id } : null, at })
  const of = async (users: ReturnType<typeof one>[] | null, procs: Proc[], reused = true): Promise<string> => (await judgeSpace({ ...space, reused, users }, procs, async () => 'gone')).state
  assert.equal(await of([one(A, '%7'), one(A, '%8', T + MIN)], []), 'orphan', 'its own agent in two rounds')
  // The one who opened it is gone, the one who carried on is not.
  assert.equal(await of([one(A, '%7'), one(B, '%8', T + MIN)], agent(10, B, { pane: { ...pane, id: '%8' } })), 'alive')
  assert.equal(await of([one(B, '%8'), one(A, '%7', T + MIN)], agent(10, B, { pane: { ...pane, id: '%8' } })), 'alive')
  assert.equal(await of([one(A, '%7'), one(null, null)], []), 'unknown', 'somebody without a name')
  // An agent that began after the space was opened, but before its own last use.
  assert.equal(await of([one(A, '%7', T + 9 * MIN)], agent(10, B, { startedAt: T + 5 * MIN })), 'alive')
  assert.equal(await of(null, []), 'unknown')
  assert.equal(await of([], []), 'unknown')
})

test('whatever stays open is unknown, never left behind', () => {
  const none = { session: null, pane: null, createdAt: T, reused: false }
  assert.equal(state([], 'gone', none), 'unknown')
  assert.equal(state(null, 'gone'), 'unknown')
  assert.equal(state([], 'unknown'), 'unknown')
  assert.equal(state([shell], { startedAt: null }), 'unknown')
  assert.equal(state([], 'gone', { ...space, pane: null }), 'unknown')
  assert.equal(state(agent(10, null, { blind: true, pane: null }), 'gone'), 'unknown')
  // Its dev server still runs.
  assert.equal(state([proc(10, { sessions: [A] })], 'gone'), 'unknown')
  // A program nobody knows, from the same panel and older than the space.
  assert.equal(state([shell, proc(10, { pane })], there), 'unknown')
  // A newer Claude Code that does not say its session may be the same one again; a Codex cannot be.
  assert.equal(state([shell, ...agent(10, null, { startedAt: T + MIN })], there), 'unknown')
  assert.equal(state([shell, ...agent(10, null, { startedAt: T + MIN, kind: 'codex' })], there), 'orphan')
  // A Codex thread taken up again: what its environment names it may have inherited, and so may a Claude Code.
  const thread = { ...space, session: '33333333-3333-7333-8333-333333333333' }
  assert.equal(state(agent(10, B, { kind: 'codex', pane: null, sessions: [B], startedAt: T + MIN }), 'gone', thread), 'unknown')
  assert.equal(state([proc(10, { kind: 'claude', sessions: [B], startedAt: T + MIN })], 'gone'), 'unknown')
  assert.equal(state([proc(10, { kind: 'claude', sessions: [B], noted: true, startedAt: T + MIN })], 'gone'), 'orphan')
  // Near the line it counts as the older one.
  assert.equal(state([shell, ...agent(10, B, { startedAt: T + 2000 })], there), 'alive')
})

const stat = (name: string, parent: number, ticks: number, how = 'S'): string => `9 (${name}) ${how} ${parent} ${'0 '.repeat(17)}${ticks} 0 0`
test('a process is read from /proc, whatever its name holds', () => {
  const p = parseProc({ pid: 9, stat: stat('a) b (c', 3, 500), args: 'node\0/x/bin/claude\0', env: `CLAUDE_CODE_SESSION_ID=${A}\0TMUX=/tmp/tmux-1000/default,12,0\0TMUX_PANE=%7\0`, bootAt: 1000 })
  assert.deepEqual(p, { pid: 9, parent: 3, startedAt: 6000, kind: 'claude', sessions: [A], pane })
  const kind = (name: string, args: string, env = ''): string | undefined => parseProc({ pid: 9, stat: stat(name, 1, 1), args, env, bootAt: 0 })?.kind
  assert.equal(kind('zsh', '-zsh\0'), 'shell')
  assert.equal(kind('node', 'node\0/usr/bin/ego-browser\0nodejs\0'), 'ego')
  assert.equal(kind('vim', 'vim\0claude.txt\0'), 'other')
  // The browser and its overview keep the environment of whoever started them.
  assert.equal(kind('chrome', '/opt/chrome\0'), undefined)
  assert.equal(kind('node', 'node\0/x/ego-browser.mjs\0', 'EGO_LINUX_PANEL=1\0'), undefined)
  assert.equal(parseProc({ pid: 9, stat: stat('claude', 1, 1, 'Z'), args: '', env: '', bootAt: 0 }), null)
  assert.equal(parseProc({ pid: 9, stat: stat('claude', 1, 1), args: 'claude\0', env: null, bootAt: 0 })?.blind, true)
})

test('this very process is on the list, with the time it began', { skip: process.platform !== 'linux' }, async () => {
  const me = (await readProcs())!.find((p) => p.pid === process.pid)!
  assert.equal(me.parent, process.ppid)
  assert.ok(Math.abs(me.startedAt - (Date.now() - process.uptime() * 1000)) < 5000)
})

test('a tmux that cannot be asked is not a closed panel', async () => {
  assert.equal(await lookAtPane(null, pane, []), 'unknown')
  assert.equal(await lookAtPane('/nincs/ilyen/tmux', pane, []), 'unknown')
})
