import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueCommand } from './types'
import { askedFor, commandsFor } from './renderer/blue/slash-menu'

test('the list is open while the name of a command is being written, and only at the beginning', () => {
  for (const [text, asked] of [['/', ''], ['/dep', 'dep'], ['/plug:rev', 'plug:rev'], ['/összeg', 'összeg'], ['', null], ['dep', null], [' /dep', null], ['/dep ', null], ['/dep éles', null], ['/etc/hosts', null], ['nézd /dep', null], ['/dep\nx', null]] as const) assert.equal(askedFor(text), asked, text)
})

test('the closest name comes first, and accents do not matter', () => {
  const all: BlueCommand[] = [
    { name: 'arak', what: 'Mit néz meg a deployhoz', from: 'recipe' }, { name: 'redeploy', from: 'skill' }, { name: 'plug:deploy', from: 'command' }, { name: 'deploy-all', from: 'skill' }, { name: 'deploy', what: 'Élesít', from: 'skill' }, { name: 'osszegzes', what: 'Összegzés', from: 'recipe' }]
  const names = (asked: string): string[] => commandsFor(all, asked).map((c) => c.name)
  assert.deepEqual(names(''), all.map((c) => c.name))
  assert.deepEqual(names('Deploy'), ['deploy', 'deploy-all', 'plug:deploy', 'redeploy', 'arak'])
  assert.deepEqual(names('összeg'), ['osszegzes'])
  assert.deepEqual(names('elesit'), ['deploy'])
  assert.deepEqual(names('nincs'), [])
})
