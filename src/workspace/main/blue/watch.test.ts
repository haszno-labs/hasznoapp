import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lastLine } from './watch'

const RULE = '─'.repeat(40)

test('for an agent that asks permission the question is shown, not the options of its menu', () => {
  const screen = [RULE, ' Bash command', '   npm test', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No'].join('\n')
  assert.equal(lastLine(screen), 'Do you want to proceed?')
  const boxed = ['╭────╮', '│ Do you want to make this edit? │', '│ ❯ 1. Yes                       │', '│   2. No (esc)                  │', '╰────╯', '  Esc to cancel'].join('\n')
  assert.equal(lastLine(boxed), 'Do you want to make this edit?')
})

test('for a finished agent the last sentence of its message is shown, also when it wraps', () => {
  const box = [RULE, '❯ ', RULE, '  ? for shortcuts']
  assert.equal(lastLine(['⏺ I fixed the cart. All tests pass.', '', ...box].join('\n')), 'All tests pass.')
  assert.equal(lastLine(['⏺ Done. The price is now shown', '  on every product page.', '', ...box].join('\n')), 'The price is now shown on every product page.')
  assert.equal(lastLine('első sor\nKész: három fájl'), 'Kész: három fájl')
  assert.equal(lastLine('⏺ The steps were:\n  1. read\n  2. write'), '2. write')
})
