import test from 'node:test'
import assert from 'node:assert/strict'
import { AWAY_SECONDS, HIDDEN_MARK_MS, HIDDEN_MS, markValid, mayRestart, type RestartState } from './auto-restart-logic'

const away: RestartState = {
  enabled: true, ready: true, busy: false, otherWindow: false, workspace: false, asked: false, hiddenMs: null, idleSeconds: AWAY_SECONDS, typed: false
}

test('auto restart: from the tray, or when the user is away', () => {
  assert.equal(mayRestart(away), true)
  assert.equal(mayRestart({ ...away, idleSeconds: AWAY_SECONDS - 1 }), false)
  assert.equal(mayRestart({ ...away, idleSeconds: 0, hiddenMs: HIDDEN_MS }), true)
  assert.equal(mayRestart({ ...away, hiddenMs: HIDDEN_MS - 1 }), false)
})

test('auto restart: never while something could be lost, or switched off', () => {
  for (const over of [{ enabled: false }, { ready: false }, { busy: true }, { otherWindow: true }, { typed: true }]) {
    assert.equal(mayRestart({ ...away, ...over }), false, JSON.stringify(over))
    assert.equal(mayRestart({ ...away, hiddenMs: HIDDEN_MS, ...over }), false, JSON.stringify(over))
  }
})

test('auto restart: an open workspace waits until its user is away, also with the main window in the tray', () => {
  assert.equal(mayRestart({ ...away, workspace: true }), true)
  assert.equal(mayRestart({ ...away, workspace: true, idleSeconds: 0, hiddenMs: HIDDEN_MS }), false)
})

test('auto restart: asked from the phone it waits for nobody, only for the work', () => {
  const asked = { ...away, asked: true, enabled: false, idleSeconds: 0, workspace: true, otherWindow: true, typed: true }
  assert.equal(mayRestart(asked), true)
  assert.equal(mayRestart({ ...asked, busy: true }), false)
  assert.equal(mayRestart({ ...asked, ready: false }), false)
})

test('auto restart: the tray mark is only good for the restart it was made for', () => {
  const now = 1_800_000_000_000
  assert.equal(markValid(String(now - 5000), now), true)
  for (const raw of ['', 'x', String(now - HIDDEN_MARK_MS), String(now + 5000)]) assert.equal(markValid(raw, now), false)
})
