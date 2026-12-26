import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { askProgram } from './ask-program'
import { within } from './within'

test('a program that hangs and will not end is killed for good', { skip: process.platform === 'win32' }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ha-'))
  try {
    const file = path.join(dir, 'hangs')
    writeFileSync(file, `#!/bin/sh\ntrap '' TERM\necho $$ > '${dir}/pid'\nwhile :; do sleep 0.05; done\n`)
    chmodSync(file, 0o755)
    const asked = await within(askProgram(file, [], process.env, 300), 5000, 'still waiting' as const)
    const pid = Number(readFileSync(path.join(dir, 'pid'), 'utf8'))
    const alive = (): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
    try { assert.notEqual(asked, 'still waiting') } finally { if (alive()) process.kill(pid, 'SIGKILL') }
    assert.equal((asked as { code: number | null }).code, null)
    writeFileSync(file, '#!/bin/sh\necho "$1"; exit 3\n')
    assert.deepEqual(await askProgram(file, ['szia'], process.env), { code: 3, out: 'szia\n' })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('within: the answer, or what stands for it; a failure stays a failure', async () => {
  assert.equal(await within(Promise.resolve(1), 1000, null), 1)
  assert.equal(await within(new Promise(() => undefined), 10, 'late'), 'late')
  await assert.rejects(within(Promise.reject(new Error('x')), 1000, null), /x/)
})
