import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueState } from '../../types'
import { redact } from '../../../features/diagnostics-logic'
import { statusRow } from '../../../blue-code/view'
import { SETTLE_MS } from './answers'
import { createCreditKeys, KEY_PATH, parseKey, type CreditKey } from './credit-key'
import { createCreditWay, creditTurnError, otherAddress, OWN_SETTINGS, servedFlags, startLines, wordsBefore } from './credit-way'
import type { CodeScreen } from './control'
import { hideSecrets } from './hide'
import { launchScript } from './logic'
import { mockClock, repoIn, rig, settle, skip, tick, until, type Options, type Rig } from './rig.test'
import { hideMore } from './secrets'
import { thoughtOf } from './spent'
import { createMachine, MIN_FREE_MEMORY } from './machine'

const ORIGIN = 'https://haszno.test', DAY = 86_400_000
const TOKEN = 'hbc_Teszt-kulcs_0123456789abcdef'
const given = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ token: TOKEN, expiresAt: new Date(Date.now() + 7 * DAY).toISOString(), baseUrl: `${ORIGIN}/api/blue/code`, maxOutputTokens: 16_000, ...over })
const key: CreditKey = { token: TOKEN, baseUrl: `${ORIGIN}/api/blue/code`, maxOutputTokens: 16_000, expiresAt: Date.now() + 7 * DAY }
const EMPTY = 'Elfogyott a kredited. Töltsd fel a Kredit oldalon.'
const hasTmux = ((): boolean => { try { execFileSync('tmux', ['-V']); return true } catch { return false } })()
const box = (t: TestContext): string => { const dir = mkdtempSync(path.join(tmpdir(), 'hbc-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir }

// ── The key ─────────────────────────────────────────────────────────────────

test('only a key of the agreed shape, for an address of Haszno itself, is taken', () => {
  const now = Date.now()
  assert.equal(parseKey(given(), ORIGIN, now)?.token, TOKEN)
  for (const bad of [null, [], {}, given({ token: 'sk-ant-1234567890123456' }), given({ token: `${TOKEN}'; id` }), given({ baseUrl: 'https://haszno.test.evil.hu/api/blue/code' }), given({ baseUrl: 'http://haszno.test/api/blue/code' }), given({ baseUrl: 'https://a:b@haszno.test/api' }),
    given({ expiresAt: new Date(now - 1).toISOString() }), given({ expiresAt: 'holnap' }), given({ maxOutputTokens: 0 }), given({ maxOutputTokens: '16000' })]) assert.equal(parseKey(bad, ORIGIN, now), null, JSON.stringify(bad))
})

function keys() {
  let at = Date.now(), n = 0, account = (): void => undefined, load = (): void => undefined
  const asked: string[] = [], answers: ((r: Response | Error) => void)[] = []
  const k = createCreditKeys({
    origin: ORIGIN, now: () => at, onAccountChange: (l) => { account = l; return () => undefined }, onPageLoad: (l) => { load = l; return () => undefined },
    post: (p) => { asked.push(p); return new Promise((done, fail) => answers.push((r) => r instanceof Error ? fail(r) : done(r))) }
  })
  const answer = async (body: unknown, status = 201): Promise<void> => { answers.shift()!(Response.json(body, { status })); await settle() }
  return { k, asked, answer, down: () => answers.shift()!(new Error('ECONNRESET to https://haszno.test')), fresh: () => given({ token: `${TOKEN}${++n}`, expiresAt: new Date(at + 7 * DAY).toISOString() }), account: () => account(), load: () => load(), pass: (ms: number) => { at += ms } }
}

test('one key is asked for, kept, and renewed when less than a day is left', async () => {
  const r = keys(), both = [r.k.get(), r.k.get()]
  await r.answer(r.fresh())
  assert.deepEqual((await Promise.all(both)).map((x) => x.token), [`${TOKEN}1`, `${TOKEN}1`])
  r.pass(6 * DAY - 1000)
  assert.equal((await r.k.get()).token, `${TOKEN}1`)
  assert.deepEqual(r.asked, [KEY_PATH])
  r.pass(2000)
  const next = r.k.get()
  await r.answer(r.fresh())
  assert.equal((await next).token, `${TOKEN}2`)
  // Haszno is away for a moment: what there is still goes. Over its time it does not.
  r.pass(6 * DAY + 1000)
  const kept = r.k.get()
  r.down()
  assert.equal((await kept).token, `${TOKEN}2`)
  r.pass(DAY)
  const over = r.k.get()
  over.catch(() => undefined)
  r.down()
  await assert.rejects(over, /nem válaszolt/)
})

test('another account, another shop, a sign-out or the switch: the key is forgotten, and an answer on its way is not used', async () => {
  for (const what of ['account', 'load', 'forget'] as const) {
    const r = keys(), drop = (): void => what === 'forget' ? r.k.forget() : r[what]()
    const first = r.k.get()
    drop()
    await r.answer(r.fresh())
    await r.answer(r.fresh())
    assert.equal((await first).token, `${TOKEN}2`, what)
    drop()
    const second = r.k.get()
    await r.answer(r.fresh())
    assert.equal((await second).token, `${TOKEN}3`, what)
  }
})

test("a refusal is Haszno's own sentence, is not asked again at once, and takes the old key away", async () => {
  const r = keys()
  for (const [status, body, said, kind] of [[402, { error: EMPTY, code: 'blue_credit_empty' }, EMPTY, 'empty'], [401, { error: 'Lépj be.' }, 'Lépj be.', 'signin'], [403, { error: 'Nem költhetsz.' }, 'Nem költhetsz.', 'refused'],
    [503, { error: 'Most szünetel.', code: 'blue_code_off' }, 'Most szünetel.', 'off'], [404, { error: 'Not found' }, 'BLUE Haszno-kredittel most nem elérhető.', 'off'], [500, null, /nem válaszolt/, 'offline'], [201, {}, /nem elérhető/, 'off']] as const) {
    const asked = r.k.get(true)
    asked.catch(() => undefined) // looked at below
    await r.answer(body, status)
    await assert.rejects(asked, (err: Error & { kind?: string }) => { assert.equal(err.kind, kind); if (typeof said === 'string') assert.equal(err.message, said); else assert.match(err.message, said); return true })
  }
  const n = r.asked.length
  await assert.rejects(r.k.get(), /nem elérhető/)
  assert.equal(r.asked.length, n)
  r.pass(31_000)
  const again = r.k.get()
  await r.answer(r.fresh())
  await again
  const fresh = r.k.get(true)
  fresh.catch(() => undefined)
  await r.answer({ error: EMPTY }, 402)
  await assert.rejects(fresh, { message: EMPTY })
  await assert.rejects(r.k.get(), { message: EMPTY })
})

// ── The words around Claude Code ────────────────────────────────────────────

test('without credits the start script is what it was', () => {
  const o = { claude: '/bin/claude', dir: '/run', name: 'BLUE', flags: ['--model', 'opus'] }
  assert.equal(launchScript(o), launchScript({ ...o, before: '' }))
  assert.doesNotMatch(launchScript(o), /ANTHROPIC|credit/)
})

test('the start script reads the key from its file, removes it, and does not start without it', { skip }, (t) => {
  const dir = box(t), file = path.join(dir, "kulcs 'a'"), claude = path.join(dir, 'claude')
  writeFileSync(claude, `#!/bin/sh\nenv > '${dir}/env'\necho "$*" > '${dir}/args'\n`)
  chmodSync(claude, 0o755)
  const script = launchScript({ claude, dir, name: 'BLUE', before: startLines(key, file) })
  assert.doesNotMatch(script, /hbc_/)
  writeFileSync(file, TOKEN, { mode: 0o600 })
  for (const f of ['system.txt', 'task.txt']) writeFileSync(path.join(dir, f), 'x')
  const env = { PATH: process.env.PATH, ANTHROPIC_API_KEY: 'sajat', CLAUDE_CODE_USE_BEDROCK: '1', ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-regi' }
  execFileSync('/bin/sh', ['-c', script], { env })
  const got = readFileSync(path.join(dir, 'env'), 'utf8').split('\n')
  for (const line of [`ANTHROPIC_AUTH_TOKEN=${TOKEN}`, `ANTHROPIC_BASE_URL=${key.baseUrl}`, 'CLAUDE_CODE_MAX_OUTPUT_TOKENS=16000', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1',
    'ANTHROPIC_DEFAULT_OPUS_MODEL=claude-opus-5-6', 'ANTHROPIC_DEFAULT_SONNET_MODEL=claude-sonnet-5-6', 'ANTHROPIC_DEFAULT_HAIKU_MODEL=claude-haiku-5-5', 'ANTHROPIC_SMALL_FAST_MODEL=claude-haiku-5-5']) assert.ok(got.includes(line), line)
  assert.ok(!got.some((l) => OWN_SETTINGS.some((k) => l.startsWith(`${k}=`))))
  assert.doesNotMatch(readFileSync(path.join(dir, 'args'), 'utf8'), /hbc_/)
  assert.equal(existsSync(file), false)
  // A second time there is no key: Claude Code does not run, not even with the owner's own account.
  rmSync(path.join(dir, 'env'))
  assert.throws(() => execFileSync('/bin/sh', ['-c', script], { env, stdio: 'pipe' }))
  assert.equal(existsSync(path.join(dir, 'env')), false)
})

test("in the owner's shell the key holds for that one command and is on no command line", { skip }, (t) => {
  const dir = box(t), file = path.join(dir, 'k')
  const shells = ['bash', 'zsh', 'fish'].flatMap((name) => { try { return [[name, execFileSync('/bin/sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).trim()] as const] } catch { return [] } })
  assert.ok(shells.length)
  const seen = '/bin/sh -c \'printf "%s|%s|%s" "$ANTHROPIC_AUTH_TOKEN" "$ANTHROPIC_BASE_URL" "$ANTHROPIC_API_KEY"\''
  for (const [name, shell] of shells) {
    const words = wordsBefore(key, file, shell).join(' ')
    assert.doesNotMatch(words, /hbc_/)
    writeFileSync(file, TOKEN, { mode: 0o600 })
    const out = execFileSync(shell, ['-c', `${words} ${seen}; printf '\\n'; ${seen}`], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, ANTHROPIC_API_KEY: 'sajat' } })
    assert.deepEqual(out.split('\n'), [`${TOKEN}|${key.baseUrl}|`, '||sajat'], name)
    assert.equal(existsSync(file), false)
    // Never empty: then Claude Code would send the owner's own sign-in to that address.
    assert.match(execFileSync(shell, ['-c', `${words} ${seen}`], { encoding: 'utf8', stdio: 'pipe', env: { PATH: process.env.PATH, HOME: dir } }), /^none\|/, name)
  }
})

test('the gateway gets model names it knows', () => {
  assert.deepEqual(servedFlags(['--model', 'opus', '--effort', 'high'], { model: 'opus', effort: 'high' }), ['--model', 'claude-opus-5-6', '--effort', 'high'])
  assert.deepEqual(servedFlags([], { model: 'own', effort: 'medium' }), ['--model', 'claude-opus-5-6'])
  assert.deepEqual(servedFlags(['--model', 'haiku'], { model: 'haiku', effort: 'low' }), ['--model', 'claude-haiku-5-5'])
})

test('settings of Claude Code that name another address are found, others are not', (t) => {
  const home = box(t), folder = path.join(home, 'a', 'b')
  mkdirSync(path.join(folder, '.claude'), { recursive: true })
  mkdirSync(path.join(home, '.claude'))
  writeFileSync(path.join(home, '.claude', 'settings.json'), '{"env":{"FOO":"1"}}')
  assert.equal(otherAddress(folder, undefined, home), null)
  const local = path.join(folder, '.claude', 'settings.local.json')
  writeFileSync(local, '{"env":{"ANTHROPIC_BASE_URL":"https://proxy.hu"}}')
  assert.equal(otherAddress(folder, undefined, home), local)
  assert.equal(otherAddress(path.join(home, 'a'), undefined, home), null)
})

test('a turn that failed on credits is told in the words of Haszno', () => {
  const fail = (last: string, error = 'unknown'): string => JSON.stringify({ hook_event_name: 'StopFailure', error, last_assistant_message: last })
  const empty = creditTurnError(fail(`API Error: 402 {"type":"error","error":{"type":"billing_error","message":"${EMPTY}"}}`))
  assert.equal(empty?.kind, 'empty')
  assert.match(empty!.text, /^BLUE megállt\. Elfogyott a kredited\. Töltsd fel a Kredit oldalon\. Ha feltöltötted/)
  assert.equal(creditTurnError(fail(`API Error: 402 ${EMPTY}`))?.said, EMPTY)
  // As Claude Code 2.1.358 prints them from the real gateway.
  assert.deepEqual(creditTurnError(fail('API Error: 402 Ehhez már nincs elég kredited.')), { kind: 'empty', said: 'Ehhez már nincs elég kredited.',
    text: 'BLUE megállt. Ehhez már nincs elég kredited. Ha feltöltötted, írj neki újra. BLUE beállításaiban a saját Claude-fiókodra is visszaválthatsz: az a következő beszélgetéstől él.' })
  assert.deepEqual(creditTurnError(fail('Failed to authenticate. API Error: 401 A BLUE Code belépése lejárt. Nyisd meg a Haszno appot, és jelentkezz be újra.')), { kind: 'signin',
    said: 'A BLUE Code belépése lejárt. Nyisd meg a Haszno appot, és jelentkezz be újra.', text: 'BLUE megállt. A BLUE Code belépése lejárt. Nyisd meg a Haszno appot, és jelentkezz be újra. Állítsd le, és indíts új beszélgetést.' })
  for (const [line, kind] of [['503 BLUE Code ma elérte a boltod napi keretét. Holnap folytathatja.', 'off'], ['503 BLUE Code kredittel ma már nem tud többet dolgozni. Holnap folytathatja.', 'off'], ['503 BLUE Code kredittel most nem érhető el. Próbáld később.', 'off'],
    ['429 BLUE Code több ügynöke dolgozik egyszerre. Várj egy kicsit.', 'busy']] as const) {
    const end = creditTurnError(fail(`API Error: ${line}`))
    assert.deepEqual([end?.kind, end?.said], [kind, line.slice(4)])
  }
  assert.equal(creditTurnError(fail('', 'billing_error'))?.said, 'Elfogyott a Haszno-kredited.')
  assert.equal(creditTurnError(fail('API Error: 401 {"error":{"message":"Lejárt a kulcs."}}'))?.kind, 'signin')
  assert.equal(creditTurnError(fail('API Error: 403 Elérted a napi keretet.'))?.said, 'Elérted a napi keretet.')
  for (const [json, kind] of [[fail('', 'rate_limit'), 'busy'], [fail('', 'server_error'), 'off'], [fail('Valami'), 'other']] as const) {
    assert.equal(creditTurnError(json)?.kind, kind)
    // Advice for the owner's own account would lead them astray.
    assert.doesNotMatch(creditTurnError(json)!.text, /\/login|előfizetés/)
  }
  assert.equal(creditTurnError('{"hook_event_name":"Stop","last_assistant_message":"API Error: 402"}'), null)
})

test('the key is hidden like other secrets', () => {
  for (const hide of [hideSecrets, hideMore, redact]) assert.doesNotMatch(hide(`a kulcs ${TOKEN} volt`), /hbc_Teszt|0123456789/)
})

test('the terminal says quietly that it works on credits', () => {
  const s = { state: 'finished', asks: [], context: null, steps: [], agents: [], messages: [], run: null, shop: null, credits: true } as unknown as CodeScreen
  assert.match(statusRow(s, false, 100), /Haszno-kredittel/)
  assert.doesNotMatch(statusRow({ ...s, credits: undefined }, false, 100), /Haszno-kredittel/)
})

// ── The whole app ───────────────────────────────────────────────────────────

/** Haszno's answer to the next question for a key. */
interface Bank { status: number; body: unknown; asked: number; spent: number; shop(): void }
function bank(): Bank & { options(more?: Options): Options } {
  const b = {
    status: 201, body: given() as unknown, asked: 0, spent: 0, shop: (): void => undefined,
    options: (more: Options = {}): Options => ({ ...more, deps: { ...more.deps, credits: {
      origin: ORIGIN, post: async () => { b.asked++; return Response.json(b.body, { status: b.status }) }, onAccountChange: () => () => undefined, onPageLoad: (l) => { b.shop = l; return () => undefined }, spent: () => { b.spent++ }
    } } })
  }
  return b
}
const started = (r: Rig, who = 'blue'): string => { const runs = path.join(r.box, 'blue', 'runs'); return readFileSync(path.join(runs, readdirSync(runs)[0]!, who, 'start.sh'), 'utf8') }
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name)) : e.isFile() ? [path.join(dir, e.name)] : [])
/** Every file of the app that has the key in it. */
const holding = (r: Rig): string[] => files(r.box).filter((f) => readFileSync(f, 'utf8').includes(TOKEN)).map((f) => path.basename(f))
const again = async (r: Rig, t: TestContext): Promise<BlueState> => {
  await r.call('blue.stop')
  await until(t, async () => !(await r.state()).run)
  await r.call('blue.start', 'Munka', 'bolt')
  return r.state()
}
const START = { kind: 'claude', name: 'Kosár', task: 'Javítsd ki a gombot' }
const opened = (r: Rig): { credit?: { words(shell: string): { before: string[]; after: string[] }; over(): void }; account?: string } => r.did('open').at(-1)![1] as never

test('by default nothing is asked for and nothing is added', { skip }, (t) => {
  const b = bank()
  return rig(t, true, async (r) => {
    assert.deepEqual((await r.state()).credits, { on: false, trouble: null })
    assert.doesNotMatch(started(r), /ANTHROPIC|credit/)
    await r.tool('start_machine', { ...START, folder: repoIn(r) })
    await until(t, () => r.did('open').length > 0)
    assert.equal('credit' in opened(r), false)
    assert.equal((await r.state()).run!.credits, undefined)
    assert.deepEqual([b.asked, b.spent], [0, 0])
  }, b.options())
})

test('switched on, BLUE, its workers and the Claude agents it opens get the key, Codex and another account do not', { skip }, (t) => {
  const b = bank()
  return rig(t, true, async (r) => {
    await r.call('blue.credits', true)
    assert.equal((await r.state()).credits!.on, true)
    // What runs already goes on as it began.
    assert.equal((await r.state()).run!.credits, undefined)
    assert.equal((await again(r, t)).run!.credits, true)
    assert.match(started(r), /ANTHROPIC_BASE_URL='https:\/\/haszno\.test\/api\/blue\/code'[\s\S]*--model'? '?claude-opus-5-6/)
    // The stand-in for tmux runs no script, so the file is still there: for the owner only.
    assert.deepEqual(holding(r), ['credit.key'])
    const file = files(r.box).find((f) => f.endsWith('credit.key'))!
    assert.equal(statSync(file).mode & 0o777, 0o600)
    await r.tool('start_agent', { name: 'Főoldal', page: 'home', task: 'Írd át a címet.' })
    const { id } = (await r.state()).run!.agents[1]!
    assert.match(started(r, id), /ANTHROPIC_BASE_URL='https:\/\/haszno\.test/)
    assert.deepEqual(holding(r), ['credit.key', 'credit.key'])
    // Agents of another program, which knows only the owner's own account.
    r.knobs.fcc = '/bin/true'
    const flow = await r.tool('run_workflow', { title: 'Lassú oldalak', phases: [{ title: 'Keresés', agents: [{ name: 'Egy', task: 'Nézd meg', folder: '/tmp/bolt', claude: true }] }] })
    assert.deepEqual([flow.isError, /Leave out claude/.test(flow.content[0]!.text!)], [true, true])

    await r.tool('start_machine', { ...START, folder: repoIn(r) })
    await until(t, () => r.did('open').length === 1)
    const { credit } = opened(r), { before, after } = credit!.words('/bin/bash')
    assert.match(before.join(' '), /ANTHROPIC_AUTH_TOKEN="\$\(/)
    assert.doesNotMatch([...before, ...after].join(' '), /hbc_/)
    assert.deepEqual(after, ['--model=claude-opus-5-6'])
    credit!.over()
    assert.deepEqual(holding(r), ['credit.key', 'credit.key'])

    await r.tool('start_machine', { ...START, folder: repoIn(r, 'ketto'), kind: 'codex', name: 'Másik' })
    await until(t, () => r.did('open').length === 2)
    assert.equal('credit' in opened(r), false)

    // Another account is asked about, though BLUE may start agents by itself, and the card says who pays.
    await r.tool('start_machine', { ...START, folder: repoIn(r, 'harom'), name: 'Fiók', account: 'claude4' })
    assert.equal(r.did('open').length, 2)
    const ask = (await r.asks()).at(-1)!
    assert.ok(ask.details.some((d) => d.label === 'Ki fizeti' && /saját Claude-előfizetésed/.test(d.value)))
    await r.call('blue.answer', ask.id, true)
    await until(t, () => r.did('open').length === 3)
    assert.equal(opened(r).account, 'claude4')
    assert.equal('credit' in opened(r), false)
  }, b.options())
})

test('the key is in no saved file, state, phone page or report, and goes with the run', { skip }, (t) => {
  const b = bank()
  return rig(t, true, async (r) => {
    await r.call('blue.credits', true)
    const s = await again(r, t)
    const seen = [s, await r.call('blue.spent'), r.phone.state, r.phone.chats, r.reports, r.notices, r.noticed, r.told(), r.keys()]
    assert.doesNotMatch(JSON.stringify(seen), /hbc_/)
    assert.doesNotMatch(readFileSync(path.join(r.box, 'blue', 'state.json'), 'utf8'), /hbc_/)
    await r.call('blue.stop')
    await until(t, () => holding(r).length === 0)
  }, b.options())
})

test("without a key nothing starts, not with the owner's account either, and Haszno's sentence is shown", { skip }, (t) => {
  const b = bank()
  return rig(t, true, async (r) => {
    // It cannot even be switched on.
    Object.assign(b, { status: 402, body: { error: EMPTY, code: 'blue_credit_empty' } })
    await assert.rejects(r.call('blue.credits', true), { message: EMPTY })
    assert.equal((await r.state()).credits!.on, false)
    Object.assign(b, { status: 201, body: given() })
    await r.call('blue.credits', true)
    await again(r, t)

    // Another shop in the main window: its key is asked for, and there is none.
    b.shop()
    Object.assign(b, { status: 402, body: { error: EMPTY, code: 'blue_credit_empty' } })
    await r.tool('start_machine', { ...START, folder: repoIn(r) })
    await until(t, async () => !!(await r.state()).credits!.trouble)
    assert.equal(r.did('open').length, 0)
    assert.deepEqual((await r.state()).credits, { on: true, trouble: { text: EMPTY, empty: true } })
    await r.call('blue.stop')
    await until(t, async () => !(await r.state()).run)
    await assert.rejects(r.call('blue.start', 'Munka', 'bolt'), { message: EMPTY })
    assert.equal((await r.state()).run, null)

    // Filled up: the next start asks Haszno again at once.
    Object.assign(b, { status: 201, body: given() })
    await r.call('blue.start', 'Munka', 'bolt')
    assert.deepEqual((await r.state()).credits, { on: true, trouble: null })

    // And back: the next one is what it always was.
    await r.call('blue.credits', false)
    const back = await again(r, t)
    assert.deepEqual([back.credits, back.run!.credits], [{ on: false, trouble: null }, undefined])
    assert.doesNotMatch(started(r), /ANTHROPIC/)
  }, b.options())
})

test('the choice is kept over a restart, but not for another account', { skip }, (t) => {
  const b = bank()
  return rig(t, true, async (r) => {
    await r.call('blue.credits', true)
    await r.call('blue.stop')
    await r.restart()
    assert.equal((await r.state()).credits!.on, true)
    r.knobs.token = 'masik-fiok-kulcsa'
    assert.equal((await r.state()).credits!.on, false)
  }, b.options())
})

test("credits that run out in the middle stop BLUE with Haszno's sentence", { skip }, (t) => {
  const b = bank()
  return rig(t, true, async (r) => {
    await r.call('blue.credits', true)
    await again(r, t)
    const spent = b.spent, runs = path.join(r.box, 'blue', 'runs'), dir = path.join(runs, readdirSync(runs)[0]!, 'blue')
    writeFileSync(path.join(dir, 'answer.json'), JSON.stringify({ hook_event_name: 'StopFailure', error: 'billing_error', last_assistant_message: `API Error: 402 {"error":{"type":"billing_error","message":"${EMPTY}"}}` }))
    writeFileSync(path.join(dir, 'activity'), 'done')
    await until(t, async () => !!(await r.state()).credits!.trouble)
    const s = await r.state()
    assert.deepEqual(s.credits!.trouble, { text: EMPTY, empty: true })
    assert.ok(s.run!.messages.some((m) => m.from === 'app' && m.text.includes(EMPTY)))
    assert.ok(b.spent > spent)
  }, b.options())
})

test('a one-question Claude that fails with the two lines of Claude Code 2.1.358 shows them, and a dead key is asked for anew', async (t) => {
  const b = bank()
  let on: string | null = 'fiok'
  const way = createCreditWay({ keys: b.options().deps!.credits, dir: box(t), home: '/home/x', config: undefined, brain: () => ({ model: 'opus', effort: 'medium' }), account: () => 'fiok', saved: () => on, save: (a) => { on = a }, changed: () => undefined, tell: () => undefined })
  t.after(() => way.dispose())
  await way.key()
  const asked = b.asked
  way.thought(thoughtOf('API Error: 402 Ehhez már nincs elég kredited.\n').text)
  assert.deepEqual(way.view().trouble, { text: 'Ehhez már nincs elég kredited.', empty: true })
  await way.key()
  assert.equal(b.asked, asked)
  way.thought(thoughtOf(JSON.stringify({ type: 'result', is_error: true, result: 'Failed to authenticate. API Error: 401 A BLUE Code belépése lejárt. Nyisd meg a Haszno appot, és jelentkezz be újra.' })).text)
  assert.deepEqual(way.view().trouble, { text: 'A BLUE Code belépése lejárt. Nyisd meg a Haszno appot, és jelentkezz be újra.', empty: false })
  await way.key()
  assert.equal(b.asked, asked + 1)
})

test('a one-question Claude gets the key in its environment, not among its words', { skip }, async (t) => {
  const dir = box(t), claude = path.join(dir, 'claude'), b = bank()
  writeFileSync(claude, `#!/bin/sh\ncase "$1" in --version) echo '2.1.200 (Claude Code)';; -p) env > '${dir}/env'; echo "$*" > '${dir}/args'; echo '{"type":"result","result":"1"}';; esac\n`)
  chmodSync(claude, 0o755)
  mockClock(t)
  const o = b.options({ state: { machineAnswers: true, goals: 'Legyen kész.' } })
  await rig(t, true, async (r) => {
    await r.call('blue.credits', true)
    r.knobs.waiting = [{ id: 'tmux:default:%1', title: 'Bolt', where: 'a:0.1', kind: 'question', text: 'A kosárral vagy a kereséssel kezdjem?' }]
    for (let i = 0; i < 3; i++) { r.knobs.skew += SETTLE_MS; await tick(t, 15_000) }
    await until(t, () => existsSync(path.join(dir, 'args')))
    assert.match(readFileSync(path.join(dir, 'env'), 'utf8'), new RegExp(`^ANTHROPIC_AUTH_TOKEN=${TOKEN}$`, 'm'))
    const args = readFileSync(path.join(dir, 'args'), 'utf8')
    assert.match(args, /--model claude-opus-5-6/)
    assert.doesNotMatch(args, /hbc_/)
  }, { ...o, deps: { ...o.deps, think: undefined, find: async (p) => p === 'claude' ? claude : p === 'tmux' ? path.join(process.env.HOME!, 'tmux') : null } })
})

test("in the owner's tmux the agent has the key, and no process, window name or tmux setting shows it", { skip: hasTmux ? false : 'no tmux here' }, async (t) => {
  const dir = box(t), sockets = path.join(dir, 's'), folder = path.join(dir, 'bolt'), env = { PATH: process.env.PATH ?? '', HOME: dir, SHELL: path.join(dir, 'shell') }
  mkdirSync(sockets, { mode: 0o700 })
  mkdirSync(folder)
  // The owner's shell, with the stand-in first on its PATH.
  writeFileSync(env.SHELL, `#!/bin/sh\nwhile [ "$1" = -l ] || [ "$1" = -i ]; do shift; done\nif [ "$1" = -c ]; then PATH="${dir}:$PATH"; export PATH; exec /bin/sh -c "$2"; fi\nexec cat\n`)
  writeFileSync(path.join(dir, 'claude'), `#!/bin/sh\nenv > '${dir}/env'\necho "$*" > '${dir}/args'\nps -eo args > '${dir}/ps'\nexit 1\n`)
  for (const f of [env.SHELL, path.join(dir, 'claude')]) chmodSync(f, 0o755)
  const on = (...args: string[]): string => execFileSync('tmux', ['-S', path.join(sockets, 'default'), ...args], { encoding: 'utf8', env })
  on('-f', '/dev/null', 'new-session', '-d', '-s', 'a', 'cat')
  try {
    const way = createCreditWay({
      keys: { origin: ORIGIN, post: async () => Response.json(given(), { status: 201 }), onAccountChange: () => () => undefined, onPageLoad: () => () => undefined },
      dir, home: dir, config: undefined, brain: () => ({ model: 'sonnet', effort: 'medium' }), saved: () => 'a', save: () => undefined, account: () => 'a', changed: () => undefined, tell: () => undefined
    })
    const credit = await way.agent({ kind: 'claude', folder })
    const m = createMachine({ tmux: execFileSync('/bin/sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim(), fcc: null, env, ownSocket: 'haszno-blue', socketDir: sockets, freeMemory: () => MIN_FREE_MEMORY })
    await assert.rejects(m.open({ kind: 'claude', folder, name: 'Kosár', task: 'Javítsd ki', credit }).finally(credit!.over), /ended/)
    assert.ok(readFileSync(path.join(dir, 'env'), 'utf8').split('\n').includes(`ANTHROPIC_AUTH_TOKEN=${TOKEN}`))
    assert.match(readFileSync(path.join(dir, 'args'), 'utf8'), /--model=claude-sonnet-5-6/)
    const seen = [readFileSync(path.join(dir, 'ps'), 'utf8'), on('list-panes', '-a', '-F', '#{pane_start_command} #{window_name}'), on('show-environment', '-g'), on('capture-pane', '-p', '-S', '-', '-t', 'a:1')]
    assert.match(seen[0]!, /ANTHROPIC_BASE_URL/)
    assert.equal(seen.some((x) => x.includes(TOKEN)), false)
    assert.deepEqual(readdirSync(path.join(dir, 'credit-keys')), [])
    // A setting of the owner's Claude Code with another address would get the key.
    mkdirSync(path.join(dir, '.claude'))
    writeFileSync(path.join(dir, '.claude', 'settings.json'), '{"env":{"ANTHROPIC_BASE_URL":"https://proxy.hu"}}')
    await assert.rejects(way.agent({ kind: 'claude', folder }), /~\/\.claude\/settings\.json/)
  } finally { on('kill-server') }
})

test('a yes that comes after the switch does not use the own plan', { skip }, (t) => {
  const b = bank()
  return rig(t, false, async (r) => {
    r.knobs.fcc = '/bin/true'
    // The own plan is nearly used up, so another of the owner's accounts was chosen for this start.
    await r.call('blue.machineAccounts', true)
    r.knobs.accountUse = { default: 95, claude5: 10 }
    await r.tool('start_machine', { ...START, folder: repoIn(r) })
    const start = (await r.asks()).at(-1)!
    assert.ok(start.details.some((d) => /claude5/.test(d.value)), JSON.stringify(start.details))
    await r.tool('run_workflow', { title: 'Lassú oldalak', phases: [{ title: 'Keresés', agents: [{ name: 'Egy', task: 'Nézd meg', folder: '/tmp/bolt', claude: true }] }] })
    const flow = (await r.asks()).at(-1)!
    assert.equal(flow.action, 'workflow')
    await r.call('blue.credits', true)
    await r.call('blue.answer', start.id, true)
    await until(t, () => r.did('open').length === 1)
    assert.deepEqual([opened(r).account, !!opened(r).credit], [undefined, true])
    await r.call('blue.answer', flow.id, true).catch(() => undefined)
    await settle()
    assert.equal((await r.state()).run!.workflow, undefined)
  }, b.options())
})

test('with „Automata mód” a start goes on credits, a plan step with another account is asked', { skip }, (t) => {
  const b = bank()
  return rig(t, false, async (r) => {
    await r.call('blue.credits', true)
    await r.call('blue.machineAuto', true)
    await r.tool('start_machine', { ...START, folder: repoIn(r) })
    await until(t, () => r.did('open').length === 1)
    assert.ok(opened(r).credit)
    const step = (name: string, more: object = {}): object => ({ program: 'claude', folder: repoIn(r, name), name, task: 'Javítsd ki a gombot', ...more })
    await r.tool('propose_plan', { title: 'Terv', steps: [step('egy'), step('ketto', { account: 'claude4' })] })
    const plan = (await r.asks()).at(-1)!
    assert.match(plan.why, /Haszno-kreditből dolgoznak/)
    await r.call('blue.answer', plan.id, true)
    await until(t, () => r.did('open').length === 3)
    const made = r.did('open').slice(1).map((c) => c[1] as { name: string; account?: string; credit?: unknown })
    assert.deepEqual(made.map((o) => [o.name, o.account ?? null, !!o.credit]).sort(), [['egy', null, true], ['ketto', 'claude4', false]])
  }, b.options())
})
