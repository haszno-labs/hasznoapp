import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { notedBusy } from './session'

test('Claude Code is at work when its own note says so, and only when the note is of this very process', async () => {
  const box = mkdtempSync(path.join(tmpdir(), 'blue-session-'))
  try {
    const proc = path.join(box, 'proc'), own = path.join(box, 'own')
    const process = (pid: number, env: string, started = 703807): void => {
      mkdirSync(path.join(proc, String(pid)), { recursive: true })
      writeFileSync(path.join(proc, String(pid), 'environ'), `A=1\0${env}\0B=2\0`)
      writeFileSync(path.join(proc, String(pid), 'stat'), `${pid} (a (odd) name) S ${Array(18).fill('0').join(' ')} ${started} 0 0\n`)
    }
    const note = (dir: string, pid: number, s: object): void => { mkdirSync(path.join(dir, 'sessions'), { recursive: true }); writeFileSync(path.join(dir, 'sessions', `${pid}.json`), JSON.stringify({ pid, procStart: '703807', ...s })) }
    const busy = (pid: number): Promise<boolean> => notedBusy(pid, box, proc)
    process(51, 'X=1'); process(52, `CLAUDE_CONFIG_DIR=${own}`)
    note(path.join(box, '.claude'), 51, { status: 'busy' }); note(own, 52, { status: 'busy' })
    assert.deepEqual([await busy(51), await busy(52), await busy(53)], [true, true, false])
    for (const s of [{ status: 'idle' }, { status: 'shell' }, { status: 'waiting', waitingFor: 'permission prompt' }, {}, { status: 'busy', pid: 9 }, { status: 'busy', procStart: '1' }, { status: 'busy', procStart: undefined }]) {
      note(own, 52, s)
      assert.equal(await busy(52), false, JSON.stringify(s))
    }
    writeFileSync(path.join(own, 'sessions', '52.json'), '{"pid":52,')
    assert.equal(await busy(52), false)
    // A folder that is not a whole path would be looked for from wherever the app was started.
    process(54, 'CLAUDE_CONFIG_DIR=own'); note(own, 54, { status: 'busy' })
    const before = globalThis.process.cwd()
    globalThis.process.chdir(box)
    try { assert.equal(await busy(54), false) } finally { globalThis.process.chdir(before) }
  } finally { rmSync(box, { recursive: true, force: true }) }
})

test('something else in the place of that note is not waited for', { skip: process.platform === 'win32' ? 'no named pipes on Windows' : false }, async () => {
  const box = mkdtempSync(path.join(tmpdir(), 'blue-session-')), proc = path.join(box, 'proc', '61'), notes = path.join(box, '.claude', 'sessions'), note = path.join(notes, '61.json')
  try {
    for (const dir of [proc, notes]) mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(proc, 'environ'), 'A=1\0')
    writeFileSync(path.join(proc, 'stat'), `61 (a) S ${Array(18).fill('0').join(' ')} 7 0 0\n`)
    execFileSync('mkfifo', [note])
    let timer: NodeJS.Timeout | undefined
    const waited = new Promise<string>((done) => { timer = setTimeout(() => done('waits'), 1500) })
    const answer = await Promise.race([notedBusy(61, box, path.join(box, 'proc')), waited])
    clearTimeout(timer)
    // Whoever waits on it is let go, so that a failure here ends too.
    if (answer === 'waits') writeFileSync(note, '{}')
    assert.equal(answer, false)
    rmSync(note)
    mkdirSync(note)
    assert.equal(await notedBusy(61, box, path.join(box, 'proc')), false)
  } finally { rmSync(box, { recursive: true, force: true }) }
})
