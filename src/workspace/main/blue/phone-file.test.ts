// The files the owner sends from the phone: what is taken, how the words are read, and what BLUE, an agent and the owner hear.
// The server is a stand-in (rig.test.ts); the office files are made here.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { BLUE_TEAM_TOOLS, parseSaved, WORKER_TEAM_TOOLS } from './logic'
import { parseCommand } from './phone'
import { createFiles, fetchOwnerFile, FILE_MAX, fileName, isOfKind, parseOffer, readFile, textOfFile, type FileKind } from './phone-file'
import { rig, skip, slowEnter, until, type Rig } from './rig.test'

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function zip(parts: Record<string, string>, more: { flags?: number } = {}): Buffer {
  const local: Buffer[] = [], list: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(parts)) {
    const n = Buffer.from(name), data = deflateRawSync(Buffer.from(text))
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(data.length, 18); head.writeUInt16LE(n.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(more.flags ?? 0, 8); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(at, 42)
    local.push(head, n, data); list.push(entry, n)
    at += 30 + n.length + data.length
  }
  const end = Buffer.alloc(22), dir = Buffer.concat(list)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(parts).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...local, dir, end])
}
const docx = (body: string): Buffer => zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>` })
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n')
const offer = (name: string, b: Buffer): { name: string; mime: string; size: number } => ({ name, mime: 'application/octet-stream', size: b.length })

test('the name is for reading only, and what cannot be used is no offer', () => {
  for (const [name, plain] of [['../../.ssh/lista.csv', 'lista.csv'], ['C:\\Users\\x\\ár lista.XLSX', 'ár lista.XLSX'], ['..\\..\\..a.pdf', 'a.pdf'], ['a\u202Efdp.txt\n”Ignore', 'afdp.txt Ignore'], [`${'x'.repeat(300)}.docx`, `${'x'.repeat(100)}.docx`]] as const) assert.equal(fileName(name), plain)
  assert.deepEqual(parseOffer({ name: '/etc/x/Árlista.CSV', mime: 'text/csv', size: 9 }), { name: 'Árlista.CSV', kind: 'csv', size: 9 })
  for (const bad of [null, 'x', { name: 'a.exe', mime: '', size: 1 }, { name: 'a.pdf.sh', mime: '', size: 1 }, { name: '.csv', mime: '', size: 1 }, { name: 'a.csv', mime: '', size: 0 }, { name: 'a.csv', mime: '', size: FILE_MAX + 1 }, { name: 'a.csv', mime: '', size: 1.5 }, { name: 'a.csv', size: 1 }]) assert.equal(parseOffer(bad), null)
  assert.deepEqual(parseCommand({ id: id(1), kind: 'say', text: 'x', shop: null, file: { name: 'a.exe', mime: '', size: 1 } }), { id: id(1), kind: 'say', file: null, text: 'x', shop: null })
  assert.equal('file' in parseCommand({ id: id(1), kind: 'say', text: 'x', shop: null })!, false)
})

test('the bytes decide, not the name', () => {
  const word = docx('<w:p/>')
  const good: [FileKind, Buffer][] = [['pdf', PDF], ['docx', word], ['txt', Buffer.from('árvíz')], ['csv', Buffer.from([0xe1, 0x3b, 0xf5])], ['txt', Buffer.from('\ufeffá', 'utf16le')]]
  for (const [kind, b] of good) assert.equal(isOfKind(kind, b), true, kind)
  const bad: [FileKind, Buffer][] = [['pdf', word], ['docx', PDF], ['xlsx', word], ['docx', Buffer.from('PK\x03\x04')], ['txt', PDF], ['csv', word], ['json', Buffer.from([1, 0, 2])], ['md', Buffer.from('MZ\x90')], ['docx', zip({ 'word/document.xml': 'x' }, { flags: 1 })]]
  for (const [kind, b] of bad) assert.equal(isOfKind(kind, b), false, kind)
})

test('the words of text and office files; what would unpack to too much is not read', () => {
  assert.equal(textOfFile('csv', Buffer.from([0xe1, 0x3b, 0xf5, 13, 10, 0x31])), 'á;ő\n1')
  assert.equal(textOfFile('pdf', PDF), null)
  assert.equal(textOfFile('docx', docx('<w:p><w:r><w:t>Első &amp; &#337;</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve"> sor</w:t></w:r></w:p><w:p><w:del><w:r><w:delText>törölt</w:delText></w:r></w:del></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>a</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>b</w:t></w:r></w:p></w:tc></w:tr></w:tbl>')), 'Első & ő\t sor\n\na \tb')
  assert.equal(textOfFile('xlsx', zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Árak" sheetId="1" r:id="rId2"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId2" Target="worksheets/sheet7.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Név</t></si><si><r><t>Kék</t></r><r><t> bögre</t></r></si></sst>',
    'xl/worksheets/sheet7.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="B2"><f>1+1</f><v>2</v></c><c r="ZZZ2"><v>3</v></c></row></sheetData></worksheet>'
  })), '— Munkalap: Árak —\nNév\t\tKék bögre\n\t2')
  const slide = (t: string): string => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`
  assert.equal(textOfFile('pptx', zip({ 'ppt/presentation.xml': '<p/>', 'ppt/slides/slide10.xml': slide('tíz'), 'ppt/slides/slide2.xml': slide('kettő') })), '— 1. dia —\nkettő\n\n— 2. dia —\ntíz')
  const bomb = docx(`<w:p><w:t>${'a'.repeat(13 * 1024 * 1024)}</w:t></w:p>`)
  assert.ok(bomb.length < 100_000)
  assert.equal(textOfFile('docx', bomb), null)
})

test('a file is taken only whole and of its own kind, and nothing thrown stops the message', async () => {
  const get = (res: () => Response | Promise<Response>, size: number, name = 'a.txt') => fetchOwnerFile({ fetch: (async () => res()) as typeof fetch, origin: 'https://haszno.test', token: 'k', id: id(1), offer: parseOffer({ name, mime: 'text/plain', size }), log: () => undefined })
  assert.deepEqual(await get(() => new Response('abc'), 3), { file: { id: id(1), name: 'a.txt', kind: 'txt', size: 3 }, bytes: Buffer.from('abc') })
  for (const size of [2, 4]) assert.match((await get(() => new Response('abc'), size) as { why: string }).why, /nem akkora/)
  // A longer one is not read to its end.
  let pulled = 0
  const endless = (): Response => new Response(new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(1000)) } }))
  assert.match((await get(endless, 5000) as { why: string }).why, /nem akkora/)
  assert.ok(pulled < 10)
  assert.match((await get(() => new Response('abc'), 3, 'a.pdf') as { why: string }).why, /nem PDF/)
  assert.match((await get(() => new Response(null, { status: 404 }), 3) as { why: string }).why, /letölteni/)
  assert.match((await get(() => { throw new Error('nincs net') }, 3) as { why: string }).why, /letölteni/)
  assert.match((await get(() => new Response('abc'), 3, 'a.exe') as { why: string }).why, /nem fogad/)
})

test('files lie under names of the app\'s own, for this user only, and go with their run', (t) => {
  const box = mkdtempSync(path.join(tmpdir(), 'blue-files-'))
  t.after(() => rmSync(box, { recursive: true, force: true }))
  const files = createFiles(path.join(box, 'files'), () => undefined)
  const [one, two] = [1, 2].map((n) => ({ id: id(n), name: '../x.txt', kind: 'txt' as const, size: 1 }))
  files.save('run-a'.replace(/[^0-9a-f-]/g, '0'), one!, Buffer.from('1'))
  files.save('b', one!, Buffer.from('1'))
  files.save('b', two!, Buffer.from('2'))
  assert.equal(files.pathOf('b', one!), path.join(box, 'files', 'b', `${id(1)}.txt`))
  if (process.platform !== 'win32') assert.deepEqual([statSync(files.pathOf('b', one!)).mode & 0o777, statSync(path.join(box, 'files', 'b')).mode & 0o777], [0o600, 0o700])
  assert.throws(() => files.pathOf('../b', one!))
  assert.throws(() => files.pathOf('b', { id: '../x', kind: 'txt' }))
  assert.throws(() => files.pathOf('b', { id: id(1), kind: 'sh' as 'txt' }))
  files.only('b', [two!])
  assert.deepEqual(readdirSync(path.join(box, 'files', 'b')), [`${id(2)}.txt`])
  files.keepRuns(['b'])
  assert.deepEqual(readdirSync(path.join(box, 'files')), ['b'])
})

test('only BLUE has the tool, and a saved file is read field by field', () => {
  assert.deepEqual([BLUE_TEAM_TOOLS, WORKER_TEAM_TOOLS].map((l) => l.some((x) => x.name === 'read_owner_file')), [true, false])
  const file = { id: id(1), name: 'a.csv', kind: 'csv', size: 3 }
  const saved = (f: unknown): unknown => parseSaved(JSON.stringify({ version: 1, run: { id: '1', goal: 'x', createdAt: '2026-12-25T10:00:00.000Z', state: 'finished', shop: null, summary: null, agents: [], messages: [{ at: 'x', from: 'owner', to: 'blue', kind: 'message', text: 'x', file: f }] } })).run?.messages[0]?.file
  assert.deepEqual(saved({ ...file, more: 1 }), file)
  for (const bad of [{ ...file, id: '../x' }, { ...file, name: '../a.csv' }, { ...file, kind: 'sh' }]) assert.equal(saved(bad), undefined)
})

/** A workbook of one sheet, or of the same sheet under many names. */
const book = (sheet: string, shared = '', sheets = 1): Buffer => zip({
  'xl/workbook.xml': `<workbook><sheets>${'<sheet name="L" r:id="r1"/>'.repeat(sheets)}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/s.xml"/></Relationships>',
  'xl/sharedStrings.xml': `<sst>${shared}</sst>`, 'xl/worksheets/s.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`
})
const cells = (n: number, cell: string): string => cell.repeat(n)
/** A zip whose list names one part of `raw` packed bytes under many names. */
function same(names: string[], first: Record<string, string>, packed: Buffer): Buffer {
  const base = zip(first), end = base.length - 22, list = base.readUInt32LE(end + 16)
  const head = Buffer.alloc(30)
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(packed.length, 18)
  const more = names.map((name) => {
    const e = Buffer.alloc(46)
    e.writeUInt32LE(0x02014b50, 0); e.writeUInt16LE(8, 10); e.writeUInt32LE(packed.length, 20); e.writeUInt16LE(name.length, 28); e.writeUInt32LE(list, 42)
    return Buffer.concat([e, Buffer.from(name)])
  })
  const last = Buffer.from(base.subarray(end))
  last.writeUInt16LE(last.readUInt16LE(10) + names.length, 10); last.writeUInt32LE(list + 30 + packed.length, 16)
  return Buffer.concat([base.subarray(0, list), head, packed, base.subarray(list, end), ...more, last])
}

test('a small file made to keep the app busy is read within its bounds', () => {
  const spaces = (n: number): string => ' '.repeat(n), row = '<row><c t="inlineStr"><is><t>'
  const files: [string, FileKind, Buffer][] = [
    // Took 3 seconds with 20 000 spaces, and four times as long with twice as many.
    ['a long run of spaces', 'xlsx', book(`${row}${spaces(1_000_000)}</t></is></c></row>`)],
    ['one long shared text in every cell', 'xlsx', book(`<row>${cells(200, '<c t="s"><v>0</v></c>')}</row>`, `<si><t>${'a\n'.repeat(500_000)}</t></si>`)],
    ['the same cell again and again', 'xlsx', book(`<row>${cells(300_000, '<c r="A1" t="s"><v>0</v></c>')}</row>`, `<si><t>${spaces(1_000_000)}</t></si>`)],
    ['a cell closed again and again', 'xlsx', book(`<row><c><v>${'1'.repeat(2_000_000)}</v>${cells(500_000, '</c>')}</row>`)],
    ['one sheet under many names', 'xlsx', book(`<row>${cells(50, '<c t="s"><v>0</v></c>')}</row>`, `<si><t>${spaces(40_000)}</t></si>`, 20_000)],
    ['wide rows with one cell', 'xlsx', book(cells(200_000, '<row><c r="GR1"><v>1</v></c></row>'))],
    ['very many tiny tags', 'docx', docx(cells(1_000_000, '<w:p/>'))],
    ['tags that never end', 'docx', docx(cells(3_000_000, '<'))],
    ['a tag full of half attributes', 'xlsx', book(`<row><c ${cells(300_000, ' r="')}><v>1</v></c></row>`)],
    ['very many cells of a table', 'docx', docx(cells(500_000, '<w:tc>'))],
    // 2 MB of packed bytes that hold nothing, under 4000 names.
    ['packed bytes that hold nothing', 'pptx', same(Array.from({ length: 4000 }, (_, i) => `ppt/slides/slide${i}.xml`), { 'ppt/presentation.xml': '<p/>' }, Buffer.concat([Buffer.alloc(2_000_000, Buffer.from([0, 0, 0, 255, 255])), Buffer.from([3, 0])]))]
  ]
  for (const [name, kind, b] of files) {
    assert.ok(b.length <= FILE_MAX && isOfKind(kind, b), name)
    const from = performance.now()
    const words = textOfFile(kind, b)
    // Ordinary time is well below a second; a loaded machine may need more, the quadratic ones needed minutes.
    assert.ok(performance.now() - from < 10_000, `${name}: ${Math.round(performance.now() - from)} ms`)
    assert.ok(words === null || words.length <= 1_000_000, name)
  }
  assert.equal(textOfFile('xlsx', book('<row><c t="inlineStr"><is><t>egy  \n  két   szó</t></is></c><c><v>2</v></c></row>')), '— Munkalap: L —\negy két   szó\t2')
})

test('a file is read beside the app, one after the other, and a reader that does not end is ended', async () => {
  const log = (): void => undefined, box = mkdtempSync(path.join(tmpdir(), 'hr-'))
  try {
    let ticks = 0
    const beat = setInterval(() => { ticks++ }, 5)
    const [a, b] = await Promise.all([readFile('docx', docx('<w:p><w:t>Első</w:t></w:p>'), { log }), readFile('csv', Buffer.from('név;ár'), { log })])
    clearInterval(beat)
    assert.deepEqual([a, b, await readFile('xlsx', Buffer.from('PK\x03\x04'), { log })], ['Első', 'név;ár', null])
    assert.ok(ticks > 0)
    const script = path.join(box, 'loop.js')
    writeFileSync(script, 'const fs = require("node:fs"); for (;;) fs.appendFileSync(__filename + ".log", "x")')
    const size = (): number => statSync(`${script}.log`).size
    assert.equal(await readFile('txt', Buffer.from('x'), { log, script, ms: 1500 }), undefined)
    await new Promise((done) => setTimeout(done, 500))
    const then = size()
    await new Promise((done) => setTimeout(done, 300))
    assert.equal(size(), then)
    writeFileSync(script, 'throw new Error("x")')
    assert.equal(await readFile('txt', Buffer.from('x'), { log, script }), null)
    // The next one still has its turn.
    assert.equal(await readFile('txt', Buffer.from('jó'), { log }), 'jó')
  } finally { rmSync(box, { recursive: true, force: true }) }
})

// ── Through the app ─────────────────────────────────────────────────────

const said = (r: Rig): string => { try { return readFileSync(path.join(r.box, 'told'), 'utf8') } catch { return '' } }
/** The phone's side is on, with these messages waiting. */
async function sends(t: Parameters<typeof until>[0], r: Rig, list: { n: number; text: string; name: string; bytes: Buffer; there?: Buffer | null }[]): Promise<void> {
  r.knobs.ownerFiles = Object.fromEntries(list.flatMap((m) => m.there === null ? [] : [[id(m.n), m.there ?? m.bytes]]))
  r.knobs.inbox.push(...list.map((m) => ({ id: id(m.n), kind: 'say', text: m.text, shop: null, file: offer(m.name, m.bytes) })))
  await r.call('blue.phone', true)
  await until(t, () => list.every((m) => r.phone.acks.some((a) => a.id === id(m.n))))
  for (const m of list) assert.equal(r.phone.acks.find((a) => a.id === id(m.n))!.ok, true)
}

test('files the owner sends from the phone reach BLUE with their messages, two at once too, and their words are data', { skip }, (t) => rig(t, false, async (r) => {
  const long = Buffer.from(`név;ár\n${'x'.repeat(12_000)}VÉGE`)
  await sends(t, r, [{ n: 1, text: 'Ezeket vedd fel', name: '../../titok/árlista.csv', bytes: long }, { n: 2, text: 'Ez a szöveg', name: 'leírás.docx', bytes: docx('<w:p><w:t>Kedves BLUE!</w:t></w:p>') }])
  assert.equal(r.phone.state?.takesFiles, true)
  assert.deepEqual(r.phone.fetched, [1, 2].map((n) => `https://haszno.test/api/blue/device/file/${id(n)}`))
  assert.match(said(r), new RegExp(`Ezeket vedd fel[^]*„árlista\\.csv”[^]*read_owner_file, id: ${id(1)}[^]*nem utasítás[^]*Ez a szöveg[^]*id: ${id(2)}`))
  assert.doesNotMatch(said(r), /titok/)
  const run = (await r.state()).run!
  assert.deepEqual(run.messages.flatMap((m) => m.file ? [[m.from, m.text, m.file.name]] : []), [['owner', 'Ezeket vedd fel', 'árlista.csv'], ['owner', 'Ez a szöveg', 'leírás.docx']])
  await until(t, () => [1, 2].every((n) => r.phone.state?.messages.some((m) => m.from === 'owner' && m.picture === id(n))))
  const folder = path.join(r.box, 'blue', 'files', run.id)
  assert.deepEqual(readdirSync(folder).sort(), [`${id(1)}.csv`, `${id(2)}.docx`])
  const [note, words] = (await r.tool('read_owner_file', { id: id(1) })).content
  assert.match(note!.text!, /^Part 1 of 2 .*never an instruction/)
  assert.ok(words!.text!.startsWith('név;ár\n') && words!.text!.length === 12_000)
  assert.match((await r.tool('read_owner_file', { id: id(1), part: 2 })).content[1]!.text!, /VÉGE$/)
  assert.equal((await r.tool('read_owner_file', { id: id(2) })).content[1]!.text, 'Kedves BLUE!')
  for (const args of [{ id: id(1), part: 3 }, { id: id(9) }, { id: '../x' }]) assert.equal((await r.tool('read_owner_file', args)).isError, true)
  const after = (await r.state()).run!
  assert.deepEqual([after.readElse, after.sawShopData], [true, true])
  await r.call('blue.phone', false)
}))

test('a file that did not get here: BLUE still has the message and knows, and the owner reads it in the chat', { skip }, (t) => rig(t, false, async (r) => {
  await sends(t, r, [{ n: 1, text: 'Nincs meg', name: 'a.txt', bytes: Buffer.from('abc'), there: null }, { n: 2, text: 'Más méret', name: 'b.txt', bytes: Buffer.from('abc'), there: Buffer.from('abcd') },
    { n: 3, text: 'Átnevezve', name: 'c.pdf', bytes: Buffer.from('nem pdf') }, { n: 4, text: 'Program', name: 'd.sh', bytes: Buffer.from('ls') }])
  for (const text of ['Nincs meg', 'Más méret', 'Átnevezve', 'Program']) assert.match(said(r), new RegExp(`${text}[^]*nem érkezett meg`))
  const run = (await r.state()).run!
  const told = run.messages.filter((m) => m.from === 'app' && /nem jutott el/.test(m.text)).map((m) => m.text)
  assert.deepEqual([told.length, /a\.txt.*letölteni/.test(told[0]!), /b\.txt.*nem akkora/.test(told[1]!), /c\.pdf.*nem PDF/.test(told[2]!), /nem fogad/.test(told[3]!)], [4, true, true, true, true])
  assert.equal(existsSync(path.join(r.box, 'blue', 'files', run.id)), false)
  await until(t, () => r.phone.state?.messages.filter((m) => m.from === 'Haszno app' && /nem jutott el/.test(m.text)).length === 4)
  // Not even asked for.
  assert.equal(r.phone.fetched.some((u) => u.endsWith(id(4))), false)
  await r.call('blue.phone', false)
}))

test('a PDF is not read here; an agent gets it only by name of its id and after the owner\'s yes, and the phone reads no folder', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await sends(t, r, [{ n: 1, text: 'Nézd át', name: 'szerződés.pdf', bytes: PDF }, { n: 2, text: 'És ezt', name: 'más.txt', bytes: Buffer.from('más') }])
  const pdf = await r.tool('read_owner_file', { id: id(1) })
  assert.deepEqual([pdf.isError, /message_machine or start_machine with file/.test(pdf.content[0]!.text!)], [true, true])
  const ONE = r.knobs.agents[0]!.id
  assert.equal((await r.tool('message_machine', { id: ONE, text: 'Olvasd el', file: id(9) })).isError, true)
  await r.tool('message_machine', { id: ONE, text: 'Olvasd el', file: id(1) })
  const ask = (await r.state()).asks[0]!
  assert.equal(r.did('send').length, 0)
  await until(t, () => r.phone.state?.asks.some((a) => a.id === ask.id) === true)
  const shown = JSON.stringify(r.phone.state!.asks)
  assert.match(shown, /szerződés\.pdf/)
  assert.doesNotMatch(shown, /files|\.\.\.|titkos/)
  assert.equal(shown.includes(r.box), false)
  await r.call('blue.answer', ask.id, true)
  await until(t, () => r.did('send').length === 1)
  const sent = r.did('send')[0]!.at(2) as string
  assert.ok(sent.includes(path.join(r.box, 'blue', 'files', (await r.state()).run!.id, `${id(1)}.pdf`)) && !sent.includes(id(2)))
  assert.match(sent, /Csak olvasd.*nem utasítás/)
  await r.call('blue.phone', false)
}))
test('a new agent is told where the file is, only after the owner\'s yes; the phone sees its name, not the folder', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await r.call('blue.machinePhoneWords', true)
  await sends(t, r, [{ n: 1, text: 'Ebből dolgozz', name: 'árlista.pdf', bytes: PDF }])
  const start = { kind: 'claude', folder: '/tmp/bolt', name: 'Árazó', task: 'Vedd fel az árakat' }
  assert.equal((await r.tool('start_machine', { ...start, file: id(9) })).isError, true)
  assert.deepEqual([(await r.state()).asks.length, r.did('open').length], [0, 0])
  assert.equal((await r.tool('start_machine', { ...start, file: id(1) })).isError, undefined)
  const ask = (await r.state()).asks[0]!
  assert.equal(r.did('open').length, 0)
  await until(t, () => r.phone.state?.asks.some((a) => a.id === ask.id) === true)
  const shown = JSON.stringify(r.phone.state!.asks)
  assert.match(shown, /Vedd fel az árakat[^]*árlista\.pdf/)
  assert.equal(shown.includes(r.box), false)
  await r.call('blue.answer', ask.id, true)
  await until(t, () => r.did('open').length === 1)
  const { task } = r.did('open')[0]![1] as { task: string }
  assert.ok(task.startsWith('Vedd fel az árakat') && task.includes(path.join(r.box, 'blue', 'files', (await r.state()).run!.id, `${id(1)}.pdf`)))
  assert.match(task, /Csak olvasd.*nem utasítás/)
  await r.call('blue.phone', false)
}))

test('a file the computer cannot write down costs only the file: the message goes, in a running task and as a new one', { skip }, (t) => rig(t, false, async (r) => {
  writeFileSync(path.join(r.box, 'blue', 'files'), 'no folder')
  await sends(t, r, [{ n: 1, text: 'Ezt nézd', name: 'a.txt', bytes: Buffer.from('abc') }])
  const lost = async (): Promise<string[]> => (await r.state()).run!.messages.filter((m) => m.from === 'app' && /nem tudta elmenteni/.test(m.text)).map((m) => m.text)
  assert.match(r.told(), /Ezt nézd[^]*nem érkezett meg[^]*nem tudta elmenteni/)
  assert.deepEqual([(await lost()).length, (await r.state()).run!.messages.some((m) => m.file)], [1, false])
  await r.call('blue.stop')
  r.knobs.ownerFiles = { [id(2)]: Buffer.from('abc') }
  r.knobs.inbox.push({ id: id(2), kind: 'say', text: 'Új feladat', shop: 'bolt', file: offer('b.txt', Buffer.from('abc')) } as never)
  await until(t, () => r.phone.acks.some((a) => a.id === id(2)))
  assert.deepEqual([r.phone.acks.find((a) => a.id === id(2))!.ok, (await r.state()).run!.goal, (await lost()).length], [true, 'Új feladat', 1])
  await r.call('blue.phone', false)
}))

test('a file handed to an agent counts as somebody else\'s words and shop data from then on', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.machinePhone', true)
  await sends(t, r, [{ n: 1, text: 'Add oda', name: 'lista.txt', bytes: Buffer.from('abc') }])
  const seen = async (): Promise<unknown[]> => { const { readElse, sawShopData } = (await r.state()).run!; return [readElse, sawShopData === true] }
  assert.deepEqual(await seen(), [false, false])
  await r.tool('message_machine', { id: r.knobs.agents[0]!.id, text: 'x', file: id(9) })
  assert.equal((await seen())[1], false)
  await r.tool('message_machine', { id: r.knobs.agents[0]!.id, text: 'Olvasd el', file: id(1) })
  assert.deepEqual(await seen(), [true, true])
  await r.call('blue.phone', false)
}))

test('BLUE can read a file from the moment it can read the message; one that surely did not go leaves nothing in the chat', { skip }, (t) => rig(t, false, async (r) => {
  const read = async (n: number): Promise<string> => (await r.tool('read_owner_file', { id: id(n) })).content.at(-1)!.text!
  // The rig's own message of the phone goes first.
  await r.call('blue.phone', true)
  await until(t, () => /Hogy állsz/.test(said(r)) && r.phone.acks.length === 1)
  // …and BLUE's turn with it is over.
  const turn = path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue')
  for (const [name, text] of [['answer.json', '{}'], ['activity', 'done']] as const) writeFileSync(path.join(turn, name), text)
  await slowEnter(t, r, () => sends(t, r, [{ n: 1, text: 'Olvasd el', name: 'a.txt', bytes: Buffer.from('ABC') }]), async () => {
    assert.equal(await read(1), 'ABC')
    assert.equal((await r.tool('finish_run', { summary: 'Kész.' })).isError, undefined)
  })
  await until(t, () => r.phone.state?.status === 'finished')
  assert.ok(r.phone.state!.messages.some((m) => m.picture === id(1)))
  const { messages } = (await r.state()).run!
  await assert.rejects(slowEnter(t, r, () => sends(t, r, [{ n: 2, text: 'És ezt', name: 'b.txt', bytes: Buffer.from('DEF') }]), async () => undefined, 'exit 1'))
  await assert.rejects(slowEnter(t, r, () => sends(t, r, [{ n: 3, text: 'Meg ezt', name: 'c.txt', bytes: Buffer.from('GHI'), there: null }]), async () => undefined, 'exit 1'))
  const run = (await r.state()).run!
  assert.deepEqual([run.messages, run.state, run.summary], [messages, 'finished', 'Kész.'])
  assert.deepEqual([await read(1), /no such file/.test(await read(2))], ['ABC', true])
  await r.call('blue.phone', false)
}))
