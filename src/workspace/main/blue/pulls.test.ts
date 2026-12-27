import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import type { BluePull, BlueRun } from '../../types'
import { bluePrompt, parseSaved } from './logic'
import { createPhone, fitState, phoneView, type PhoneState } from './phone'
import { createPulls, namedPulls, parsePulls, type Counted, type Place, type PullSource } from './pulls'
import { createRepo } from './repo'
import { rig, skip, until } from './rig.test'

const at = '2026-12-25T10:00:00.000Z'
const link = (n: number, repo = 'pelda/bolt'): string => `https://github.com/${repo}/pull/${n}`
const pull = (number: number, over: Partial<BluePull> = {}): BluePull => ({ repo: 'pelda/bolt', number, title: `PR ${number}`, state: 'open', additions: number, deletions: 1, files: 2, ...over })
const counted = (p: BluePull, over: Partial<Counted> = {}): Counted => ({ pull: p, branch: 'kosar', created: Date.parse(at) + 1, ...over })
const said = (text: string, from = 'blue'): BlueRun['messages'][number] => ({ at, from, to: 'owner', kind: 'message', text })
const newRun = (id: string, messages: BlueRun['messages'] = []): BlueRun => ({ id, goal: 'cél', createdAt: at, state: 'running', shop: null, summary: null, messages, survey: false, shopOnly: false, sawMachine: true, draft: null,
  agents: [{ id: 'blue', name: 'BLUE', page: null, state: 'working', pane: null }, { id: 'w1', name: 'Panni', page: 'home', state: 'working', pane: null }] })
const settle = async (): Promise<void> => { for (let i = 0; i < 100; i++) await new Promise((done) => setImmediate(done)) }

/** The tracker with a GitHub that answers what the test says. */
function box(messages: BlueRun['messages'] = []) {
  const k = {
    run: newRun('1', messages) as BlueRun | null, on: true, linked: true, now: 1000, asked: [] as string[], saves: 0,
    places: { '/p/bolt': { repo: 'Pelda/Bolt', branch: 'main' } } as Record<string, Place>,
    counted: (async (repo, n) => counted(pull(n, { repo }))) as PullSource['counted'],
    onBranch: (async () => []) as PullSource['onBranch']
  }
  const pulls = createPulls({
    run: () => k.run, on: () => k.on, linked: () => k.linked, now: () => k.now, folders: async () => ['/p/gone', '/p/bolt'], log: () => undefined,
    save: (list) => { k.saves++; k.run = { ...k.run!, pulls: list } },
    source: async () => ({
      place: async (folder) => { const p = k.places[folder]; if (!p) throw new Error('gone'); return p },
      counted: (repo, n) => { k.asked.push(`${repo}#${n}`); return k.counted(repo, n) },
      onBranch: (repo, branch, since) => { k.asked.push(`${repo}@${branch}`); return k.onBranch(repo, branch, since) }
    })
  })
  const numbers = (): number[] | undefined => k.run?.pulls?.map((p) => p.number)
  return Object.assign(k, { pulls, numbers })
}

test('only full addresses written by BLUE or its workers name a pull request', () => {
  const named = (...m: BlueRun['messages']): number[] => namedPulls(newRun('1', m)).map((p) => p.number)
  assert.deepEqual(named(said(`Kész: **${link(3)}**, ${link(4)}/files.`), said(link(5), 'w1'), said(`újra ${link(3)}`)), [4, 5, 3])
  for (const from of ['owner', 'app', 'machine', 'other']) assert.deepEqual(named(said(link(3), from)), [], from)
  for (const text of ['#3', 'pelda/bolt#3', 'https://github.com/pelda/bolt/issues/3', 'https://github.com.evil.example/pelda/bolt/pull/3', 'http://github.com/pelda/bolt/pull/3', `${link(3)}abc`, link(0), link(123456789), 'https://github.com/a/../pull/3x']) assert.deepEqual(named(said(text)), [], text)
  // A text that was cut may hold half a number.
  assert.deepEqual(named(said(link(1234).padStart(4001).slice(0, 4000))), [])
  assert.equal(named(...Array.from({ length: 30 }, (_, i) => said(link(i + 1)))).length, 30)
})

test('a named one is asked about only when a folder of this computer has that repository as its origin', async () => {
  const k = box([said(`${link(3)} ${link(4, 'idegen/tarolo')}`)])
  k.pulls.look()
  await settle()
  // The name is the origin's, not the message's.
  assert.deepEqual([k.asked, k.run!.pulls], [['Pelda/Bolt#3'], [pull(3, { repo: 'Pelda/Bolt' })]])
})

test('the branch of a folder BLUE gave work in counts, also when the folder is gone by then; the main branch does not', async () => {
  const k = box()
  k.places['/p/fa'] = { repo: 'pelda/bolt', branch: 'blue/gomb' }
  const since: number[] = []
  k.onBranch = async (_repo, _branch, from) => { since.push(from); return [pull(7)] }
  k.pulls.works('/p/fa')
  k.pulls.works('/p/bolt')
  k.now = 9000
  k.pulls.look(true)
  await settle()
  assert.deepEqual([k.asked, since, k.numbers()], [['pelda/bolt@blue/gomb'], [1000], [7]])
  delete k.places['/p/fa']
  k.onBranch = async () => [pull(7, { state: 'merged', additions: 70 })]
  k.pulls.look(true)
  await settle()
  assert.deepEqual(k.run!.pulls, [pull(7, { state: 'merged', additions: 70 })])
})

test('one the owner let BLUE merge counts', async () => {
  const k = box()
  k.counted = async (_repo, n) => counted(pull(n, { state: 'merged' }), { created: 0 })
  k.pulls.merged('pelda/bolt', 12)
  await settle()
  assert.deepEqual([k.numbers(), k.run!.pulls![0]!.state], [[12], 'merged'])
})

test('the regular look asks about open ones only, while the run goes on and the phone may see them', async () => {
  const k = box()
  k.pulls.tick()
  await settle()
  assert.deepEqual(k.asked, [])
  k.run = { ...k.run!, pulls: [pull(1, { state: 'merged' }), pull(2), pull(3, { state: 'draft' }), pull(4, { state: 'closed' })] }
  k.counted = async (_repo, n) => counted(pull(n, { additions: 99 }))
  k.on = false
  k.pulls.tick()
  k.pulls.look(true)
  await settle()
  assert.deepEqual(k.asked, [])
  k.on = true
  k.pulls.tick()
  await settle()
  assert.deepEqual([k.asked, k.run!.pulls!.map((p) => p.additions)], [['pelda/bolt#2', 'pelda/bolt#3'], [1, 99, 99, 4]])
  k.run = { ...k.run!, state: 'finished' }
  k.pulls.tick()
  await settle()
  assert.equal(k.asked.length, 2)
  // The end of the run looks once more.
  k.pulls.look(true)
  await settle()
  assert.equal(k.asked.length, 4)
})

test('a GitHub that fails leaves the last known values, and one failure ends the round', async () => {
  const k = box([said(link(5))])
  k.run = { ...k.run!, pulls: [pull(1), pull(2)] }
  k.counted = async () => { throw new Error('offline') }
  k.pulls.look(true)
  await settle()
  assert.deepEqual([k.asked.length, k.numbers(), k.saves], [1, [1, 2], 0])
  k.counted = async (_repo, n) => counted(pull(n))
  k.pulls.look(true)
  await settle()
  assert.deepEqual(k.numbers(), [1, 2, 5])
})

test('a list of pull requests BLUE wrote down does not make them the run\'s own', async () => {
  const old = { branch: 'mas-munka', created: Date.parse(at) - 1 }
  const k = box([said(`Nyitva: ${[1, 2, 3, 4].map((n) => link(n)).join(' ')}`)])
  k.places['/p/fa'] = { repo: 'pelda/bolt', branch: 'gomb' }
  k.pulls.works('/p/fa')
  // 2: from the branch worked on. 3: opened since the run began. 4: a fork with a branch of the same name.
  k.counted = async (_repo, n) => counted(pull(n), n === 2 ? { ...old, branch: 'gomb' } : n === 3 ? { branch: 'uj' } : n === 4 ? { ...old, branch: null } : old)
  k.pulls.look()
  await settle()
  assert.deepEqual(k.numbers(), [2, 3])
  // Not asked about again, until an agent goes on with its branch.
  k.asked.length = 0
  k.pulls.look(true)
  await settle()
  assert.ok(!k.asked.includes('Pelda/Bolt#1'))
  k.places['/p/fa2'] = { repo: 'pelda/bolt', branch: 'mas-munka' }
  k.pulls.works('/p/fa2')
  k.pulls.look()
  await settle()
  k.pulls.look()
  await settle()
  assert.deepEqual(k.numbers(), [2, 3, 1])
})

test('a first look that failed is tried again, ever less often, and after the end only so many times', async () => {
  const k = box([said(link(5))])
  k.counted = async () => { throw new Error('offline') }
  k.pulls.look()
  await settle()
  const minutes = async (n: number): Promise<number> => { const before = k.asked.length; for (let i = 0; i < n; i++) { k.now += 60_000; k.pulls.tick(); await settle() }; return k.asked.length - before }
  assert.equal(await minutes(4), 3)
  k.run = { ...k.run!, state: 'finished' }
  k.now = Date.parse(at)
  assert.equal(await minutes(300), 7)
  assert.equal(await minutes(60), 0)
  k.run = { ...k.run!, state: 'running' }
  k.counted = async (_repo, n) => counted(pull(n))
  await minutes(11)
  assert.deepEqual(k.numbers(), [5])
})

test('after the end the open ones are asked about every ten minutes for a day, while the phone is linked', async () => {
  const k = box()
  k.run = { ...k.run!, state: 'finished', messages: [said('Kész')], pulls: [pull(1)] }
  k.now = Date.parse(at)
  const minutes = async (n: number): Promise<number> => { const before = k.asked.length; for (let i = 0; i < n; i++) { k.now += 60_000; k.pulls.tick(); await settle() }; return k.asked.length - before }
  assert.equal(await minutes(30), 3)
  k.linked = false
  assert.equal(await minutes(30), 0)
  k.linked = true
  k.counted = async (_repo, n) => counted(pull(n, { state: 'merged' }))
  await minutes(1)
  assert.equal(k.run!.pulls![0]!.state, 'merged')
  k.run = { ...k.run!, pulls: [pull(1)] }
  k.now += 24 * 3_600_000
  assert.equal(await minutes(30), 0)
})

test('forty folders: the newest twelve are asked about, one branch once, and a stop asks about its own only', async () => {
  const k = box()
  for (let i = 0; i < 40; i++) { k.places[`/p/${i}`] = { repo: 'pelda/bolt', branch: `ag-${i}` }; k.pulls.works(`/p/${i}`, `a${i}`) }
  k.places['/p/39b'] = { repo: 'Pelda/bolt', branch: 'ag-39' }
  k.pulls.works('/p/39b', 'a39b')
  k.pulls.look(true)
  await settle()
  assert.deepEqual([k.asked.length, k.asked[0], new Set(k.asked).size], [11, 'pelda/bolt@ag-29', 11])
  k.asked.length = 0
  k.pulls.stopped('a35')
  await settle()
  assert.deepEqual(k.asked, ['pelda/bolt@ag-35'])
})

test('branches everybody\'s work goes into are skipped, whatever the default one is called', async () => {
  const k = box()
  for (const [i, p] of [{ branch: 'develop' }, { branch: 'staging' }, { branch: 'kiadas', main: 'kiadas' }, { branch: 'gomb', main: 'kiadas' }].entries()) { k.places[`/p/${i}`] = { repo: 'pelda/bolt', ...p }; k.pulls.works(`/p/${i}`) }
  k.pulls.look(true)
  await settle()
  assert.deepEqual(k.asked, ['pelda/bolt@gomb'])
})

test('a repository that gives no answer holds up only itself', async () => {
  const k = box()
  for (const [f, repo] of [['a', 'pelda/zart'], ['b', 'pelda/zart'], ['c', 'pelda/bolt']] as const) { k.places[`/p/${f}`] = { repo, branch: `ag-${f}` }; k.pulls.works(`/p/${f}`) }
  k.run = { ...k.run!, pulls: [pull(1, { repo: 'pelda/zart' }), pull(2)] }
  k.onBranch = async (repo) => { if (repo === 'pelda/zart') throw new Error('no answer'); return [pull(7)] }
  k.pulls.look()
  await settle()
  assert.deepEqual([k.asked, k.numbers()], [['pelda/zart@ag-a', 'pelda/bolt@ag-c', 'pelda/bolt#2'], [1, 2, 7]])
})

test('one that does not exist is not asked about again, and numbers outside the contract are not taken', async () => {
  const k = box([said(link(5))])
  k.counted = async () => null
  k.pulls.look(true)
  await settle()
  k.pulls.look(true)
  await settle()
  assert.deepEqual([k.asked.length, k.run!.pulls], [1, undefined])
  for (const over of [{ additions: NaN }, { deletions: -1 }, { files: 100_001 }, { additions: 10_000_001 }, { repo: 'a_b/c' }]) assert.deepEqual(parsePulls([pull(1, over)]), [], JSON.stringify(over))
  assert.deepEqual(parsePulls([{ ...pull(1), more: 'x' }]), [pull(1)])
})

test('an answer that comes after the run is over goes nowhere, and a new run begins with none', async () => {
  const k = box([said(link(5))])
  k.pulls.works('/p/fa')
  let release!: (c: Counted) => void
  k.counted = () => new Promise((done) => { release = done })
  k.pulls.look()
  await settle()
  k.run = newRun('2')
  release(counted(pull(5)))
  await settle()
  k.places['/p/fa'] = { repo: 'pelda/bolt', branch: 'blue/gomb' }
  k.pulls.look(true)
  await settle()
  assert.deepEqual([k.asked.length, k.saves, k.run.pulls], [1, 0, undefined])
})

test('gh is asked for sizes with everything in its arguments; forks and older ones of the branch are left out', async () => {
  const asked: string[][] = []
  const raw = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ number: 7, title: 'Kosár\u202e\ngomb', state: 'OPEN', isDraft: false, additions: 120, deletions: 30, changedFiles: 5, headRefName: 'kosar', isCrossRepository: false, createdAt: at, updatedAt: at, ...over })
  let fail: { stderr: string } | null = null
  const r = createRepo({ git: 'git', env: process.env, gh: null, runGh: async (args) => {
    asked.push(args)
    if (fail) throw Object.assign(new Error('gh'), fail)
    return JSON.stringify(args[1] === 'list' ? [raw(), raw({ number: 8, isCrossRepository: true }), raw({ number: 9, updatedAt: '2026-12-24T10:00:00Z' }), raw({ number: 6, state: 'MERGED' })] : raw({ isDraft: true }))
  } })
  assert.deepEqual(await r.counted('pelda/bolt', 7), { pull: { repo: 'pelda/bolt', number: 7, title: 'Kosár gomb', state: 'draft', additions: 120, deletions: 30, files: 5 }, branch: 'kosar', created: Date.parse(at) })
  assert.deepEqual([asked[0]!.slice(0, 3), asked[0]!.slice(-2)], [['pr', 'view', '--repo=pelda/bolt'], ['--', '7']])
  assert.equal(await r.counted('pelda/bolt', 8), null)
  assert.deepEqual((await r.onBranch('pelda/bolt', 'kosar', Date.parse(at))).map((p) => [p.number, p.state]), [[6, 'merged'], [7, 'open']])
  assert.ok(asked.at(-1)!.includes('--head=kosar'))
  fail = { stderr: 'GraphQL: Could not resolve to a PullRequest with the number of 7. (repository.pullRequest)' }
  assert.equal(await r.counted('pelda/bolt', 7), null)
  fail = { stderr: 'GraphQL: Could not resolve to a Repository with the name \'pelda/bolt\'. (repository)' }
  assert.deepEqual(await r.onBranch('pelda/bolt', 'kosar', 0), [])
  fail = { stderr: 'error connecting to api.github.com' }
  await assert.rejects(r.onBranch('pelda/bolt', 'kosar', 0))
  await assert.rejects(r.counted('pelda/bolt', 7))
  await assert.rejects(createRepo({ git: 'git', env: process.env, gh: null }).counted('pelda/bolt', 7))
})

test('the phone gets the newest ten, without a title when words stay here, and nothing when names may not go', () => {
  const run = { ...newRun('1'), pulls: Array.from({ length: 12 }, (_, i) => pull(i + 1, { title: i === 11 ? 'token: abcdef' : `PR ${i + 1}` })) }
  const view = (o: { words?: boolean; pulls?: boolean }): PhoneState['runPulls'] => phoneView({ run, status: 'finished', approvals: 0, ...o }).runPulls
  assert.deepEqual(view({ words: true, pulls: true })!.map((p) => p.number), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  assert.deepEqual([view({ words: true, pulls: true })![0], view({ words: true, pulls: true })![9]!.title], [pull(3), 'token: [elrejtve]'])
  assert.deepEqual(view({ pulls: true })!.map((p) => p.title), Array(10).fill(null))
  assert.equal(view({ words: true }), undefined)
  assert.equal(phoneView({ run: newRun('1'), status: 'running', approvals: 0, pulls: true, words: true }).runPulls, undefined)
  // They give way before the messages do.
  const messages = Array.from({ length: 40 }, () => ({ at, from: 'BLUE', kind: 'message' as const, text: 'á'.repeat(800) }))
  const small = { ...phoneView({ run, status: 'finished', approvals: 0, words: true, pulls: true }), messages }
  const fitted = fitState(small, [])
  assert.deepEqual([fitted.runPulls, fitted.messages.length < 40], [undefined, true])
  assert.equal(fitState({ ...small, messages: messages.slice(0, 5) }, []).runPulls!.length, 10)
})

test('an older server that refuses them still gets the rest', async () => {
  const states: PhoneState[] = []
  const waits: (() => void)[] = []
  const phone = createPhone({
    origin: 'https://haszno.test', name: 'gép', key: () => 'k', now: () => 0, later: (fn) => { waits.push(fn); return () => { waits.splice(waits.indexOf(fn), 1) } },
    fetch: (async (_url: string, init: RequestInit) => {
      const { state } = JSON.parse(init.body as string) as { state: PhoneState }
      states.push(state)
      return state.runPulls ? new Response('{}', { status: 400 }) : new Response(JSON.stringify({ commands: [], pollSeconds: 3 }))
    }) as typeof fetch,
    view: async () => phoneView({ run: { ...newRun('1'), pulls: [pull(1)] }, status: 'running', approvals: 0, pulls: true }),
    shops: async () => [], picture: () => null, command: async () => undefined, explain: String,
    memory: { device: () => 'd', find: () => undefined, answered: () => [], remember: () => true }, changed: () => undefined, log: () => undefined
  })
  await phone.set(true)
  for (let i = 0; i < 3; i++) { waits.shift()?.(); await settle() }
  assert.deepEqual([states.length, states[0]!.runPulls?.length, states[2]!.runPulls, phone.status().link], [3, 1, undefined, 'connected'])
  phone.dispose()
})

test('they are kept with the run over a restart, and BLUE writes full addresses', () => {
  const saved = (pulls: unknown): BluePull[] | undefined => parseSaved(JSON.stringify({ version: 1, run: { ...newRun('1'), state: 'finished', pulls } })).run?.pulls
  assert.deepEqual(saved([pull(1), { repo: '../x', number: 1 }, 'x']), [pull(1)])
  assert.equal(saved('x'), undefined)
  assert.match(bluePrompt(null), /pull request, write its full GitHub address/)
})

test('from an agent\'s branch to the phone, still there after the end, and gone with a new run', { skip }, async (t) => {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'hpr-')))
  try {
    const repo = path.join(dir, 'bolt'), log = path.join(dir, 'asked'), gh = path.join(dir, 'gh')
    mkdirSync(repo)
    execFileSync('git', ['init', '-q', '-b', 'kosar', repo])
    execFileSync('git', ['-C', repo, 'remote', 'add', 'origin', 'git@github.com:pelda/bolt.git'])
    const one = (n: number): string => `{"number":${n},"title":"Gomb","state":"OPEN","isDraft":false,"additions":120,"deletions":30,"changedFiles":5,"headRefName":"kosar","isCrossRepository":false,"createdAt":"2099-01-01T00:00:00Z","updatedAt":"2099-01-01T00:00:00Z"}`
    writeFileSync(gh, `#!/bin/sh\necho "$*" >> '${log}'\ncase "$*" in 'pr list'*) echo '[${one(1234)}]' ;; *'-- 1234') echo '${one(1234)}' ;; *) echo '${one(4)}' ;; esac\n`)
    chmodSync(gh, 0o755)
    const asked = (): string => { try { return readFileSync(log, 'utf8') } catch { return '' } }
    await rig(t, true, async (r) => {
      assert.equal((await r.tool('start_machine', { kind: 'claude', folder: repo, name: 'Javító', task: 'Javítsd' })).isError, undefined)
      // Without a commit there is no work tree of its own: that takes the owner's yes.
      await r.call('blue.answer', (await r.asks())[0]!.id, true)
      await until(t, () => r.did('open').length === 1)
      await r.tool('tell_owner', { text: `Kész: ${link(4)}, és nem a miénk: ${link(5, 'idegen/tarolo')}` })
      await r.call('blue.machinePhone', true)
      await r.call('blue.phone', true)
      await until(t, () => r.phone.state?.status !== undefined)
      // Without the second switch neither GitHub nor the phone hears of them.
      assert.deepEqual([asked(), r.phone.state!.runPulls], ['', undefined])
      await r.call('blue.machinePhoneWords', true)
      await until(t, () => r.phone.state?.runPulls?.length === 2)
      assert.deepEqual(r.phone.state!.runPulls!.map((p) => [p.repo, p.number, p.title, p.additions, p.deletions]), [['pelda/bolt', 1234, 'Gomb', 120, 30], ['pelda/bolt', 4, 'Gomb', 120, 30]])
      assert.doesNotMatch(asked(), /idegen/)
      // An agent at work holds the end back, and so does, once, the phone's message that came in during the turn.
      r.knobs.agents = []
      await r.tool('close_machine', { id: 'tmux:default:%5' })
      for (const ask of await r.asks()) await r.call('blue.answer', ask.id, true)
      await until(t, async () => !(await r.tool('finish_run', { summary: 'Kész.' })).isError)
      await until(t, () => r.phone.state?.summary !== null && r.phone.state?.summary !== undefined)
      assert.equal(r.phone.state!.runPulls!.length, 2)
      await r.call('blue.machinePhoneWords', false)
      await until(t, () => r.phone.state?.runPulls === undefined)
      await r.call('blue.machinePhoneWords', true)
      await r.call('blue.stop')
      await r.call('blue.start', 'Új munka', 'bolt')
      await until(t, () => r.phone.state?.goal === 'Új munka')
      assert.equal(r.phone.state!.runPulls, undefined)
      await r.call('blue.phone', false)
    }, { gh })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
