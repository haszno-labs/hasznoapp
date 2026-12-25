// logic.ts must come first here, as in the app: machine.ts and shells.ts build their tmux formats from it while they load, so an
// import that leads from logic.ts back to them leaves the separator undefined, and nothing throws.
import { TMUX_SEP } from './logic'
import { PANE_FORMAT } from './machine'
import { SHELL_FORMAT } from './shells'
import assert from 'node:assert/strict'
import { test } from 'node:test'

test('the tmux formats have their separator when logic.ts is loaded first', () => {
  for (const format of [PANE_FORMAT, SHELL_FORMAT]) assert.equal(format.split(TMUX_SEP).length, 8)
})
