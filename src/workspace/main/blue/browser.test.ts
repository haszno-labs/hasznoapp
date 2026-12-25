import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkScript, parseCheck, parseShot, parseSpaces, shotScript } from './browser'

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
