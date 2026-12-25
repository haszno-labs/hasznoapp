import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAccountUsage, parseAccountUsage, withUsage } from './accounts'

const row = (account: string, more = {}) => ({ provider: 'claude', account, keyName: 'x', fiveHour: { usedPct: 100, resetsAt: '2026-12-25T12:00:00.000Z' }, weekly: null, reportedAt: '2026-12-25T10:00:00.000Z', ...more })

test('the usage is read by account, and anything else is left out', () => {
  const found = parseAccountUsage({ usage: [row('claude4'), row(''), row('claude5', { fiveHour: null }), row('x', { provider: 'codex' }), null] })
  assert.deepEqual([...found], [['claude4', { provider: 'claude', state: 'limited', plan: null, windows: [{ label: '5 óra', usedPct: 100, resetsAt: '2026-12-25T12:00:00.000Z' }], measuredAt: '2026-12-25T10:00:00.000Z' }]])
  for (const bad of [null, [], {}, { usage: 'x' }]) assert.equal(parseAccountUsage(bad).size, 0)
})

test('asked once a minute, again for another key, and a failure is only unknown', async () => {
  const asked: string[] = []
  let [token, at, answer]: [string | null, number, () => Response] = ['a', 0, () => Response.json({ usage: [row('claude4')] })]
  const get = createAccountUsage({ origin: 'https://haszno.test', token: () => token, now: () => at, fetch: (async (url: string, init: RequestInit) => {
    asked.push(`${url} ${(init.headers as Record<string, string>).authorization}`)
    return answer()
  }) as typeof fetch })
  await get()
  assert.equal((await get()).size, 1)
  assert.deepEqual(asked, ['https://haszno.test/api/auth/ai-usage Bearer a'])
  token = 'b'
  answer = () => new Response('', { status: 401 })
  assert.equal((await get()).size, 0)
  at = 60_000
  answer = () => { throw new Error('offline') }
  assert.equal((await get()).size, 0)
  token = null
  assert.equal((await get()).size, 0)
  assert.equal(asked.length, 3)
})

test('two names of one login have one plan, by the newest report', () => {
  const usage = parseAccountUsage({ usage: [row('claude4'), row('claude5', { fiveHour: { usedPct: 30, resetsAt: null }, reportedAt: '2026-12-25T08:00:00.000Z' }), row('claude6', { fiveHour: { usedPct: 5, resetsAt: null } })] })
  const all = withUsage([{ name: 'claude4' }, { name: 'claude5', sameLoginAs: 'claude4' }, { name: 'claude6' }, { name: 'claude7' }], usage)
  assert.deepEqual(all.map((a) => a.usage?.windows[0]!.usedPct), [100, 100, 5, undefined])
})
