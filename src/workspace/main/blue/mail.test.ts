import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { createMail, NotSure } from './mail'

const DELIVERED = '{"id":"x","to":"y","state":"delivered"}', WAITING = '{"id":"x","to":"y","state":"waiting"}', CANCELLED = '{"id":"x","to":"y","state":"cancelled"}'
const error = (code: string): string => JSON.stringify({ error: { code, message: 'x' } })

/** What cue answers to send and to cancel, as shell lines; what came of it, and what it was asked. */
async function mailed(send: string, cancel = 'exit 1'): Promise<{ way: boolean | string; why?: string; asked: string[]; ids: string[] }> {
  const box = mkdtempSync(path.join(tmpdir(), 'hmail-'))
  try {
    const cue = path.join(box, 'cue'), log = path.join(box, 'log')
    writeFileSync(cue, `#!/bin/sh\necho "$@" >> '${log}'\ncase "$2" in send) ${send};; cancel) ${cancel};; esac\n`)
    chmodSync(cue, 0o755)
    let why: string | undefined
    const way = await createMail(cue, { PATH: process.env.PATH ?? '' })(42, 'Szia').catch((err: Error) => { why = err instanceof NotSure ? err.why : undefined; return err.message })
    const lines = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
    return { way, ...(why ? { why } : {}), asked: lines.map((l) => l.split(' ')[1]), ids: lines.map((l) => /[0-9a-f-]{36}/.exec(l)?.[0] ?? '') }
  } finally { rmSync(box, { recursive: true, force: true }) }
}
const says = (json: string, code = 0): string => `echo '${json}'; exit ${code}`

test('a message counts as sent only when Claude Code has it, and never goes twice', { skip: process.platform === 'win32' }, async () => {
  assert.deepEqual((await mailed(says(DELIVERED))).way, true)
  // Not taken in time: called back, and only then may it be sent another way.
  const back = await mailed(says(WAITING), says(CANCELLED))
  assert.deepEqual([back.way, back.asked, back.ids[0] === back.ids[1] && back.ids[0] !== ''], [false, ['send', 'cancel'], true])
  // Taken while it was being called back.
  assert.equal((await mailed(says(WAITING), says(DELIVERED))).way, true)
  // Nobody can say: then nothing is sent again by itself.
  assert.match(String((await mailed(says(WAITING), says(error('MSG_FAILED'), 1))).way), /not known/)
})

test('stopped while it waits there, the message is called back', { skip: process.platform === 'win32' }, async () => {
  const box = mkdtempSync(path.join(tmpdir(), 'hmail-'))
  try {
    const cue = path.join(box, 'cue'), log = path.join(box, 'log'), began = Date.now()
    writeFileSync(cue, `#!/bin/sh\necho "$2" >> '${log}'\ncase "$2" in send) exec sleep 5;; esac\n${says(CANCELLED)}\n`)
    chmodSync(cue, 0o755)
    assert.equal(await createMail(cue, { PATH: process.env.PATH ?? '' })(42, 'Szia', () => Date.now() - began < 300), false)
    assert.ok(Date.now() - began < 3000)
    assert.equal(readFileSync(log, 'utf8'), 'send\ncancel\n')
  } finally { rmSync(box, { recursive: true, force: true }) }
})

test('without a mailbox, or with an older cue, the message has not gone', { skip: process.platform === 'win32' }, async () => {
  for (const no of [says(error('MSG_NO_AGENT'), 1), says(error('MSG_NOT_READY'), 1), 'echo "Unknown command: msg" >&2; exit 1']) assert.deepEqual(await mailed(no).then((r) => [r.way, r.asked]), [false, ['send']])
  // Cut off before it had said anything: asked about by the id it was given.
  assert.deepEqual(await mailed('kill -9 $$', says(error('MSG_NOT_FOUND'), 1)).then((r) => [r.way, r.asked]), [false, ['send', 'cancel']])
  assert.equal((await mailed('kill -9 $$', says(DELIVERED))).way, true)
  // Calling it back was cut off: it may still lie there.
  const cut = await mailed('kill -9 $$', 'kill -9 $$')
  assert.match(String(cut.way), /not known.*may still get it at its next step\. Do not send it again/)
  assert.equal(cut.why, 'mailed')
  // The same, told by a program that had started cue for us.
  assert.deepEqual(await mailed('exit 137', says(CANCELLED)).then((r) => [r.way, r.asked]), [false, ['send', 'cancel']])
  assert.equal(await createMail('/nincs/cue', {})(1, 'x').catch((err: Error) => err.message), false)
})
