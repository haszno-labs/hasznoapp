import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { createRules, RULE_USES, type RuleAsk, type Rules } from './rules'

const ME = 'a'.repeat(32)
const DAY = 86_400_000

interface Box { rules: Rules; dir: string; folder: string; ask: (more?: Partial<RuleAsk>) => RuleAsk; pass: (days: number) => void }
function box(run: (b: Box) => void): () => void {
  return () => {
    const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'hr-')))
    let ids = 0, clock = Date.UTC(2026, 0, 10)
    try {
      const folder = path.join(dir, 'tree')
      mkdirSync(folder)
      const rules = createRules({ dir: path.join(dir, 'data'), id: () => `r${++ids}`, now: () => new Date(clock) })
      run({ rules, dir, folder, ask: (more) => ({ action: 'start', program: 'claude', folder, risk: 'normal', ...more }), pass: (days) => { clock += days * DAY } })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
}
/** Three yeses and the owner's click. */
function make(rules: Rules, ask: RuleAsk): void {
  rules.yes(ME, ask)
  rules.yes(ME, ask)
  const offer = rules.yes(ME, ask)
  assert.ok(offer)
  assert.ok(rules.accept(ME, offer))
}

test('offered after the third yes, and a rule only after the click', box(({ rules, ask }) => {
  assert.equal(rules.yes(ME, ask()), null)
  assert.equal(rules.accept(ME, 'r1'), null)
  assert.equal(rules.yes(ME, ask()), null)
  const offer = rules.yes(ME, ask())
  assert.equal(offer, 'r1')
  assert.equal(rules.use(ME, ask()), false)
  assert.equal(rules.accept('b'.repeat(32), offer), null)
  assert.equal(rules.accept(ME, offer)?.until, new Date(Date.UTC(2026, 1, 9)).toISOString())
  assert.equal(rules.use(ME, ask()), true)
  assert.equal(rules.use('b'.repeat(32), ask()), false)
  assert.equal(rules.yes(ME, ask()), null)
}))

test('a start in a tree of its own and one in the folder itself are two rules; a no ends both', box(({ rules, ask, dir }) => {
  const own = ask({ ownTree: true })
  make(rules, own)
  assert.equal(rules.use(ME, ask()), false)
  assert.equal(rules.use(ME, own), true)
  assert.deepEqual(rules.list(ME).map((r) => r.ownTree), [true])
  // The yeses to the one are not counted for the other.
  assert.deepEqual([rules.yes(ME, ask()), rules.yes(ME, ask())], [null, null])
  // One from before this was kept says nothing of a tree.
  const file = path.join(dir, 'data', `rules-${ME}.json`)
  writeFileSync(file, JSON.stringify({ version: 1, rules: [{ id: 'x', action: 'start', program: 'claude', folder: own.folder, at: new Date(Date.UTC(2026, 0, 10)).toISOString(), used: 0 }], counts: [] }))
  assert.deepEqual([rules.use(ME, own), rules.use(ME, ask()), rules.list(ME).length], [false, false, 0])
  make(rules, own)
  rules.no(ME, ask())
  assert.deepEqual(rules.list(ME), [])
}))

test('a no starts the count again and ends a rule', box(({ rules, ask }) => {
  rules.yes(ME, ask())
  rules.yes(ME, ask())
  rules.no(ME, ask())
  assert.equal(rules.yes(ME, ask()), null)
  rules.no(ME, ask())
  make(rules, ask())
  rules.no(ME, ask({ phone: true }))
  assert.equal(rules.use(ME, ask()), false)
}))

test('some things are always asked', box(({ rules, ask, folder }) => {
  const never: Partial<RuleAsk>[] = [{ action: 'choose' }, { action: 'plan' }, { action: 'haszno' }, { action: 'haszno_api_call' }, { risk: 'high' }, { phone: true }, { sawShopData: true },
    { program: 'worker' }, { action: 'message' }, { action: 'interrupt', own: false }, { folder: 'tree' }, { folder: path.join(folder, 'none') }]
  for (const more of never) for (let i = 0; i < 4; i++) assert.equal(rules.yes(ME, ask(more)), null, JSON.stringify(more))
  make(rules, ask({ action: 'message', own: true }))
  assert.equal(rules.use(ME, ask({ action: 'message', own: true })), true)
  for (const more of [{ own: false }, { own: true, phone: true }, { own: true, sawShopData: true }, { own: true, risk: 'high' as const }]) {
    assert.equal(rules.use(ME, ask({ action: 'message', ...more })), false, JSON.stringify(more))
  }
}))

test('it matches exactly the action, the program and the real folder', box(({ rules, ask, dir, folder }) => {
  make(rules, ask())
  const link = path.join(dir, 'link')
  symlinkSync(folder, link, 'junction')
  assert.equal(rules.use(ME, ask({ folder: link })), true)
  const sub = path.join(folder, 'sub')
  mkdirSync(sub)
  for (const more of [{ folder: sub }, { folder: dir }, { program: 'codex' }, { action: 'interrupt', own: true }]) assert.equal(rules.use(ME, ask(more)), false, JSON.stringify(more))
  // The link now leads elsewhere.
  rmSync(link, { recursive: true, force: true })
  symlinkSync(sub, link, 'junction')
  assert.equal(rules.use(ME, ask({ folder: link })), false)
}))

test('it ends after 30 days, after 50 uses, or when deleted', box(({ rules, ask, pass }) => {
  make(rules, ask())
  pass(29)
  assert.equal(rules.use(ME, ask()), true)
  pass(1)
  assert.equal(rules.use(ME, ask()), false)
  assert.deepEqual(rules.list(ME), [])
  make(rules, ask())
  for (let i = 0; i < RULE_USES; i++) assert.equal(rules.use(ME, ask()), true)
  assert.equal(rules.use(ME, ask()), false)
  make(rules, ask())
  rules.remove(ME, rules.list(ME)[0].id)
  assert.equal(rules.use(ME, ask()), false)
  make(rules, ask())
  pass(-3)
  assert.equal(rules.use(ME, ask()), false)
}))

test('a broken file has no rules, and the file is private', box(({ rules, ask, dir }) => {
  make(rules, ask())
  const file = path.join(dir, 'data', `rules-${ME}.json`)
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  writeFileSync(file, 'nonsense')
  assert.equal(rules.use(ME, ask()), false)
  assert.deepEqual(rules.list(ME), [])
}))
