// interrupt_machine at an agent that stands before a permission or a choice: the owner's yes refuses that request, one Escape,
// and why something did not happen is told in words.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { afterYes } from '../../approvals'
import { agent, rig, skip } from './rig.test'
import { because } from './sent'

const ONE = { id: 'tmux:default:%1' }

test('an agent that waits for a permission: the card says that the request is refused, and it is asked in the free mode too', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.agents = [agent(1, { state: 'permission' })]
  assert.equal((await r.tool('interrupt_machine', ONE)).isError, undefined)
  assert.deepEqual(r.did('interrupt'), [])
  const [ask] = await r.asks()
  assert.match(ask!.title, /^Nyitott kérés elutasítása: /)
  assert.match(`${ask!.why} ${afterYes(ask!)}`, /elutasít.*megmarad/s)
}))

test('a stop that did not happen: the chat, the answer to the yes and BLUE all have the reason in Hungarian', { skip }, (t) => rig(t, false, async (r) => {
  await r.tool('interrupt_machine', ONE)
  const [ask] = await r.asks()
  r.knobs.refusal = because('idle', new Error('It is not working right now; there is nothing to stop.'))
  const reason = /most nem dolgozik, így nincs mit megállítani/
  await assert.rejects(Promise.resolve(r.call('blue.answer', ask!.id, true)), reason)
  assert.ok((await r.state()).run!.messages.some((m) => /^Nem sikerült: Megállítás: /.test(m.text) && reason.test(m.text)))
  assert.match(r.told(), reason)
}))
