import { TMUX_SEP } from './logic'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { closedToLooking, freeLook, mayGoFree, needsOwner, spendsCredits } from './needs-owner'

void TMUX_SEP

test('a task that asks for what is always the owner\'s is found, in Hungarian and in English', () => {
  const found: Record<string, string[]> = {
    'kód feltöltése vagy beolvasztása': ['Commitold és pushold az ágat', 'Ha zöld, olvaszd be a main-be', 'Merge it when the tests pass', 'Nyiss PR-t a változásokból', 'Open a pull request', 'gh pr create --fill', 'Töltsd fel a GitHubra', 'gx land --title "x"', 'Ne pusholj semmit'],
    'közzététel vagy élesítés': ['Tedd közzé a cikket', 'Publish the package', 'Deploy to staging', 'Élesítsd az új verziót', 'Rakd ki élesbe', 'Add ki az új verziót', 'Make a new release', 'Run the migration on production'],
    'fizetés vagy kreditköltés': ['Fizesd ki a számlát', 'Vásárolj 100 kreditet', 'Vegyél egy domaint', 'Buy the domain', 'Pay the invoice', 'Költs el 20 kreditet', 'Kérdezd le a haszno_market_domain_overview eszközzel', 'Térítsd vissza az árat'],
    'üzenet vevőnek vagy beszállítónak': ['Írj a beszállítónak, hogy késik', 'Írd meg a vevőnek', 'Küldj e-mailt minden ügyfélnek', 'Email the customers about it', 'Reply to the buyer', 'Válaszolj a vevő levelére', 'Küldd ki a hírlevelet'],
    'törlés': ['Töröld a régi ágakat', 'Delete the old records', 'rm -rf dist', 'DROP TABLE orders', 'git reset --hard origin/main', 'Távolítsd el a régi termékeket', 'Remove the old files', 'Ürítsd ki a kosarat'],
    'rendelés': ['Rendelj 10 darabot', 'Add fel a rendelést', 'Cancel the order', 'Hagyd jóvá a rendeléseket', 'Place an order', 'Stornózd']
  }
  for (const [what, texts] of Object.entries(found)) for (const t of texts) assert.equal(needsOwner(t), what, t)
})

test('plain work goes on without it', () => {
  for (const t of ['Javítsd a rendelések oldalát mobilon', 'Futtasd a teszteket, és commitold', 'Nézd át a PR-t, és mondd el, mit látsz', 'Írj tesztet a kosárhoz', 'Fix the checkout page on small screens',
    'Írd át a vevő oldal címét', 'Look at the payment page and tell me what is wrong', 'Nézd meg, hány rendelés jött tegnap', 'Add a column to the orders table', 'Remove the unused import', 'Fordítsd le angolra a szövegeket', 'Készíts vázlatot a főoldalhoz', 'Handle the push notification setting']) assert.equal(needsOwner(t), null, t)
})

test('only what can be undone goes without a card', () => {
  const details = [{ label: 'Név', value: 'kosár' }, { label: 'Feladat', value: 'Javítsd a gombot' }]
  for (const action of ['start', 'interrupt', 'pause', 'close'] as const) assert.equal(mayGoFree({ action, details }), true, action)
  for (const action of ['choose', 'plan', 'workflow', 'merge', 'command'] as const) assert.equal(mayGoFree({ action, details }), false, action)
  assert.equal(mayGoFree({ action: 'something new' as 'start', details }), false)
  assert.equal(mayGoFree({ action: 'start', details }, true), false)
  assert.equal(mayGoFree({ action: 'start', details: [{ label: 'Feladat', value: 'Javítsd, aztán pushold' }] }), false)
  // A folder's name is no task.
  assert.equal(mayGoFree({ action: 'start', details: [{ label: 'Mappa', value: '~/delete-me' }, ...details] }), true)
})

test('what may spend credits is no free look, whatever the server calls it', () => {
  const read = (name: string) => ({ name, description: '', inputSchema: {}, annotations: { readOnlyHint: true } })
  assert.equal(freeLook(read('haszno_market_domain_overview'), {}), false)
  assert.equal(freeLook(read('haszno_market_usage'), {}), true)
  assert.equal(freeLook(read('haszno_api_read'), { path: '/api/data/v1/keywords' }), false)
  assert.equal(freeLook(read('haszno_api_read'), { path: '/API/Data/v1/keywords' }), false)
  assert.equal(freeLook(read('haszno_api_read'), {}), false)
  assert.equal(freeLook(read('haszno_api_read'), { path: '/api/orders' }), true)
  assert.equal(freeLook(read('haszno_api_call'), { method: 'POST', path: '/api/orders' }), false)
  assert.equal(freeLook({ name: 'haszno_list_orders', description: '', inputSchema: {} }, {}), false)
  assert.equal(spendsCredits('haszno_list_orders', {}), false)
})

test('„Csak néz” lets in what looks and what speaks to the owner', () => {
  for (const name of ['tell_owner', 'suggest', 'use_haszno', 'look_at_page', 'haszno_webshop_inspect', 'finish_run', 'stop_agent']) assert.equal(closedToLooking(name), false, name)
  for (const name of ['start_agent', 'message_agent', 'start_machine', 'run_command', 'merge_pull', 'haszno_webshop_page_batch', 'haszno_ship_order', 'made_up']) assert.equal(closedToLooking(name), true, name)
})
