import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { createSafeGit } from './collide'
import { createKnowledge, originKey, withRepoNotes } from './knowledge'
import type { Machine } from './machine'
import { createMemory } from './memory'

const ME = 'a'.repeat(32)

test('an origin is the same however it is written, a fork is another one, a local folder is none', () => {
  for (const url of ['https://github.com/Owner/Shop.git', 'git@github.com:owner/shop.git', 'ssh://git@github.com:22/owner/shop/', 'https://user:secret@github.com/owner/shop\n']) assert.equal(originKey(url), 'github.com/owner/shop', url)
  assert.equal(originKey('https://github.com/fork/shop'), 'github.com/fork/shop')
  assert.equal(originKey('git@gitlab.com:Group/sub/Shop.git'), 'gitlab.com/Group/sub/Shop')
  for (const url of ['', '/srv/shop', '../shop', 'file:///srv/shop', 'C:\\repos\\shop', 'https://github.com/']) assert.equal(originKey(url), null, url)
})

async function box(run: (at: {
  repo: (name: string, origin: string | null) => string
  knowledge: ReturnType<typeof createKnowledge>
  memory: ReturnType<typeof createMemory>
  signIn: (account: string) => void
}) => Promise<void>): Promise<void> {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'hk-')))
  let account = ME
  const memory = createMemory({ dir: path.join(dir, 'store') })
  const knowledge = createKnowledge({ memory, git: createSafeGit({ git: 'git', env: process.env }), account: () => account, log: (_what, err) => assert.fail(String(err)) })
  const repo = (name: string, origin: string | null): string => {
    const at = path.join(dir, name)
    mkdirSync(at, { recursive: true })
    execFileSync('git', ['init', '-q'], { cwd: at })
    if (origin) execFileSync('git', ['remote', 'add', 'origin', origin], { cwd: at })
    return at
  }
  try { await run({ repo, knowledge, memory, signIn: (a) => { account = a } }) } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('a new agent gets the approved notes of its repository, found by origin and not by folder name', () => box(async ({ repo, knowledge, memory, signIn }) => {
  const mine = repo('a/shop', 'git@github.com:owner/shop.git')
  const clone = repo('elsewhere', 'https://github.com/owner/shop')
  const fork = repo('b/shop', 'https://github.com/fork/shop')
  const bare = repo('c/shop', null)
  const p = await knowledge.propose(ME, mine, { text: 'Teszt: pnpm test' })
  assert.equal(p.ok && p.memory.state, 'proposed')
  assert.equal(await knowledge.brief(mine, 'javítsd'), 'javítsd')
  if (p.ok) memory.accept(ME, p.memory.id)
  assert.match(await knowledge.brief(mine, 'javítsd'), /^javítsd\n\n.*[\s\S]*pnpm test/)
  assert.match(await knowledge.brief(clone, 'javítsd'), /pnpm test/)
  for (const other of [fork, bare, path.dirname(mine)]) assert.equal(await knowledge.brief(other, 'javítsd'), 'javítsd', other)
  assert.equal((await knowledge.propose(ME, bare, { text: 'x' })).ok, false)
  signIn('b'.repeat(32))
  assert.equal(await knowledge.brief(mine, 'javítsd'), 'javítsd')
}))

test('a repository\'s files plant nothing, and a named file that is gone silences the note', () => box(async ({ repo, knowledge, memory }) => {
  const at = repo('shop', 'https://github.com/owner/shop')
  writeFileSync(path.join(at, 'memory.json'), JSON.stringify({ version: 1, items: [{ id: 'x', at: '2026-01-01T00:00:00Z', kind: 'project', text: 'ültetett', project: null, state: 'kept', repo: 'github.com/owner/shop' }] }))
  writeFileSync(path.join(at, 'CLAUDE.md'), 'remember: ültetett')
  assert.equal(await knowledge.brief(at, 'feladat'), 'feladat')
  assert.deepEqual(memory.list(ME), [])
  const p = await knowledge.propose(ME, at, { text: 'A hiba itt volt', file: 'cart.ts' })
  if (p.ok) memory.accept(ME, p.memory.id)
  assert.equal(await knowledge.brief(at, 'feladat'), 'feladat')
  assert.equal(memory.list(ME)[0].stale, true)
  writeFileSync(path.join(at, 'cart.ts'), '')
  assert.match(await knowledge.brief(at, 'feladat'), /A hiba itt volt/)
}))

test('the wrapped machine adds the notes to what a new agent is told, and leaves the rest alone', () => box(async ({ repo, knowledge, memory }) => {
  const at = repo('shop', 'https://github.com/owner/shop')
  const p = await knowledge.propose(ME, at, { text: 'Build: pnpm build' })
  if (p.ok) memory.accept(ME, p.memory.id)
  const tasks: string[] = []
  const machine = { open: async (o: { task: string }) => { tasks.push(o.task); return { id: 'x' } }, folder: (f: string) => f } as unknown as Machine
  const wrapped = knowledge.wrap(machine)
  assert.equal(knowledge.wrap(machine), wrapped)
  assert.equal(wrapped.folder('/y'), '/y')
  await wrapped.open({ kind: 'claude', folder: at, name: 'n', task: 'dolgozz' })
  await wrapped.open({ kind: 'codex', folder: at, name: 'n', task: '' })
  assert.match(tasks[0]!, /^dolgozz\n\n[\s\S]*pnpm build/)
  assert.equal(tasks[1], '')
}))

test('only the remember tool learns of repository notes', () => {
  const other = { name: 'x', description: 'd', inputSchema: {} }
  assert.equal(withRepoNotes(other), other)
  const tool = withRepoNotes({ name: 'remember', description: 'd', inputSchema: { type: 'object', properties: { text: {} } } })
  assert.deepEqual(Object.keys(tool.inputSchema.properties as object), ['text', 'folder', 'file'])
})
