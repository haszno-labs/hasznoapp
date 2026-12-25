import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callsOf } from './codex-calls'

/** The processor time of this test in ms: a clock would also count what else the computer is busy with. */
const worked = (): number => { const { user, system } = process.cpuUsage(); return Math.round((user + system) / 1000) }

test('the calls of a program are read as they stand there, whichever way it is written', () => {
  assert.deepEqual(callsOf('const r = await tools.exec_command({"cmd":"echo \\"a\\" \\u00e1","yield_time_ms":1000});\ntext(r.output ?? r);'), [{ tool: 'exec_command', input: { cmd: 'echo "a" á', yield_time_ms: 1000 } }])
  assert.deepEqual(callsOf('const [a, b] = await Promise.all([\n  tools.exec_command({ cmd: \'cat "x"\', tty: true }), // tools.nem({})\n  tools.exec_command({ cmd: `echo \\`y\\` >&2` }),\n]);'), [{ tool: 'exec_command', input: { cmd: 'cat "x"', tty: true } }, { tool: 'exec_command', input: { cmd: 'echo `y` >&2' } }])
  assert.deepEqual(callsOf('await tools.apply_patch("*** Begin Patch\\n+a\\n*** End Patch\\n")'), [{ tool: 'apply_patch', input: '*** Begin Patch\n+a\n*** End Patch\n' }])
  assert.deepEqual(callsOf("await tools.update_plan({plan: [{step: 'Megnézem', status: 'in_progress'}, {step: 'Átírom'}]})"), [{ tool: 'update_plan', input: { plan: [{ step: 'Megnézem', status: 'in_progress' }, { step: 'Átírom' }] } }])
  // What only the running program knows is left out; a text that is put together stays as it is written.
  assert.deepEqual(callsOf('const cmd = "pwd"; tools.exec_command({cmd, workdir: "/", n: f(1, 2), ...rest}); tools.exec_command({ cmd: "cd " + dir, tty: false })'), [{ tool: 'exec_command', input: { workdir: '/' } }, { tool: 'exec_command', input: { cmd: '"cd " + dir', tty: false } }])
  // Texts that are added to one another, or a list of words that is put together, are one text.
  assert.deepEqual(callsOf('tools.a({ x: "ab" + \'cd\' + `ef`, y: ["mysql", "-p" + "x", dir].join(" ") }); tools.b("a" + "b"); tools.c({ x: "ab" + "cd" + dir })'), [{ tool: 'a', input: { x: 'abcdef', y: 'mysql -px …' } }, { tool: 'b', input: 'ab' }, { tool: 'c', input: { x: '"abcd" + dir' } }])
  assert.deepEqual(callsOf('text("tools.exec_command({})"); /* tools.b({}) */ mytools.c({}); tools.d'), [])
  assert.deepEqual(callsOf('tools.a(await tools.b({ x: 1 }))').map((c) => c.tool), ['a', 'b'])
  assert.equal(Object.getPrototypeOf((callsOf('tools.a({ __proto__: { x: 1 } })')[0]!.input)), Object.prototype)
})

test('a hostile program is gone through once, whatever is left open in it', () => {
  const began = worked()
  for (const t of ['"\\"', '"', "'", '`', '\\', '/*', '/', '{', '[', '(', 'tools.a(', 'tools.a({x:', 'tools.a([', 'tools.a({x:"', ',', ':', '{,', 'a.', '-1', '\\u{1', '`${'])
    for (const start of ['', 'tools.a({cmd:', 'tools.a("']) assert.ok(callsOf(start + t.repeat(200_000 / t.length)).length <= 20)
  assert.ok(worked() - began < 10_000, `${worked() - began} ms`)
})
