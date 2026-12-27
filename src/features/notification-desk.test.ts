import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDesk, type Answer } from './notification-desk'
import type { Note } from './notifications-core'
import { DEFAULT_SETTINGS, parseSettings, type Settings } from './settings'

const ORDERS = '/api/orders', CHAT = '/api/chat/conversations', STUCK = '/api/orders/dispatch-delay/alerts', RETURNS = '/api/returns', STOCK = '/api/restock', PAYMENT = '/api/billing/subscription', ME = '/api/auth/me'
const order = (id: number, status = 'new') => ({ id, externalId: `sc:4:${1000 + id}`, customerName: 'Kiss Pál', totalGross: 12_990, status })
const chat = (unread: number, at: string) => ({ id: 1, unread, lastMessageAt: at, counterpart: { name: 'Nagy Éva' }, lastMessage: { body: 'Mikor jön?', mine: false } })

/** A shop with a clock; every minute the desk looks once, as the app does. */
function shop(start = new Date(2026, 11, 24, 12), kept: unknown = null) {
  const s = {
    now: start.getTime(), me: { id: 7, shopId: 1 }, settings: { ...DEFAULT_SETTINGS } as Settings, shown: [] as Note[], badge: -1, asked: [] as string[], watching: false, kept,
    orders: [order(1), order(2)], chats: [chat(0, 'a')], stuck: [] as unknown[], returns: [] as unknown[], stock: [] as unknown[], stores: [] as unknown[], payment: { status: 'active' } as object,
    status: {} as Record<string, number>, onAsk: (_path: string): void => undefined
  }
  const desk = createDesk({
    settings: () => s.settings,
    async get(path): Promise<Answer> {
      const at = path.split('?')[0]!
      s.asked.push(at)
      s.onAsk(at)
      const status = s.status[at] ?? 200
      const json = { [ME]: s.me, [ORDERS]: s.orders.map((o) => ({ ...o, shopId: s.me.shopId })), [CHAT]: { conversations: s.chats }, [STUCK]: s.stuck, [RETURNS]: s.returns, [STOCK]: { items: s.stock, stores: s.stores }, [PAYMENT]: s.payment }[at]
      return { status, json: status === 200 ? json : null }
    },
    watching: () => s.watching,
    show: (notes) => void s.shown.push(...notes),
    setBadge: (n) => { s.badge = n },
    now: () => new Date(s.now),
    keep: { read: () => s.kept, write: (k) => { s.kept = k && JSON.parse(JSON.stringify(k)) } }
  })
  return {
    s, desk,
    async minutes(n: number) { for (let i = 0; i < n; i++) { s.now += 60_000; await desk.poll() } },
    /** The app is started again, with what it kept. */
    again(at: Date) { const next = shop(at, s.kept); Object.assign(next.s, { ...s, now: at.getTime(), shown: [], asked: [], settings: { ...s.settings } }); return next },
    times: (path: string): number => s.asked.filter((p) => p === path).length,
    /** Asleep until then, one look after waking. */
    async sleepUntil(t: Date) { s.now = t.getTime(); await desk.poll() },
    titles: () => s.shown.splice(0).map((n) => n.title)
  }
}

test('nothing on the first look, then what is new, with the address of the order', async () => {
  const t = shop()
  await t.desk.poll()
  assert.deepEqual(t.titles(), [])
  t.s.orders = [order(3), ...t.s.orders]
  t.s.chats = [chat(2, 'b')]
  await t.minutes(1)
  assert.deepEqual(t.s.shown.map((n) => [n.title, n.route, n.orderId]), [['Új rendelés: 1003', '/app/rendelesek#order-detail-3', 3], ['Új üzenet: Nagy Éva', '/app/uzenetek', undefined]])
  assert.equal(t.s.badge, 2)
  t.titles()
  await t.minutes(3)
  assert.deepEqual(t.titles(), [])
})

test('the app in front of the user is enough', async () => {
  const t = shop()
  await t.desk.poll()
  t.s.watching = true
  t.s.orders = [order(3), ...t.s.orders]
  await t.minutes(1)
  t.s.watching = false
  await t.minutes(1)
  assert.deepEqual(t.titles(), [])
})

test('a failed order is told once, also when it fails at once; an old one that moves up into the list is no news', async () => {
  const t = shop()
  t.s.orders = [order(3), order(2)]
  await t.desk.poll()
  t.s.orders = [order(5, 'error'), order(3, 'error'), order(2)]
  await t.minutes(1)
  assert.deepEqual(t.titles(), ['Hibás rendelés: 1005', 'Hibás rendelés: 1003'])
  // 5 is deleted: 1, which failed long ago, is in the list again.
  t.s.orders = [order(3, 'error'), order(2), order(1, 'error')]
  await t.minutes(2)
  assert.deepEqual(t.titles(), [])
  t.s.settings.notifyFailedOrders = false
  t.s.orders = [order(6, 'error'), ...t.s.orders]
  await t.minutes(1)
  assert.deepEqual(t.titles(), ['Új rendelés: 1006'])
})

test('another shop of the same account: what it has is not news', async () => {
  // With orders in both, with none in one of them, and with no order news at all.
  for (const [orders, on] of [[[order(90, 'error'), order(80), order(1)], true], [[], true], [[order(90, 'error')], false]] as const) {
    const t = shop()
    t.s.settings.notifyOrders = t.s.settings.notifyFailedOrders = on
    await t.minutes(3)
    t.s.me.shopId = 2
    t.s.orders = [...orders]
    t.s.chats = [chat(3, 'z')]
    t.s.returns = [{ id: 7, status: 'pending' }]
    t.s.stock = [{ id: 'p9', name: 'Tea', stock: 1 }]
    await t.minutes(5 * 60)
    assert.deepEqual(t.titles(), [])
    t.s.orders = [order(91), ...t.s.orders]
    t.s.chats = [chat(4, 'zz')]
    await t.minutes(1)
    assert.deepEqual(t.titles(), on ? ['Új rendelés: 1091', 'Új üzenet: Nagy Éva'] : ['Új üzenet: Nagy Éva'])
  }
})

test('another shop is chosen while the rarer kinds are asked for', async () => {
  const t = shop()
  await t.minutes(5)
  t.s.onAsk = (path) => {
    if (path !== STUCK) return
    t.s.me.shopId = 2
    t.s.returns = [{ id: 7, status: 'pending' }]
  }
  await t.minutes(30)
  assert.deepEqual(t.titles(), [])
})

test('the orders say which shop it is: nobody is asked for it every minute', async () => {
  const t = shop()
  await t.minutes(60)
  assert.equal(t.times(ME), 1)
})

test('two orders saved in the other order: the lower number is news too', async () => {
  const t = shop()
  t.s.orders = [order(12), order(10)]
  await t.desk.poll()
  t.s.orders = [order(12), order(11), order(10)]
  await t.minutes(2)
  assert.deepEqual(t.titles(), ['Új rendelés: 1011'])
})

test('a night with more orders than the list holds is not another shop', async () => {
  const t = shop()
  await t.minutes(2)
  t.s.orders = Array.from({ length: 50 }, (_, i) => order(100 - i))
  await t.sleepUntil(new Date(2026, 11, 25, 9))
  assert.deepEqual(t.titles(), ['50 új rendelés'])
})

test('the rarer kinds: every ten minutes, stock every four hours, nothing at first', async () => {
  const t = shop()
  t.s.returns = [{ id: 1, status: 'pending' }]
  t.s.stock = [{ id: 'p1', name: 'Kávé', stock: 2, daysLeft: 3 }]
  await t.minutes(31)
  assert.deepEqual(t.titles(), [])
  assert.deepEqual([ORDERS, RETURNS, STUCK, PAYMENT, STOCK].map(t.times), [31, 4, 4, 4, 1])
  t.s.returns = [{ id: 2, status: 'pending' }, { id: 3, status: 'refunded' }, ...t.s.returns]
  t.s.stuck = [{ id: 9, orderId: 2, externalId: 'sc:4:1002', supplierName: 'Acme Kft.', deadlineHours: 24, resolved: false }]
  t.s.stock = [{ id: 'p2', name: 'Tea', stock: 0, daysLeft: 0 }, ...t.s.stock]
  await t.minutes(4 * 60)
  assert.deepEqual(t.s.shown.map((n) => [n.title, n.route]).sort(), [
    ['Elakadt rendelés: 1002', '/app/rendelesek#order-detail-2'], ['Elfogyott: Tea', '/app/utanrendeles'], ['Új visszaküldési kérelem', '/app/visszaruk']
  ])
  assert.equal(t.s.shown.find((n) => n.title.startsWith('Elakadt'))!.body, 'Acme Kft. még nem adta fel. A határidő 24 óra volt.')
  t.titles()
  // Away and back at once is the same product, after two days it ran out again.
  const [tea, ...others] = t.s.stock
  t.s.stock = others
  await t.minutes(4 * 60)
  t.s.stock = [tea!, ...others]
  await t.minutes(4 * 60)
  assert.deepEqual(t.titles(), [])
  t.s.stock = others
  await t.minutes(30 * 60)
  t.s.stock = [tea!, ...others]
  await t.minutes(4 * 60)
  assert.deepEqual(t.titles(), ['Elfogyott: Tea'])
})

test('stock is asked for a few times a day, also when the app is started over and over', async () => {
  let t = shop(new Date(2026, 11, 24, 0))
  t.s.settings.quietHours = '22-7'
  let asked = 0
  for (let hour = 0; hour < 24; hour++) {
    await t.minutes(60)
    asked += t.times(STOCK)
    t = t.again(new Date(t.s.now))
  }
  assert.ok(asked >= 3 && asked <= 6, String(asked))
  const night = shop(new Date(2026, 11, 24, 22, 30))
  night.s.settings.quietHours = '22-7'
  await night.minutes(8 * 60)
  assert.equal(night.times(STOCK), 0)
})

test('a store that could not be read, or was taken off, makes no product news', async () => {
  const t = shop()
  const own = [{ id: 'p1', name: 'Kávé', stock: 2 }, { id: 'p2', name: 'Tea', stock: 1 }]
  t.s.stores = [{ id: 4, readAt: '2026-12-24T08:00:00Z' }]
  t.s.stock = [{ id: 's4:kave', name: 'Kávé', stock: 2 }]
  await t.minutes(5)
  // Not read this time: the shop's own products come back under their own ids.
  t.s.stores = [{ id: 4, readAt: null }]
  t.s.stock = own
  await t.minutes(8 * 60)
  assert.deepEqual(t.titles(), [])
  t.s.stores = [{ id: 4, readAt: '2026-12-24T18:00:00Z' }]
  t.s.stock = [{ id: 's4:kave', name: 'Kávé', stock: 2 }, { id: 's4:cukor', name: 'Cukor', stock: 0 }]
  await t.minutes(4 * 60)
  assert.deepEqual(t.titles(), ['Elfogyott: Cukor'])
  t.s.stores = []
  t.s.stock = own
  await t.minutes(4 * 60)
  assert.deepEqual(t.titles(), [])
})

test('more stuck orders than the list holds: a solved one lets an old one in, and that is no news', async () => {
  const t = shop()
  const all = Array.from({ length: 130 }, (_, i) => ({ id: 500 - i, orderId: 500 - i, externalId: String(500 - i), resolved: false }))
  t.s.stuck = all.slice(0, 100)
  await t.minutes(12)
  t.s.stuck = all.slice(3, 103)
  await t.minutes(10)
  assert.deepEqual(t.titles(), [])
  t.s.stuck = [{ id: 501, orderId: 501, externalId: '501', resolved: false }, ...all.slice(4, 103)]
  await t.minutes(10)
  assert.deepEqual(t.titles(), ['Elakadt rendelés: 501'])
})

test('an unpaid plan is told also when it was so from the start, once for each period, over restarts and shops', async () => {
  const due = 'Nem érkezett meg a Haszno-előfizetésed díja'
  let t = shop()
  const unpaid = (days: number) => ({ status: 'past_due', paidThroughAt: new Date(2026, 11, 24 - days).toISOString() })
  t.s.payment = unpaid(3)
  // In front of the user it is not surely seen: it waits until the app is not.
  t.s.watching = true
  await t.minutes(20)
  t.s.watching = false
  await t.minutes(11)
  assert.deepEqual(t.s.shown.map((n) => [n.title, n.route]), [[due, '/app/dijak']])
  t.titles()
  await t.minutes(60)
  t = t.again(new Date(2026, 11, 29, 9))
  await t.minutes(60)
  assert.deepEqual(t.titles(), [])
  t.s.payment = unpaid(1)
  await t.minutes(11)
  assert.deepEqual(t.titles(), [due])
  t.s.me.shopId = 2
  await t.minutes(15)
  assert.deepEqual(t.titles(), [due])
  // Practice shops and paid ones have nothing to tell.
  for (const payment of [{ ...unpaid(3), demo: true }, { status: 'active', paidThroughAt: unpaid(3).paidThroughAt }, { status: 'past_due' }]) {
    const other = shop()
    other.s.payment = payment
    await other.minutes(15)
    assert.deepEqual(other.titles(), [])
  }
})

test('the hour in which the card is charged is not an unpaid subscription', async () => {
  const t = shop()
  await t.minutes(1)
  t.s.payment = { status: 'past_due', paidThroughAt: new Date(t.s.now).toISOString() }
  await t.minutes(5 * 60)
  assert.deepEqual(t.titles(), [])
  await t.minutes(75)
  assert.deepEqual(t.titles(), ['Nem érkezett meg a Haszno-előfizetésed díja'])
})

test('a kind this account may not read rests until the next sign-in; an error of the server does not count', async () => {
  const t = shop()
  t.s.status = { [RETURNS]: 403, [STOCK]: 404, [STUCK]: 500 }
  await t.minutes(61)
  assert.deepEqual([RETURNS, STOCK, STUCK].map(t.times), [1, 1, 7])
  t.s.status = {}
  t.s.me.id = 8
  t.desk.accountChanged(8)
  await t.minutes(1)
  assert.deepEqual([RETURNS, STOCK].map(t.times), [2, 2])
  assert.deepEqual(t.titles(), [])
})

test('signed out: no more questions than the two, and the next sign-in starts fresh', async () => {
  const t = shop()
  await t.minutes(2)
  t.s.asked = []
  t.s.status = { [ORDERS]: 401, [CHAT]: 401 }
  assert.equal(await t.desk.poll(), false)
  t.s.now += 60 * 60_000
  await t.desk.poll()
  assert.deepEqual(t.s.asked, [ORDERS, CHAT, ORDERS, CHAT])
  assert.equal(t.s.badge, 0)
  t.s.status = {}
  t.s.orders = [order(50), ...t.s.orders]
  await t.minutes(1)
  assert.deepEqual(t.titles(), [])
})

test('a kind that is off is not asked for, and what came meanwhile is no news when it is on again', async () => {
  const t = shop()
  t.s.settings.notifyReturns = false
  t.s.settings.notifyOrders = t.s.settings.notifyFailedOrders = false
  await t.minutes(12)
  assert.deepEqual([t.s.asked.includes(RETURNS), t.s.asked.includes(ORDERS), t.s.asked.includes(CHAT)], [false, false, true])
  t.s.returns = [{ id: 1, status: 'pending' }]
  t.s.orders = [order(3), ...t.s.orders]
  t.s.settings.notifyReturns = t.s.settings.notifyOrders = true
  await t.minutes(12)
  assert.deepEqual(t.titles(), [])
  // The badge does not depend on the kind.
  t.s.settings.notifyMessages = false
  t.s.chats = [chat(4, 'c')]
  await t.minutes(1)
  assert.deepEqual([t.titles(), t.s.badge], [[], 4])
})

test('quiet hours: counted, not shown, and one summary at their end; the badge goes on', async () => {
  const t = shop(new Date(2026, 11, 24, 21, 30))
  t.s.settings.quietHours = '22-7'
  await t.minutes(31)
  t.s.asked = []
  t.s.orders = [order(3), ...t.s.orders]
  t.s.chats = [chat(1, 'b')]
  await t.minutes(1)
  t.s.orders = [order(5), order(4), ...t.s.orders]
  t.s.chats = [chat(2, 'c')]
  // Also with the window open in front: nobody may be there.
  t.s.watching = true
  await t.minutes(8 * 60)
  assert.deepEqual([t.titles(), t.s.badge], [[], 2])
  assert.equal(t.s.asked.includes(STOCK), false)
  t.s.returns = [{ id: 1, status: 'pending' }]
  await t.minutes(60)
  assert.deepEqual(t.s.shown.map(({ title, body, route }) => [title, body, route]), [['Amíg csend volt', '3 új rendelés, 2 üzenet, 1 visszaküldési kérelem', '/app']])
  t.titles()
  t.s.watching = false
  await t.minutes(30)
  assert.deepEqual(t.titles(), [])
  assert.deepEqual((t.s.kept as { counts: object }).counts, {})
})

test('asleep at the end of the quiet hours, or all through them: the summary comes on waking', async () => {
  for (const asleepFrom of [new Date(2026, 11, 24, 21, 0), new Date(2026, 11, 24, 23, 0)]) {
    const t = shop(new Date(2026, 11, 24, 20, 30))
    t.s.settings.quietHours = '22-7'
    await t.minutes(5)
    await t.sleepUntil(asleepFrom)
    t.s.orders = [order(3), ...t.s.orders]
    await t.sleepUntil(new Date(2026, 11, 25, 9, 12))
    assert.deepEqual(t.s.shown.map(({ title, body, route }) => [title, body, route]), [['Amíg csend volt', '1 új rendelés', '/app/rendelesek']])
    t.titles()
    t.s.orders = [order(4), ...t.s.orders]
    await t.minutes(1)
    assert.deepEqual(t.titles(), ['Új rendelés: 1004'])
  }
})

test('a restart in the night loses nothing: what was counted, and what came while the rarer kinds rested', async () => {
  const before = shop(new Date(2026, 11, 24, 21))
  before.s.settings.quietHours = '22-7'
  before.s.returns = [{ id: 1, status: 'pending' }]
  before.s.stock = [{ id: 's4:Kávé "250 g"', name: 'Kávé', stock: 2 }]
  await before.minutes(2 * 60)
  before.s.orders = [order(3), ...before.s.orders]
  before.s.returns = [{ id: 2, status: 'pending' }, ...before.s.returns]
  before.s.stock = [{ id: 'p5', name: 'Tea', stock: 0 }, ...before.s.stock]
  await before.minutes(4 * 60)
  const after = before.again(new Date(2026, 11, 25, 3))
  after.desk.accountChanged(7)
  await after.minutes(5 * 60)
  assert.deepEqual(after.s.shown.map((n) => [n.title, n.body]), [['Amíg csend volt', '1 új rendelés, 1 visszaküldési kérelem, 1 fogyó termék']])
  // Numbers and the names of the kinds, no more.
  assert.match(JSON.stringify(before.s.kept), /^[\d{}[\],:"a-zA-Z]*$/)
  assert.deepEqual([...new Set(JSON.stringify(before.s.kept).match(/[a-zA-Z]+/g))].sort(), ['account', 'at', 'counts', 'due', 'orders', 'owner', 'payment', 'returns', 'scope', 'seen', 'shop', 'slow', 'stock', 'stuckOrders', 'told'])
  // A weekend later it is no news.
  const late = before.again(new Date(2026, 11, 28, 9))
  await late.minutes(20)
  assert.deepEqual(late.titles(), [])
})

test('the counts of the night are only for the account and the shop they are of', async () => {
  const before = shop(new Date(2026, 11, 24, 23))
  before.s.settings.quietHours = '22-7'
  await before.minutes(1)
  before.s.orders = [order(3), ...before.s.orders]
  await before.minutes(1)
  for (const [me, told] of [[{ id: 7, shopId: 1 }, ['Amíg csend volt']], [{ id: 9, shopId: 1 }, []], [{ id: 7, shopId: 2 }, []]] as const) {
    // Nobody has said yet who is signed in, and at first the server does not either.
    const after = before.again(new Date(2026, 11, 25, 9))
    after.s.me = { ...me }
    after.s.status = { [ME]: 500 }
    await after.minutes(3)
    assert.deepEqual(after.titles(), [])
    after.s.status = {}
    await after.minutes(3)
    assert.deepEqual(after.titles(), told)
  }
})

test('a file that is no file of the app changes nothing', async () => {
  const at = new Date(2026, 11, 25, 9).getTime(), owner = { account: 7, shop: 1 }
  for (const broken of [null, 'x', 5, [], {}, { at: 'x' }, { at, counts: { orders: 3 } }, { at, owner, counts: { orders: '3', other: 2, stock: -1 }, slow: { returns: { due: 'x' }, stock: 5 }, told: [1] }]) {
    const t = shop(new Date(at), broken)
    await t.minutes(12)
    assert.deepEqual(t.titles(), [])
  }
})

test('turned off in the middle of the night, the quiet ends then', async () => {
  const t = shop(new Date(2026, 11, 24, 23))
  t.s.settings.quietHours = '22-7'
  await t.minutes(1)
  t.s.orders = [order(3), ...t.s.orders]
  await t.minutes(1)
  t.s.settings.quietHours = 'off'
  await t.minutes(1)
  assert.deepEqual(t.titles(), ['Amíg csend volt'])
})

test('switched off: what is on its way is dropped, and so are the counts', async () => {
  const t = shop(new Date(2026, 11, 24, 23))
  t.s.settings.quietHours = '22-7'
  await t.minutes(1)
  t.s.orders = [order(3), ...t.s.orders]
  await t.minutes(1)
  t.s.orders = [order(4), ...t.s.orders]
  const late = t.desk.poll()
  t.desk.stop()
  await late
  assert.deepEqual([t.s.kept, t.s.badge], [null, 0])
  await t.sleepUntil(new Date(2026, 11, 25, 9))
  await t.minutes(1)
  assert.deepEqual(t.titles(), [])
})

test('a settings file from before this version: every kind is on, no quiet hours, what was off stays off', () => {
  const old = parseSettings({ notifications: false, directLabelPrint: true, labelPrinter: 'ZD220' })
  assert.deepEqual([old.notifications, old.notifyOrders, old.notifyStock, old.quietHours, old.labelPrinter], [false, true, true, 'off', 'ZD220'])
  assert.deepEqual([parseSettings({ quietHours: '20-8' }).quietHours, parseSettings({ quietHours: '3-4' }).quietHours, parseSettings({ notifyStock: 'no' }).notifyStock, parseSettings({ notifyStock: false }).notifyStock], ['20-8', 'off', true, false])
})
