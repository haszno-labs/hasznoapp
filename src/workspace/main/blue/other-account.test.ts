// BLUE goes on with another Claude account of the owner's when the one it works with fails.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import * as path from 'node:path'
import { test } from 'node:test'
import type { CodeScreen } from './control'
import { inOrder, sameLogin, talkOf, troubleOf } from './other-account'
import { rig, skip, until, type Rig } from './rig.test'

const ID = '3c38e808-1286-4701-add1-bfa49ce747ae'
const failed = (error: string, words = '', file = `/x/projects/-work/${ID}.jsonl`): string => JSON.stringify({ hook_event_name: 'StopFailure', error, last_assistant_message: words, session_id: ID, transcript_path: file })
const LIMIT = "You've hit your 5-hour limit · resets 6:51am (UTC)"

test('only a missing sign-in and a used-up plan are a reason to change', () => {
  assert.deepEqual([failed('authentication_failed'), failed('oauth_org_not_allowed'), failed('billing_error'), failed('rate_limit', LIMIT)].map(troubleOf), ['signin', 'signin', 'billing', 'limit'])
  for (const no of [failed('rate_limit', 'Too many requests'), failed('server_error'), failed('unknown'), '', 'null', JSON.stringify({ hook_event_name: 'Stop' })]) assert.equal(troubleOf(no), null)
  assert.deepEqual(talkOf(failed('x')), { id: ID, file: path.normalize(`/x/projects/-work/${ID}.jsonl`) })
  for (const no of ['', '{}', failed('x', '', 'relative.jsonl'), failed('x', '', '/x/other.jsonl')]) assert.equal(talkOf(no), null)
})

test('accounts of one login run out together', () => {
  const all = [{ name: '', sameLoginAs: 'a' }, { name: 'a' }, { name: 'b', sameLoginAs: 'a' }, { name: 'c' }]
  assert.deepEqual([sameLogin(all, '').sort(), sameLogin(all, 'a').sort(), sameLogin(all, 'c'), sameLogin(all, 'x')], [['', 'a', 'b'], ['', 'a', 'b'], ['c'], ['x']])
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
  writeFileSync(file, `#!/bin/sh
if [ "$1" = auth ] && [ -f '${r.box}/wait' ]; then
  : > '${r.box}/checking'
  while [ -f '${r.box}/wait' ] && [ ! -f '${r.box}/go' ]; do sleep 0.05; done
  : > '${r.box}/checked'
fi
case "$1 \${CLAUDE_CONFIG_DIR##*/}" in ${names.map((n) => `'auth ${n}'`).join('|') || 'none'}) echo '{"loggedIn":true}' ;; *) echo '{"loggedIn":false}' ;; esac\n`)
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

test('account recovery keeps the active fix prompt until a new owner message', { skip }, t => rig(t, false, async r => {
  await r.call('blue.stop')
  await r.call('blue.machine', true, false)
  await r.call('blue.machinePhone', true)
  await r.call('blue.phone', true)
  await until(t, () => r.phone.state !== undefined && r.phone.acks.length > 0)
  await r.call('blue.stop')
  const id = '00000000-0000-4000-8000-100000000001'
  r.knobs.inbox.push({ id, kind: 'fix', text: 'Javítsd', shop: null, ask: null, fix: { action: 'site-pelda.hu', kind: 'site', domain: 'pelda.hu' } } as never)
  await until(t, () => r.phone.acks.some(a => a.id === id && a.ok))
  await r.call('blue.machineAccounts', true)
  claude(r, 'claude4')
  const dir = await fail(r, 'authentication_failed')
  await until(t, async () => (await r.state()).run!.claude === 'claude4')
  const system = () => readFileSync(path.join(dir, 'system.txt'), 'utf8')
  assert.match(system(), /The website is pelda.hu/)
  await r.toolNames()
  writeFileSync(path.join(dir, 'answer.json'), JSON.stringify({ session_id: ID, transcript_path: path.join(dir, ID + '.jsonl') }))
  writeFileSync(path.join(dir, 'activity'), 'done')
  await r.call('blue.say', 'Mégis mást')
  assert.doesNotMatch(system(), /The website is pelda.hu/)
}))

test('BLUE whose account is signed out goes on with the same conversation on another one, and then on the next', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.accountUse = { claude5: 10, claude6: 1 }
  await r.call('blue.machineAccounts', true)
  claude(r, 'claude5', 'claude4')
  const dir = await fail(r, 'authentication_failed')
  await until(t, async () => (await r.state()).run!.claude === 'claude5')
  assert.equal(await trouble(r), undefined)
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

async function trouble(r: Rig): Promise<CodeScreen['trouble']> {
  const json = await new Promise<string>((resolve, reject) => {
    request({ socketPath: path.join(r.box, 'blue', 'control.sock'), path: '/screen', agent: false }, (res) => {
      let text = ''
      res.setEncoding('utf8').on('data', (d: string) => { text += d }).on('end', () => resolve(text))
    }).on('error', reject).end()
  })
  return (JSON.parse(json) as CodeScreen).trouble
}

test('BLUE Code sees a failed turn across restart, until BLUE goes on or gets a message', { skip }, (t) => rig(t, true, async (r) => {
  await fail(r, 'rate_limit', LIMIT)
  await until(t, async () => (await r.state()).run!.agents[0]!.state === 'idle')
  assert.equal(await trouble(r), 'limit')
  const looks = r.looks()
  await r.restart()
  await until(t, () => r.looks() > looks && existsSync(path.join(r.box, 'blue', 'control.sock')))
  await until(t, async () => await trouble(r) === 'limit')
  r.screen('✽ Actualizing… (29s)\n────\n❯ \n────\n  ⏵⏵ auto mode on · esc to interrupt\n')
  await until(t, async () => (await r.state()).run!.agents[0]!.state === 'working')
  assert.equal(await trouble(r), undefined)
  r.screen(null)
  await fail(r, 'server_error')
  await until(t, async () => await trouble(r) === 'other')
  await r.call('blue.say', 'Folytasd')
  assert.equal(await trouble(r), undefined)
  const polls = countPolls(r)
  await r.restart()
  // One list to take over the panels, then two looks.
  await until(t, () => polls() >= 3)
  assert.equal(await trouble(r), undefined)
}))

for (const action of ['message', 'stop', 'restart', 'disable', 'answer']) {
  test(`while BLUE checks the next account: ${action}`, { skip }, (t) => rig(t, true, async (r) => {
    const file = (name: string): string => path.join(r.box, name)
    await r.call('blue.machineAccounts', true)
    claude(r, 'claude4')
    writeFileSync(file('wait'), '')
    const dir = await fail(r, 'authentication_failed')
    await until(t, () => existsSync(file('checking')))
    assert.equal(await trouble(r), 'signin')
    if (action === 'message') {
      await assert.rejects(r.call('blue.say', 'Új kérés'), /fiókra vált/)
      assert.ok(!r.told().includes('Új kérés'))
    }
    if (action === 'stop') await r.call('blue.stop')
    if (action === 'restart') await r.restart()
    if (action === 'restart' || action === 'disable') await r.call('blue.machineAccounts', false)
    if (action === 'answer') writeFileSync(path.join(dir, 'answer.json'), JSON.stringify({ hook_event_name: 'Stop', last_assistant_message: 'Kész.' }))
    writeFileSync(file('go'), '')
    await until(t, () => existsSync(file('checked')))
    if (action === 'message') {
      await until(t, async () => (await r.state()).run!.claude === 'claude4')
      return
    }
    if (action === 'stop') await until(t, () => !r.busy(true))
    else if (action === 'answer') await until(t, async () => (await r.state()).run!.messages.some((m) => m.text === 'Kész.'))
    else await until(t, async () => (await told(r)).some((m) => m.includes('megállt')))
    assert.equal(existsSync(file('again')), false)
    assert.equal(existsSync(file(`.claude-accounts/claude4/projects/-work/${ID}.jsonl`)), false)
  }))
}

test('a refused respawn leaves the old task, script and failed turn usable', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machineAccounts', true)
  claude(r, 'claude4')
  const tmux = path.join(r.box, 'tmux')
  writeFileSync(tmux, readFileSync(tmux, 'utf8').replace('*respawn-pane*)', '*respawn-pane*) exit 1;'))
  const dir = await fail(r, 'authentication_failed')
  const files = (): string[] => ['task.txt', 'start.sh', 'answer.json', 'activity'].map((name) => readFileSync(path.join(dir, name), 'utf8'))
  const before = files()
  await until(t, async () => (await told(r)).some((m) => m.includes('megállt')))
  assert.deepEqual(files(), before)
  assert.equal((await r.state()).run!.claude, undefined)
  assert.equal(await trouble(r), 'signin')
  await r.call('blue.say', 'Próbáld újra')
  assert.equal(await trouble(r), undefined)
}))

function countPolls(r: Rig): () => number {
  const tmux = path.join(r.box, 'tmux'), polls = path.join(r.box, 'polls')
  writeFileSync(polls, '')
  writeFileSync(tmux, readFileSync(tmux, 'utf8').replace('*list-panes*)', `*list-panes*) echo >> '${polls}';`))
  return () => readFileSync(polls).length
}

test('a message already being pasted when the failure comes keeps its panel', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machineAccounts', true)
  claude(r, 'claude4')
  const tmux = path.join(r.box, 'tmux'), go = path.join(r.box, 'go')
  writeFileSync(tmux, readFileSync(tmux, 'utf8')
    .replace('*load-buffer*)', `*load-buffer*) : > '${r.box}/typing'; while [ ! -f '${go}' ]; do sleep 0.05; done;`))
  const sent = r.call('blue.say', 'Még egy kérés')
  try {
    await until(t, () => existsSync(path.join(r.box, 'typing')))
    await fail(r, 'authentication_failed')
    await until(t, async () => (await told(r)).some((m) => m.includes('megállt')))
  } finally {
    writeFileSync(go, '')
    await sent
  }
  assert.equal(existsSync(path.join(r.box, 'again')), false)
  assert.equal(await trouble(r), undefined)
}))

test('the next account can fail before tmux has answered', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machineAccounts', true)
  claude(r, 'claude4')
  const tmux = path.join(r.box, 'tmux')
  writeFileSync(tmux, readFileSync(tmux, 'utf8').replace(/cp "\$last"[^\n]*\n    printf working[^\n]*/, `printf '%s' '${failed('server_error')}' > "\${last%/*}/answer.json"
    printf done > "\${last%/*}/activity"
    sleep 0.1 ;;`))
  await fail(r, 'authentication_failed')
  await until(t, async () => (await told(r)).some((m) => m.includes('megállt')))
  assert.equal((await r.state()).run!.claude, 'claude4')
  assert.equal(await trouble(r), 'other')
}))

test('on Haszno credits a billing error is other and never changes Claude accounts', { skip }, (t) => {
  const origin = 'https://haszno.test'
  const token = `hbc_${Buffer.from(JSON.stringify({ u: 41, s: 'teszt-bolt', i: 1_790_000_000, e: 1_790_604_800 })).toString('base64url')}.${'a'.repeat(64)}`
  return rig(t, true, async (r) => {
    await r.call('blue.machineAccounts', true)
    await r.call('blue.credits', true)
    await r.call('blue.stop')
    await r.call('blue.start', 'Munka', 'bolt')
    assert.ok((await r.state()).run!.credits)
    claude(r, 'claude4')
    await fail(r, 'billing_error', 'API Error: 402 Ehhez már nincs elég kredited.')
    await until(t, async () => (await told(r)).some((m) => m.includes('megállt')))
    assert.equal(await trouble(r), 'other')
    assert.equal(existsSync(path.join(r.box, 'again')), false)
  }, { deps: { credits: {
    origin, post: async () => Response.json({ token, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), baseUrl: `${origin}/api/blue/code`, maxOutputTokens: 16_000 }, { status: 201 }),
    onAccountChange: () => () => undefined, onPageLoad: () => () => undefined, spent: () => undefined
  } } })
})
