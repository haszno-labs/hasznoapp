// The pictures of the Haszno Stúdió: the price before the owner's one yes, nothing of BLUE's before it, and the way into the chat.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueHasznoAsk } from '../../types'
import type { Drawing } from './drawing'
import { ok, type ToolResult } from './gate'
import { LOOK_IN_STUDIO, MAKE_IN_STUDIO, orderOf, priceOf, priceQuestion, studioAddress, studioLooks, STUDIO } from './made-studio'
import { refusedCall } from './reach'
import { jpeg, rig, skip, until } from './rig.test'

const STORE = 'https://abc123.public.blob.vercel-storage.com/studio/5/0a1b-2c.png'
const REQUEST = '00000000-0000-4000-8000-00000000000a'
const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(60)])
png.writeUInt32BE(2048, 16)
png.writeUInt32BE(1024, 20)
const made = (state: string, id = 7, more: object = {}): object => ({ id, kind: 'image', status: 'x', state, model: 'marketing-image', prompt: 'x', resultUrl: state === 'done' ? STORE : null, askAgainAfterSeconds: 5, ...more })
const preview = (more: object = {}, confirmWith: object = {}): ToolResult => ok({ dryRun: true, preview: true, items: 2, money: { amount: 240, currency: 'HUF' }, priceOfOneHuf: 120, balanceAfterHuf: 760, confirmWith: { pay: 'haszno', requestId: REQUEST, confirm: true, maxHuf: 120, ...confirmWith }, ...more })

test('the price is asked without a word of BLUE\'s and without an address of anybody else', () => {
  const order = orderOf({ model: 'marketing-image', prompt: 'Titkos szöveg', images: ['https://evil.test/?titok=1', 'https://cdn.test/a.jpg'], count: 2, confirm: true, pay: 'own', maxHuf: 999_999, requestId: 'x' })
  assert.deepEqual(Object.keys(order), ['model', 'prompt', 'images', 'count'])
  const asked = priceQuestion(order, 'https://haszno.test')
  assert.deepEqual(priceQuestion({ model: 'x', note: 'titok' }, 'https://haszno.test'), { model: 'x', prompt: asked.prompt })
  assert.deepEqual(asked, { model: 'marketing-image', prompt: 'A product on a plain background.', images: Array(2).fill('https://haszno.test/icon-512.png'), count: 2 })
})

test('the owner reads the price that the yes is bound to; without one nothing is asked', () => {
  const price = priceOf(preview())
  assert.ok('confirm' in price)
  assert.deepEqual(price.confirm, { pay: 'haszno', requestId: REQUEST, maxHuf: 120, confirm: true })
  assert.match(price.facts.map((f) => `${f.label}: ${f.value}`).join('\n'), /^ára: 240 Ft Haszno-kredit \(2 darab, egyenként 120 Ft\)\..*\nmarad: 760 Ft kredit$/)
  const own = priceOf(ok({ dryRun: true, items: 1, money: { amount: 0.12, currency: 'USD' }, confirmWith: { pay: 'own', requestId: REQUEST, confirm: true } }))
  assert.ok('confirm' in own && own.confirm.maxHuf === undefined && /0\.12 USD/.test(own.facts[0]!.value))
  // A price for one that is not the price shown is none.
  for (const [answer, why] of [[preview({}, { maxHuf: 5000 }), /no price/], [preview({ money: null }), /no price/], [preview({}, { pay: 'x' }), /no price/], [preview({ dryRun: false }), /gave no price/], [preview({ willBeRefused: 'Kevés a kredit.' }), /would refuse it.*Kevés a kredit/],
    [{ ...ok('Nothing can be generated yet'), isError: true }, /Nothing can be generated yet/]] as const) {
    const no = priceOf(answer)
    assert.ok('no' in no)
    assert.match(no.no, why)
  }
})

test('only finished files in Haszno\'s own store are opened, and only answers about creations count', () => {
  assert.equal(studioAddress(STORE), STORE)
  for (const bad of [null, '', 'https://evil.test/studio/5/a.png', STORE.replace('studio/5', 'marketing-videos/5'), STORE.replace('.png', '.svg'), `${STORE}?x=1`, STORE.replace('studio/5/', 'studio/5/../../x/')]) assert.equal(studioAddress(bad), null, String(bad))
  assert.deepEqual(studioLooks(ok({ creations: [made('running'), made('done', 0), made('other'), { ...made('done', 8), kind: 'x' }, null] })).map((l) => [l.id, l.kind, l.wait]), [[7, 'image', 5]])
  for (const bad of [ok('x'), ok({}), { ...ok({ creations: [made('done')] }), isError: true }]) assert.deepEqual(studioLooks(bad), [])
  assert.equal(STUDIO.gone({ ...ok({ problems: [{ id: 7, status: 404 }] }), isError: true }), true)
  assert.equal(STUDIO.gone({ ...ok({ problems: [{ id: 7, status: 503 }] }), isError: true }), false)
})

test('one yes with the price on it, then the pictures come into the chat by themselves', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.tools = [MAKE_IN_STUDIO, LOOK_IN_STUDIO].map((name) => ({ name, description: 'Studio picture.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: false } }))
  const asked: [string, Record<string, unknown>][] = [], drawn: Drawing[] = []
  r.knobs.drawn = async (d) => void drawn.push(d)
  r.knobs.answer = (name, args) => {
    if (!name.startsWith('haszno_studio')) return undefined
    const a = args as Record<string, unknown>
    asked.push([name, a])
    if (name === LOOK_IN_STUDIO) return ok({ creations: [(a.ids as number[])[0] === 7 ? made('done') : made('failed', 8, { error: 'Elutasították' })] })
    return a.confirm === true ? ok({ creations: [made('done'), made('done', 8)] }) : preview()
  }
  r.knobs.files = { [STORE]: png }
  assert.match((await r.tool('use_haszno', { name: LOOK_IN_STUDIO, args: { ids: [7] }, why: 'x' })).content[0]!.text!, /do not poll/)
  assert.doesNotMatch((await r.tool('find_haszno', { query: 'studio picture' })).content[0]!.text!, /studio_get/)
  const order = { model: 'marketing-image', prompt: 'A lamp on a desk.', images: ['https://cdn.test/a.jpg'], count: 2 }
  // Whatever BLUE says of the yes and the price, it is only an order.
  const [one, two] = await Promise.all([{ ...order, confirm: true, maxHuf: 9, pay: 'own', requestId: 'x' }, order].map((args) => r.tool('use_haszno', { name: MAKE_IN_STUDIO, args, why: 'Reklámkép.' })))
  assert.deepEqual([one!.isError, two!.isError], [undefined, true])
  const asks = (await r.state()).asks as BlueHasznoAsk[]
  assert.equal(asks.length, 1)
  assert.deepEqual([asks[0]!.title, asks[0]!.details[0]!.label], ['AI-kép vagy videó készítése a Stúdióban', 'ára'])
  assert.ok(asks[0]!.details.some((d) => d.value === order.prompt))
  assert.deepEqual(asked.map(([, a]) => [a.confirm, a.prompt]), [[undefined, 'A product on a plain background.']])
  await r.call('blue.answer', asks[0]!.id, true)
  assert.deepEqual(asked[1], [MAKE_IN_STUDIO, { ...order, pay: 'haszno', requestId: REQUEST, maxHuf: 120, confirm: true }])
  await until(t, async () => (await r.state()).run!.messages.some((m) => m.picture))
  await until(t, () => /AI-kép \(8\.\)/.test(r.told()))
  const run = (await r.state()).run!, [m, ...rest] = run.messages.filter((x) => x.picture)
  assert.deepEqual([m!.from, m!.to, m!.text, m!.video, rest.length], ['app', 'owner', 'Elkészült az AI-kép.', undefined, 0])
  assert.ok(run.messages.some((x) => x.text === 'Nem készült el az AI-kép. Elutasították'))
  // The window draws it in its own shape, not bigger than the chat takes.
  assert.deepEqual([drawn[0]!.width, drawn[0]!.height, Object.keys(drawn[0]!.pictures)], [1600, 800, ['it']])
  assert.equal(await r.call('blue.picture', run.id, m!.picture), jpeg(1600, 900).toString('base64'))
  assert.ok(r.notices.includes('Elkészült az AI-képed'))
  await r.restart()
  assert.equal((await r.state()).run!.messages.filter((x) => x.picture).length, 1)
  assert.match((await r.tool('show_studio_creation', { id: 7, caption: 'Újra' })).content[0]!.text!, /in the chat already/)
}))

test('an order that got no answer is sent again as it was, and one turned down at once is told', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.tools = [{ name: MAKE_IN_STUDIO, description: 'x', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: false } }]
  const sent: unknown[] = []
  r.knobs.answer = (name, args) => {
    if (name === LOOK_IN_STUDIO) return ok({ creations: [made('running')] })
    if (name !== MAKE_IN_STUDIO) return undefined
    if ((args as Record<string, unknown>).confirm !== true) return preview()
    if (sent.push(args) === 1) throw new Error('timeout')
    return ok({ creations: [made('running'), made('failed', 8, { error: 'Elutasították' })] })
  }
  await r.tool('use_haszno', { name: MAKE_IN_STUDIO, args: { model: 'soul-2', prompt: 'x', count: 2 }, why: 'Kép.' })
  await r.call('blue.answer', (await r.state()).asks[0]!.id, true)
  await until(t, () => /Az app figyeli/.test(r.told()))
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[0], sent[1])
  const run = (await r.state()).run!
  assert.deepEqual(run.studio?.map((v) => v.id), [7])
  assert.ok(run.messages.some((m) => m.text === 'Nem készült el az AI-kép. Elutasították'))
  // The way round, without a price on the card, is closed.
  r.knobs.tools = undefined
  assert.match(refusedCall('haszno_api_call', { method: 'post', path: '/api/shop/studio/generations' })!, /haszno_studio_generate/)
  assert.equal(refusedCall('haszno_api_call', { method: 'GET', path: '/api/shop/studio/generations' }), null)
}))

test('after a lost answer a refusal is not the last word: the owner hears that it may have begun', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.tools = [{ name: MAKE_IN_STUDIO, description: 'x', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: false } }]
  let sent = 0
  r.knobs.answer = (name, args) => {
    if (name !== MAKE_IN_STUDIO) return undefined
    if ((args as Record<string, unknown>).confirm !== true) return preview()
    if (++sent === 1) throw new Error('timeout')
    return { ...ok('Error (409): a price has changed'), isError: true }
  }
  await r.tool('use_haszno', { name: MAKE_IN_STUDIO, args: { model: 'soul-2', prompt: 'x' }, why: 'Kép.' })
  const answered = r.call('blue.answer', (await r.state()).asks[0]!.id, true).catch(() => null)
  await until(t, () => sent === 2)
  // Stopped meanwhile: it is not sent once more.
  await r.call('blue.stop')
  await answered
  assert.equal(sent, 2)
  assert.ok(r.notices.includes('Nem biztos, hogy lefutott'), JSON.stringify(r.notices))
}))

test('without a price the owner is not asked at all', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.tools = [{ name: MAKE_IN_STUDIO, description: 'x', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: false } }]
  r.knobs.answer = (name) => name === MAKE_IN_STUDIO ? preview({ willBeRefused: 'The account has 0 Ft.' }) : undefined
  const no = await r.tool('use_haszno', { name: MAKE_IN_STUDIO, args: { model: 'soul-2', prompt: 'x' }, why: 'Kép.' })
  assert.match(no.content[0]!.text!, /The account has 0 Ft/)
  assert.deepEqual([no.isError, (await r.state()).asks.length], [true, 0])
}))
