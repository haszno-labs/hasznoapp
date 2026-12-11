import test from 'node:test'
import assert from 'node:assert/strict'
import { filterActions, navActions, nextZoomLevel, normalize, scoreToken, type PaletteAction } from './palette-logic'

const mk = (id: string, title: string, keywords: string[] = [], subtitle?: string): PaletteAction => ({
  id, title, subtitle, keywords, run: () => {}
})

test('normalize strips Hungarian accents', () => {
  assert.equal(normalize('Árvíztűrő tükörfúrógép ŐÖ'), 'arvizturo tukorfurogep oo')
})

test('scoreToken: exact > prefix > word start > inside > subsequence > none', () => {
  const t = 'iranyitopult'
  assert.ok(scoreToken('iranyitopult', t) > scoreToken('irany', t))
  assert.ok(scoreToken('irany', t) > scoreToken('nyito', t))
  assert.ok(scoreToken('nyito', t) > scoreToken('iyt', t))
  assert.ok(scoreToken('iyt', t) > 0)
  assert.equal(scoreToken('xyz', t), 0)
  assert.ok(scoreToken('ter', 'foo ter') > scoreToken('ter', 'footer'))
})

test('filterActions is accent-insensitive', () => {
  const a = [mk('1', 'Irányítópult'), mk('2', 'Rendelések')]
  assert.deepEqual(filterActions('iranyito', a).map((x) => x.id), ['1'])
  assert.deepEqual(filterActions('RENDELÉS', a).map((x) => x.id), ['2'])
})

test('filterActions: empty query keeps order, no match hides, all tokens required', () => {
  const a = [mk('1', 'B'), mk('2', 'A'), mk('3', 'Foglalás naptár')]
  assert.deepEqual(filterActions('', a).map((x) => x.id), ['1', '2', '3'])
  assert.deepEqual(filterActions('  ', a).map((x) => x.id), ['1', '2', '3'])
  assert.deepEqual(filterActions('qqq', a), [])
  assert.deepEqual(filterActions('foglal naptar', a).map((x) => x.id), ['3'])
  assert.deepEqual(filterActions('foglal zzz', a), [])
})

test('title match outranks keyword match; keywords are searchable', () => {
  const a = [mk('k', 'Valami más', ['rendeles']), mk('t', 'Rendelések')]
  assert.equal(filterActions('rendeles', a)[0].id, 't')
  assert.equal(filterActions('rendeles', a).length, 2)
})

test('navActions: unique ids, /app paths, run navigates to origin+path', () => {
  const acts = navActions()
  assert.ok(acts.length > 60)
  assert.equal(new Set(acts.map((a) => a.id)).size, acts.length)
  assert.ok(acts.every((a) => a.id.startsWith('nav:/app')))
  let got = ''
  const dash = acts.find((a) => a.id === 'nav:/app')!
  dash.run({ appOrigin: 'https://haszno.com', navigate: (u: string) => { got = u } } as never)
  assert.equal(got, 'https://haszno.com/app')
  assert.equal(filterActions('rendelesek', acts)[0].id, 'nav:/app/rendelesek')
})

test('nextZoomLevel steps and clamps', () => {
  assert.equal(nextZoomLevel(0, 1), 0.5)
  assert.equal(nextZoomLevel(0.5, -1), 0)
  assert.equal(nextZoomLevel(5, 1), 5)
  assert.equal(nextZoomLevel(-3, -1), -3)
  assert.equal(nextZoomLevel(2, 0), 0)
})
