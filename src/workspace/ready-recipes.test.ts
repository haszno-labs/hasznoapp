import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanText, noFiles, visible } from './main/blue/logic'
import { checkWords } from './main/blue/schedule'
import { NEW_SCHEDULE } from './renderer/blue/notes'
import { isRecipe, planOf, recipeTitle, RECIPES } from './renderer/blue/ready-recipes'

test('every ready recipe can be timed as it is: length, secrets, day and time', () => {
  assert.equal(RECIPES.length, 9)
  assert.equal(new Set(RECIPES.map((r) => r.id)).size, RECIPES.length)
  assert.equal(new Set(RECIPES.map((r) => r.title)).size, RECIPES.length)
  for (const r of RECIPES) {
    assert.deepEqual(checkWords(r), { title: r.title, task: r.task }, r.title)
    assert.ok(r.days.length > 0 && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time), r.title)
    assert.ok(r.about.length <= 80, r.title)
    // What leaves the field is what BLUE gets.
    assert.equal(noFiles(visible(cleanText(r.task, 4000))).trim(), r.task, r.title)
  }
})

test('every ready recipe says what the answer holds, what to do without data, and that nothing goes live', () => {
  for (const { title, task } of RECIPES) {
    assert.match(task, /válasz|A végén/i, title)
    assert.match(task, /nem tud|hiányz|nincs|nem lát/i, title)
    assert.match(task, /Semmit ne (?:módosíts|küldj el|tegyél közzé)|semmit ne tegyél közzé|csak javasolj|ne írd át|vázlatot ne készíts/i, title)
  }
  const of = (id: string): string => RECIPES.find((r) => r.id === id)!.task
  assert.match(of('price'), /soha ne legyen a beszerzési ár és a beállított legkisebb hasznom összege alatt, nettóban számolva/)
  assert.match(of('sale'), /legkisebb hasznom összege alá, nettóban számolva/)
  assert.match(of('sale'), /elmúlt 30 nap legalacsonyabb/)
  assert.match(of('buy'), /megrendelés gombját ne nyomja meg/)
  // A timed one has nobody to ask.
  for (const { title, task } of RECIPES) assert.doesNotMatch(task, /kérdezd meg|kérdezz/i, title)
  // Never a word of shops that price together.
  for (const { task } of RECIPES) assert.doesNotMatch(task, /összehangol|közös ár|együtt áraz/i)
})

test('a recipe fills the new schedule, and never brings a yes to drafts', () => {
  for (const r of RECIPES) assert.deepEqual(planOf(r, 'bolt'), { title: r.title, task: r.task, shop: 'bolt', days: r.days, time: r.time, drafts: false })
  assert.deepEqual(planOf({ title: 'Saját', task: 'Nézd meg.' }, null), { ...NEW_SCHEDULE, title: 'Saját', task: 'Nézd meg.' })
})

test('only words that are not a recipe yet are offered for saving, under a name of their own', () => {
  assert.equal(isRecipe(`${RECIPES[0].task}\n`, []), true)
  assert.equal(isRecipe(`${RECIPES[0].task} És még ez.`, []), false)
  assert.equal(isRecipe('Nézd meg.', [{ id: 'a', title: 'x', task: 'Nézd meg.' }]), true)
  assert.equal(recipeTitle('Nézd meg a kosarat. Utána írj.'), 'Nézd meg a kosarat')
  assert.equal(recipeTitle('Írd össze:\n- egy'), 'Írd össze')
  assert.equal(recipeTitle('  Nézd  végig a boltot '), 'Nézd végig a boltot')
  const long = recipeTitle('Írd össze az összes olyan terméket, amelynek nincs képe, és mondd meg, hány van')
  assert.equal(long, 'Írd össze az összes olyan terméket, amelynek nincs…')
  assert.ok(recipeTitle('x'.repeat(200)).length <= 51)
})
