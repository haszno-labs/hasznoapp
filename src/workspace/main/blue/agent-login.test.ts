import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import type { AgentLoginState } from '../../types'
import { agentLogin } from './agent-login'
import { rig, skip, until } from './rig.test'

function standIn(t: TestContext, script: string, limit?: number) {
  const dir = mkdtempSync(join(tmpdir(), 'blue-login-')), file = join(dir, 'stand-in')
  writeFileSync(file, '#!/bin/sh\n' + script, { mode: 0o700 })
  const login = agentLogin(async () => file, limit)
  t.after(() => { login.dispose(); rmSync(dir, { recursive: true, force: true }) })
  return { login, env: { CLAUDE_CONFIG_DIR: dir, PATH: '/usr/bin:/bin' }, dir }
}

for (const brand of ['console', 'claude'] as const) {
  test(`${brand} uses the selected account for both commands and only accepts a single line`, { skip }, async t => {
    const { login, env } = standIn(t, `
case "$*" in
  'auth login ${brand === 'console' ? '--console' : '--claudeai'}')
    echo 'http://claude.ai/ https://claude.ai.invalid/ https://claude.ai@invalid.test/ https://claude.com/?code=ignored'
    printf 'https://platform.clau'
    echo 'de.com/authorize'
    IFS= read -r line && [ "$line" = sample ] || exit 1
    touch "$CLAUDE_CONFIG_DIR/ok" ;;
  'auth status --json') [ -f "$CLAUDE_CONFIG_DIR/ok" ] && echo '{"loggedIn":true}' ;;
  *) exit 1 ;;
esac`)
    let completed = 0
    await login.start(brand, env, () => { completed++ })
    assert.equal((await login.start('codex', env)).phase, 'failed')
    await until(t, () => login.state().phase === 'waiting')
    assert.equal(login.state().url, 'https://platform.claude.com/authorize')
    for (const bad of ['', 'a\nb', 'a\rb', 'x'.repeat(4097)]) assert.equal(login.paste(bad).phase, 'waiting')
    assert.equal(login.paste('sample').phase, 'checking')
    await until(t, () => login.state().phase === 'done')
    assert.equal(completed, 1)
    assert.equal(login.state().url, undefined)
  })
}

test('a rejected code never appears in the failure or starts a status check', { skip }, async t => {
  const { login, env, dir } = standIn(t, `if [ "$2" = status ]; then touch "$CLAUDE_CONFIG_DIR/checked"; exit 0; fi
echo 'https://claude.ai/authorize'
IFS= read -r line
echo "$line" >&2
exit 1`)
  await login.start('claude', env)
  await until(t, () => login.state().phase === 'waiting')
  login.paste('sample')
  await until(t, () => login.state().phase === 'failed')
  assert.ok(!JSON.stringify(login.state()).includes('sample'))
  assert.equal(existsSync(join(dir, 'checked')), false)
})

test('a successful exit without a confirmed login is a failure', { skip }, async t => {
  const { login, env } = standIn(t, `case "$*" in
    'login'|'auth login --claudeai') exit 0 ;;
    'auth status --json') echo '{"loggedIn":false}' ;;
    *) exit 1 ;;
  esac`)
  for (const brand of ['claude', 'codex'] as const) {
    await login.start(brand, env)
    await until(t, () => login.state().phase === 'failed')
  }
})

test('Codex writes its link to stderr and checks the exit code of login status', { skip }, async t => {
  const { login, dir, env } = standIn(t, `case "$*" in
    login) echo 'https://auth.openai.com/authorize' >&2
      while [ ! -f "$CLAUDE_CONFIG_DIR/ready" ]; do sleep 0.02; done ;;
    'login status') exit 0 ;;
    *) exit 1 ;;
  esac`)
  await login.start('codex', env)
  await until(t, () => login.state().phase === 'waiting')
  assert.equal(login.paste('sample').phase, 'waiting')
  writeFileSync(join(dir, 'ready'), '')
  await until(t, () => login.state().phase === 'done')
})

for (const end of ['cancel', 'dispose', 'timeout'] as const) {
  test(`${end} stops the child and ignores its late exit`, { skip }, async t => {
    const { login, env, dir } = standIn(t, 'echo $$ > "$CLAUDE_CONFIG_DIR/pid"\nexec sleep 30', end === 'timeout' ? 1000 : undefined)
    await login.start('claude', env)
    await until(t, () => existsSync(join(dir, 'pid')))
    const pid = Number(readFileSync(join(dir, 'pid'), 'utf8'))
    if (end !== 'timeout') login[end]()
    await until(t, () => {
      try { process.kill(pid, 0); return false } catch { return true }
    })
    assert.equal(login.state().phase, end === 'timeout' ? 'failed' : 'idle')
  })
}

test('the socket resumes the failed conversation without permission to switch accounts', { skip }, t => rig(t, true, async r => {
  const id = '3c38e808-1286-4701-add1-bfa49ce747ae'
  const dir = join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue')
  const file = join(r.box, 'stand-in')
  writeFileSync(file, `#!/bin/sh
case "$*" in
  'auth login --claudeai') echo 'https://claude.ai/authorize'; IFS= read -r line && [ "$line" = sample ] ;;
  'auth status --json') echo '{"loggedIn":true}' ;;
  '--version') echo '2.1.358' ;;
  *) exit 1 ;;
esac`, { mode: 0o700 })
  r.knobs.claude = file
  const call = (path: string, body?: string): Promise<AgentLoginState> => new Promise((resolve, reject) => {
    request({ socketPath: join(r.box, 'blue', 'control.sock'), method: body === undefined ? 'GET' : 'POST', path, agent: false }, res => {
      let text = ''
      res.setEncoding('utf8').on('data', chunk => { text += chunk }).on('end', () => {
        if (res.statusCode !== 200) return reject(new Error('Sign-in request failed'))
        resolve(JSON.parse(text))
      })
    }).on('error', reject).end(body)
  })
  writeFileSync(join(dir, 'answer.json'), JSON.stringify({ hook_event_name: 'StopFailure', error: 'authentication_failed', session_id: id, transcript_path: join(dir, id + '.jsonl') }))
  writeFileSync(join(dir, 'activity'), 'done')
  await until(t, async () => (await r.state()).trouble === 'signin')
  const status = await call('/signin')
  assert.deepEqual(status.claude, { found: true, signedIn: true })
  assert.deepEqual(status.codex, { found: false, signedIn: false })
  await call('/signin?agent=claude', '')
  await until(t, async () => (await call('/signin?quick=1')).phase === 'waiting')
  await call('/signin/code', 'sample')
  await until(t, async () => !(await r.state()).trouble && existsSync(join(r.box, 'again')))
  const script = readFileSync(join(r.box, 'again'), 'utf8')
  assert.ok(script.includes('--resume ' + id) && !script.includes('--fork-session'))
  assert.match(readFileSync(join(dir, 'task.txt'), 'utf8'), /újra bejelentkezett/)
  assert.ok((await r.state()).run!.messages.some(m => m.text.includes('Újra bejelentkeztél')))
}))
