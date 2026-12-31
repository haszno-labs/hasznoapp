// BLUE's own start: Claude Code asks something first, or shows no sign of life. tmux is the stand-in of the rig.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueStart } from '../../types'
import { jpeg, rig, settle, skip, until, type Rig } from './rig.test'

const QUESTION = ' Trust this repository and your home folder?\n /home/deadpool\n Opened from /home/deadpool/.config/Haszno/blue/work\n Files here can run code without asking. Learn more\n'
const NO = `${QUESTION} ❯ No, exit\n   Yes, I trust this repository and my home folder\n enter to confirm · esc to cancel\n`
const YES = `${QUESTION}   No, exit\n ❯ Yes, I trust this repository and my home folder\n enter to confirm · esc to cancel\n`
const id = (n: number): string => `00000000-0000-4000-8000-0000000000${n}`

const again = async (r: Rig): Promise<void> => { await r.call('blue.stop'); await r.call('blue.start', 'Nézd át a webshopot', 'bolt') }
async function card(t: TestContext, r: Rig): Promise<BlueStart> {
  await until(t, async () => (await r.state()).starts.length > 0)
  return (await r.state()).starts[0]!
}
const lead = async (r: Rig): Promise<string> => (await r.state()).run!.agents[0]!.state

test('a trust question at BLUE\'s start waits for the owner\'s click, and nothing else answers it', { skip }, (t) => rig(t, false, async (r) => {
  r.screen(NO, YES)
  await again(r)
  const start = await card(t, r)
  assert.deepEqual([start.agent, start.kind, start.folder, start.home, await lead(r)], ['blue', 'trust', '/home/deadpool', true, 'waiting'])
  assert.equal(r.notices.filter((n) => n.includes('még nem indult el')).length, 1)

  // Neither a message nor the phone: the Enter after a message would press what is marked.
  await assert.rejects(r.call('blue.say', 'Haladj'), /még nem indult el/)
  r.knobs.inbox.push({ id: id(11), kind: 'answer', text: 'yes', shop: null, ask: start.id })
  await r.call('blue.phone', true)
  await until(t, () => r.phone.acks.length >= 2)
  assert.deepEqual(r.phone.acks.map((a) => a.ok), [false, false])
  assert.equal(JSON.stringify(r.phone.state).includes('/home/deadpool'), false)
  assert.deepEqual([r.keys(), r.told()], [[], ''])

  await r.call('blue.startAnswer', start.id, 'trust')
  assert.deepEqual(r.keys(), ['Down', 'Enter'])
  await until(t, async () => await lead(r) === 'working')
  assert.deepEqual((await r.state()).starts, [])
  await assert.rejects(r.call('blue.startAnswer', start.id, 'trust'), /már nem érvényes/)
}))

test('a phone message that is refused at the start leaves the run as it was', { skip }, (t) => rig(t, false, async (r) => {
  r.screen(NO, YES)
  await again(r)
  const start = await card(t, r)
  await r.call('blue.phone', true)
  await until(t, () => r.phone.acks.length > 0)
  assert.equal(r.phone.acks[0]!.ok, false)
  // Trust in the whole home folder is not asked there, so the owner has to know where it waits.
  assert.match(r.phone.acks[0]!.error!, /még nem indult el: a Claude Code a gépen kérdez valamit, és csak ott/)
  const { run } = await r.state()
  assert.deepEqual([run!.phone, run!.readElse, run!.messages.length, r.told()], [undefined, false, 1, ''])

  // Once the goal has arrived the message goes, and the run is one of the phone.
  await r.call('blue.startAnswer', start.id, 'trust')
  await until(t, async () => await lead(r) === 'working')
  r.knobs.inbox.push({ id: id(12), kind: 'say', text: 'Haladj', shop: null })
  await until(t, () => r.phone.acks.some((a) => a.id === id(12)))
  assert.equal(r.phone.acks.find((a) => a.id === id(12))!.ok, true)
  assert.equal((await r.state()).run!.phone, true)
}))

test('a screen that is drawn late gets one Down, and Enter only once "Yes" is marked', { skip }, (t) => rig(t, false, async (r) => {
  r.screen(NO, YES)
  writeFileSync(path.join(r.box, 'late'), '')
  await again(r)
  await r.call('blue.startAnswer', (await card(t, r)).id, 'trust')
  assert.deepEqual(r.keys(), ['Down', 'Enter'])
}))

test('a question about the home folder is told as such also when its words do not say so', { skip }, (t) => rig(t, false, async (r) => {
  r.screen(` Trust this repository?\n ${r.box}\n ❯ No, exit\n   Yes, I trust this folder and its repository\n enter to confirm\n`) // HOME of the rig
  await again(r)
  const start = await card(t, r)
  assert.deepEqual([start.folder, start.home], [r.box, true])
  assert.match(start.text, /Yes, I trust this folder and its repository$/)
}))

test('what the owner wrote after the goal goes along when BLUE is tried again, in order and once', { skip }, (t) => rig(t, false, async (r) => {
  const task = async (): Promise<string> => readFileSync(path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'task.txt'), 'utf8')
  const goal = await task()
  const retry = async (): Promise<void> => {
    r.screen("  ⎿  You've hit your session limit · resets 3pm\n")
    const start = await card(t, r)
    assert.equal(start.kind, 'limit')
    r.screen(null)
    await r.call('blue.startAnswer', start.id, 'retry')
  }
  await r.call('blue.say', 'A láblécet is')
  await r.call('blue.say', 'Meg a fejlécet')
  await retry()
  const both = `${goal}\n\n[Üzenet a tulajdonostól] A láblécet is\n\n[Üzenet a tulajdonostól] Meg a fejlécet`
  assert.equal(await task(), both)
  await r.call('blue.say', 'És a színeket')
  await retry()
  assert.equal(await task(), `${both}\n\n[Üzenet a tulajdonostól] És a színeket`)
  assert.equal((await r.state()).run!.messages.length, 4)
}))

test('the pictures of an earlier message are named again when BLUE is tried again', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.ownerPicture = jpeg(40, 30)
  r.knobs.inbox = [{ id: id(31), kind: 'say', text: 'Ilyen legyen', shop: null, picture: true, pictures: [id(32)] }]
  await r.call('blue.phone', true)
  await until(t, () => r.phone.acks.some((a) => a.id === id(31)))
  await r.call('blue.phone', false)
  r.screen("  ⎿  You've hit your session limit · resets 3pm\n")
  const start = await card(t, r)
  r.screen(null)
  await r.call('blue.startAnswer', start.id, 'retry')
  assert.match(readFileSync(path.join(r.box, 'blue', 'runs', (await r.state()).run!.id, 'blue', 'task.txt'), 'utf8'), new RegExp(`Ilyen legyen[^]*look_at_owner_picture[^]*: ${id(31)}, ${id(32)}`))
}))

test('the yes is for the question the owner has read, not for another one', { skip }, (t) => rig(t, false, async (r) => {
  r.screen(NO, YES)
  await again(r)
  const start = await card(t, r)
  r.screen(NO.replace(' /home/deadpool\n', ' /home/masik\n'))
  await assert.rejects(r.call('blue.startAnswer', start.id, 'trust'))
  assert.deepEqual(r.keys(), [])
}))

test('no sign of life for a while is told with the last lines, and it can be tried again', { skip }, (t) => rig(t, false, async (r) => {
  r.screen('Loading…\nAPI_KEY=titok123\n')
  await again(r)
  assert.deepEqual((await r.state()).starts, [])
  r.knobs.skew += 100_000
  const start = await card(t, r)
  assert.deepEqual([start.kind, await lead(r)], ['none', 'waiting'])
  assert.match(start.text, /Loading/)
  assert.doesNotMatch(start.text, /titok123/)
  r.screen(null)
  const before = (await r.state()).run!.id
  await r.call('blue.startAnswer', start.id, 'retry')
  const { run, starts } = await r.state()
  assert.deepEqual([run!.id, run!.goal, run!.agents.map((a) => [a.id, a.state]), starts], [before, 'Nézd át a webshopot', [['blue', 'working']], []])
}))

test('it can be tried again also when its panel was closed and only the owner\'s terminal is left', { skip }, (t) => rig(t, false, async (r) => {
  r.screen('Loading…\n')
  await again(r)
  r.knobs.skew += 100_000
  const start = await card(t, r)
  r.screen(null)
  writeFileSync(path.join(r.box, 'gone'), '')
  await r.call('blue.startAnswer', start.id, 'retry')
  assert.equal(await lead(r), 'working')
}))

test('the tools never came: told at once, and it can be tried again with the same task', { skip }, (t) => rig(t, false, async (r) => {
  await again(r)
  const { run } = await r.state(), dir = path.join(r.box, 'blue', 'runs', run!.id, 'blue')
  // First at work as far as anybody can see, then held back by its hook.
  writeFileSync(path.join(dir, 'activity'), 'working')
  for (let i = 0; i < 20; i++) await settle()
  assert.deepEqual((await r.state()).starts, [])
  rmSync(path.join(dir, 'activity'))
  for (const f of ['toolless', 'ready']) writeFileSync(path.join(dir, f), '')
  const start = await card(t, r)
  assert.deepEqual([start.kind, await lead(r), r.notices.filter((n) => n.includes('nem indult el')).length], ['tools', 'waiting', 1])
  await r.call('blue.startAnswer', start.id, 'retry')
  const after = await r.state()
  assert.deepEqual([after.run!.goal, await lead(r), after.starts, existsSync(path.join(dir, 'toolless'))], ['Nézd át a webshopot', 'working', [], false])
}))

test('while the switch holds, an agent that has not begun is started again from the phone; otherwise only at the computer', { skip }, (t) => rig(t, false, async (r) => {
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true && !(await r.state()).starting)
  r.screen('Loading…\n')
  await r.call('blue.stop')
  r.knobs.inbox.push({ id: id(21), kind: 'say', text: 'Nézd át a webshopot', shop: null })
  await until(t, () => r.phone.acks.some((a) => a.id === id(21)))
  r.knobs.skew += 100_000
  const start = await card(t, r)
  await until(t, () => r.phone.state?.approvals === 1)
  assert.equal(r.phone.state!.asks.length, 0)
  await r.call('blue.machinePhone', true)
  await until(t, () => r.phone.state?.asks.length === 1)
  assert.deepEqual([r.phone.state!.asks[0]!.id, r.phone.state!.approvals], [start.id, 0])
  assert.doesNotMatch(JSON.stringify(r.phone.state!.asks), /Loading/)
  r.screen(null)
  r.knobs.inbox.push({ id: id(22), kind: 'answer', text: 'yes', shop: null, ask: start.id })
  await until(t, () => r.phone.acks.some((a) => a.id === id(22)))
  assert.equal(r.phone.acks.find((a) => a.id === id(22))!.ok, true)
  assert.deepEqual((await r.state()).starts, [])
  await r.call('blue.phone', false)
}))

test('a Claude Code that ended before the goal reached it is told the same way', { skip }, (t) => rig(t, false, async (r) => {
  r.screen("Claude Code didn't start because this folder isn't trusted.\n")
  await again(r)
  writeFileSync(path.join(r.box, 'dead'), '')
  const start = await card(t, r)
  assert.equal(start.kind, 'none')
  assert.match(start.text, /isn't trusted/)
  await until(t, async () => await lead(r) === 'stopped')
}))

test('a normal start shows none of this, and BLUE works in a repository of its own', { skip }, (t) => rig(t, false, async (r) => {
  r.knobs.skew += 100_000
  for (let i = 0; i < 50; i++) await settle() // more than one look at the panels
  assert.deepEqual([(await r.state()).starts, await lead(r), r.keys()], [[], 'working', []])
  assert.equal(r.notices.some((n) => n.includes('indult')), false)
  assert.ok(existsSync(path.join(r.box, 'blue', 'work', '.git')))
}))
