import assert from 'node:assert/strict'
import { test } from 'node:test'
import { creditLines, creditNumber, onDay, parseCredits, usedPct, type CreditState } from './credits'
import { CREDIT_PAGE, installCredits } from './main/credits'

const plain = (n: string): string => n.replace(/\s/g, ' ')
const c = (over: Partial<CreditState> = {}): CreditState => ({ total: 93_240, monthly: null, used: 6_760, ...over })

test("haszno.com's answer is read, and anything else is no credit", () => {
  assert.deepEqual(parseCredits({ monthly: null, bought: 93_240, total: 93_240, period: { used: 6_760, since: '2026-11-28T00:00:00.000Z' } }), c())
  // An older server without `period`: the number without a circle.
  assert.deepEqual(parseCredits({ monthly: { granted: 100, left: 5, renewsAt: null }, bought: 0, total: 5 }), { total: 5, monthly: { renewsAt: null }, used: null })
  assert.equal(parseCredits({ monthly: { renewsAt: 'soon' }, total: 5 })?.monthly?.renewsAt, null)
  for (const v of [null, [], 'x', {}, { total: '5', monthly: null }, { total: NaN, monthly: null }, { total: 5 }]) assert.equal(parseCredits(v), null)
})

test('the percent: 1 at the first credit used, 100 only when none is left', () => {
  const pct = (used: number | null, total: number): number | null => usedPct({ used, total, monthly: null })
  assert.deepEqual([pct(6_760, 93_240), pct(1, 99_999), pct(99_999, 1), pct(5, 0), pct(0, 5), pct(0, 0), pct(null, 5)], [7, 1, 99, 100, 0, null, null])
})

test('the words are those of the website', () => {
  assert.equal(plain(creditNumber(93_240)), '93 240')
  assert.equal(plain(creditNumber(1_500)), '1 500')
  assert.deepEqual(creditLines(c()), ['30 nap alatt 7% fogyott el, 93% megvan'])
  assert.deepEqual(creditLines(c({ used: null })), ['BLUE-ra, reelsre és az Adat-APIra'])
  const month = (renewsAt: string | null): string[] => creditLines(c({ total: 17_000, used: 88_000, monthly: { renewsAt } }))
  assert.deepEqual(month(new Date(2027, 0, 8, 12).toISOString()), ['84% elfogyott, 16% megvan', 'A havi rész jan. 8-án újul meg'])
  assert.equal(month(null)[1], 'A csomagod díja még nincs rendezve')
  assert.deepEqual([1, 5, 27, 30].map((d) => onDay(new Date(2027, 0, d, 12).toISOString())), ['jan. 1-jén', 'jan. 5-én', 'jan. 27-én', 'jan. 30-án'])
})

function rig() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>(), answers: ((r: Response) => void)[] = [], asked: string[] = [], pages: string[] = [], sent: unknown[][] = []
  let account = (): void => undefined, load = (): void => undefined, at = 0
  const { dispose } = installCredits({ handle: (k, fn) => void handlers.set(k, fn), send: (...a) => void sent.push(a) }, {
    get: (path) => { asked.push(path); return new Promise((done) => answers.push(done)) },
    openPage: (p) => void pages.push(p), onAccountChange: (l) => { account = l; return () => { account = () => undefined } },
    onPageLoad: (l) => { load = l; return () => { load = () => undefined } }, now: () => at
  })
  const get = (refresh = false) => handlers.get('credits.get')!(refresh) as Promise<CreditState | null>
  const answer = (i: number, total: number, status = 200): void => answers[i]!(Response.json({ monthly: null, total }, { status }))
  return { get, answer, asked, pages, sent, dispose, open: () => handlers.get('credits.open')!(), account: () => account(), load: () => load(), pass: (ms: number) => { at += ms } }
}

test('one question at a time, and a fresh answer is used again', async () => {
  const r = rig(), both = [r.get(), r.get()]
  r.answer(0, 10)
  assert.deepEqual((await Promise.all(both)).map((x) => x?.total), [10, 10])
  await r.get()
  assert.deepEqual(r.asked, ['/api/blue/cloud/credits'])
  const again = r.get(true)
  r.answer(1, 9)
  assert.equal((await again)?.total, 9)
  r.pass(29_999)
  await r.get()
  assert.equal(r.asked.length, 2)
  r.pass(1)
  const later = r.get()
  r.answer(2, 8)
  assert.equal((await later)?.total, 8)
})

test('an answer for the account that was signed in before is never shown', async () => {
  const r = rig(), before = r.get()
  r.account()
  assert.deepEqual(r.sent, [['credits.changed', true]])
  r.answer(0, 10)
  await new Promise(setImmediate)
  r.answer(1, 5)
  assert.equal((await before)?.total, 5)
  // Another shop of the same account: the page loads again.
  r.load()
  assert.deepEqual(r.sent[1], ['credits.changed', false])
  const shop = r.get()
  r.answer(2, 3)
  assert.equal((await shop)?.total, 3)
})

test('who may not see it gets nothing; a failure is told to everyone who waited, and asks no more by itself', async () => {
  for (const status of [401, 403, 404]) {
    const r = rig(), got = r.get()
    r.answer(0, 10, status)
    assert.equal(await got, null)
  }
  const r = rig(), waiting = [r.get(), r.get(), r.get()]
  r.answer(0, 10, 500)
  for (const got of waiting) await assert.rejects(got, /nem olvasható/)
  await assert.rejects(r.get())
  assert.equal(r.asked.length, 1)
  const next = r.get(true)
  r.answer(1, 7)
  assert.equal((await next)?.total, 7)
  await r.open()
  assert.deepEqual(r.pages, [CREDIT_PAGE])
  r.dispose()
  r.account()
  assert.deepEqual(r.sent, [])
})
