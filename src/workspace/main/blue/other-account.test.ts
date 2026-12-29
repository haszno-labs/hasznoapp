// BLUE goes on with another Claude account of the owner's when the one it works with fails.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test } from 'node:test'
import { inOrder, talkOf, troubleOf } from './other-account'
import { rig, skip, until, type Rig } from './rig.test'

const ID = '3c38e808-1286-4701-add1-bfa49ce747ae'
const failed = (error: string, words = '', file = `/x/projects/-work/${ID}.jsonl`): string => JSON.stringify({ hook_event_name: 'StopFailure', error, last_assistant_message: words, session_id: ID, transcript_path: file })
const LIMIT = "You've hit your 5-hour limit · resets 6:51am (UTC)"

test('only a missing sign-in and a used-up plan are a reason to change', () => {
  assert.deepEqual([failed('authentication_failed'), failed('oauth_org_not_allowed'), failed('billing_error'), failed('rate_limit', LIMIT)].map(troubleOf), ['signin', 'signin', 'limit', 'limit'])
  for (const no of [failed('rate_limit', 'Too many requests'), failed('server_error'), failed('unknown'), '', 'null', JSON.stringify({ hook_event_name: 'Stop' })]) assert.equal(troubleOf(no), null)
  assert.deepEqual(talkOf(failed('x')), { id: ID, file: `/x/projects/-work/${ID}.jsonl` })
  for (const no of ['', '{}', failed('x', '', 'relative.jsonl'), failed('x', '', '/x/other.jsonl')]) assert.equal(talkOf(no), null)
})

test('the account with the most left comes first; a used-up, resting or same one not at all', () => {
  const use = (usedPct: number) => ({ provider: 'claude' as const, state: 'ok' as const, plan: null, measuredAt: null, windows: [{ label: '5 óra', usedPct, resetsAt: null }] })
  const all = [{ name: '' }, { name: 'a', usage: use(80) }, { name: 'b', usage: use(10) }, { name: 'c', usage: use(100) }, { name: 'd' }, { name: 'e', sameLoginAs: 'a', usage: use(5) }]
  assert.deepEqual(inOrder(all, { now: '', trouble: 'signin', resting: new Map([['b', 50]]), at: 10 }), ['e', 'a', 'd'])
  assert.deepEqual(inOrder(all, { now: 'a', trouble: 'limit', resting: new Map([['', 50]]), at: 100 }), ['b', '', 'd'])
})

const told = async (r: Rig): Promise<string[]> => (await r.state()).run!.messages.filter((m) => m.from === 'app' && m.to === 'owner').map((m) => m.text)
/** Claude Code that is signed in with these accounts only. */
function claude(r: Rig, ...names: string[]): void {
  const file = path.join(r.box, 'claude')
  writeFileSync(file, `#!/bin/sh\ncase "$1 \${CLAUDE_CONFIG_DIR##*/}" in ${names.map((n) => `'auth ${n}'`).join('|') || 'none'}) echo '{"loggedIn":true}' ;; *) echo '{"loggedIn":false}' ;; esac\n`)
  chmodSync(file, 0o755)
  r.knobs.claude = file
}
async function fail(r: Rig, error: string, words = '', home = '.claude'): Promise<string> {
  const dir = path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue'), file = path.join(r.box, home, 'projects', '-work', `${ID}.jsonl`)
  mkdirSync(path.dirname(file), { recursive: true })
  if (!existsSync(file)) writeFileSync(file, 'beszélgetés')
  writeFileSync(path.join(dir, 'answer.json'), failed(error, words, file))
  writeFileSync(path.join(dir, 'activity'), 'done')
  return dir
}

test('without the owner\'s switch the conversation stays where it is', { skip }, (t) => rig(t, true, async (r) => {
  claude(r, 'claude4')
  await fail(r, 'authentication_failed')
  await until(t, async () => (await told(r)).some((m) => m.includes('megállt')))
  assert.deepEqual([(await r.state()).run!.claude, existsSync(path.join(r.box, 'again'))], [undefined, false])
}))

test('BLUE whose account is signed out goes on with the same conversation on another one, and then on the next', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.accountUse = { claude5: 10, claude6: 1 }
  await r.call('blue.machineAccounts', true)
  claude(r, 'claude5', 'claude4')
  const dir = await fail(r, 'authentication_failed')
  await until(t, async () => (await r.state()).run!.claude === 'claude5')
  const script = readFileSync(path.join(r.box, 'again'), 'utf8')
  assert.match(script, /CLAUDE_CONFIG_DIR='[^']*\/\.claude-accounts\/claude5'\nexport CLAUDE_CONFIG_DIR\n/)
  assert.ok(script.includes(`--resume ${ID} --fork-session`))
  assert.equal(readFileSync(path.join(r.box, '.claude-accounts', 'claude5', 'projects', '-work', `${ID}.jsonl`), 'utf8'), 'beszélgetés')
  assert.equal(existsSync(path.join(dir, 'answer.json')), false)
  assert.equal((await told(r)).filter((m) => m.includes('megállt')).length, 0)
  assert.match((await told(r)).at(-1)!, /átváltott a\(z\) claude5 Claude-fiókra.*nincs bejelentkezve/)
  await until(t, async () => (await r.state()).run!.agents[0]!.state === 'working')
  await r.call('blue.say', 'Mizu')

  await fail(r, 'rate_limit', LIMIT, '.claude-accounts/claude5')
  await until(t, async () => (await r.state()).run!.claude === 'claude4')
  assert.match((await told(r)).at(-1)!, /claude4.*claude5 fióknak elfogyott a kerete/)

  // None is left: the owner is told, once, and nothing goes round in a circle.
  await fail(r, 'authentication_failed', '', '.claude-accounts/claude4')
  await until(t, async () => (await told(r)).some((m) => m.includes('megállt')))
  await until(t, async () => (await r.state()).run!.agents[0]!.state === 'idle')
  assert.deepEqual([(await r.state()).run!.claude, (await told(r)).filter((m) => m.includes('megállt')).length], ['claude4', 1])
}))
