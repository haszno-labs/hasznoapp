import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLogin } from './login'
import { plain } from './text'

const noop = (): void => {}

test('the picker shows both logins and keeps the code out of the visible rows', async () => {
  const paths: string[] = []
  let received = false
  const login = createLogin(async (_method, path, body) => {
    paths.push(path)
    if (path === '/signin') return JSON.stringify({ phase: 'idle', claude: { found: true, signedIn: false }, codex: { found: true, signedIn: true } })
    if (path === '/signin/code') { received = body === 'sample'; return JSON.stringify({ phase: 'done' }) }
    return JSON.stringify({ phase: 'waiting', brand: 'console', url: 'https://console.anthropic.com/' })
  }, noop, noop, noop)
  const rows = (): string[] => login.view(80, 20)!.rows.map(plain)
  login.open()
  await Promise.resolve()
  assert.match(rows()[0]!, /Claude \(előfizetés\) +nincs bejelentkezve/)
  assert.match(rows()[2]!, /Codex \(ChatGPT\) +bejelentkezve/)
  login.press({ name: 'down' })
  login.press({ name: 'enter' })
  await Promise.resolve()
  login.press({ paste: 'sample' })
  const visible = rows().join('')
  login.press({ name: 'enter' })
  await Promise.resolve()
  assert.ok(visible.includes('••••••') && !visible.includes('sample'))
  assert.ok(received)
  assert.deepEqual(paths, ['/signin', '/signin?agent=console', '/signin/code'])
  assert.equal(login.view(80, 20), null)
})

test('Codex ignores pasted words and Esc cancels the sign-in', async () => {
  const paths: string[] = []
  const login = createLogin(async (_method, path) => {
    paths.push(path)
    return JSON.stringify({ phase: 'waiting', brand: 'codex' })
  }, noop, noop, noop)
  login.open('codex')
  await Promise.resolve()
  login.press({ paste: 'sample' })
  login.press({ name: 'enter' })
  login.press({ name: 'esc' })
  assert.deepEqual(paths, ['/signin?agent=codex', '/signin/cancel'])
  assert.equal(login.view(80, 20), null)
})

test('an older app needs an update', async () => {
  const errors: string[] = []
  const login = createLogin(async () => { throw Object.assign(new Error(), { status: 404 }) }, noop, noop, text => errors.push(text))
  login.open('claude')
  await Promise.resolve()
  assert.deepEqual(errors, ['Frissítsd a Haszno appot.'])
})
