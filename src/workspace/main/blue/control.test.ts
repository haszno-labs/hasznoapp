import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { installCommand, noteProgram, openControl, removeCommand, type CodeScreen, type ControlStatus } from './control'

const script = path.join(process.cwd(), 'assets', 'blue-cli.sh')

test('the blue command: a job, its state, its end', { skip: process.platform === 'win32' }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hc-'))
  const file = path.join(dir, 'control.sock')
  const asked: [string, string | null][] = []
  let status: ControlStatus = { state: 'none', shop: null, summary: null, agents: [], lastToOwner: null }
  const handlers = {
    ask: async (text: string, shop: string | null) => {
      if (text === 'rossz') throw new Error('BLUE-nak írási jogú Haszno-kulcs kell.')
      asked.push([text, shop])
      status = { state: 'finished', shop, summary: 'Kész a főoldal.', agents: [], lastToOwner: null }
    },
    status: () => status,
    screen: async (): Promise<CodeScreen> => ({ run: null, state: status.state, shop: null, messages: [], steps: [], agents: [], asks: [], context: null }),
    past: async () => [{ id: 'r0', at: '2026-12-27T12:00:00.000Z', state: 'finished' as const, shop: null, first: 'Régi feladat', count: 1 }],
    talk: async (id: string) => id === 'r0' ? [{ at: '2026-12-27T12:00:00.000Z', from: 'me' as const, text: 'Régi feladat' }] : null,
    setBrain: async (text: string) => { asked.push([`brain ${text}`, null]); return 'Rendben.' },
    stop: async () => { status = { ...status, state: 'none' } },
    phone: () => 'Telefonról is elérhető: be',
    setPhone: async (to: 'on' | 'off') => { asked.push([`phone ${to}`, null]); return 'Rendben.' },
    terminal: () => 'Terminált is használhat: ki',
    setTerminal: async (to: 'on' | 'off') => { asked.push([`terminal ${to}`, null]); return 'Rendben.' },
    auto: () => 'Automata mód: ki',
    setAuto: async (to: 'on' | 'off') => { asked.push([`auto ${to}`, null]); return 'Rendben.' },
    cloud: async () => 'A Claude felhőben most 7 ügynök dolgozik.',
    logins: () => 'Egyetlen felület sem vár belépésre.',
    login: async (space: number, what: string, from: string | null) => { asked.push([`login ${space} ${what}`, from]); return 'Rendben.' }
  }
  const blue = (...args: string[]): Promise<{ code: number; out: string; err: string }> => new Promise((resolve) => {
    execFile('sh', [script, ...args], { env: { PATH: process.env.PATH, HOME: dir, HASZNO_BLUE_SOCKET: file } }, (e, out, err) => resolve({ code: e ? Number(e.code) : 0, out, err }))
  })
  try {
    assert.equal((await blue('status')).code, 3)
    writeFileSync(file, '') // what a crash leaves behind
    const control = await openControl(dir, handlers, () => undefined)
    try {
      assert.equal(statSync(file).mode & 0o777, 0o600)
      await assert.rejects(openControl(dir, handlers, () => undefined), /Another running app/)
      assert.match((await blue('status')).out, /most nem dolgozik/)
      const done = await blue('--shop', 'bolt', '--wait', 'Írd át $(touch x) "a" címet')
      assert.deepEqual([done.code, asked], [0, [['Írd át $(touch x) "a" címet', 'bolt']]])
      assert.match(done.out, /BLUE megkapta\.\nBLUE elkészült \(bolt\)\.\n\nKész a főoldal\./)
      assert.equal((await blue('--shop', 'bolt', 'plan', 'Gyorsabb', 'kosár')).code, 0)
      assert.match(asked.at(-1)![0], /propose_plan[^]*A cél: Gyorsabb kosár$/)
      assert.equal((await blue('plan')).code, 2)
      status = { ...status, state: 'running', steps: [{ name: 'Egy', state: 'working' }, { name: 'Kettő', state: 'waiting' }] }
      assert.match((await blue('status')).out, /- terv, Egy: dolgozik\n- terv, Kettő: sorra vár/)
      assert.equal((await blue('test npm test')).code, 0)
      assert.deepEqual(asked.at(-1), ['test npm test', null])
      assert.deepEqual(await blue('rossz'), { code: 1, out: '', err: 'BLUE-nak írási jogú Haszno-kulcs kell.\n' })
      assert.equal((await blue('--wiat', 'x')).code, 2)
      status = { ...status, state: 'waiting', lastToOwner: 'Melyik legyen?' }
      assert.match((await blue('wait')).out, /a tulajdonosra vár[^]*Melyik legyen\?/)
      assert.match((await blue('stop')).out, /leállt/)
      assert.equal((await blue('phone')).out, 'Telefonról is elérhető: be\n')
      assert.equal((await blue('phone', 'on')).out, 'Rendben.\n')
      assert.deepEqual([asked.at(-1), (await blue('phone', 'yes')).code], [['phone on', null], 2])
      assert.equal((await blue('terminal')).out, 'Terminált is használhat: ki\n')
      assert.equal((await blue('terminal', 'on')).out, 'Rendben.\n')
      assert.deepEqual([asked.at(-1), (await blue('terminal', 'yes')).code], [['terminal on', null], 2])
      assert.equal((await blue('auto')).out, 'Automata mód: ki\n')
      assert.deepEqual([(await blue('auto', 'on')).out, asked.at(-1), (await blue('auto', 'off')).out, asked.at(-1), (await blue('auto', 'yes')).code], ['Rendben.\n', ['auto on', null], 'Rendben.\n', ['auto off', null], 2])
      assert.equal((await blue('cloud')).out, 'A Claude felhőben most 7 ügynök dolgozik.\n')
      assert.match((await blue('help')).out, /\nblue cloud +\S/)
      assert.deepEqual([(await blue('cloud', 'agents', 'kellenek')).code, asked.at(-1)], [0, ['cloud agents kellenek', null]])
      assert.equal((await blue('login')).out, 'Egyetlen felület sem vár belépésre.\n')
      for (const [args, what] of [[['12'], 'login'], [['12', '--kod'], 'code'], [['12', '--kesz'], 'done']] as const) {
        assert.equal((await blue('login', ...args)).code, 0)
        assert.deepEqual(asked.at(-1), [`login 12 ${what}`, null])
      }
      await new Promise<void>((done) => execFile('sh', [script, 'login', '12'], { env: { PATH: process.env.PATH, HOME: dir, HASZNO_BLUE_SOCKET: file, TMUX: '/tmp/tmux-1000/munka,12,0', TMUX_PANE: '%7' } }, () => done()))
      assert.deepEqual(asked.at(-1), ['login 12 login', 'tmux:munka:%7'])
      for (const args of [['x1'], ['12', '--mas'], ['12', '--kod', '--kesz'], ['']]) assert.equal((await blue('login', ...args)).code, 2)
      const fromPage = await new Promise<number | undefined>((resolve) => request({ socketPath: file, path: '/stop', method: 'POST', headers: { origin: 'https://haszno.com' } }, (r) => { r.resume(); resolve(r.statusCode) }).end())
      assert.equal(fromPage, 403)
    } finally { control.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('the command is installed beside, never over, another program', { skip: process.platform === 'win32' }, () => {
  const home = mkdtempSync(path.join(tmpdir(), 'hh-'))
  const file = path.join(home, '.local', 'bin', 'blue')
  try {
    assert.equal(installCommand(script, home), true)
    assert.equal(statSync(file).mode & 0o111, 0o111)
    removeCommand(home)
    assert.equal(existsSync(file), false)
    writeFileSync(file, 'other')
    assert.equal(installCommand(script, home), false)
    removeCommand(home)
    assert.equal(readFileSync(file, 'utf8'), 'other')
  } finally { rmSync(home, { recursive: true, force: true }) }
})
