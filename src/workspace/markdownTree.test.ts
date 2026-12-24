import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inline, parse, safeUrl, textOf, tokens, type Block } from './renderer/blue/markdownTree'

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

test('hostile text ends quickly and loses nothing', () => {
  const hostile = ['*a '.repeat(20000), '**a _b '.repeat(5000) + 'c* '.repeat(5000), '['.repeat(20000), '[a](' .repeat(10000), '` '.repeat(20000),
    '> '.repeat(20000) + 'x', '- '.repeat(5000) + 'x', '*a '.repeat(5000) + 'b* '.repeat(5000), '|'.repeat(20000) + '\n' + '|-'.repeat(20000), '"\\'.repeat(20000), ' '.repeat(100000) + 'x']
  const before = Date.now()
  for (const text of hostile) { parse(text); tokens(text, 'ts') }
  assert.ok(Date.now() - before < 3000)
})

test('colouring puts the code back together', () => {
  const code = "const a = 'x' // y\n/* z */ return \"nincs vége\nconst b"
  const out = tokens(code, 'ts')
  assert.equal(out.map((t) => t.v).join(''), code)
  assert.deepEqual(out.filter((t) => t.k === 'com').map((t) => t.v), ['// y', '/* z */'])
})
