import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inline, parse, safeUrl, textOf, tokens, withNotes, withPrograms, type Block } from './renderer/blue/markdownTree'

const kinds = (src: string): string[] => parse(src).map((b) => b.t)

test('the blocks of an answer', () => {
  assert.deepEqual(kinds('# Cím\n\nSzöveg\n\n- egy\n- kettő\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n\n```ts\nconst x = 1\n```\n> idézet\n\n---'),
    ['h', 'p', 'list', 'table', 'code', 'quote', 'hr'])
})

test('lists nest, and a year is not a list', () => {
  const [list] = parse('1. egy\n   - bent\n2. kettő') as Extract<Block, { t: 'list' }>[]
  assert.equal(list.items.length, 2)
  assert.deepEqual(list.items[0].map((b) => b.t), ['p', 'list'])
  assert.deepEqual(kinds('Ez volt\n2026. december elején.'), ['p'])
})

test('a table keeps the cells it has no column for', () => {
  const [table] = parse('a|b\n-|-\n1|2|3') as Extract<Block, { t: 'table' }>[]
  assert.equal(textOf(table.rows[0][1]), '2 | 3')
})

test('inline marks, and what is not a mark stays', () => {
  assert.deepEqual(inline('**a** `b*c`'), [{ t: 'strong', c: [{ t: 'text', v: 'a' }] }, { t: 'text', v: ' ' }, { t: 'code', v: 'b*c' }])
  for (const text of ['2*3*4', 'snake_case_name', 'egy ** magában', 'nyitva `itt', '[csak] zárójel', '<img src=x onerror=alert(1)>']) assert.equal(textOf(inline(text)), text)
})

test('only http and https may open; the address is always there', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null)
  assert.equal(safeUrl('file:///etc/passwd'), null)
  assert.deepEqual(inline('[itt](javascript:alert(1))'), [{ t: 'link', href: null, url: 'javascript:alert(1)', c: [{ t: 'text', v: 'itt' }] }])
  const [, bare] = inline('lásd https://haszno.com/a_(b).')
  assert.deepEqual(bare, { t: 'link', href: 'https://haszno.com/a_(b)', url: 'https://haszno.com/a_(b)', c: [] })
  const [odd] = inline('https://hаszno.com') // a Cyrillic а
  assert.ok(odd.t === 'link' && odd.url.includes('xn--'))
})

test('a fence that never closes keeps its text', () => {
  assert.deepEqual(parse('```\n<b>\n**x**'), [{ t: 'code', lang: '', v: '<b>\n**x**' }])
})

test('a bare address keeps its own last mark, but not the one that closes emphasis', () => {
  const [end] = inline('https://youtu.be/abc_')
  assert.deepEqual(end, { t: 'link', href: 'https://youtu.be/abc_', url: 'https://youtu.be/abc_', c: [] })
  assert.deepEqual(inline('_https://haszno.com/a_'), [{ t: 'em', c: [{ t: 'link', href: 'https://haszno.com/a', url: 'https://haszno.com/a', c: [] }] }])
})

test('hostile text ends quickly and loses no word', () => {
  const hostile = ['*a '.repeat(20000), '**a _b '.repeat(5000) + 'c* '.repeat(5000), '['.repeat(20000), '[a](' .repeat(10000), '` '.repeat(20000),
    '> '.repeat(20000) + 'x', '- '.repeat(5000) + 'x', '*a '.repeat(5000) + 'b* '.repeat(5000), '|'.repeat(20000) + '\n' + '|-'.repeat(20000), '"\\'.repeat(20000), ' '.repeat(100000) + 'x', '.http:///'.repeat(20000)]
  const before = Date.now()
  const letters = (text: string): string => (text.match(/[a-z]/g) ?? []).join('')
  for (const text of hostile) {
    assert.equal(tokens(text, 'ts').map((t) => t.v).join(''), text)
    // Marks may become formatting; every letter must still be somewhere on the screen.
    const shown: string[] = []
    JSON.stringify(parse(text), (key, value: unknown) => { if ((key === 'v' || key === 'url') && typeof value === 'string') shown.push(value); return value })
    assert.equal(letters(shown.join('')), letters(text), text.slice(0, 20))
  }
  assert.ok(Date.now() - before < 15_000)
})

test('colouring puts the code back together', () => {
  const code = "const a = 'x' // y\n/* z */ return \"nincs vége\nconst b"
  const out = tokens(code, 'ts')
  assert.equal(out.map((t) => t.v).join(''), code)
  assert.deepEqual(out.filter((t) => t.k === 'com').map((t) => t.v), ['// y', '/* z */'])
})

test('the programs are marked in a sentence, never in code, links or file names, and the text stays as it was', () => {
  const found = (src: string): string[] => {
    const all: string[] = []
    JSON.stringify(withPrograms(parse(src)), (_k, v: unknown) => { const n = v as { t?: string; kind?: string; v?: string } | null; if (n?.t === 'program') all.push(`${n.kind}:${n.v}`); return v })
    return all
  }
  assert.deepEqual(found('A **Codex-ügynök** kész, a Codexet és a Claude Code-ot *(Claude Code)* is nézd.'), ['codex:Codex', 'codex:Codexet', 'claude:Claude Code', 'claude:Claude Code'])
  assert.deepEqual(found('# Codex\n\n- Claude Code\n\n> Codex\n\n| Codex | x |\n|---|---|\n| a | Claude Code |'), ['codex:Codex', 'claude:Claude Code', 'codex:Codex', 'codex:Codex', 'claude:Claude Code'])
  assert.deepEqual(found('`Codex` [Codex](https://a.hu/Codex) https://a.hu/Codex src/Codex Codex.md codex Claude CodexBar ~/Claude Code/x\n\n```\nCodex\n```'), [])
  const [p] = withPrograms(parse('A Codex-ügynök kész.')) as Extract<Block, { t: 'p' }>[]
  assert.equal(textOf(p!.c), 'A Codex-ügynök kész.')
})

test('the lines not to be missed become blocks of their own, and no word is lost', () => {
  const of = (src: string): string[] => withNotes(parse(src)).map((b) => b.t === 'note' ? `${b.kind}|${textOf(b.c)}` : b.t === 'p' ? `p|${textOf(b.c)}` : b.t)
  assert.deepEqual(of('Kész.\n**Fontos:** az ár *ma* jár le.\n**Figyelem**: fogy a készlet.\nEz a vége.\nTényleg.\n\n**Következő lépés:** nézd meg.'),
    ['p|Kész.', 'important|Fontos: az ár ma jár le.', 'warning|Figyelem: fogy a készlet.', 'p|Ez a vége.\nTényleg.', 'next|Következő lépés: nézd meg.'])
  assert.deepEqual(of('**Next step:** go on'), ['next|Next step: go on'])
  for (const plain of ['Ez **Fontos:** szó.', '**Fontos:**', '**Fontos** dolog', 'Fontos: ez', '**Más:** ez', '**Egy**\nkettő']) assert.deepEqual(withNotes(parse(plain)), parse(plain), plain)
  assert.deepEqual(of('- **Fontos:** a\n\n```\n**Fontos:** a\n```'), ['list', 'code'])
})
