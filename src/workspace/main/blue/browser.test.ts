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

interface Node { nodeId: number; nodeName: string; nodeValue?: string; frameId?: string; attributes?: string[]; children?: Node[]; shadowRoots?: Node[]; unseen?: boolean }
interface Tab { targetId: string; title: string; url: string; ready: boolean; fields: Node[] }
const input = (nodeId: number, attributes: string[], more: Partial<Node> = {}): Node => ({ nodeId, nodeName: 'INPUT', attributes, ...more })
const text = (nodeValue: string): Node => ({ nodeId: 90, nodeName: '#text', nodeValue })
const label = (words: string, attributes: string[] = []): Node => ({ nodeId: 91, nodeName: 'LABEL', attributes, children: [text(words)] })
/** Two tabs, `b` in front. during: what happens while the picture is taken. */
function browserWith(more: Partial<Tab> & { frame?: Node[]; guarded?: boolean; alone?: boolean } = {}, during: (s: { ownership: string; targetIds: string[] }, tab: Tab) => void = () => undefined) {
  // Another site's frame, and the browser's guard: until this script selects a space, the one selected last counts.
  const { frame, guarded, alone, ...own } = more
  let blocked = guarded === true
  const a: Tab = { targetId: 'a', title: 'Árak', url: 'https://bolt.test/arak?x=1', ready: true, fields: [], ...own }
  const b: Tab = { ...a, targetId: 'b', title: 'Rólunk', url: 'https://bolt.test/rolunk', ready: true, fields: [] }
  const spaces = [{ id: 3, ownership: 'agent', targetIds: ['a', 'b'], activeTargetId: 'b' }, { id: 4, ownership: 'agentDelegatedToUser', targetIds: ['c'], activeTargetId: 'c' }].slice(0, alone ? 1 : 2)
  const methods: string[] = [], shots: string[] = []
  const cdp = async (method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<unknown> => {
    methods.push(method)
    if (method === 'Target.getTargets') return { targetInfos: [a, b, { targetId: 'c', title: 'Átvett', url: 'https://bolt.test/fiok' }] }
    if (blocked && !method.startsWith('Target.')) throw Object.assign(new Error('The user controls this space.'), { error_code: 'EGO_TASK_SPACE_USER_IN_CONTROL' })
    if (method === 'Target.attachToTarget') {
      if (params.targetId === 'f' && frame) return { sessionId: 'f' }
      if (!spaces[0]!.targetIds.includes(String(params.targetId))) throw new Error('No target with given id found')
      return { sessionId: params.targetId }
    }
    if (method === 'Target.detachFromTarget') return {}
    const tab = sessionId === 'f' ? { ...a, fields: frame! } : sessionId === 'a' ? a : b
    if (!spaces[0]!.targetIds.includes(tab.targetId)) throw new Error('Session with given id not found.')
    if (method === 'Runtime.evaluate') {
      const at = new URL(tab.url)
      const run = new Function('location', 'document', 'scrollX', 'scrollY', 'innerWidth', 'innerHeight', 'devicePixelRatio', `return ${String(params.expression)}`) as (...a: unknown[]) => unknown
      return { result: { value: run(at, { readyState: tab.ready ? 'complete' : 'loading' }, 0, 0, 1280, 800, 1) } }
    }
    if (method === 'DOM.getDocument') return { root: { nodeId: 1, nodeName: '#document', children: tab.fields } }
    if (method === 'DOM.resolveNode') return { object: { objectId: params.nodeId } }
    if (method === 'Runtime.callFunctionOn') {
      const all = (list: Node[]): Node[] => list.flatMap((n) => [n, ...all(n.children ?? []), ...all(n.shadowRoots ?? [])])
      return { result: { value: !all(tab.fields).find((n) => n.nodeId === params.objectId)?.unseen } }
    }
    assert.equal(method, 'Page.captureScreenshot')
    shots.push(tab.targetId)
    during(spaces[0]!, tab)
    return { data: `kep-${tab.targetId}` }
  }
  const front = { evaluate: async (f: () => unknown) => ((await cdp('Runtime.evaluate', { expression: `(${String(f)})()` }, 'b')) as { result: { value: unknown } }).result.value, cdp: (m: string, p: Record<string, unknown>) => cdp(m, p, 'b') }
  const useTaskSpace = async (): Promise<unknown> => { methods.push('useTaskSpace'); blocked = false; return { tabs: async () => [{ label: 'p2', active: true, page: front }, { label: 'p1', active: false }] } }
  return { cdp, methods, shots, useTaskSpace, listTaskSpaces: async () => structuredClone(spaces) }
}
async function play(script: string, b: ReturnType<typeof browserWith>): Promise<string> {
  const AsyncFunction = (async () => undefined).constructor as new (...a: string[]) => (...a: unknown[]) => Promise<void>
  const said: string[] = []
  await new AsyncFunction('useTaskSpace', 'listTaskSpaces', 'cdp', 'console', 'setTimeout', script)(b.useTaskSpace, b.listTaskSpaces, b.cdp, { log: (t: string) => said.push(t) }, (f: () => void) => setImmediate(f))
  return said.join('\n')
}
const TAB: ShotOf = { space: 3, tab: 'a', at: 'https://bolt.test/arak?x=1' }

test('every open tab of an agent is listed; those of a space its owner has are not', async () => {
  const b = browserWith()
  const tabs = parseTabs(await play(TABS_SCRIPT, b))
  assert.deepEqual([...tabs], [[3, [{ id: 'a', title: 'Árak', url: 'https://bolt.test/arak?x=1', active: false }, { id: 'b', title: 'Rólunk', url: 'https://bolt.test/rolunk', active: true }]]])
  assert.deepEqual(b.methods, ['Target.getTargets'])
  assert.throws(() => parseTabs('zaj'), /no answer/)
})

test('a tab behind the others gives its own picture, and nothing brings it forward', async () => {
  const b = browserWith({ alone: true })
  assert.deepEqual(parseShot(await play(shotScript(TAB), b)), { data: 'kep-a', urls: ['https://bolt.test/arak?x=1', 'https://bolt.test/arak?x=1'], width: 1280 })
  assert.deepEqual(parseShot(await play(shotScript({ space: 3, tab: 'b', at: 'https://bolt.test/rolunk' }), b)).data, 'kep-b')
  assert.deepEqual(b.shots, ['a', 'b'])
  assert.deepEqual([...new Set(b.methods)].sort(), ['DOM.getDocument', 'Page.captureScreenshot', 'Runtime.evaluate', 'Target.attachToTarget', 'Target.detachFromTarget'])
  assert.doesNotMatch(shotScript(TAB), /activateTarget|bringToFront|goto|click|Emulation|scrollTo/)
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
  for (const url of ['https://bolt.test/masik', 'https://bolt.test/arak?x=2', 'https://bolt.test/arak?x=1#/vevok']) await refused(browserWith({ url }), /shows another page/)
  await refused(browserWith({ ready: false }), /still loading/)
  await refused(browserWith({}, (s) => { s.targetIds = ['b'] }), /tab has been closed/, TAB, 1)
  await refused(browserWith({}, (s) => { s.ownership = 'agentDelegatedToUser' }), /in hand/, TAB, 1)
  await refused(browserWith({}, (_s, tab) => { tab.url = 'https://bolt.test/masik' }), /shows another page/, TAB, 1)
  await refused(browserWith({}, (_s, tab) => { tab.fields = [input(2, ['type', 'password'])] }), /signs in/, TAB, 1)
})

test('a picture that does not come in time is asked for once more, with fewer points; then the owner can be told why', async () => {
  const late = (times: number) => {
    const b = browserWith({ alone: true }), scales: number[] = [], waits: unknown[] = []
    const cdp = async (method: string, params: Record<string, unknown> = {}, sessionId?: string, ms?: number): Promise<unknown> => {
      if (method !== 'Page.captureScreenshot') return b.cdp(method, params, sessionId)
      scales.push((params.clip as { scale: number }).scale)
      waits.push(ms)
      if (scales.length <= times) throw new Error('CDP request timed out: Page.captureScreenshot')
      return b.cdp(method, params, sessionId)
    }
    return { b: { ...b, cdp }, scales, waits }
  }
  const once = late(1)
  assert.equal(parseShot(await play(shotScript(TAB), once.b)).data, 'kep-a')
  assert.deepEqual([once.scales, once.waits], [[2, 1], [30_000, 20_000]])
  const never = late(9), said = await play(shotScript(TAB), never.b)
  assert.throws(() => parseShot(said), /Most nem tudtam képet készíteni/)
  assert.equal(never.scales.length, 2)
})

test('no picture of a page with a field for a password or a code; a hidden form or an ordinary field does not count', async () => {
  const digits = [2, 3, 4, 5].map((n) => input(n, ['maxlength', '1']))
  for (const fields of [[input(2, ['type', 'password'])], [input(2, ['type', 'text', 'autocomplete', 'one-time-code'])], [input(2, ['name', 'otpCode'])], [input(2, ['placeholder', 'Ellenőrző kód'])], [input(2, ['name', 'code', 'inputmode', 'numeric', 'maxlength', '6'])], digits,
    [input(2, ['name', 'emailCode', 'maxlength', '6'])], [input(2, ['name', 'smsOtp'])], [input(2, ['name', 'userPassCode'])], [input(2, ['name', 'activationCode', 'maxlength', '6'])], [input(2, ['placeholder', 'Enter the 6-digit code'])],
    [label('Ellenőrző kód', ['for', 'f1']), input(2, ['id', 'f1'])], [{ ...label('PIN'), children: [text('PIN'), input(2, ['maxlength', '4'])] }],
    [{ nodeId: 2, nodeName: 'DIV', shadowRoots: [input(3, ['TYPE', 'Password'])] }], [{ nodeId: 2, nodeName: 'IFRAME', frameId: 'unknown' }]]) {
    const b = browserWith({ fields })
    const said = await play(shotScript(TAB), b)
    assert.throws(() => parseShot(said), /signs in/, JSON.stringify(fields))
    assert.deepEqual(b.shots, [])
  }
  const shop = [input(2, ['type', 'password'], { unseen: true }), input(3, ['type', 'hidden', 'name', 'password']), input(4, ['name', 'kuponkod']), input(5, ['placeholder', 'Irányítószám']), digits[0]!, input(6, ['type', 'radio', 'id', 'payment_method_otp_simplepay']), input(7, ['name', 'postalCode', 'maxlength', '4']), label('Kuponkód', ['for', 'k']), input(9, ['id', 'k', 'maxlength', '8']),
    { nodeId: 8, nodeName: 'IFRAME', frameId: 'unknown', unseen: true }]
  assert.equal(parseShot(await play(shotScript(TAB), browserWith({ fields: shop }))).data, 'kep-a')
})

test('a frame of another site is looked into: a bank\'s code field refuses the picture, a sign-in button does not', async () => {
  const fields: Node[] = [{ nodeId: 2, nodeName: 'IFRAME', frameId: 'f' }]
  const bank = await play(shotScript(TAB), browserWith({ fields, frame: [input(3, ['autocomplete', 'one-time-code'])] }))
  assert.throws(() => parseShot(bank), /signs in/)
  assert.equal(parseShot(await play(shotScript(TAB), browserWith({ fields, frame: [{ nodeId: 3, nodeName: 'BUTTON' }] }))).data, 'kep-a')
})

test('another space in its owner\'s hands does not stand in the way of this one', async () => {
  const b = browserWith({ guarded: true })
  assert.equal(parseShot(await play(shotScript(TAB), b)).data, 'kep-a')
  assert.deepEqual([b.methods.filter((m) => m === 'useTaskSpace').length, b.shots], [1, ['a']])
  // One refused step makes the browser swallow everything the script says.
  assert.ok(b.methods.indexOf('useTaskSpace') < b.methods.findIndex((m) => !m.startsWith('Target.') && m !== 'useTaskSpace'))
})

test('another error of the browser is not hidden, and does not make the script select the space', async () => {
  const b = browserWith({ alone: true }, () => { throw new Error('Internal error') })
  await assert.rejects(play(shotScript(TAB), b), /Internal error/)
  assert.equal(b.methods.includes('useTaskSpace'), false)
})

test('without a tab the one in front is shown, under the same rules', async () => {
  assert.equal(parseShot(await play(shotScript({ space: 3 }), browserWith())).data, 'kep-b')
  const taken = await play(shotScript({ space: 3 }), browserWith({}, (s) => { s.ownership = 'user' }))
  assert.throws(() => parseShot(taken), /in hand/)
  const asked = await play(shotScript({ space: 3 }), browserWith({}, (_s, tab) => { tab.fields = [input(2, ['type', 'password'])] }))
  assert.throws(() => parseShot(asked), /signs in/)
})

test('the address a page without a title is called by loses its query', () => {
  const title = (t: string): string => parseSpaces(JSON.stringify({ spaces: [{ id: 3, title: t }] }))[0]!.title
  assert.deepEqual(['bolt.test/reset?code=483920', 'https://bolt.test/#token=x', 'Mi ez? Árak', 'Bolt | Rólunk'].map(title), ['bolt.test/reset', 'https://bolt.test/', 'Mi ez? Árak', 'Bolt | Rólunk'])
})
