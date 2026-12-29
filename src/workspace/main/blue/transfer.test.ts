import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import type { WorkspaceMainContext } from '../../types'
import { createOwner } from './owner'
import { mayDraft } from './schedule'
import { DEFAULT_LOOK, parseLook } from '../../look'

const ME = 'a'.repeat(32), OTHER = 'b'.repeat(32)
const timed = { title: 'Esti zárás', task: 'Írd össze a napot.', shop: 'bolt', days: [1, 2], time: '18:00' }

test('loaded from a file: kept off, without the yes to drafts, and as a stranger\'s words', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ht-'))
  try {
    const owner = createOwner({ handle: () => undefined } as unknown as WorkspaceMainContext, {
      dir, now: () => Date.parse('2026-12-26T12:00:00Z'), ready: async () => undefined, account: () => ME, runs: () => [],
      facts: async () => ({ asks: [], suggestions: [], agents: [] }), seen: () => ({ day: null, since: null }), putAway: () => undefined, changed: () => undefined
    })
    // More than the type allows, as an untyped caller could send it.
    const more = { ...timed, on: true, drafts: true, by: 'blue', sawMachine: false }
    assert.deepEqual(owner.take(ME, { recipes: [{ title: 'Heti kör', task: 'x' }, { title: 'heti kör', task: 'y' }], schedules: [more] }), ['heti kör: Ilyen nevű recepted már van.'])
    const [s] = owner.schedules.list(ME)
    assert.deepEqual([s.on, s.sawMachine, s.by, s.drafts, mayDraft(s)], [false, true, 'owner', undefined, false])
    assert.equal(owner.schedules.due(ME, new Date('2026-12-28T18:01:00'), false), null)
    assert.deepEqual(owner.state(ME).recipes.map((r) => r.title), ['Heti kör'])
    assert.deepEqual([owner.schedules.list(OTHER), owner.state(OTHER).recipes], [[], []])
    // Drafts are for one webshop by name; a file that says so without one is still only a task that looks.
    const [, nowhere] = (owner.take(ME, { recipes: [], schedules: [{ ...more, title: 'Bolt nélkül', shop: null }] }), owner.schedules.list(ME))
    assert.deepEqual([nowhere!.shop, nowhere!.on, nowhere!.drafts], [null, false, undefined])
    // The owner's own way is as it was.
    const added = owner.schedules.add(ME, { ...timed, title: 'Kézzel', drafts: true })
    assert.ok(added.ok && added.schedule.on && !added.schedule.sawMachine && mayDraft(added.schedule))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('the look: only known values, light when nothing was said', () => {
  assert.deepEqual(parseLook({ theme: 'light', size: 'larger', more: 1 }), { theme: 'light', size: 'larger' })
  for (const v of [null, 'light', [], { theme: 'LIGHT', size: 2 }]) assert.deepEqual(parseLook(v), DEFAULT_LOOK)
})
