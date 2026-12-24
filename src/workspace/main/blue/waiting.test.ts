import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wants } from './waiting'

const RULE = '─'.repeat(40)
const screen = (answer: string, input = '❯ ', below = '  ⏵⏵ auto mode on (shift+tab to cycle)'): string => `❯ folytasd\n${answer}\n✻ Worked for 2m · done 10:09 PM\n${RULE}\n${input}\n${RULE}\n${below}`

test('the part under "Tőled kell" is the question', () => {
  assert.deepEqual(wants(screen('● Kész a főoldal.\n  Tőled kell\n  1. Kiadjam a 0.7.0-t?\n  2. Kell-e a szerver?')), { kind: 'question', text: '1. Kiadjam a 0.7.0-t?\n2. Kell-e a szerver?' })
  assert.equal(wants(screen('● Kész.\n  Rád vár: kiadjam most?'))?.text, 'kiadjam most?')
})

test('a question at the end needs no heading, and is not cut in two', () => {
  assert.equal(wants(screen('● Minden zöld.\n  Megemeljem a napi korlátot háromról\n  tíz boltra?'))?.text, 'Megemeljem a napi korlátot háromról\ntíz boltra?')
})

test('nothing to answer', () => {
  for (const answer of ['● Kész, beolvasztva.', '● Kész.\n  Tőled kell\n  Semmi, magától megy tovább.', '● Kész.\n  Tőled most nem kell semmi.']) assert.equal(wants(screen(answer)), null)
  // Claude's own suggestion in the input line is not a question, and an agent at work asks nothing.
  assert.equal(wants(screen('● Kész.', '❯ kiadjam most?')), null)
  assert.equal(wants(screen('● Mehet?', '❯ ', '  ⏵⏵ auto mode on · esc to interrupt')), null)
  for (const other of ['', '~/bolt\n❯ ', '$ ls']) assert.equal(wants(other), null)
})

test('a prompt is a permission, with the command but without the choices', () => {
  const w = wants(`● Törlöm a munkamappát.\n${RULE}\n Bash command\n │ git worktree remove /x\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n esc to cancel`)
  assert.equal(w?.kind, 'permission')
  assert.match(w!.text, /git worktree remove \/x/)
  assert.doesNotMatch(w!.text, /Yes|esc to|munkamappát/)
})

test('what the panel says about tools after the answer is left out', () => {
  assert.equal(wants(screen('● Rád vár\n  1. Mehet az első levél?\n● Background command "Teszt" completed (exit code 0)'))?.text, '1. Mehet az első levél?')
})

test('what the owner typed is no prompt, and a question may stand in the heading itself', () => {
  for (const typed of ['1. igen 2. nem', 'Change the header colour']) assert.equal(wants(screen('● Kész.').replace('folytasd', typed)), null)
  assert.equal(wants(screen('● Kész.\n  Do you want to see the diff?'))?.kind, 'question')
  assert.equal(wants(screen('● Tőled kérek egy jóváhagyást, mehet?'))?.kind, 'question')
  assert.equal(wants(screen('● Futtatom.\n╭ Run anyway? Auto mode blocked it\n│ pnpm x\n╰ ctrl+x o once'))?.kind, 'permission')
  assert.equal(wants(`${RULE}\n Trust this folder?\n ❯ No, exit\n   Yes, I trust this folder\n enter to confirm · esc to cancel`)?.kind, 'permission')
})

test('neither a suggestion nor a recap is part of the question', () => {
  assert.equal(wants(screen('● Futtatom.\n╭ Run anyway? Auto mode blocked it\n│ pnpm x', '❯ igen, mehet'))?.text, 'Run anyway? Auto mode blocked it\npnpm x')
  assert.equal(wants(screen('● Kiadjam most?\n※ recap: the goal was a release,\n  next you decide.'))?.text, 'Kiadjam most?')
  // The agent went on by itself after the recap, for example when a background job ended.
  assert.equal(wants(screen('● Elindítottam.\n※ recap: the goal was a review,\n  next wait for it.\n● A review tiszta. Kiadjam most?'))?.text, 'A review tiszta. Kiadjam most?')
  assert.equal(wants(screen('● Elindítottam.\n※ recap: the goal was a review.\n● Rád vár:\n  1. Kiadjam?'))?.text, '1. Kiadjam?')
  assert.match(wants(`${RULE}\n Bash command\n 2 tasks will be deleted. Do you want to proceed?\n ❯ 1. Yes\n   2. No`)!.text, /2 tasks will be deleted/)
})
