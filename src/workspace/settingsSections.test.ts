import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { sectionByKey, sectionShown, sectionsOf } from './renderer/blue/settingsSections'

const state = { supported: true, goalsLoaded: '', keyTrouble: null, sites: [] }

test('what waits for the owner stands first, and only while it waits', () => {
  assert.deepEqual(sectionsOf(state), ['may', 'model', 'machine', 'phone', 'daily', 'spent', 'look'])
  assert.equal(sectionsOf({ ...state, goalsLoaded: 'Előbb a hibák.' })[0], 'wait')
  assert.equal(sectionsOf({ ...state, keyTrouble: 'again' })[0], 'wait')
  // It is answered: the first of the others takes its place.
  assert.equal(sectionShown(sectionsOf(state), 'wait'), 'may')
  assert.equal(sectionShown(sectionsOf(state), null), 'may')
  assert.equal(sectionShown(sectionsOf(state), 'phone'), 'phone')
})

test('where BLUE cannot run, no section is empty', () => {
  assert.deepEqual(sectionsOf({ ...state, supported: false }), ['daily', 'spent', 'look'])
  assert.deepEqual(sectionsOf({ ...state, supported: false, sites: [{ domain: 'a.example', name: 'A', repo: 'a/a', folder: '~/a' }] }), ['may', 'daily', 'spent', 'look'])
})

test('the arrows go round, Home and End to the ends', () => {
  const list = sectionsOf(state)
  assert.equal(sectionByKey(list, 'may', 'ArrowDown'), 'model')
  assert.equal(sectionByKey(list, 'may', 'ArrowUp'), 'look')
  assert.equal(sectionByKey(list, 'look', 'ArrowRight'), 'may')
  assert.equal(sectionByKey(list, 'phone', 'Home'), 'may')
  assert.equal(sectionByKey(list, 'phone', 'End'), 'look')
  assert.equal(sectionByKey(list, 'phone', 'Tab'), null)
})
