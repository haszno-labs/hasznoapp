// A turn that ends with an error: what the owner reads, and that BLUE does not look at work for ever.
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { rig, settle, skip, until, type Rig } from './rig.test'
import { knowsFailure, tellsFailure, turnError } from './turn-errors'

const failed = (error: string, last_assistant_message = ''): string => JSON.stringify({ hook_event_name: 'StopFailure', error, last_assistant_message })

test('the reason is told in plain words; an ordinary end is no error', () => {
  assert.equal(turnError(JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: 'Kész.' })), null)
  for (const no of ['', 'null', '{}', '[]']) assert.equal(turnError(no), null)
  assert.match(turnError(failed('rate_limit', "You've hit your session limit · resets 3pm"))!, /kerete\. A Claude Code üzenete: „You've hit your session limit · resets 3pm”/)
  assert.match(turnError(failed('rate_limit', 'API Error: Server is temporarily limiting requests (not your usage limit) · You have hit your usage limit'))!, /túl sok kérést kap\. Az üzenetedre/)
  assert.match(turnError(failed('server_error'))!, /nem elérhető/)
  assert.match(turnError(failed('authentication_failed'))!, /\/login/)
  // What a server says goes no further than the log.
  assert.equal(turnError(failed('unknown', 'API Error: 400 bad')), 'BLUE hiba miatt megállt. Az üzenetedre ezért nem jött válasz: írj neki újra.')
})

test('only a Claude Code that knows the event gets it: an older one would lose all hooks', { skip }, async () => {
  assert.deepEqual(['2.1.78 (Claude Code)', '2.1.358 (Claude Code)', '2.2.0', '3.0.0', '2.1.77 (Claude Code)', '2.0.99', '1.9.99', '', 'x'].map(knowsFailure), [true, true, true, true, false, false, false, false, false])
  const dir = mkdtempSync(path.join(tmpdir(), 'claude-')), file = path.join(dir, 'claude')
  try {
    const install = (version: string): void => { writeFileSync(file, `#!/bin/sh\necho '${version} (Claude Code)'\n`); chmodSync(file, 0o755) }
    install('2.1.75')
    assert.equal(await tellsFailure(file), false)
    install('2.1.358')
    assert.equal(await tellsFailure(file), true)
    assert.equal(await tellsFailure(path.join(dir, 'none')), false)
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
