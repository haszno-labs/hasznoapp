import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkScript, parseCheck, parseShot, parseSpaces, parseTabs, shotScript, TABS_SCRIPT, type ShotOf } from './browser'

test('the check script is valid code, whatever the address holds', () => {
  const AsyncFunction = (async () => undefined).constructor as new (...a: string[]) => unknown
  const script = checkScript('https://haszno.test/rolunk?x=`${1}\'"</script>', 12)
  assert.doesNotThrow(() => new AsyncFunction('createTaskSpace', script))
  assert.match(script, /· v12 ·/)
})

test('findings come back as data; a page that is not the draft is an error', () => {
  assert.deepEqual(parseCheck('zaj\nBLUE_CHECK {"found":[{"size":"phone","problem":"text is cut off","where":"p „Szia”"}]}\n'), { found: [{ size: 'phone', problem: 'text is cut off', where: 'p „Szia”' }], picture: null })
  assert.deepEqual(parseCheck('BLUE_CHECK {"found":[],"picture":"AAAA"}'), { found: [], picture: 'AAAA' })
  assert.throws(() => parseCheck('BLUE_CHECK {"error":"not-open"}'), /connect haszno/)
  assert.throws(() => parseCheck(''), /no answer/)
})

test('a space is listed without the secrets of its address', () => {
  const [s] = parseSpaces(JSON.stringify({ spaces: [{ id: 3, name: 'bolt', ownership: 'agent', title: 'Belépés', url: 'https://a.test/be?code=titok', pane: { id: '%6', socket: '/tmp/s' } }, { id: 'x' }] }))
  assert.deepEqual(s, { id: 3, name: 'bolt', ownership: 'agent', title: 'Belépés', url: 'https://a.test/be', pane: { id: '%6', socket: '/tmp/s' } })
})

test('a picture of another agent\'s space touches nothing there; an address opens in a space of BLUE\'s own', () => {
  const AsyncFunction = (async () => undefined).constructor as new (...a: string[]) => unknown
  const [space, address] = [shotScript({ space: 3 }), shotScript({ url: 'https://a.test/x=`${1}\'"</script>', phone: true })]
  for (const script of [space, address]) {
    assert.doesNotThrow(() => new AsyncFunction('createTaskSpace', 'useTaskSpace', 'listTaskSpaces', script))
    // page.screenshot() can come back blank.
    assert.match(script, /cdp\('Page\.captureScreenshot', \{ format: 'jpeg'/)
    assert.doesNotMatch(script, /\.screenshot\(/)
  }
  assert.doesNotMatch(space, /goto|click|createTaskSpace|finish|claimTaskSpace|takeOver|Emulation|scrollTo/)
  assert.match(space, /ownership !== 'agent'/)
  assert.doesNotMatch(address, /useTaskSpace/)
  assert.match(address, /createTaskSpace[^]*finally \{\s*await task\.finish\(\{ keep: \[\] \}\)/)
})

test('a picture comes back with the addresses it was taken at, a refusal as an error', () => {
  assert.deepEqual(parseShot('zaj\nBLUE_SHOT {"data":"AAAA","urls":["https://a.test/"]}\n'), { data: 'AAAA', urls: ['https://a.test/'] })
  assert.throws(() => parseShot('BLUE_SHOT {"error":"held"}'), /owner has this browser space/)
  for (const bad of ['', 'BLUE_SHOT {"data":"AAAA"}', 'BLUE_SHOT {"data":"AAAA","urls":[]}', 'BLUE_SHOT {"urls":["https://a.test/"]}']) assert.throws(() => parseShot(bad), /gave no/)
})

// ── The scripts themselves, on a stand-in for the browser ─────────────────

interface Node { nodeId: number; nodeName: string; attributes?: string[]; children?: Node[]; shadowRoots?: Node[]; boxless?: boolean }
interface Tab { targetId: string; title: string; url: string; ready: boolean; fields: Node[] }
const input = (nodeId: number, attributes: string[], more: Partial<Node> = {}): Node => ({ nodeId, nodeName: 'INPUT', attributes, ...more })
/** Two tabs, `b` in front. during: what happens while the picture is taken. */
function browserWith(more: Partial<Tab> = {}, during: (s: { ownership: string; targetIds: string[] }, tab: Tab) => void = () => undefined) {
  const a: Tab = { targetId: 'a', title: 'Árak', url: 'https://bolt.test/arak?x=1', ready: true, fields: [], ...more }
  const b: Tab = { ...a, targetId: 'b', title: 'Rólunk', url: 'https://bolt.test/rolunk', ready: true, fields: [] }
  const spaces = [{ id: 3, ownership: 'agent', targetIds: ['a', 'b'], activeTargetId: 'b' }, { id: 4, ownership: 'agentDelegatedToUser', targetIds: ['c'], activeTargetId: 'c' }]
  const methods: string[] = [], shots: string[] = []
  const cdp = async (method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<unknown> => {
    methods.push(method)
    if (method === 'Target.getTargets') return { targetInfos: [a, b, { targetId: 'c', title: 'Átvett', url: 'https://bolt.test/fiok' }] }
    if (method === 'Target.attachToTarget') {
      if (!spaces[0]!.targetIds.includes(String(params.targetId))) throw new Error('No target with given id found')
      return { sessionId: params.targetId }
    }
    if (method === 'Target.detachFromTarget') return {}
    const tab = sessionId === 'a' ? a : b
    if (!spaces[0]!.targetIds.includes(tab.targetId)) throw new Error('Session with given id not found.')
    if (method === 'Runtime.evaluate') {
      const at = new URL(tab.url)
      const run = new Function('location', 'document', 'scrollX', 'scrollY', 'innerWidth', 'innerHeight', 'devicePixelRatio', `return ${String(params.expression)}`) as (...a: unknown[]) => unknown
      return { result: { value: run(at, { readyState: tab.ready ? 'complete' : 'loading' }, 0, 0, 1280, 800, 1) } }
    }
    if (method === 'DOM.getDocument') return { root: { nodeId: 1, nodeName: '#document', children: tab.fields } }
    if (method === 'DOM.getBoxModel') {
      const all = (list: Node[]): Node[] => list.flatMap((n) => [n, ...all(n.children ?? []), ...all(n.shadowRoots ?? [])])
      if (all(tab.fields).find((n) => n.nodeId === params.nodeId)?.boxless) throw new Error('Could not compute box model.')
      return { model: {} }
    }
    assert.equal(method, 'Page.captureScreenshot')
    shots.push(tab.targetId)
    during(spaces[0]!, tab)
    return { data: `kep-${tab.targetId}` }
  }
  return { cdp, methods, shots, listTaskSpaces: async () => structuredClone(spaces) }
}
async function play(script: string, b: ReturnType<typeof browserWith>): Promise<string> {
  const AsyncFunction = (async () => undefined).constructor as new (...a: string[]) => (...a: unknown[]) => Promise<void>
  const said: string[] = []
  await new AsyncFunction('listTaskSpaces', 'cdp', 'console', 'setTimeout', script)(b.listTaskSpaces, b.cdp, { log: (t: string) => said.push(t) }, (f: () => void) => setImmediate(f))
  return said.join('\n')
}
const TAB: ShotOf = { space: 3, tab: 'a', at: 'https://bolt.test/arak' }

test('every open tab of an agent is listed, without the query of its address; those of a space its owner has are not', async () => {
  const b = browserWith()
  const tabs = parseTabs(await play(TABS_SCRIPT, b))
  assert.deepEqual([...tabs], [[3, [{ id: 'a', title: 'Árak', url: 'https://bolt.test/arak', active: false }, { id: 'b', title: 'Rólunk', url: 'https://bolt.test/rolunk', active: true }]]])
  assert.deepEqual(b.methods, ['Target.getTargets'])
  assert.throws(() => parseTabs('zaj'), /no answer/)
})

test('a tab behind the others gives its own picture, and nothing brings it forward', async () => {
  const b = browserWith()
  assert.deepEqual(parseShot(await play(shotScript(TAB), b)), { data: 'kep-a', urls: ['https://bolt.test/arak?x=1', 'https://bolt.test/arak?x=1'] })
  assert.deepEqual(parseShot(await play(shotScript({ space: 3, tab: 'b', at: 'https://bolt.test/rolunk' }), b)).data, 'kep-b')
  assert.deepEqual(b.shots, ['a', 'b'])
  assert.deepEqual([...new Set(b.methods)].sort(), ['DOM.getDocument', 'Page.captureScreenshot', 'Runtime.evaluate', 'Target.attachToTarget', 'Target.detachFromTarget'])
  assert.doesNotMatch(shotScript(TAB), /await useTaskSpace|activateTarget|bringToFront|goto|click|Emulation|scrollTo/)
})

test('no picture of a tab that has been closed, taken over, led elsewhere or not loaded, before or while it is taken', async () => {
  const refused = async (b: ReturnType<typeof browserWith>, why: RegExp, of = TAB, shots = 0): Promise<void> => {
    const said = await play(shotScript(of), b)
    assert.throws(() => parseShot(said), why)
    assert.equal(b.shots.length, shots)
  }
  await refused(browserWith(), /tab has been closed/, { space: 3, tab: 'x', at: 'https://bolt.test/arak' })
  await refused(browserWith(), /tab has been closed/, { space: 3, tab: 'c', at: 'https://bolt.test/fiok' })
  await refused(browserWith(), /no such browser space/, { space: 9, tab: 'a', at: 'https://bolt.test/arak' })
  await refused(browserWith(), /in hand/, { space: 4, tab: 'c', at: 'https://bolt.test/fiok' })
  await refused(browserWith({ url: 'https://bolt.test/masik' }), /shows another page/)
  await refused(browserWith({ ready: false }), /still loading/)
  await refused(browserWith({}, (s) => { s.targetIds = ['b'] }), /tab has been closed/, TAB, 1)
  await refused(browserWith({}, (s) => { s.ownership = 'agentDelegatedToUser' }), /in hand/, TAB, 1)
  await refused(browserWith({}, (_s, tab) => { tab.url = 'https://bolt.test/masik' }), /shows another page/, TAB, 1)
  await refused(browserWith({}, (_s, tab) => { tab.fields = [input(2, ['type', 'password'])] }), /signs in/, TAB, 1)
})

test('no picture of a page with a field for a password or a code; a hidden form or an ordinary field does not count', async () => {
  const digits = [2, 3, 4, 5].map((n) => input(n, ['maxlength', '1']))
  for (const fields of [[input(2, ['type', 'password'])], [input(2, ['type', 'text', 'autocomplete', 'one-time-code'])], [input(2, ['name', 'otpCode'])], [input(2, ['placeholder', 'Ellenőrző kód'])], digits,
    [{ nodeId: 2, nodeName: 'DIV', shadowRoots: [input(3, ['TYPE', 'Password'])] }], [{ nodeId: 2, nodeName: 'IFRAME', attributes: ['src', 'https://accounts.google.com/gsi/x'] }]]) {
    const b = browserWith({ fields })
    const said = await play(shotScript(TAB), b)
    assert.throws(() => parseShot(said), /signs in/, JSON.stringify(fields))
    assert.deepEqual(b.shots, [])
  }
  const shop = [input(2, ['type', 'password'], { boxless: true }), input(3, ['type', 'hidden', 'name', 'password']), input(4, ['name', 'kuponkod']), input(5, ['placeholder', 'Irányítószám']), digits[0]!]
  assert.equal(parseShot(await play(shotScript(TAB), browserWith({ fields: shop }))).data, 'kep-a')
})
