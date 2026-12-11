import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createUnloadController, urlToRemember, type Scheduler } from './memory-logic'

function fake() {
  let now = 0
  let next = 1
  const timers = new Map<number, { at: number; fn: () => void }>()
  const scheduler: Scheduler = {
    set: (fn, ms) => {
      const id = next++
      timers.set(id, { at: now + ms, fn })
      return id
    },
    clear: (h) => void timers.delete(h as number),
  }
  const advance = (ms: number): void => {
    now += ms
    for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn() }
  }
  const calls: string[] = []
  let url = 'https://haszno.com/app/orders'
  const actions = {
    currentUrl: () => url,
    unload: (u: string) => calls.push('unload ' + u),
    restore: (u: string) => calls.push('restore ' + u),
    setThrottling: (on: boolean) => calls.push('throttle ' + on),
  }
  return { scheduler, advance, calls, actions, setUrl: (u: string) => (url = u), pending: () => timers.size }
}
const APP = 'https://haszno.com/app'
const MIN = 60_000

test('unloads after N minutes hidden, restores on show', () => {
  const f = fake()
  const c = createUnloadController(f.actions, APP, f.scheduler)
  c.onHide(5)
  f.advance(5 * MIN - 1)
  assert.equal(c.isUnloaded(), false)
  f.advance(1)
  assert.equal(c.isUnloaded(), true)
  c.onShow()
  assert.deepEqual(f.calls, ['throttle true', 'unload https://haszno.com/app/orders', 'restore https://haszno.com/app/orders'])
  assert.equal(c.isUnloaded(), false)
})

test('show before the deadline cancels the timer; 0 = off', () => {
  const f = fake()
  const c = createUnloadController(f.actions, APP, f.scheduler)
  c.onHide(5)
  f.advance(2 * MIN)
  c.onShow()
  assert.equal(f.pending(), 0)
  f.advance(10 * MIN)
  assert.equal(c.isUnloaded(), false)
  c.onHide(0)
  assert.equal(f.pending(), 0)
})

test('non-http page (offline data: page) restores the app url', () => {
  assert.equal(urlToRemember('data:text/html,x', APP), APP)
  assert.equal(urlToRemember('about:blank', APP), APP)
  assert.equal(urlToRemember('https://haszno.com/app/x', APP), 'https://haszno.com/app/x')
})

test('changing minutes while hidden re-arms; to 0 disarms; visible ignores', () => {
  const f = fake()
  const c = createUnloadController(f.actions, APP, f.scheduler)
  c.onMinutesChanged(5)
  assert.equal(f.pending(), 0)
  c.onHide(60)
  c.onMinutesChanged(5)
  assert.equal(f.pending(), 1)
  f.advance(5 * MIN)
  assert.equal(c.isUnloaded(), true)
  c.onShow()
  c.onHide(15)
  c.onMinutesChanged(0)
  assert.equal(f.pending(), 0)
})

test('hide twice does not stack timers; dispose clears', () => {
  const f = fake()
  const c = createUnloadController(f.actions, APP, f.scheduler)
  c.onHide(5)
  c.onHide(5)
  assert.equal(f.pending(), 1)
  c.dispose()
  assert.equal(f.pending(), 0)
})

test('a requested navigation while unloaded wins over the restore', () => {
  const f = fake()
  const c = createUnloadController(f.actions, APP, f.scheduler)
  c.onHide(1)
  f.advance(MIN)
  assert.equal(c.isUnloaded(), true)
  c.forget()
  c.onShow()
  assert.ok(!f.calls.some((x) => x.startsWith('restore')))
  assert.ok(!f.calls.includes('throttle false'))
})
