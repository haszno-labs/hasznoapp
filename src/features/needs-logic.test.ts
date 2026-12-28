import test from 'node:test'
import assert from 'node:assert/strict'
import type { BlueState } from '../workspace/types'
import { claudeSignedIn, describeNeeds, ghSignedIn, installCommand, managersFor, type NeedsInput } from './needs-logic'
import { readSaid, SAY } from './own-page-logic'

const blue = (over: Partial<BlueState> = {}): BlueState => ({ supported: true, tmux: true, claude: true, access: 'write', keyTrouble: null, ...over }) as BlueState
const input = (over: Partial<NeedsInput> = {}): NeedsInput => ({
  platform: 'linux', manager: 'apt-get', blue: blue(), haszno: true, claude: { version: '2.1.358', signedIn: true }, gh: { found: true, signedIn: true }, ego: true, server: true,
  adapter: { found: true, version: '0.30.0', installHint: 'npm install -g x', loginHint: 'x login' }, ads: { state: 'ready', version: '0.14.0' }, ...over
})
const row = (i: NeedsInput, id: string) => {
  const v = describeNeeds(i)
  const found = [...v.needed, ...v.extras].find((r) => r.id === id)
  assert.ok(found, id)
  return found
}

test('needs: with everything there nothing is asked for', () => {
  const v = describeNeeds(input())
  assert.equal(v.title, 'BLUE indulásra kész')
  assert.deepEqual([...v.needed, ...v.extras].filter((r) => r.state !== 'ok' || r.command || r.action), [])
  assert.deepEqual(v.needed.map((r) => r.id), ['tmux', 'claude', 'claude-login', 'key'])
})

test('needs: the command fits the package manager that is there', () => {
  const tmux = (manager: NeedsInput['manager'], platform: NodeJS.Platform = 'linux') => row(input({ manager, platform, blue: blue({ tmux: false }) }), 'tmux')
  assert.deepEqual((['apt-get', 'dnf', 'pacman', 'zypper', 'brew'] as const).map((m) => tmux(m).command),
    ['sudo apt install tmux', 'sudo dnf install tmux', 'sudo pacman -S tmux', 'sudo zypper install tmux', 'brew install tmux'])
  assert.equal(installCommand('pacman', 'gh'), 'sudo pacman -S github-cli')
  // None that is known: no command that would not work.
  assert.equal(tmux(null).command, undefined)
  assert.match(tmux(null, 'darwin').text, /Homebrew/)
  assert.deepEqual([managersFor('darwin'), managersFor('win32'), managersFor('linux')[0]], [['brew'], [], 'apt-get'])
})

test('needs: Claude Code missing, old, signed out, or not telling', () => {
  const v = describeNeeds(input({ blue: blue({ claude: false }) }))
  assert.deepEqual([v.title, v.needed.map((r) => r.id)], ['1 dolog hiányzik BLUE-hoz', ['tmux', 'claude', 'key']])
  assert.equal(row(input({ claude: { version: '2.1.77', signedIn: true } }), 'claude').command, 'claude update')
  const out = row(input({ claude: { version: '2.1.358', signedIn: false } }), 'claude-login')
  assert.deepEqual([out.state, out.command], ['todo', 'claude auth login'])
  // On Haszno credits the owner's own sign-in is not needed, the program still is.
  const on = { credits: { on: true, trouble: null } }
  assert.equal(row(input({ blue: blue(on), claude: { version: '2.1.358', signedIn: false } }), 'claude-login').state, 'ok')
  assert.equal(row(input({ blue: blue({ ...on, claude: false }) }), 'claude').state, 'todo')
  const unsure = describeNeeds(input({ claude: { version: null, signedIn: null } }))
  assert.deepEqual([unsure.title, unsure.needed.map((r) => r.state)], ['BLUE valószínűleg elindul', ['ok', 'unsure', 'unsure', 'ok']])
  assert.deepEqual([claudeSignedIn('{"loggedIn":true}'), claudeSignedIn('{"loggedIn":false}'), claudeSignedIn('{}'), claudeSignedIn('null'), claudeSignedIn('error: unknown command')], [true, false, null, null, null])
  assert.deepEqual([ghSignedIn(0, ''), ghSignedIn(1, 'You are not logged into any GitHub hosts.'), ghSignedIn(1, 'error connecting'), ghSignedIn(null, '')], [true, false, null, null])
})

test('needs: the key, and the sign-in that comes before it', () => {
  assert.deepEqual(row(input({ haszno: false, blue: blue({ access: 'none' }) }), 'key').action, { id: 'signIn', label: 'Belépés' })
  assert.deepEqual(row(input({ blue: blue({ access: 'none' }) }), 'key').action, { id: 'connect', label: 'Összekötés' })
  assert.deepEqual(row(input({ blue: blue({ access: 'read' }) }), 'key').action, { id: 'connect', label: 'Írási jog megadása' })
  assert.deepEqual(row(input({ blue: blue({ access: 'none', keyTrouble: 'revoked' }) }), 'key').action, { id: 'connect', label: 'Összekötés újra' })
  assert.deepEqual([row(input({ blue: blue({ keyTrouble: 'unsure' }) }), 'key').state, row(input({ haszno: null }), 'key').state], ['unsure', 'ok'])
})

test('needs: what BLUE starts without is never called missing', () => {
  const v = describeNeeds(input({ gh: { found: false, signedIn: null }, ego: false, ads: { state: 'no-cli' }, adapter: { found: false, installHint: 'npm install -g x', loginHint: 'x login' } }))
  assert.equal(v.title, 'BLUE indulásra kész')
  assert.deepEqual(v.extras.map((r) => [r.id, r.state]), [['adapter', 'extra'], ['gh', 'extra'], ['ego', 'extra'], ['ads', 'extra'], ['server', 'ok']])
})

test('needs: a server is optional either way', () => {
  const absent = row(input({ server: false }), 'server')
  assert.deepEqual([absent.state, absent.action?.id, absent.text], ['ok', 'server', 'Nincs beállítva. Nélküle a tesztek ezen a gépen futnak, hacsak ki nem kapcsoltad.'])
  assert.equal(row(input(), 'server').text, 'Be van állítva: a blue test ott futtat, ha elérhető.')
  assert.ok(!describeNeeds(input({ platform: 'win32', blue: blue({ supported: false }) })).extras.some((r) => r.id === 'server'))
})

test('needs: Windows hears that the team does not run there', () => {
  const v = describeNeeds(input({ platform: 'win32', manager: null, blue: blue({ supported: false, tmux: false, claude: false }), adapter: { found: false, installHint: 'npm install -g x', loginHint: 'x login' } }))
  assert.match(`${v.title} ${v.lead}`, /Windowson nem fut.*Linux vagy macOS/)
  assert.deepEqual(v.needed.map((r) => [r.id, r.state]), [['adapter', 'todo'], ['key', 'ok']])
  assert.ok(![...v.needed, ...v.extras].some((r) => /tmux|curl/.test(r.command ?? '')))
})

test('own page: only its own lines are read, and broken ones are nothing', () => {
  assert.deepEqual(readSaid(`${SAY}["copy","x\\ny"]`), { name: 'copy', value: 'x\ny' })
  assert.deepEqual([readSaid('hello'), readSaid(`${SAY}{`), readSaid(`${SAY}{"name":"copy"}`), readSaid(`${SAY}[1]`)], [null, null, null, null])
})
