import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import type { BlueAgentState, BlueRun, BlueState } from '../../types'
import { createAwake, holds, linuxOnBattery, LOOK_MS, works, type Awake } from './awake'

type Load = Pick<BlueState, 'starting' | 'run'>
const run = (blue: BlueAgentState, more: Partial<BlueRun> = {}, worker?: BlueAgentState): Load => ({ starting: false, run: {
  id: 'r', goal: 'x', createdAt: '2026-01-01', state: 'running', shop: null, summary: null, messages: [], survey: false, shopOnly: false, sawMachine: false, draft: null,
  agents: [{ id: 'blue', name: 'BLUE', page: null, state: blue, pane: null }, ...(worker ? [{ id: 'w-1', name: 'Főoldal', page: 'home', state: worker, pane: null }] : [])], ...more
} })
const task = { id: 't', agent: 'tmux:x', own: true, kind: 'computer' as const, name: 'x', program: null, account: null, project: null, state: 'working' as const, startedAt: '2026-01-01', endedAt: null }

test('somebody of the run is at work, or nobody is', () => {
  const ideas = { topic: 'x', state: 'running' as const, startedAt: '', endedAt: null, thinkers: [], choosing: 'waiting' as const, list: [] }
  for (const [load, expected] of [
    [{ starting: true, run: null }, true], [{ starting: false, run: null }, false],
    [run('working'), true], [run('idle', {}, 'working'), true], [run('idle', { ideas }), true], [run('idle', { tasks: [task] }), true],
    // At rest, waiting for the owner, reported, or ended.
    [run('idle'), false], [run('waiting'), false], [run('waiting', {}, 'waiting'), false], [run('idle', {}, 'done'), false], [run('idle', {}, 'blocked'), false], [run('stopped'), false],
    [run('idle', { ideas: { ...ideas, state: 'done' } }), false], [run('working', { state: 'stopped' }), false],
    // Another agent of the owner, or one that waits, is not BLUE's work.
    [run('idle', { tasks: [{ ...task, own: false }] }), false], [run('idle', { tasks: [{ ...task, state: 'waiting' }] }), false]
  ] as [Load, boolean][]) assert.equal(works(load), expected, JSON.stringify(load))
})

test('held only while it is wanted, at work and on the mains', () => {
  for (const on of [true, false]) for (const at of [true, false]) for (const battery of [true, false])
    assert.equal(holds({ on, works: at, battery }), on && at && !battery)
})

interface Box { dir: string; held: () => number; power: { battery: boolean; told: () => void }; tick: () => void; timers: () => number; make: () => Awake }
function box(check: (b: Box) => void): () => void {
  return () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ha-'))
    const active = new Set<number>(), listeners = new Set<() => void>(), timers = new Set<() => void>()
    let ids = 0
    const power = { battery: false, told: (): void => { for (const fn of listeners) fn() } }
    try {
      check({ dir, power, held: () => active.size, tick: () => { for (const fn of [...timers]) fn() }, timers: () => timers.size,
        make: () => createAwake({ dir, log: (_what, err) => { throw err },
          blocker: { start: (type) => { assert.equal(type, 'prevent-app-suspension'); active.add(++ids); return ids }, stop: (id) => active.delete(id) },
          power: { onBattery: () => power.battery, onChange: (fn) => { listeners.add(fn); return () => void listeners.delete(fn) } },
          every: (fn, ms) => { assert.equal(ms, LOOK_MS); timers.add(fn); return () => void timers.delete(fn) } }) })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
}

test('one hold while it works, none when it rests, waits or the app quits', box(({ held, timers, make }) => {
  const a = make()
  assert.equal(held(), 0)
  a.update(run('working'))
  a.update(run('working', {}, 'working'))
  assert.equal(held(), 1)
  a.update(run('waiting'))
  assert.deepEqual([held(), timers()], [0, 0])
  a.update(run('idle', {}, 'working'))
  assert.equal(held(), 1)
  a.dispose()
  assert.deepEqual([held(), timers()], [0, 0])
  a.update(run('idle'))
  a.update(run('working'))
  assert.equal(held(), 0)
}))

test('the plug: let go on battery, held again on the mains, also where the system tells nobody', box(({ held, power, tick, make }) => {
  const a = make()
  a.update(run('working'))
  power.battery = true
  power.told()
  assert.equal(held(), 0)
  power.battery = false
  power.told()
  assert.equal(held(), 1)
  power.battery = true
  tick()
  assert.equal(held(), 0)
  power.battery = false
  tick()
  assert.equal(held(), 1)
}))

test('the switch is on by default, works at once and is remembered', box(({ dir, held, make }) => {
  const a = make()
  assert.equal(a.isOn(), true)
  a.update(run('working'))
  a.set(false)
  assert.equal(held(), 0)
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'awake.json'), 'utf8')), { on: false })
  const b = make()
  assert.equal(b.isOn(), false)
  b.update(run('working'))
  assert.equal(held(), 0)
  b.set(true)
  assert.equal(held(), 1)
  writeFileSync(path.join(dir, 'awake.json'), '{broken')
  assert.equal(make().isOn(), true)
}))

test('Linux: the power source is read from the system', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hp-'))
  const supply = (name: string, files: Record<string, string>): void => { mkdirSync(path.join(dir, name), { recursive: true }); for (const [f, v] of Object.entries(files)) writeFileSync(path.join(dir, name, f), `${v}\n`) }
  try {
    assert.equal(linuxOnBattery(path.join(dir, 'none')), false)
    assert.equal(linuxOnBattery(dir), false)
    // A desktop with a wireless mouse.
    supply('hidpp_battery_0', { type: 'Battery', scope: 'Device', status: 'Discharging' })
    assert.equal(linuxOnBattery(dir), false)
    supply('BAT0', { type: 'Battery', status: 'Discharging' })
    assert.equal(linuxOnBattery(dir), true)
    supply('AC', { type: 'Mains', online: '0' })
    assert.equal(linuxOnBattery(dir), true)
    // On a weak charger the battery may still go down.
    supply('AC', { type: 'Mains', online: '1' })
    assert.equal(linuxOnBattery(dir), false)
    supply('AC', { type: 'Mains', online: '0' })
    supply('ucsi', { type: 'USB', online: '1' })
    assert.equal(linuxOnBattery(dir), false)
    supply('ucsi', { type: 'USB', online: '0' })
    supply('BAT0', { type: 'Battery', status: 'Full' })
    assert.equal(linuxOnBattery(dir), false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
