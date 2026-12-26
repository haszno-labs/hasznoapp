import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { BLUE_TEAM_TOOLS, MACHINE_TOOLS, TERMINAL_TOOLS } from './logic'
import { createRecipes, RECIPES_MAX } from './recipes'

const ME = 'a'.repeat(32), OTHER = 'b'.repeat(32)
function box(check: (store: ReturnType<typeof createRecipes>, file: string) => void): () => void {
  return () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hr-'))
    let ids = 0
    try { check(createRecipes({ dir, id: () => `r${++ids}` }), path.join(dir, `recipes-${ME}.json`)) } finally { rmSync(dir, { recursive: true, force: true }) }
  }
}

test('saved, renamed and removed, for one account only', box((store, file) => {
  assert.deepEqual(store.add(ME, { title: ' Heti\nkör ', task: 'Nézd meg a kosarat.\nÍrd össze.' }), { ok: true })
  assert.deepEqual(store.list(ME), [{ id: 'r1', title: 'Heti kör', task: 'Nézd meg a kosarat.\nÍrd össze.' }])
  assert.deepEqual(store.list(OTHER), [])
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(store.rename(ME, 'r1', 'Havi kör'), { ok: true })
  assert.deepEqual(store.rename(OTHER, 'r1', 'x'), { ok: false, error: 'Ez a recept már nincs meg.' })
  assert.equal(store.list(ME)[0]!.title, 'Havi kör')
  store.remove(OTHER, 'r1')
  assert.equal(store.list(ME).length, 1)
  store.remove(ME, 'r1')
  assert.deepEqual(store.list(ME), [])
}))

test('the checks of a schedule: a name, a text, their lengths, no secret', box((store) => {
  const why = (title: unknown, task: unknown): string => { const r = store.add(ME, { title, task }); return r.ok ? 'ok' : r.error }
  assert.match(why('', 'x'), /Adj nevet/)
  assert.match(why('x', ' '), /Írd le/)
  assert.match(why('x'.repeat(81), 'x'), /legfeljebb 80/)
  assert.match(why('x', 'x'.repeat(2001)), /legfeljebb 2000/)
  assert.match(why('x', 'A jelszó: password=hunter2abc'), /Kulcsot, jelszót/)
  assert.match(why('password=hunter2abc', 'x'), /Kulcsot, jelszót/)
  assert.equal(why('Reggel', 'x'), 'ok')
  assert.match(why('REGGEL', 'y'), /Ilyen nevű/)
  assert.equal(why('Este', 'x'), 'ok')
  assert.deepEqual(store.rename(ME, 'r2', 'reggel'), { ok: false, error: 'Ilyen nevű recepted már van.' })
  assert.deepEqual(store.rename(ME, 'r2', 'ESTE'), { ok: true })
  assert.deepEqual(store.rename(ME, 'r2', 'token=abcdefghijklmnop1234'), { ok: false, error: 'Kulcsot, jelszót vagy tokent ne írj receptbe.' })
  assert.deepEqual(store.add('../x', { title: 'x', task: 'x' }), { ok: false, error: 'Nincs aktív Haszno-fiók.' })
}))

test('full at its end, and a broken file is an empty list', box((store, file) => {
  for (let i = 0; i < RECIPES_MAX; i++) assert.deepEqual(store.add(ME, { title: `r ${i}`, task: 'ű'.repeat(2000) }), { ok: true })
  assert.match(JSON.stringify(store.add(ME, { title: 'még egy', task: 'x' })), /Legfeljebb 30/)
  writeFileSync(file, '{')
  assert.deepEqual(store.list(ME), [])
  writeFileSync(file, JSON.stringify({ version: 1, items: [{ id: 'a', title: 'jó', task: 'x' }, { id: 'b', title: '', task: 'x' }, { id: 3, title: 'x', task: 'x' }, null] }))
  assert.deepEqual(store.list(ME), [{ id: 'a', title: 'jó', task: 'x' }])
}))

test('no tool of BLUE knows recipes', () => {
  assert.equal([...BLUE_TEAM_TOOLS, ...MACHINE_TOOLS, ...TERMINAL_TOOLS].some((t) => /recipe|recept/i.test(JSON.stringify(t))), false)
})
