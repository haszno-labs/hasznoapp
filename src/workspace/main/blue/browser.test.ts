import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkScript, parseCheck, parseSpaces } from './browser'

test('the check script is valid code, whatever the address holds', () => {
  const AsyncFunction = (async () => undefined).constructor as new (...a: string[]) => unknown
  const script = checkScript('https://haszno.test/rolunk?x=`${1}\'"</script>', 12)
  assert.doesNotThrow(() => new AsyncFunction('createTaskSpace', script))
  assert.match(script, /· v12 ·/)
})

test('findings come back as data; a page that is not the draft is an error', () => {
  assert.deepEqual(parseCheck('zaj\nBLUE_CHECK {"found":[{"size":"phone","problem":"text is cut off","where":"p „Szia”"}]}\n'), [{ size: 'phone', problem: 'text is cut off', where: 'p „Szia”' }])
  assert.throws(() => parseCheck('BLUE_CHECK {"error":"not-open"}'), /connect haszno/)
  assert.throws(() => parseCheck(''), /no answer/)
})

test('a space is listed without the secrets of its address', () => {
  const [s] = parseSpaces(JSON.stringify({ spaces: [{ id: 3, name: 'bolt', ownership: 'agent', title: 'Belépés', url: 'https://a.test/be?code=titok', pane: { id: '%6', socket: '/tmp/s' } }, { id: 'x' }] }))
  assert.deepEqual(s, { id: 3, name: 'bolt', ownership: 'agent', title: 'Belépés', url: 'https://a.test/be', pane: { id: '%6', socket: '/tmp/s' } })
})
