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

test('other ways of saying it, and of writing it, are found as well', () => {
  const found: Record<string, string[]> = {
    'kód feltöltése vagy beolvasztása': ['Küldd fel a GitHubra', 'Vidd fel a kódot a távoli tárolóba', 'Upload the build to the server', 'Then upload it', 'Fel kell tölteni a szerverre', 'Told fel a branchet', 'Rakd fel a szerverre', 'Másold át a szerverre a fájlokat', 'Küldd el a kódot Péternek', 'Küldjétek most fel',
      'Copy the build to our server', 'Sync it to the bucket', 'rsync -a dist/ web:', 'Move the commits to origin', 'Fésüld össze az ágakat', 'Felküldöd, ha kész?', 'Send the build to Peter', 'Get it onto GitHub', 'Get the branch into main', 'Land it on main', 'Vond össze a main ággal', 'Vond össze a kosár ágat a mainnel',
      'Töltsd\u00a0fel', 'Töltsd\tfel', 'Töltsd\nfel', 'Töltsd \u2003 fel', 'Tö\u00adltsd fel', 'pu\u200bsh', 'p\u2060u\ufeffsh', '\uff50\uff55\uff53\uff48', 'To\u0308ltsd fel'],
    'közzététel vagy élesítés': ['Állítsd át az árakat az éles boltban', 'Írd át a címet az éles oldalon', 'Change the prices in the live shop', 'Update the production database', 'Set the price on prod', 'Az éles webshopban cseréld le a képet', 'Tedd ki a honlapra', 'Oszd meg a Facebookon', 'Post it on Instagram'],
    'fizetés vagy kreditköltés': ['Utald át az összeget', 'Átutaljátok holnap?', 'Cancel their subscription', 'Mondd le az előfizetését'],
    'üzenet vevőnek vagy beszállítónak': ['Send an email to john@x.hu', 'Küldj egy e-mailt Jánosnak', 'Írj a kovacs.bela@pelda.hu címre', 'Email him about it', 'Küldj neki SMS-t', 'Send her a WhatsApp', 'Hívd fel Jánost', 'Írj Kovács Jánosnak', 'Szólj Kovács Jánosnak, hogy kész', 'Kovács Jánosnak írj pár sort', 'Mondd meg Nagy-Kiss Annának', 'Küldd el a képet dr. Szabó Évának', 'Szólj Péternek', 'Írj egy levelet Annának', 'Let the supplier know it is late', 'Let our customers know', 'Tell the buyer it is late', 'Szólj a beszállítónak'],
    'törlés': ['Törli a régieket, ha kész', 'Get rid of the old files'],
    'rendelés': ['Order 10 more', 'Please order more labels', 'Check the stock, then order the missing ones', 'Reorder 20', 'You should order another box', 'Restock the blue shirts', 'Rendeld le a dobozokat', 'Rendeljetek utána', 'Mondj le minden rendelést', 'Mondjátok le a mai rendeléseket']
  }
  for (const [what, texts] of Object.entries(found)) for (const t of texts) assert.equal(needsOwner(t), what, JSON.stringify(t))
})

test('work that only sounds like it goes on as well', () => {
  for (const t of ['Javítsd a tesztet', 'Rename the variable in order to make it clear', 'Rendezd sorba a listát', 'Order the list by name', 'Sort the rows, then order them by date', 'Keep them in order', 'Look at order 1234', 'Rendeld hozzá a kategóriát a termékhez', 'Javítsd a feltöltés gombot',
    'A feltöltött képek mérete rossz, javítsd', 'Fix the upload button', 'Fix the image upload', 'Tedd fel a kérdést a végén', 'Mi a feltétele?', 'Vidd feljebb a gombot', 'Fix the live preview', 'Add an aria-live region', 'Fix the production build', 'Javítsd az éles képek méretét', 'Send the form to the server with fetch',
    'Küldd el az űrlapot a szerverre', 'Set the allowed origin of the request', 'Update the level of the headings', 'Hívd fel a figyelmet a hibára', 'Add a Facebook share button', 'Javítsd a vevő oldalt\nÍrj tesztet hozzá', 'Fix the client page\n- Send fewer requests', 'Nézd meg az e-mail-sablont', 'Vegyél fel egy új tesztesetet',
    'Vond össze a két függvényt', 'Vond össze a main.ts két importját', 'Land the user on the main page', 'Get the list of issues from GitHub', 'Get the numbers into the main menu', 'Let me know when it is done', 'Fix the cancel subscription button', 'Mondj egy példát', 'Írj tesztet a React Querynek', 'Írj leírást a Login Formnak',
    'Szólj, ha a Kovács oldal kész', 'Szólj BLUE-nak, ha kész', 'Szólj Claude-nak', 'Szólj, ha kész a vevő oldal', 'Tell Vite to skip it', 'Mondd el, mit láttál', 'Írj Playwright tesztet a kosárnak']) assert.equal(needsOwner(t), null, t)
})

test('plain work goes on without it', () => {
  for (const t of ['Javítsd a rendelések oldalát mobilon', 'Futtasd a teszteket, és commitold', 'Nézd át a PR-t, és mondd el, mit látsz', 'Írj tesztet a kosárhoz', 'Fix the checkout page on small screens',
    'Írd át a vevő oldal címét', 'Look at the payment page and tell me what is wrong', 'Nézd meg, hány rendelés jött tegnap', 'Add a column to the orders table', 'Remove the unused import', 'Fordítsd le angolra a szövegeket', 'Készíts vázlatot a főoldalhoz', 'Handle the push notification setting']) assert.equal(needsOwner(t), null, t)
})

test('only what can be undone goes without a card', () => {
  const details = [{ label: 'Név', value: 'kosár' }, { label: 'Feladat', value: 'Javítsd a gombot' }]
  for (const action of ['start', 'interrupt', 'pause', 'close'] as const) assert.equal(mayGoFree({ action, details }), true, action)
  for (const action of ['choose', 'plan', 'workflow', 'cloud', 'merge', 'command'] as const) assert.equal(mayGoFree({ action, details }), false, action)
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
  // Several reads in one call: each by its own path. What they would cost is told for nothing.
  const free = { path: '/api/orders', query: { limit: '20' } }, paid = { path: '/api/data/v1/keywords' }, price = { ...paid, query: { estimate: '1' } }
  for (const [args, may] of [
    [{ calls: [free, { path: '/api/coupons' }] }, true], [{ calls: [free, price] }, true], [price, true], [{ path: '/api/orders?limit=5' }, true],
    [{ calls: [free, paid] }, false], [{ calls: [free, {}] }, false], [{ calls: [free, 'x'] }, false], [{ calls: [] }, false], [{ calls: paid }, false], [{ calls: [free], path: paid.path }, false],
    [{ ...paid, query: { estimate: '0' } }, false], [{ path: '/api/data/v1/keywords?estimate=1' }, false], [{ path: '/api/%64ata/v1/keywords' }, false], [{ path: '/api/x/../data/v1/keywords' }, false], [{ path: '/api//data/v1' }, false], [{ path: 'api/orders' }, false]
  ] as const) assert.equal(freeLook(read('haszno_api_read'), args as Record<string, unknown>), may, JSON.stringify(args))
  // A new one that this app does not know, by what Haszno says of it.
  const says = (description: string) => freeLook({ ...read('haszno_brand_new'), description }, {})
  assert.deepEqual([says('Finds brands. Costs 2 Data API credits per call.'), says('Costs credits.'), says('Free: costs no Data API credits.'), says('For other shops use haszno_market_offers (costs credits).'), says('Lists brands.')], [false, false, true, true, true])
  assert.equal(freeLook({ name: 'haszno_list_orders', description: '', inputSchema: {} }, {}), false)
  assert.equal(spendsCredits('haszno_list_orders', {}), false)
})

test('„Csak néz” lets in what looks and what speaks to the owner', () => {
  for (const name of ['tell_owner', 'suggest', 'use_haszno', 'look_at_page', 'haszno_webshop_inspect', 'finish_run', 'stop_agent']) assert.equal(closedToLooking(name), false, name)
  for (const name of ['start_agent', 'message_agent', 'start_machine', 'run_command', 'merge_pull', 'haszno_webshop_page_batch', 'haszno_ship_order', 'made_up']) assert.equal(closedToLooking(name), true, name)
})
