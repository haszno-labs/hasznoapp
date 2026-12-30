import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test } from 'node:test'
import { machineBlock } from './machine-access'
import { folderChecker } from './machine-folder'
import { repoIn, rig, skip, until } from './rig.test'

test('no shop is needed, phone consent and owner provenance are independent', () => {
  const local = { shop: null, shopOnly: false, ownWords: true, survey: false }
  const phone = { ...local, phone: true }
  assert.equal(machineBlock(local, true, false, true, false), null)
  for (const run of [phone, { ...phone, shopOnly: true }]) {
    assert.equal(machineBlock(run, true, false, true, true), null)
    assert.match(machineBlock(run, true, false, true, false)!, /Telefonról/)
    assert.ok(machineBlock(run, false, false, true, true))
    assert.ok(machineBlock(run, true, true, true, true))
    assert.ok(machineBlock(run, true, false, false, true))
    for (const extra of [{ scheduled: true }, { survey: true }, { fix: 'open' }, { shopOnly: true, ownWords: undefined }] as const)
      assert.ok(machineBlock({ ...run, ...extra }, true, false, true, true))
  }
  for (const restored of [{ shop: 'shop', survey: false }, { shop: 'shop', survey: false, phone: true, ownWords: true }])
    assert.ok(machineBlock(restored as Parameters<typeof machineBlock>[0], true, false, true, true))
  assert.ok(machineBlock({ ...local, shopOnly: true }, true, false, true, true))
  assert.ok(machineBlock({ ...local, sawShopData: true }, true, false, true, true))
  assert.match(machineBlock({ ...phone, ownWords: undefined, strangers: true }, true, false, true, true)!, /Más program/)
})

test('the next owner message resumes the same no-shop conversation with the current tools and prompt', { skip }, t => rig(t, false, async r => {
  await r.call('blue.stop')
  r.knobs.shop = async () => { throw new Error('no webshop') }
  await r.call('blue.start', 'Kódolás', null)
  const before = (await r.state()).run!
  assert.equal(before.ownWords, true)
  assert.equal(before.shop, null)
  const dir = readFileSync(path.join(r.box, 'dir'), 'utf8').trim()
  const session = '20000000-0000-4000-8000-000000000001'
  const system = () => readFileSync(path.join(dir, 'system.txt'), 'utf8')
  assert.match(system(), /start_machine/)
  for (const on of [false, true]) {
    const tools = await r.toolNames()
    assert.equal(tools.includes('start_machine'), !on)
    writeFileSync(path.join(dir, 'answer.json'), JSON.stringify({ session_id: session, transcript_path: path.join(dir, session + '.jsonl') }))
    writeFileSync(path.join(dir, 'activity'), 'done')
    await r.call('blue.machine', on, false)
    const text = on ? 'Most indulhat' : 'Most állj'
    await r.call('blue.say', text)
    assert.equal((await r.state()).run!.id, before.id)
    assert.ok(readFileSync(path.join(r.box, 'again'), 'utf8').includes('--resume ' + session))
    assert.ok(readFileSync(path.join(dir, 'task.txt'), 'utf8').includes(text))
    assert.equal(system().includes('start_machine'), on)
    assert.equal((await r.toolNames()).includes('message_machine'), on)
  }
}))

test('a busy turn takes the correction immediately and refreshes tools on the next idle message', { skip }, t => rig(t, false, async r => {
  const dir = readFileSync(path.join(r.box, 'dir'), 'utf8').trim()
  assert.ok((await r.toolNames()).includes('start_machine'))
  writeFileSync(path.join(dir, 'activity'), 'working')
  await r.call('blue.machine', false, false)
  await r.call('blue.say', 'Pontosítás')
  assert.match(r.told(), /Pontosítás/)
  assert.equal((await r.tool('list_machine')).isError, true)
  const session = '20000000-0000-4000-8000-000000000002'
  writeFileSync(path.join(dir, 'answer.json'), JSON.stringify({ session_id: session, transcript_path: path.join(dir, session + '.jsonl') }))
  writeFileSync(path.join(dir, 'activity'), 'done')
  await r.call('blue.say', 'Folytasd')
  assert.ok(readFileSync(path.join(r.box, 'again'), 'utf8').includes('--resume ' + session))
  assert.doesNotMatch(readFileSync(path.join(dir, 'system.txt'), 'utf8'), /start_machine/)
}))

test('desktop owner without a shop continues from the phone only with the account grant', { skip }, t => rig(t, true, async r => {
  await r.call('blue.stop')
  r.knobs.shop = async () => { throw new Error('no webshop') }
  await r.call('blue.start', 'Kódolás', null)
  const names = ['list_machine', 'start_machine', 'message_machine']
  assert.equal((await r.tool('list_machine')).isError, undefined)
  await r.call('blue.phone', true)
  await until(t, async () => (await r.state()).run?.phone === true)
  for (const on of [false, true, false]) {
    await r.call('blue.machinePhone', on)
    const tools = await r.toolNames()
    for (const name of names) assert.equal(tools.includes(name), on)
    assert.equal(tools.includes('inspect_machine'), false)
    assert.equal(tools.includes('handoff_project'), false)
    assert.equal((await r.tool('list_machine')).isError === undefined, on)
  }
  await r.call('blue.phone', false)
}))

test('an uncertain remote forces a card even with free starts, and a changed remote invalidates the approval', { skip }, async t => {
  const projects: { path: string }[] = []
  const checkFolder = folderChecker(async () => projects, { PATH: process.env.PATH }, async () => 'unknown')
  await rig(t, true, async r => {
    const folder = repoIn(r)
    const start = () => r.tool('start_machine', { folder, kind: 'claude', name: 'Kosár', task: 'Javítsd a gombot' })
    assert.equal((await start()).isError, true)
    assert.equal((await r.asks()).length, 0)
    projects.push({ path: folder })
    const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: 'pipe' })
    git('remote', 'add', 'origin', 'https://alice:secret-password@github.com/owner/shop.git')
    git('remote', 'set-url', '--push', 'origin', 'ssh://alice:secret-password@host:2222/team/shop.git')
    const unsupported = await start()
    const [ask] = await r.asks()
    assert.match(ask!.why, /nem tudtam ellenőrizni/)
    assert.doesNotMatch(JSON.stringify({ unsupported, ask }), /alice|secret-password/)
    await r.call('blue.answer', ask!.id, false)
    git('config', '--unset', 'remote.origin.pushurl')
    const result = await start()
    const cards = await r.asks()
    assert.equal(cards.length, 1)
    assert.match(cards[0].why, /nem tudtam ellenőrizni/)
    assert.doesNotMatch(JSON.stringify({ result, cards }), /alice|secret-password/)
    git('remote', 'set-url', 'origin', 'https://github.com/owner/other.git')
    await r.call('blue.answer', cards[0].id, true)
    await until(t, () => r.told().includes('távoli tároló időközben megváltozott'))
    assert.equal(r.did('open').length, 0)
  }, { checkFolder })
})

test('ambiguous repository hints require an owner card even for free starts', { skip }, async t => {
  const projects: { path: string }[] = []
  const checkFolder = folderChecker(async () => projects, { PATH: process.env.PATH }, async () => 'allowed')
  await rig(t, true, async r => {
    const folder = repoIn(r)
    projects.push({ path: folder })
    for (const [i, task] of ['Clean up the repo src/components', 'check the repo and/or docs'].entries()) {
      if (i) execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/team/shop.git'], { cwd: folder })
      assert.equal((await r.tool('start_machine', { folder, kind: 'claude', name: 'Kosár', task })).isError, undefined)
      const [ask] = await r.asks()
      assert.match(ask!.why, /nem egyértelmű/)
      assert.equal(r.did('open').length, 0)
      await r.call('blue.answer', ask!.id, false)
    }
  }, { checkFolder })
})

test('only the fixed SSH git login is exempt from the credential guard', { skip }, t => rig(t, false, async r => {
  const url = 'ssh://git@github.com/owner/shop.git'
  const message = (text: string) => r.tool('message_machine', { id: r.knobs.agents[0]!.id, text })
  for (const prefix of ['https://git@', 'ssh://alice@', 'ssh://git:secret@', 'ssh://git@secret@'])
    assert.equal((await message(url + ' ' + prefix + 'github.com/owner/shop.git')).isError, true)
  assert.equal((await message('Javítsd:\nhttps://alice:secret@github.com/owner/shop.git')).isError, true)
  assert.equal((await r.asks()).length, 0)
  // Harmless over several lines: an address and an e-mail address under it, and the fixed login at the start of a line.
  assert.equal((await message('Nézd meg:\n' + url + '\nhttps://pelda.hu\ninfo@pelda.hu')).isError, undefined)
  assert.equal((await r.asks()).length, 1)
}))
