// interrupt_machine at an agent that stands before a permission or a choice: the owner's yes refuses that request, one Escape,
// and why something did not happen is told in words.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { afterYes } from '../../approvals'
import { createMachine } from './machine'
import { agent, rig, skip, until } from './rig.test'
import { because, whyOf } from './sent'
import { openRequest } from './waiting'

const ONE = { id: 'tmux:default:%1' }

test('an agent that waits for a permission: the card says that the request is refused, and it is asked in the free mode too', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.agents = [agent(1, { state: 'permission' })]
  assert.equal((await r.tool('interrupt_machine', ONE)).isError, undefined)
  assert.deepEqual(r.did('interrupt'), [])
  const [ask] = await r.asks()
  assert.match(ask!.title, /^Nyitott kérés elutasítása: /)
  assert.match(`${ask!.why} ${afterYes(ask!)}`, /elutasít.*megmarad/s)
  // One that cannot be shown whole is not shown at all, and the card says so.
  assert.match(ask!.details[1]!.value, /nem mutatható meg egészben/)
  await r.call('blue.answer', ask!.id, true)
  assert.deepEqual(r.did('interrupt'), [['interrupt', ONE.id, 'm1']])
  await until(t, () => /Jóváhagyva, lefutott: Nyitott kérés elutasítása: .*refused, not approved/.test(r.told()))
}))

test('a no, a request that is another one by the time of the yes, and a panel that is gone: nothing is pressed', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.agents = [agent(1, { state: 'permission' })]
  const asks = async (): Promise<string> => { assert.equal((await r.tool('interrupt_machine', ONE)).isError, undefined); return (await r.asks())[0]!.id }
  await r.call('blue.answer', await asks(), false)
  const changed = await asks()
  r.knobs.request = { mark: 'm2', prompt: null }
  await assert.rejects(Promise.resolve(r.call('blue.answer', changed, true)), /közben eltűnt vagy megváltozott, ezért az app nem nyomott meg semmit/)
  const closed = await asks()
  r.knobs.agents = []
  await assert.rejects(Promise.resolve(r.call('blue.answer', closed, true)), /már nem fut, így nem történt semmi/)
  assert.deepEqual(r.did('interrupt'), [])
  // Gone already when BLUE asks: no card for it.
  r.knobs.agents = [agent(1, { state: 'permission' })]
  r.knobs.request = null
  assert.equal((await r.tool('interrupt_machine', ONE)).isError, true)
  assert.deepEqual(await r.asks(), [])
}))

test('a stop that did not happen: the chat, the answer to the yes and BLUE all have the reason in Hungarian', { skip }, (t) => rig(t, false, async (r) => {
  await r.tool('interrupt_machine', ONE)
  const [ask] = await r.asks()
  r.knobs.refusal = because('idle', new Error('It is not working right now; there is nothing to stop.'))
  const reason = /most nem dolgozik, így nincs mit megállítani/
  await assert.rejects(Promise.resolve(r.call('blue.answer', ask!.id, true)), reason)
  assert.ok((await r.state()).run!.messages.some((m) => /^Nem sikerült: Megállítás: /.test(m.text) && reason.test(m.text)))
  await until(t, () => reason.test(r.told()))
}))

const RULE = '─'.repeat(90), DASH = '╌'.repeat(90)
/** As Claude Code 2.1.358 and Codex 0.179.0 draw them; a long command of the first goes on above the screen, the second cuts it. */
const command = (third = 'print(3)'): string => ['● Bash(python3 …)', '  ⎿  Waiting…', '', RULE, ' Bash command', ' Write the numbers', '', DASH, " │ python3 - <<'EOF' > out.txt",
  ...Array.from({ length: 60 }, (_, i) => ` │ ${i === 2 ? third : `print(${i + 1})`}`), ' │ EOF', DASH, '', ' Do you want to proceed?', ' ❯ 1. Yes', '   2. Yes, and switch to auto mode · auto mode handles these prompts for you', '   3. No', ' ↑ 48 more lines', ' tab to amend · ctrl+x r to report unwanted prompt · esc to cancel'].join('\n')
const QUESTION = [RULE, '  Ask · Colour', '', '  Which colour?', '  ❯ 1. Red', '       Choose red', '    2. Green', '       Choose green', '    3. Type something else', '', '  ↑/↓ to navigate · enter to select · esc to cancel'].join('\n')
const CODEX = ['› Írd meg!', '', '', '  Would you like to run the following command?', '', '  Environment: local', '', "  $ python3 - > out.txt <<'PY'", '  print(1)', '  [… 53 lines] ^a view all', '› 1. Yes, proceed (y)', '  2. No, and tell Codex what to do differently (esc)', '  Press enter to confirm or esc to cancel'].join('\n')
const TRUST = [RULE, ' Trust this folder?', '', ' /tmp/x', '', ' ❯ No, exit', '   Yes, I trust this folder', '', ' enter to confirm · esc to cancel'].join('\n')
const BOX = [RULE, '❯ ', RULE].join('\n')

test('an open request is known by all of it, and only one that an Escape just refuses may get one', () => {
  for (const s of [command(), QUESTION, CODEX]) assert.equal(openRequest(s)?.cancels, true, s)
  assert.notEqual(openRequest(command())!.text, openRequest(command('print(33)'))!.text)
  // Claude Code counts down in it: still the same request.
  const left = (time: string): string => command().replace(/^( *Do you want to proceed\?)/m, ` Claude Code will automatically block this request in ${time}\n$1`)
  assert.notEqual(left('0:49'), command())
  assert.equal(openRequest(left('0:49'))!.text, openRequest(left('0:07'))!.text)
  // What stands above it and the arrow keys make no other request of it.
  assert.equal(openRequest(command())!.text, openRequest(`● Más\n${command().replace('Waiting…', 'Vár…').replace(' ❯ 1.', '   1.').replace('   3. No', ' ❯ 3. No')}`)!.text)
  // Escape would end the program, or it does not say what the key does.
  for (const s of [TRUST, CODEX.replace(' or esc to cancel', '').replace(' (esc)', ''), command().replace(' · esc to cancel', ''), CODEX.replace(/2\. No, .*/, '2. No, quit')]) assert.notEqual(openRequest(s)?.cancels, true, s)
  for (const s of [`${command()}\n● Kész.\n${BOX}`, BOX, `✻ Gondolkodik… (esc to interrupt)\n${BOX}`, `● Mehet?\n${BOX}`]) assert.equal(openRequest(s), null, s)
})

const tmux = ((): string | null => { try { return execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim() } catch { return null } })()
test('in real panels: one Escape and no other key refuses the request that was approved, and only that one', { skip: tmux ? false : 'no tmux here' }, async () => {
  const box = mkdtempSync(path.join(tmpdir(), 'hr-')), sockets = path.join(box, 's')
  mkdirSync(sockets, { mode: 0o700 })
  // The stand-in shows the file "screen" while its request is open and notes every key. An Escape does what THEN says; afterwards it
  // has an input line, and notes what is sent to it.
  for (const kind of ['claude', 'codex']) {
    writeFileSync(path.join(box, kind), `#!/usr/bin/env node
const fs = require('fs'), rule = '─'.repeat(90), sign = '${kind === 'claude' ? '❯' : '›'}'
let open = true, text = '', keys = '', shown = ''
const draw = () => {
  const now = open ? fs.readFileSync('screen', 'utf8') : '● Megszakítva.\\n' + rule + '\\n' + sign + ' ' + text + '\\n' + rule
  if (now !== shown) process.stdout.write('\\x1b[H\\x1b[2J\\x1b[3J' + (shown = now))
}
fs.writeFileSync('keys', ''); process.stdin.setRawMode(true); process.stdout.write('\\x1b[?2004h'); draw(); setInterval(draw, 30)
process.stdin.setEncoding('utf8').on('data', (d) => {
  if (open) {
    fs.writeFileSync('keys', keys += d)
    if (d !== '\\x1b' || process.env.THEN === 'stays') return
    if (process.env.THEN === 'exit') process.exit()
    if (process.env.THEN === 'next') fs.renameSync('next', 'screen'); else open = false
  } else if (d === '\\r') { fs.writeFileSync('sent', text); text = '' } else text += d.replace(/\\x1b\\[20[01]~/g, '')
  draw()
})
`)
    chmodSync(path.join(box, kind), 0o755)
  }
  const env = { PATH: process.env.PATH ?? '', HOME: box }
  const on = (...args: string[]): string => execFileSync(tmux!, ['-u', '-S', path.join(sockets, 'default'), ...args], { encoding: 'utf8', env }).trim()
  const wait = async (ok: () => boolean, what: string): Promise<void> => { for (let i = 0; !ok(); i++) { assert.ok(i < 200, what); await new Promise((done) => setTimeout(done, 50)) } }
  try {
    on('-f', '/dev/null', 'new-session', '-d', '-s', 'a', '-x', '100', '-y', '30', 'cat')
    const m = createMachine({ tmux, fcc: null, env, ownSocket: 'haszno-blue', socketDir: sockets })
    let made = 0
    const panel = async (screen: string, kind = 'claude', then = '') => {
      const dir = path.join(box, `p${made++}`)
      mkdirSync(dir)
      writeFileSync(path.join(dir, 'screen'), screen)
      writeFileSync(path.join(dir, 'next'), QUESTION)
      const pane = on('new-window', '-d', '-P', '-F', '#{pane_id}', '-t', 'a:', '-c', dir, `THEN='${then}' exec ${path.join(box, kind)}`)
      const shows = (words: string): Promise<void> => wait(() => on('capture-pane', '-p', '-J', '-S', '-1000', '-t', pane).includes(words), words)
      await shows(screen.split('\n').at(-1)!.trim())
      const read = (name: string): string => { try { return readFileSync(path.join(dir, name), 'utf8') } catch { return '' } }
      return { id: `tmux:default:${pane}`, pane, shows, keys: () => read('keys'), sent: () => read('sent'), put: (s: string) => { writeFileSync(path.join(dir, 'new'), s); renameSync(path.join(dir, 'new'), path.join(dir, 'screen')) } }
    }
    const why = (p: Promise<unknown>): Promise<unknown> => p.then(() => 'done', whyOf)

    // A long command, a question and Codex: refused, the same agent still runs there and takes a message.
    for (const [screen, kind] of [[command(), 'claude'], [QUESTION, 'claude'], [CODEX, 'codex']] as const) {
      const p = await panel(screen, kind), before = (await m.list()).find((a) => a.id === p.id)!
      assert.deepEqual([before.kind, before.state], [kind, 'permission'])
      const open = (await m.request(p.id))!
      // The hiding is as it was: what cannot be read whole is not offered to be answered either.
      if (screen !== QUESTION) assert.deepEqual([open.prompt, await m.prompt(p.id)], [null, null])
      assert.equal(await why(m.interrupt(p.id)), 'asking')
      assert.equal(await why(m.interrupt(p.id, () => false, open.mark)), 'stopped')
      assert.equal(p.keys(), '')
      await m.interrupt(p.id, (now) => now.pid === before.pid, open.mark)
      assert.equal(p.keys(), '\x1b')
      assert.equal(await m.same(before), true)
      await m.send(p.id, 'Szia')
      await wait(() => p.sent() === 'Szia', 'the message')
      // A second yes for the same request finds nothing to refuse.
      assert.equal(await why(m.interrupt(p.id, undefined, open.mark)), 'other')
    }

    await Promise.all([
      // Another command since, which differs only above the screen; and one that has got its answer.
      (async () => {
        for (const now of [command('import shutil'), BOX]) {
          const p = await panel(command()), open = (await m.request(p.id))!
          p.put(now)
          await p.shows(now === BOX ? RULE : 'import shutil')
          if (now === BOX) await wait(() => !on('capture-pane', '-p', '-t', p.pane).includes('proceed'), 'the answer')
          assert.equal(await why(m.interrupt(p.id, undefined, open.mark)), 'other')
          assert.equal(p.keys(), '')
        }
      })(),
      (async () => {
        const p = await panel(command()), open = (await m.request(p.id))!
        on('kill-pane', '-t', p.pane)
        assert.equal(await why(m.interrupt(p.id, undefined, open.mark)), 'gone')
      })(),
      // Never told as done: it still stands there, another one came at once, or the program has ended.
      ...[['stays', 'stands'], ['next', 'next'], ['exit', 'blind']].map(async ([then, word]) => {
        const p = await panel(command(), 'claude', then), open = (await m.request(p.id))!
        assert.equal(await why(m.interrupt(p.id, undefined, open.mark)), word)
        assert.equal(p.keys(), '\x1b')
      }),
      (async () => {
        const p = await panel(TRUST)
        assert.deepEqual([await why(m.request(p.id)), p.keys()], ['leaves', ''])
      })(),
      // It has finished and asks in words: no request stands open, and nothing is pressed. At work the Escape goes as ever.
      (async () => {
        const p = await panel(`● Melyik legyen, a kék vagy a piros?\n${BOX}`)
        assert.deepEqual([await m.request(p.id), await why(m.interrupt(p.id)), p.keys()], [null, 'waits', ''])
        p.put(`● Dolgozom.\n✻ Gondolkodik… (esc to interrupt)\n${BOX}`)
        await p.shows('esc to interrupt')
        await m.interrupt(p.id)
        await wait(() => p.keys() === '\x1b', 'the Escape')
      })()
    ])
  } finally {
    try { on('kill-server') } catch { /* already gone */ }
    rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
})
