// A turn that ends with an error: what the owner reads, and that BLUE does not look at work for ever.
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { mockClock, rig, settle, skip, tick, until, type Rig } from './rig.test'
import { knowsCalls, knowsFailure, retrying, turnError, versionOf } from './turn-errors'

const failed = (error: string, last_assistant_message = ''): string => JSON.stringify({ hook_event_name: 'StopFailure', error, last_assistant_message })

test('the reason is told in plain words; an ordinary end is no error', () => {
  assert.equal(turnError(JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: 'Kész.' })), null)
  for (const no of ['', 'null', '{}', '[]']) assert.equal(turnError(no), null)
  assert.match(turnError(failed('rate_limit', "You've hit your session limit · resets 3pm"))!, /kerete\. A Claude Code üzenete: „You've hit your session limit · resets 3pm”/)
  assert.match(turnError(failed('rate_limit', 'API Error: Server is temporarily limiting requests (not your usage limit) · You have hit your usage limit'))!, /túl sok kérést kap\. Ha nem/)
  assert.match(turnError(failed('server_error'))!, /nem elérhető/)
  assert.match(turnError(failed('authentication_failed'))!, /\/login/)
  // What a server says goes no further than the log.
  assert.equal(turnError(failed('unknown', 'API Error: 400 bad')), 'BLUE hiba miatt megállt. Ha nem folytatja magától, írj neki újra.')
  for (const out of ["You're out of extra usage · resets 3pm", 'Your organization is out of usage credits.']) assert.match(turnError(failed('rate_limit', out))!, /kerete/)
})

test('only a Claude Code that knows the event gets it: an older one would lose all hooks', { skip }, async () => {
  assert.deepEqual(['2.1.78 (Claude Code)', '2.1.358 (Claude Code)', '2.2.0', '3.0.0', '2.1.77 (Claude Code)', '2.0.99', '1.9.99', '', 'x'].map(knowsFailure), [true, true, true, true, false, false, false, false, false])
  assert.deepEqual(['2.1.328 (Claude Code)', '2.1.327 (Claude Code)', '3.0.0', ''].map(knowsCalls), [true, false, true, false])
  const dir = mkdtempSync(path.join(tmpdir(), 'claude-')), file = path.join(dir, 'claude')
  try {
    const install = (version: string): void => { writeFileSync(file, `#!/bin/sh\necho '${version} (Claude Code)'\n`); chmodSync(file, 0o755) }
    install('2.1.75')
    assert.equal(knowsFailure(await versionOf(file)), false)
    install('2.1.358')
    assert.equal(knowsFailure(await versionOf(file)), true)
    assert.equal(await versionOf(path.join(dir, 'none')), '')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

const dirOf = async (r: Rig): Promise<string> => path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue')
const told = async (r: Rig): Promise<string[]> => (await r.state()).run!.messages.filter((m) => m.from === 'app' && m.to === 'owner').map((m) => m.text)
const end = (dir: string, json: string): void => { writeFileSync(path.join(dir, 'answer.json'), json); writeFileSync(path.join(dir, 'activity'), 'done') }

test('BLUE that has stopped with an error waits for the owner, on the phone too, and works again after the next message', { skip }, (t) => rig(t, true, async (r) => {
  const dir = await dirOf(r), lead = async (): Promise<string> => (await r.state()).run!.agents[0]!.state
  // The rig's Claude Code tells no version.
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'settings.json'), 'utf8')).hooks.StopFailure, undefined)
  await r.call('blue.phone', true)
  // The rig's owner writes from the phone as soon as it is on.
  await until(t, () => r.phone.acks.length > 0 && r.phone.state?.status === 'running')
  end(dir, failed('server_error', 'API Error: 529'))
  await until(t, async () => await lead() === 'idle' && r.phone.state?.status === 'waiting')
  assert.deepEqual(await told(r), [turnError(failed('server_error'))])
  assert.ok(r.phone.state!.messages.some((m) => m.from === 'Haszno app' && m.text === turnError(failed('server_error'))))
  // Not as BLUE's own words, and once only.
  for (let i = 0; i < 50; i++) await settle()
  assert.deepEqual([(await told(r)).length, (await r.state()).run!.messages.some((m) => m.from === 'blue')], [1, false])
  await r.call('blue.say', 'Mizu')
  await until(t, async () => await lead() === 'working' && r.phone.state?.status === 'running')
  end(dir, failed('server_error'))
  await until(t, async () => (await told(r)).length === 2)
  await r.call('blue.phone', false)
}))

const BUSY = '❯ Mizu\n✽ Actualizing… (29s)\n────\n❯ \n────\n  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt\n', RESTING = '❯ Mizu\n∷ API Error: 529\n────\n❯ \n────\n  ⏵⏵ auto mode on (shift+tab to cycle)\n'
test('Claude Code that goes on by itself after an error is at work again, until its screen or its hook says otherwise', { skip }, (t) => rig(t, true, async (r) => {
  const dir = await dirOf(r), lead = async (): Promise<string> => (await r.state()).run!.agents[0]!.state
  r.screen(RESTING)
  end(dir, failed('server_error'))
  await until(t, async () => await lead() === 'idle')
  // A message that was typed during the turn: its hook ran before the error.
  r.screen(BUSY)
  await until(t, async () => await lead() === 'working')
  r.screen(RESTING)
  await until(t, async () => await lead() === 'idle')
  r.screen(BUSY)
  await until(t, async () => await lead() === 'working')
  end(dir, JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: 'Kész vagyok.' }))
  await until(t, async () => await lead() === 'idle')
  assert.ok((await r.state()).run!.messages.some((m) => m.from === 'blue' && m.text === 'Kész vagyok.'))
}))

test('a first turn that meets the used-up plan is told in the chat, and the next message goes in', { skip }, (t) => rig(t, true, async (r) => {
  const dir = await dirOf(r), said = "You've hit your 5-hour limit · resets 6:51am (UTC)"
  r.screen(`❯ Munka\n  ⎿  ${said}\n`)
  end(dir, failed('rate_limit', said))
  await until(t, async () => (await r.state()).run!.agents[0]!.state === 'idle')
  assert.deepEqual([(await r.state()).starts, await told(r)], [[], [turnError(failed('rate_limit', said))]])
  await r.call('blue.say', 'Folytasd')
}))

test('a message that waited when the turn failed: BLUE is at work on it all the while', { skip }, (t) => rig(t, true, async (r) => {
  const dir = await dirOf(r), lead = async (): Promise<string> => (await r.state()).run!.agents[0]!.state
  r.screen(BUSY)
  end(dir, failed('server_error'))
  await until(t, async () => (await told(r)).length === 1)
  let looks = 0
  await until(t, async () => ++looks > 8)
  assert.equal(await lead(), 'working')
  r.screen(RESTING)
  await until(t, async () => await lead() === 'idle')
}))

test('after a restart of the app, too, BLUE whose first turn failed takes the next message', { skip }, (t) => rig(t, true, async (r) => {
  const dir = await dirOf(r), said = "You've hit your 5-hour limit · resets 6:51am (UTC)"
  r.screen(`❯ Munka\n  ⎿  ${said}\n`)
  end(dir, failed('rate_limit', said))
  await until(t, async () => (await r.state()).run!.agents[0]!.state === 'idle')
  // Claude Code notifies when it has been idle for a while.
  writeFileSync(path.join(dir, 'activity'), 'waiting')
  await r.restart()
  let looks = 0
  await until(t, async () => ++looks > 8)
  assert.deepEqual([(await r.state()).starts, (await told(r)).filter((m) => m === turnError(failed('rate_limit', said))).length], [[], 1])
  await r.call('blue.say', 'Folytasd')
}))

test('an error is not told again when the app starts anew while BLUE works on the next message', { skip }, (t) => rig(t, true, async (r) => {
  const dir = await dirOf(r)
  end(dir, failed('server_error'))
  await until(t, async () => (await r.state()).run!.agents[0]!.state === 'idle')
  await r.call('blue.say', 'Mizu')
  await settle()
  writeFileSync(path.join(dir, 'activity'), 'working')
  await r.restart()
  for (let i = 0; i < 100; i++) await settle()
  let looks = 0
  await until(t, async () => ++looks > 8)
  assert.deepEqual([(await told(r)).filter((m) => m === turnError(failed('server_error'))).length, (await r.state()).run!.agents[0]!.state], [1, 'working'])
}))

/** Claude Code 2.1.358 with this line above its input. */
const at = (line: string, before = ''): string => `❯ Mizu\n${before}${line}\n${' '.repeat(30)}◐ medium · /effort\n──────── BLUE ─\n❯\n────────\n  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt · ← for agents\n`
test('its screen tells that Claude Code only tries again, and why; work, however long, is not that', () => {
  const why = (line: string): string => /^A Claude több mint egy perce nem válaszol BLUE-nak: (.*)/s.exec(retrying(at(line))?.text ?? '')?.[1] ?? ''
  assert.match(why('✻ API error · retrying in 1s · attempt 1/10'), /^most hibát ad/)
  assert.match(why('✻ 500 msg: connection to a network · retrying… · attempt 4/10'), /^most hibát ad.*status\.claude\.com/)
  assert.match(why('✻ 529 Overloaded · retrying in 35s · attempt 7/10'), /^most hibát ad/)
  assert.match(why('✻ 429 slow down · retrying in 1m 0s · attempt 3/10'), /^most túl sok/)
  assert.match(why('✻ 401 bad token · retrying in 3s · attempt 3/10'), /BLUE Code-ban a \/login.*„Belépés”/)
  assert.match(why('✻ Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED) · retrying in 1s · attempt 1/10'), /^a géped most nem éri el/)
  assert.match(why('✻ Waiting for API response · will retry in 4m 15s · check your network'), /^a géped most nem éri el/)
  assert.doesNotMatch(why('✻ 500 TITOK · retrying in 3s · attempt 3/10'), /TITOK/)
  // A narrow panel breaks it.
  assert.equal(retrying(at('✻ Connection refused — a firewall or proxy may be blocking\n  it (ECONNREFUSED) · retrying in 1s · attempt 3/10'))?.attempt, 3)
  for (const busy of ['✻ Baking…', '✽ Baking… (14m 3s · deep in thought)', '✶ Baking… (1h 2m 3s · ↓ 3.1k tokens)', '∷ API Error: 500 msg', '✻ Baked for 3m 2s · done 9:21 AM']) assert.equal(retrying(at(busy)), null, busy)
  // Such words of BLUE's or the owner's, and an old line above a new one.
  const said = '● Ezt láttam:\n  ✻ API error · retrying in 1s · attempt 1/10\n❯ Mi az, hogy\n  · retrying in 1s · attempt 1/10?\n'
  assert.equal(retrying(at('✽ Baking… (4s)', said)), null)
  assert.equal(retrying(at('✽ Baking… (4s)', '✻ API error · retrying in 1s · attempt 1/10\n')), null)
  assert.equal(retrying(''), null)
})

const RETRY = (n: number): string => at(`✻ 500 msg · retrying in 9s · attempt ${n}/10`)
/** So many seconds go by, the panels are looked at every five. */
const pass = async (t: Parameters<typeof tick>[0], r: Rig, seconds: number): Promise<void> => { for (let s = 0; s < seconds; s += 5) { r.knobs.skew += 5000; await tick(t, 1500); await settle(); await settle() } }
const quiet = (list: string[]): string[] => list.filter((m) => m.startsWith('A Claude több mint'))

test('minutes of nothing but retries are told once, in the chat and on the desktop, and BLUE stays at work', { skip }, (t) => { mockClock(t); return rig(t, true, async (r) => {
  const dir = await dirOf(r), lead = async (): Promise<string> => (await r.state()).run!.agents[0]!.state, notices = (): number => r.notices.filter((n) => n === 'BLUE a Claude-ra vár').length
  // The first turn is over, so that its start is no longer watched.
  end(dir, JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: 'Kész.' }))
  await pass(t, r, 10)
  assert.equal(await lead(), 'idle')
  let typed = false
  void r.call('blue.say', 'Mizu').then(() => { typed = true })
  await until(t, () => typed, 50)
  writeFileSync(path.join(dir, 'activity'), 'working')
  // A long thought or a long tool: hardly read, never told.
  r.screen(at('✽ Baking… (14m 3s · deep in thought)'))
  const looks = r.looks()
  await pass(t, r, 300)
  assert.ok(r.looks() - looks <= 20 && r.looks() > looks, `${r.looks() - looks} looks`)
  assert.deepEqual([quiet(await told(r)).length, notices(), await lead()], [0, 0, 'working'])
  // Only a short stretch.
  r.screen(RETRY(3))
  await pass(t, r, 40)
  r.screen(at('✽ Baking… (4s)'))
  await pass(t, r, 40)
  r.screen(RETRY(2))
  await pass(t, r, 40)
  assert.equal(notices(), 0)
  // Then a long one.
  await pass(t, r, 40)
  r.screen(RETRY(9))
  await pass(t, r, 120)
  assert.deepEqual([quiet(await told(r)), notices(), await lead()], [[retrying(RETRY(9))!.text], 1, 'working'])
  await r.restart()
  await pass(t, r, 120)
  assert.deepEqual([quiet(await told(r)).length, notices()], [1, 1])
  // It goes on: nothing is said; another stretch after its next tool is a new one.
  r.screen(at('✽ Baking… (4s)'))
  await pass(t, r, 40)
  assert.deepEqual([quiet(await told(r)).length, notices(), await lead()], [1, 1, 'working'])
  writeFileSync(path.join(dir, 'activity'), 'working')
  await pass(t, r, 40)
  r.screen(RETRY(4))
  await pass(t, r, 100)
  assert.deepEqual([quiet(await told(r)).length, notices()], [2, 2])
  // It gives up: that is the other message.
  r.screen(RESTING)
  end(dir, failed('server_error'))
  await pass(t, r, 100)
  assert.deepEqual([(await told(r)).at(-1), quiet(await told(r)).length, await lead()], [turnError(failed('server_error')), 2, 'idle'])
}) })
