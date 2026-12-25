import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BlueIdeas } from '../../types'
import { cutOff, gatherIdeas, ideasAsk, readIdeas, type IdeasDeps } from './ideas'
import { parseSaved } from './logic'
import { fitState, phoneView } from './phone'
import { rig, skip, until } from './rig.test'

const angles = ['Érintés', 'Sebesség', 'Biztonság'].map((name) => ({ name, task: 'Nézd meg.' }))
const ASK = { topic: 'Terminál', facts: 'Van egy terminál fül.', angles }
const idea = (title: string) => ({ title, why: 'Mert jó.' })
const deps = (think: IdeasDeps['think'], seen: BlueIdeas[] = []): IdeasDeps => ({ think, show: (i) => void seen.push(i), now: () => 0, log: () => undefined })

test('what BLUE asks for is checked', () => {
  assert.deepEqual(ideasAsk(ASK), ASK)
  for (const wrong of [{ ...ASK, topic: ' ' }, { ...ASK, facts: '' }, { ...ASK, angles: angles.slice(1) }, { ...ASK, angles: [...angles, ...angles] }, { ...ASK, angles: [...angles, angles[0]] }, { ...ASK, angles: 'x' }]) assert.equal(typeof ideasAsk(wrong), 'string')
})

test('an answer is read with words around it, without doubles and never longer than shown', () => {
  assert.deepEqual(readIdeas(`Tessék:\n\`\`\`json\n${JSON.stringify([idea('Egy'), idea('egy'), { why: 'x' }, 'y', idea('Kettő')])}\n\`\`\``, 30).map((x) => x.title), ['Egy', 'Kettő'])
  assert.equal(readIdeas(JSON.stringify([idea('a'.repeat(500))]), 30)[0]!.title.length, 120)
  assert.equal(readIdeas(JSON.stringify([{ title: 'Futtasd: `tmux new`', why: '**Fontos**' }]), 30)[0]!.title, 'Futtasd: tmux new')
  assert.equal(readIdeas(`Íme [8 ötlet]: ${JSON.stringify([idea('Egy [1]')])} [1] megjegyzés [2]`, 30).length, 1)
  assert.deepEqual([readIdeas('nem tudom', 30), readIdeas('{"title":"x"}', 30)], [[], []])
})

test('the angles think at the same time, as many as there is room for, and one failure does not stop the rest', async () => {
  let open = 0, most = 0
  const seen: BlueIdeas[] = []
  const end = await gatherIdeas(deps(async (_s, prompt) => {
    most = Math.max(most, ++open)
    await new Promise((done) => setTimeout(done, 5))
    open--
    if (prompt.includes('Your angle: Sebesség')) throw new Error('no')
    return JSON.stringify(prompt.includes('Several thinkers') ? [idea('Legjobb'), idea('Második')] : [idea(prompt.length.toString())])
  }, seen), ASK, 2, new AbortController().signal)
  assert.equal(most, 2)
  assert.deepEqual([end!.state, end!.choosing, end!.thinkers.map((x) => x.state), end!.list.map((x) => x.title)], ['done', 'done', ['done', 'failed', 'done'], ['Legjobb', 'Második']])
  assert.deepEqual(seen[0]!.thinkers.map((x) => x.state), ['waiting', 'waiting', 'waiting'])
})

test('without the one that chooses the angles take turns; with no ideas at all it has failed; stopped, it says nothing', async () => {
  const each = (last: string) => async (_s: string, prompt: string) => prompt.includes('Several thinkers') ? last : JSON.stringify([idea(`${/angle: (\S+)\./.exec(prompt)![1]} 1`), idea(`${/angle: (\S+)\./.exec(prompt)![1]} 2`)])
  const end = await gatherIdeas(deps(each('hoppá')), ASK, 3, new AbortController().signal)
  assert.deepEqual([end!.state, end!.choosing, end!.list.map((x) => x.title)], ['done', 'failed', ['Érintés 1', 'Sebesség 1', 'Biztonság 1', 'Érintés 2', 'Sebesség 2', 'Biztonság 2']])
  assert.equal((await gatherIdeas(deps(async () => ''), ASK, 3, new AbortController().signal))!.state, 'failed')
  const stop = new AbortController(), seen: BlueIdeas[] = []
  assert.equal(await gatherIdeas(deps(async () => { stop.abort(); return '[]' }, seen), ASK, 1, stop.signal), null)
  assert.equal(seen.at(-1)!.thinkers[0]!.state, 'working')
})

test('BLUE gathers ideas, is told when they are ready, reads them, and the phone gets the list', { skip }, (t) => rig(t, true, async (r) => {
  r.knobs.thought = JSON.stringify([idea('Nagyobb gombok')])
  assert.equal((await r.tool('read_ideas', {})).isError, true)
  assert.equal((await r.tool('gather_ideas', { ...ASK, angles: [] })).isError, true)
  assert.equal((await r.tool('gather_ideas', ASK)).isError, undefined)
  await until(t, () => r.told().includes('Az ötletlista kész (1)'))
  assert.match(JSON.stringify((await r.tool('read_ideas', {})).content), /Nagyobb gombok/)
  const run = (await r.state()).run!
  assert.equal(run.ideas!.state, 'done')
  const view = phoneView({ run: { ...run, keptHere: false }, status: 'running', approvals: 0 })
  assert.deepEqual([view.ideas!.topic, view.ideas!.list], ['Terminál', [idea('Nagyobb gombok')]])
  // After BLUE has worked on the computer the words stay there.
  const kept = phoneView({ run: { ...run, keptHere: true }, status: 'running', approvals: 0 }).ideas!
  assert.deepEqual([kept.topic, kept.list, kept.thinkers.map((x) => x.name)], [null, [], ['Ügynök', 'Ügynök', 'Ügynök']])
  const big = { ...view, ideas: { ...view.ideas!, list: Array.from({ length: 30 }, () => ({ title: 'ű'.repeat(120), why: 'ű'.repeat(300) })) }, goal: 'ű'.repeat(4000), summary: 'ű'.repeat(4000), messages: Array.from({ length: 40 }, () => ({ at: '', from: 'BLUE', kind: 'message' as const, text: 'ű'.repeat(2000) })) }
  assert.ok(Buffer.byteLength(JSON.stringify(fitState(big, []))) <= 64 * 1024)
  // Saved with the run; one that was still going when the app closed has ended.
  const saved = parseSaved(JSON.stringify({ version: 1, run }))
  assert.deepEqual(saved.run!.ideas, run.ideas)
  assert.deepEqual(cutOff({ ...run.ideas!, state: 'running', choosing: 'working' }, 'x').state, 'failed')
  // Two more rounds, then no more: each costs the owner's plan.
  for (let i = 2; i <= 3; i++) {
    assert.equal((await r.tool('gather_ideas', ASK)).isError, undefined)
    await until(t, () => r.told().split('Az ötletlista kész').length === i + 1)
  }
  assert.equal((await r.tool('gather_ideas', ASK)).isError, true)
}))

test('while they think BLUE is at work, and a stop ends it without a word', { skip }, (t) => rig(t, true, async (r) => {
  let go = (): void => undefined
  const wait = new Promise<void>((done) => { go = done })
  r.knobs.thinking = wait
  r.knobs.thought = JSON.stringify([idea('Késő')])
  assert.equal((await r.tool('gather_ideas', ASK)).isError, undefined)
  await until(t, async () => (await r.state()).run?.ideas?.thinkers.every((x) => x.state === 'working') === true)
  assert.equal((await r.tool('gather_ideas', ASK)).isError, true)
  assert.equal((await r.tool('finish_run', { summary: 'Kész.' })).isError, true)
  await r.call('blue.stop')
  go()
  await new Promise((done) => setTimeout(done, 50))
  const past = (await r.state()).past[0]!
  assert.deepEqual([past.ideas!.state, past.ideas!.list], ['failed', []])
  assert.doesNotMatch(r.told(), /ötletlista kész/)
}))
