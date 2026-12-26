import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  diffConversations,
  diffOrders,
  messageNotes,
  nextDelay,
  noteButtons,
  orderNotes,
  parseConversations,
  parseOrders,
  readyLabels,
  totalUnread,
} from './notifications-core'

test('nextDelay: 60 s base, doubling, capped at 5 min', () => {
  assert.equal(nextDelay(0), 60_000)
  assert.equal(nextDelay(1), 120_000)
  assert.equal(nextDelay(2), 240_000)
  assert.equal(nextDelay(3), 300_000)
  assert.equal(nextDelay(50), 300_000)
})

test('diffOrders: baseline yields nothing, then only new ids', () => {
  const a = [{ id: 1 }, { id: 2 }]
  const base = diffOrders(null, a)
  assert.equal(base.fresh.length, 0)
  const next = diffOrders(base.seen, [...a, { id: 3, customerName: 'Kiss Pál', totalGross: 12990 }])
  assert.deepEqual(next.fresh.map((o) => o.id), [3])
})

test('orderNotes: single, summary above 3, empty', () => {
  assert.deepEqual(orderNotes([]), [])
  const one = orderNotes([{ id: 3, externalId: 'A-1', customerName: 'Kiss Pál', totalGross: 12990 }])
  assert.equal(one.length, 1)
  assert.match(one[0].title, /Új rendelés: A-1/)
  assert.match(one[0].body, /Kiss Pál/)
  assert.equal(orderNotes([{ id: 1 }, { id: 2 }, { id: 3 }]).length, 3)
  const many = orderNotes([1, 2, 3, 4, 5].map((id) => ({ id })))
  assert.equal(many.length, 1)
  assert.equal(many[0].title, '5 új rendelés')
})

const conv = (id: number, unread: number, at: string, mine = false) => ({
  id, unread, lastMessageAt: at, counterpartName: 'Vevő ' + id, lastBody: 'Szia', lastMine: mine,
})

test('diffConversations: baseline silent; new incoming message detected; own message ignored', () => {
  const base = diffConversations(null, [conv(1, 2, 't1')])
  assert.equal(base.fresh.length, 0)
  assert.equal(diffConversations(base.seen, [conv(1, 2, 't1')]).fresh.length, 0)
  assert.deepEqual(diffConversations(base.seen, [conv(1, 3, 't2'), conv(2, 1, 't9')]).fresh.map((c) => c.id), [1, 2])
  assert.equal(diffConversations(base.seen, [conv(1, 0, 't2', true)]).fresh.length, 0)
})

test('messageNotes: summary above 3, totalUnread sums', () => {
  const list = [1, 2, 3, 4].map((i) => conv(i, 2, 't'))
  const n = messageNotes(list)
  assert.equal(n.length, 1)
  assert.equal(n[0].title, '8 új üzenet')
  assert.equal(totalUnread(list), 8)
  assert.equal(messageNotes([conv(1, 1, 't')])[0].route, '/app/uzenetek')
})

test('parsers reject wrong shapes', () => {
  assert.equal(parseOrders({}), null)
  assert.equal(parseConversations([]), null)
  assert.deepEqual(parseOrders([{ id: 'x' }, { id: 4, externalId: 'E' }])?.map((o) => o.id), [4])
  assert.equal(parseConversations({ conversations: [{ id: 1, unread: 2, lastMessageAt: 't', counterpart: { name: 'N' }, lastMessage: { body: 'b', mine: false } }] })?.[0].unread, 2)
})

test('readyLabels: only a finished label, only from the label route of this site', () => {
  const origin = 'https://haszno.com'
  const plan = (orderId: number, label: object) => ({ orderId, steps: { label } })
  const url = (id: number) => `/api/fulfilment/orders/${id}/label/download`
  assert.deepEqual([...readyLabels({ orders: [
    plan(1, { state: 'done', labelUrl: url(1) }), plan(2, { state: 'ready', labelUrl: url(2) }), plan(3, { state: 'done' }),
    plan(4, { state: 'done', labelUrl: 'https://evil.example' + url(4) }), plan(5, { state: 'done', labelUrl: '/api/orders/5/cancel' }), null
  ] }, origin)], [[1, origin + url(1)]])
  assert.equal(readyLabels(null, origin).size, 0)
  assert.equal(readyLabels({ error: 'x' }, origin).size, 0)
})

test('the label button of a notification prints once, however often it is pressed; „Megnyitás” opens every time', () => {
  const done: string[] = []
  const act = { open: () => void done.push('open'), label: (url: string) => void done.push(url) }
  const [open, print, ...more] = noteButtons('https://haszno.com/l', true, act)
  assert.deepEqual([open![0], print![0], more.length], ['Megnyitás', 'Címke nyomtatása', 0])
  print![1](); print![1](); open![1](); print![1](); open![1]()
  assert.deepEqual(done, ['https://haszno.com/l', 'open', 'open'])
  assert.equal(noteButtons('https://haszno.com/l', false, act)[1]![0], 'Címke letöltése')
  assert.equal(noteButtons(undefined, true, act).length, 1)
})
