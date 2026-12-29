import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { width } from './text'
import { searchRows } from './search'

test('search finds a literal and a filename, hiding private paths', async t => {
  const dir = mkdtempSync(join(homedir(), 'blue-search-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, '.private.ts'), 'needle')
  writeFileSync(join(dir, 'needle.ts'), 'export function Needle() {}')
  assert.deepEqual(await searchRows(dir, '', 80), [])
  const rows = await searchRows(dir, 'NEEDLE', 40)
  assert.ok(rows.every(r => width(r) <= 40 && !r.includes('private')))
  assert.equal(rows[0], 'needle.ts')
  assert.match(rows[1]!, /needle.ts:1 .*Needle/)
})
