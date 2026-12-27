// What goes wrong around a message of the owner must not take the message with it.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { existsSync, mkdirSync, mkdtempSync, promises, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { Server } from 'node:net'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import { jpeg, rig, skip, until, type Rig } from './rig.test'
import { createRunFolders } from './run-folders'
import { ended } from './sent'

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const notEmpty = (): Error => Object.assign(new Error('ENOTEMPTY, Directory not empty'), { code: 'ENOTEMPTY' })
async function sent(t: TestContext, r: Rig, n: number, more: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  r.knobs.inbox.push({ id: uuid(n), kind: 'say', text: 'Nézd át a menüt', shop: null, ...more } as never)
  await until(t, () => r.phone.acks.some((a) => a.id === uuid(n)))
  return r.phone.acks.find((a) => a.id === uuid(n))!
}

test('a folder of a run that cannot be cleared away is left and written down; the next sweep takes all but the live one', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hruns-')), log: string[] = []
  for (const id of ['a', 'b', 'c']) mkdirSync(path.join(dir, id, 'blue'), { recursive: true })
  await createRunFolders(dir, (m) => log.push(m), async () => { throw notEmpty() }).sweep('b')
  assert.deepEqual([log, readdirSync(dir)], [['blue: run folder', 'blue: run folder'], ['a', 'b', 'c']])
  const runs = createRunFolders(dir, (m) => log.push(m))
  await runs.sweep('b')
  assert.deepEqual([log.length, readdirSync(dir)], [2, ['b']])
  await runs.sweep(null)
  assert.deepEqual(readdirSync(dir), [])
  rmSync(dir, { recursive: true })
  await runs.sweep(null)
  assert.equal(log.length, 2)
})

test('something still writes into the folder of the last run: the stop and the next message go through, and a new start sweeps it', { skip }, (t) => rig(t, true, async (r) => {
  const real = promises.rm, runs = path.join(r.box, 'blue', 'runs'), old = readdirSync(runs)[0]!
  const stuck = t.mock.method(promises, 'rm', (async (p: string, o: never) => { if (path.dirname(p) === runs) throw notEmpty(); return real(p, o) }) as never)
  await r.call('blue.phone', true)
  await until(t, () => r.phone.acks.length === 1)
  // Its panel is gone, so the message begins a new run.
  writeFileSync(path.join(r.box, 'dead'), '')
  await until(t, async () => (await r.state()).run?.agents.every((a) => a.state === 'stopped') === true)
  rmSync(path.join(r.box, 'dead'))
  assert.deepEqual([(await sent(t, r, 21, {})).ok, (await r.state()).run!.goal], [true, 'Nézd át a menüt'])
  // The page knows each of its own messages again by the command, over a restart too; what was typed at the computer has none.
  assert.equal((await sent(t, r, 23, { text: 'És a láblécet' })).ok, true)
  await r.call('blue.say', 'Ezt a gépnél írtam')
  await r.restart()
  const mine = (): unknown[] => r.phone.state!.messages.filter((m) => m.from === 'owner').map((m) => m.id)
  await until(t, () => mine().length === 3)
  assert.deepEqual(mine(), [uuid(21), uuid(23), undefined])
  await r.call('blue.stop')
  assert.deepEqual([(await r.state()).run, existsSync(path.join(runs, old))], [null, true])
  assert.equal((await sent(t, r, 22, {})).ok, true)
  stuck.mock.restore()
  const live = (await r.state()).run!.id
  await r.restart()
  assert.deepEqual([readdirSync(runs), (await r.state()).run?.id], [[live], live])
}))

test('what could not be cleared away goes when the next run ends', { skip }, (t) => rig(t, true, async (r) => {
  const real = promises.rm, runs = path.join(r.box, 'blue', 'runs')
  const stuck = t.mock.method(promises, 'rm', (async (p: string, o: never) => { if (path.dirname(p) === runs) throw notEmpty(); return real(p, o) }) as never)
  await r.call('blue.stop')
  assert.equal(readdirSync(runs).length, 1)
  stuck.mock.restore()
  await r.call('blue.start', 'Másik munka', 'bolt')
  await r.call('blue.stop')
  assert.deepEqual(readdirSync(runs), [])
}))

test('the app closes while a run begins: the server of that run does not stay open', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.stop')
  const real = Server.prototype.listen, held: Server[] = []
  let open = (): void => undefined
  const slow = t.mock.method(Server.prototype, 'listen', function (this: Server, ...a: unknown[]) {
    if (a[1] !== '127.0.0.1') return real.apply(this, a as never)
    held.push(this)
    open = () => { real.apply(this, a as never) }
    return this
  } as never)
  const begun = r.call('blue.start', 'Másik munka', 'bolt').then(() => 'begun', () => 'refused')
  await until(t, () => held.length === 1)
  slow.mock.restore()
  await r.restart()
  open()
  assert.deepEqual([await begun, held[0]!.listening], ['refused', false])
}))

test('two stops at once: the slower one does not take the run that began in between', { skip }, (t) => rig(t, true, async (r) => {
  const real = promises.rm, runs = path.join(r.box, 'blue', 'runs')
  const waiting: (() => void)[] = []
  const slow = t.mock.method(promises, 'rm', (async (p: string, o: never) => { if (path.dirname(p) === runs) await new Promise<void>((done) => { waiting.push(done) }); return real(p, o) }) as never)
  const stops = [r.call('blue.stop'), r.call('blue.stop')]
  await until(t, () => waiting.length === 2)
  waiting[0]!()
  // Either of the two may have come to its folder first.
  await Promise.race(stops)
  await r.call('blue.start', 'Másik munka', 'bolt')
  waiting[1]!()
  await Promise.all(stops)
  slow.mock.restore()
  assert.equal((await r.state()).run?.goal, 'Másik munka')
  assert.equal((await r.tool('start_agent', { name: 'Főoldal', page: 'home', task: 'Új cím' })).isError, undefined)
}))

test('a message that failed before anything began goes once more by itself; one that fails twice says that BLUE got nothing', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.phone', true)
  await until(t, () => r.phone.acks.length === 1)
  await r.call('blue.stop')
  const told = r.told(), real = fs.writeFileSync
  let left = 2
  t.mock.method(fs, 'writeFileSync', ((file: string, ...rest: [string]) => { if (String(file).endsWith('tmux.conf') && left > 0) { left--; throw new Error('busy disk') } real(file, ...rest) }) as never)
  const failed = await sent(t, r, 21, {})
  assert.deepEqual([failed.ok, failed.error, left, (await r.state()).run], [false, 'Ez most nem sikerült a gépen, és BLUE nem kapott belőle semmit. Küldd el újra egy perc múlva.', 0, null])
  left = 1
  assert.deepEqual([(await sent(t, r, 22, {})).ok, left, (await r.state()).run?.goal, r.told()], [true, 0, 'Nézd át a menüt', told])
}))

test('a picture that cannot be kept does not hold up its message, and the owner hears of it', { skip }, (t) => rig(t, true, async (r) => {
  await r.call('blue.phone', true)
  await until(t, () => r.phone.acks.length === 1)
  const dir = path.join(r.box, 'blue', 'pictures')
  rmSync(dir, { recursive: true, force: true })
  writeFileSync(dir, '')
  r.knobs.ownerPicture = jpeg(400, 800)
  assert.equal((await sent(t, r, 21, { picture: true })).ok, true)
  assert.match(r.told(), /Nézd át a menüt/)
  const said = (await r.state()).run!.messages
  assert.deepEqual([said.find((m) => m.text === 'Nézd át a menüt')!.picture, said.some((m) => m.from === 'app' && /^A fájlod \(kép\) nem jutott el/.test(m.text))], [undefined, true])
}))

test('a title keeps its own mark at the end of a sentence', () => {
  assert.deepEqual(['Mehet?', 'Új ügynök', 'Kész…'].map(ended), ['Mehet?', 'Új ügynök.', 'Kész…'])
})
