import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePrompt } from './machine'
import { startAsk, steady, wants } from './waiting'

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

test('the seconds that are left do not make another question of it, any other word does', () => {
  const ask = (left: string, command = 'rm -rf build'): string => `${RULE}\n Bash command\n\n   ${command}\n\n ⚠ Claude Code will automatically block this request in ${left}, to\n avoid holding up an unattended session\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n tab to amend · esc to cancel`
  const text = (...a: Parameters<typeof ask>): string => parsePrompt(ask(...a))!.text
  assert.match(text('0:49'), /in 0:49, to/)
  assert.notEqual(text('0:49'), text('0:48'))
  assert.equal(steady(text('0:49')), steady(text('0:48')))
  assert.equal(steady(text('10:00')), steady(text('9:59')))
  assert.notEqual(steady(text('0:49')), steady(text('0:49', 'rm -rf src')))
  assert.equal(steady('sleep 10 && echo in 0:49'), 'sleep 10 && echo in 0:49')
})

test('a prompt is a permission, with the command but without the choices', () => {
  const w = wants(`● Törlöm a munkamappát.\n${RULE}\n Bash command\n │ git worktree remove /x\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n esc to cancel`)
  assert.equal(w?.kind, 'permission')
  assert.match(w!.text, /git worktree remove \/x/)
  assert.doesNotMatch(w!.text, /Yes|esc to|munkamappát/)
})

test('the question our own hook makes Claude Code ask is a permission, with the reason in it, and can be answered', () => {
  // Claude Code 2.1.358, in every mode alike.
  const asked = ` Bash command\n Proba\n${'╌'.repeat(80)}\n rm a.txt\n${'╌'.repeat(80)}\n │ Hook PreToolUse:Bash requires confirmation for this command:\n │ BLUE védőhálója. Nem vonható vissza: Fájlt töröl, a lomtárba sem kerül. [settings]\n settings.json to update hooks\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n tab to amend · esc to cancel`
  const shown = `● Letörlöm.\n${'─'.repeat(80)}\n${asked}`
  const w = wants(shown)
  assert.equal(w?.kind, 'permission')
  assert.match(w!.text, /rm a\.txt\n.*\nBLUE védőhálója\. Nem vonható vissza: Fájlt töröl/)
  const p = parsePrompt(shown, 'claude')
  assert.deepEqual(p?.options, [{ key: '1', label: 'Yes' }, { key: '2', label: 'No' }])
  assert.match(p!.text, /BLUE védőhálója/)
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

test('a pipe at the start of a line of the command is not taken for the border', () => {
  assert.equal(wants(screen('● Futtatom.\n╭ Run anyway? Auto mode blocked it\n│ pnpm x 2>&1\n│ | tail -4\n╰ ctrl+x o once'))?.text, 'Run anyway? Auto mode blocked it\npnpm x 2>&1\n| tail -4')
})

test('what auto mode has blocked is seen however long the command is, also when its first lines are gone', () => {
  const rows = Array.from({ length: 30 }, (_, i) => `│ echo ${i}`).join('\n')
  const long = screen(`● Futtatom.\n╭ Run anyway? Auto mode blocked it\n${rows}\n╰ ctrl+x o once`)
  assert.match(wants(long)!.text, /^Run anyway\? Auto mode blocked it\necho 0\necho 1\n/)
  assert.deepEqual([wants(long)!.kind, wants(long.split('\n').slice(6).join('\n'))?.kind], ['permission', 'permission'])
  // Answered or passed by: the agent has gone on.
  assert.equal(wants(screen(`● Futtatom.\n╭ Run anyway? Auto mode blocked it\n${rows}\n╰ ctrl+x o once\n● Kész.${'\n  sor'.repeat(20)}`)), null)
})

test('neither a suggestion nor a recap is part of the question', () => {
  assert.equal(wants(screen('● Futtatom.\n╭ Run anyway? Auto mode blocked it\n│ pnpm x', '❯ igen, mehet'))?.text, 'Run anyway? Auto mode blocked it\npnpm x')
  assert.equal(wants(screen('● Kiadjam most?\n※ recap: the goal was a release,\n  next you decide.'))?.text, 'Kiadjam most?')
  // The agent went on by itself after the recap, for example when a background job ended.
  assert.equal(wants(screen('● Elindítottam.\n※ recap: the goal was a review,\n  next wait for it.\n● A review tiszta. Kiadjam most?'))?.text, 'A review tiszta. Kiadjam most?')
  assert.equal(wants(screen('● Elindítottam.\n※ recap: the goal was a review.\n● Rád vár:\n  1. Kiadjam?'))?.text, '1. Kiadjam?')
  assert.match(wants(`${RULE}\n Bash command\n 2 tasks will be deleted. Do you want to proceed?\n ❯ 1. Yes\n   2. No`)!.text, /2 tasks will be deleted/)
})

test('a trust question at the start is read with its folder, in every wording, and with the way to its yes', () => {
  const home = ' Trust this repository and your home folder?\n /home/deadpool\n Opened from /home/deadpool/.config/Haszno/blue/work\n Files here can run code without asking. Learn more\n ❯ No, exit\n   Yes, I trust this repository and my home folder\n enter to confirm · esc to cancel'
  assert.deepEqual(startAsk(home, false), { kind: 'trust', folder: '/home/deadpool', home: true, steps: 1,
    text: 'Trust this repository and your home folder?\n/home/deadpool\nOpened from /home/deadpool/.config/Haszno/blue/work\nFiles here can run code without asking. Learn more\nYes, I trust this repository and my home folder' })
  const read = (s: string): unknown[] => { const a = startAsk(s, false); return a?.kind === 'trust' ? [a.folder, a.home, a.steps] : [a?.kind] }
  assert.deepEqual(read(' Trust this repository?\n ~/blue/work\n ❯ No, exit\n   Yes, I trust this folder and its repository\n enter to confirm'), ['~/blue/work', false, 1])
  assert.deepEqual(read('╭────────────╮\n│ Do you trust the files in this folder? │\n│ /home/a/b │\n│ ❯ 1. Yes, proceed │\n│   2. No, exit │\n╰────────────╯'), ['/home/a/b', false, 0])
  assert.deepEqual(read(' Accessing workspace:\n /home/a/b\n Quick safety check: Is this a project you created or one you trust?\n ❯ 1. Yes, I trust this folder\n   2. No, exit'), ['/home/a/b', false, 0])
  // A wider yes is the owner's to give in the panel; one that was answered is no question.
  assert.deepEqual(read(' Trust every worktree listed in this folder, now or later?\n ❯ No, exit\n   Yes, trust every listed worktree\n enter to confirm'), ['question'])
  assert.equal(startAsk(`${home}\n${RULE}\n❯ \n${RULE}\n  ? for shortcuts`, false), null)
})

test('login and a used up plan are seen at the start, and not in the words of the goal', () => {
  assert.equal(startAsk(' Select login method:\n ❯ 1. Claude account with subscription\n   2. Anthropic Console account', false)?.kind, 'login')
  assert.equal(startAsk(' Choose the text style that looks best with your terminal\n ❯ 1. Dark mode\n   2. Light mode', false)?.kind, 'question')
  assert.deepEqual(startAsk(screen("  ⎿  You've hit your session limit · resets 3pm"), true), { kind: 'limit', text: "You've hit your session limit · resets 3pm" })
  assert.equal(startAsk(screen('● Not logged in · Please run /login'), true)?.kind, 'login')
  assert.equal(startAsk(`❯ Fordítsd le:\n  You've hit your session limit\n${RULE}\n❯ \n${RULE}`, true), null)
  for (const given of [true, false]) assert.equal(startAsk(screen('● Megnézem a boltot.'), given), null)
})
