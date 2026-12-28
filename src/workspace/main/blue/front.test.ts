import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frontCommands } from './front'

test('the window of the terminal is asked for by its own number, and kitty in its own way too', () => {
  const kitty = { DISPLAY: ':1', WINDOWID: '33554446', KITTY_LISTEN_ON: 'unix:/run/k-1', KITTY_WINDOW_ID: '1', KITTY_INSTALLATION_DIR: '/opt/kitty.app/lib/kitty' }
  const args = ['@', '--to', 'unix:/run/k-1', 'focus-window', '--match', 'id:1']
  assert.deepEqual(frontCommands(kitty), [[{ file: '/opt/kitty.app/bin/kitten', args }, { file: 'kitten', args }], [{ file: 'xdotool', args: ['windowactivate', '33554446'] }]])
  // Without an X window only kitty can be asked; a terminal that says nothing, or something odd, is left alone.
  assert.deepEqual(frontCommands({ ...kitty, DISPLAY: undefined }).map((step) => step.map((c) => c.args[0])), [['@', '@']])
  for (const env of [{}, { DISPLAY: ':1', WINDOWID: '0' }, { DISPLAY: ':1', WINDOWID: '1; ls' }, { KITTY_LISTEN_ON: 'tcp:host:1', KITTY_WINDOW_ID: '1' }]) assert.deepEqual(frontCommands(env), [])
})
