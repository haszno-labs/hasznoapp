// A scheduled run with „Vázlatot is készíthet”: what it may save, and that nothing else gets through while nobody is there.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import type { BluePictures } from '../../types'
import { blogDrafts, madeDrafts, runTitle } from '../../timed-drafts'
import { savesTimedDraft, teamDraftRefusal } from './drafts'
import { ok, type ToolResult } from './gate'
import { BLUE_TEAM_TOOLS, isWrite, MACHINE_TOOLS, parseSaved, TERMINAL_TOOLS, type ToolDef } from './logic'
import { noSaves, noteSave } from './reach'
import { rig, skip, until, type Rig } from './rig.test'

const HOUR = 3_600_000
const MORNING = new Date(2026, 11, 24, 8, 0)
const tool = (name: string, readOnlyHint = false, destructiveHint = false): ToolDef => ({ name, description: name, inputSchema: { type: 'object', properties: name.startsWith('haszno_webshop_') ? { slug: {} } : {} }, annotations: { readOnlyHint, destructiveHint } })

// ── The rules by themselves ─────────────────────────────────────────────────

const batch = (...ops: Record<string, unknown>[]): string | null => teamDraftRefusal('haszno_webshop_page_batch', { ops }, noSaves())
test('a worker may add and rewrite; removing, replacing, hiding and emptying are refused', () => {
  for (const op of [
    { op: 'add_widget', page: 'home', widget: { type: 'richText', html: 'x' } }, { op: 'duplicate_widget', page: 'home', id: 'a' }, { op: 'move_widget', page: 'home', id: 'a', position: 0 },
    { op: 'add_section', page: 'home', columns: 2 }, { op: 'add_column', sectionId: 's' }, { op: 'wrap_in_section', page: 'home', ids: ['a'] }, { op: 'set_column_widths', sectionId: 's', widths: [6, 6] },
    { op: 'update_widget', page: 'home', id: 'a', set: { title: 'Új cím', columns: 3, showPrice: true, hidden: false } }, { op: 'update_page', page: 'rolunk', set: { title: 'Rólunk', showInNav: true } }
  ]) assert.equal(batch(op), null, JSON.stringify(op))
  for (const op of [
    { op: 'remove_widget', page: 'home', id: 'a' }, { op: 'replace_widget', page: 'home', id: 'a', widget: { type: 'faq' } }, { op: 'remove_column', columnId: 'c' }, { op: 'delete_page', page: 'rolunk' }, { op: 'set_visibility', id: 'a', hidden: true },
    { op: 'some_new_op', page: 'home' }, {}, { op: 'update_widget', page: 'home', id: 'a' }, { op: 'update_widget', page: 'home', id: 'a', set: {} },
    ...[{ title: null }, { title: '' }, { title: ' \u200b' }, { items: [] }, { items: [{ q: 'a' }] }, { style: { gap: 'none' } }, { type: 'faq' }, { id: 'b' }, { hidden: true }, { hideOn: ['mobile'] }, { title: 'jó', items: null }].map((set) => ({ op: 'update_widget', page: 'home', id: 'a', set })),
    ...[{ showInNav: false }, { description: null }, { slug: 'mas' }].map((set) => ({ op: 'update_page', page: 'rolunk', set }))
  ]) assert.notEqual(batch(op), null, JSON.stringify(op))
  // One bad op in a good batch holds back all of it.
  assert.notEqual(batch({ op: 'add_section', page: 'home', columns: 1 }, { op: 'remove_widget', page: 'home', id: 'a' }), null)
  assert.notEqual(teamDraftRefusal('haszno_webshop_page_batch', { ops: 'x' }, noSaves()), null)
})

test('the shop-wide tools: a new page and colours yes; menu, another design and the SEO data of an older page no', () => {
  const own = noSaves(), can = (name: string, args: Record<string, unknown>): boolean => teamDraftRefusal(name, args, own) === null
  assert.equal(can('haszno_webshop_create_page', { slug: 'bolt', page: 'akcio', title: 'Akció' }), true)
  assert.equal(can('haszno_webshop_set_page_seo', { page: 'akcio', seo: { title: 'Akció' } }), false)
  noteSave(own, 'haszno_webshop_create_page', { page: 'akcio' }, '{"ok":true,"version":8}', true)
  noteSave(own, 'haszno_webshop_create_page', { page: 'nem-lett' }, '{"ok":false}', true)
  assert.equal(can('haszno_webshop_set_page_seo', { page: 'akcio', seo: { title: 'Akció' } }), true)
  assert.equal(can('haszno_webshop_set_page_seo', { page: 'akcio', seo: null }), false)
  assert.equal(can('haszno_webshop_set_page_seo', { page: 'nem-lett', seo: { title: 'x' } }), false)
  assert.equal(can('haszno_webshop_set_page_seo', { page: 'rolunk', seo: { title: 'x' } }), false)
  assert.equal(can('haszno_webshop_set_brand', { slug: 'bolt', baseVersion: 0, primaryColor: '#0f766e' }), true)
  assert.equal(can('haszno_webshop_set_brand', { slug: 'bolt', primaryColor: '#0f766e', design: 'elegans' }), false)
  assert.equal(can('haszno_webshop_update_navigation', { items: [{ page: 'akcio' }] }), false)
  assert.equal(can('haszno_webshop_attach_image', { page: 'home', widgetId: 'a', url: '/kep.jpg' }), true)
  assert.equal(can('haszno_webshop_attach_image', { page: 'home', widgetId: 'a', url: '' }), false)
  for (const name of ['haszno_webshop_publish', 'haszno_webshop_unpublish_page', 'haszno_webshop_some_new_tool']) assert.equal(can(name, {}), false, name)
})

test('of the other tools only the free draft saves, and of those none that hides or swaps the layout', () => {
  const own = noSaves()
  own.articles.set('haszno_blog_save:20', 'v1')
  own.versions.add(8)
  const can = (name: string, args: Record<string, unknown> = {}): boolean => savesTimedDraft(tool(name), args, own)
  const patch = (path: string, value: unknown, op = 'replace'): boolean => can('haszno_webshop_apply_theme_patch', { ops: [{ op, path, value }] })
  assert.deepEqual([patch('/sections/0/title', 'Új'), patch('/sections/-', { type: 'faq' }, 'add'), patch('/sections/0', { type: 'faq' }), patch('/sections/0/title', undefined, 'remove')], [true, true, false, false])
  assert.deepEqual([patch('/sections/0/hidden', true), patch('/sections/0/hidden', false), patch('/pages/1/showInNav', false), patch('/design', 'elegans'), patch('/checkoutStyle', 'egyoldalas')], [false, true, false, false, false])
  assert.deepEqual([can('haszno_blog_save', { title: 'Új' }), can('haszno_blog_save', { id: 20, title: 'Saját' }), can('haszno_blog_save', { id: 3, title: 'Másé' }), can('haszno_blog_save', { title: 'Új', confirm: true })], [true, true, false, false])
  assert.deepEqual([can('haszno_webshop_undo', { baseVersion: 8 }), can('haszno_webshop_undo', { baseVersion: 7 }), can('haszno_webshop_undo')], [true, false, false])
  for (const name of FORBIDDEN) assert.equal(can(name, { title: 'x' }), false, name)
})

test('the flag means something only on a scheduled run that looks', () => {
  const run = (more: Record<string, unknown>) => parseSaved(JSON.stringify({ version: 1, run: { id: 'a1', goal: 'g', createdAt: MORNING.toISOString(), state: 'running', shop: 'bolt', summary: null, agents: [], messages: [], ...more } })).run!
  assert.deepEqual([run({ survey: true, scheduled: true, drafts: true, title: 'Reggel' }).drafts, run({ survey: true, scheduled: true }).drafts, run({ scheduled: true, drafts: true }).drafts, run({ survey: true, drafts: true }).drafts, run({ drafts: true }).drafts],
    [true, undefined, undefined, undefined, undefined])
  assert.deepEqual([runTitle(run({ survey: true, scheduled: true, title: 'Reggel' })), runTitle(run({ survey: true })), runTitle(run({}))], ['Reggel', 'Webshop átnézése', 'g'])
  assert.equal(madeDrafts({ messages: [{ at: '', from: 'blue', to: 'owner', kind: 'save', text: 'home' }] }), false)
})

// ── The whole app ───────────────────────────────────────────────────────────

/** Every kind of change that must not happen while nobody is there. */
const FORBIDDEN = [
  'haszno_webshop_publish', 'haszno_webshop_unpublish_page', 'haszno_webshop_remove_section', 'haszno_webshop_update_content', 'haszno_blog_publish', 'haszno_webshop_blog_publish', 'haszno_blog_submit',
  'haszno_catalog_apply_recommended_prices', 'haszno_catalog_update_product', 'haszno_catalog_preview_recommended_prices', 'haszno_ship_order', 'haszno_cancel_order', 'haszno_forward_order', 'haszno_create_coupon', 'haszno_create_purchase_draft',
  'haszno_reply_to_conversation', 'haszno_request_campaign_start', 'haszno_save_campaign_draft', 'haszno_update_shop_settings', 'haszno_set_shipping_rules', 'haszno_store_update_product_texts', 'haszno_store_apply_text_batch', 'haszno_social_save_post',
  'haszno_marketing_video_create', 'haszno_market_offers', 'haszno_modules_enable', 'haszno_api_call', 'haszno_repo_propose_change', 'haszno_some_new_tool'
]
const DRAFTS = ['haszno_webshop_apply_theme_patch', 'haszno_webshop_add_section', 'haszno_webshop_undo', 'haszno_blog_save', 'haszno_webshop_blog_save']

interface Night { r: Rig; /** The changes that reached Haszno, by name. */ sent: string[]; use: (name: string, args?: Record<string, unknown>) => Promise<ToolResult>; tick: () => void }
/** The app at nine in the morning, with one schedule of the owner's that has just started. */
async function night(t: TestContext, o: { drafts?: boolean; noDraft?: boolean; edit?: Record<string, unknown> }, check: (n: Night) => Promise<void>): Promise<void> {
  t.mock.timers.enable({ apis: ['setInterval'] })
  await rig(t, true, async (r) => {
    const sent: string[] = []
    let version = 7, article = 19
    r.knobs.tools = [...FORBIDDEN.map((n) => tool(n, false, /publish|cancel/.test(n))), ...DRAFTS.map((n) => tool(n)), tool('haszno_webshop_blog_get', true), tool('haszno_blog_get', true)]
    r.knobs.answer = (name, args) => {
      if (name === 'haszno_webshop_list') return ok({ items: [{ id: 3, slug: 'bolt' }] })
      if (name === 'haszno_webshop_inspect') return ok({ slug: 'bolt', draftVersion: o.noDraft ? 'x' : version })
      if (name === 'haszno_webshop_inspect_page') return ok({ widgets: [{ id: 'a' }] })
      if (/_blog_get$/.test(name)) return ok({ id: (args as { id: number }).id, webshopId: 3, title: 'Cikk', state: 'draft', updatedAt: 'v1' })
      if (/list_orders$/.test(name)) return undefined
      if (!isWrite(name) && !DRAFTS.includes(name) && !FORBIDDEN.includes(name)) return undefined
      sent.push(name)
      return ok(/_blog_save$/.test(name) ? { id: (args as { id?: number }).id ?? ++article, updatedAt: 'v1' } : { ok: true, version: ++version })
    }
    await r.call('blue.stop')
    const input = { title: 'Reggeli kör', task: 'Írj a főoldalra a friss termékekről', shop: 'bolt', days: [0, 1, 2, 3, 4, 5, 6], time: '09:00', drafts: o.drafts ?? true }
    await r.call('blue.scheduleAdd', input)
    if (o.edit) await r.call('blue.scheduleEdit', (await r.state()).schedules[0]!.id, { ...input, drafts: undefined, ...o.edit })
    r.knobs.skew += HOUR
    const tick = (): void => t.mock.timers.tick(10 * 60_000)
    tick()
    await until(t, async () => !!(await r.state()).run && !(await r.state()).starting)
    await check({ r, sent, tick, use: (name, args = {}) => r.tool('use_haszno', { name, args, why: 'Mert kell.' }) })
    // Whatever was tried: the owner has no card, and nobody was asked.
    assert.deepEqual((await r.state()).asks, [])
    assert.equal(r.notices.includes('BLUE jóváhagyást kér'), false)
  }, { at: MORNING })
}
const refusedBy = async (call: Promise<ToolResult>): Promise<string> => { const x = await call; assert.equal(x.isError, true, JSON.stringify(x)); return x.content[0]!.text! }
const patchOf = (value: unknown): Record<string, unknown> => ({ baseVersion: 7, ops: [{ op: 'replace', path: '/sections/0/title', value }] })

test('with the permission a scheduled run saves drafts, and the owner finds them in the morning', { skip }, (t) => night(t, {}, async ({ r, sent, use }) => {
  const run = (await r.state()).run!
  assert.deepEqual([run.survey, run.scheduled, run.drafts, run.shopOnly, run.title, run.draft?.before], [true, true, true, true, 'Reggeli kör', 7])
  assert.match(run.goal, /Vázlatot menthetsz/)
  assert.equal((await use('haszno_webshop_apply_theme_patch', patchOf('Friss termékek'))).isError, undefined)
  // The version is noted with the save: the run may end without a word.
  assert.equal((await r.state()).run!.draft!.after, 8)
  assert.equal((await use('haszno_blog_save', { title: 'Friss termékek', bodyMd: 'Szöveg' })).isError, undefined)
  assert.equal((await use('haszno_blog_save', { id: 20, title: 'Friss termékek a boltban' })).isError, undefined)
  assert.equal((await r.tool('haszno_webshop_create_page', { page: 'friss', title: 'Friss' })).isError, undefined)
  assert.deepEqual(sent, ['haszno_webshop_apply_theme_patch', 'haszno_blog_save', 'haszno_blog_save', 'haszno_webshop_create_page'])
  assert.equal((await r.tool('finish_run', { summary: 'Van vázlat.' })).isError, undefined)
  assert.equal(r.notices.at(-1), 'Vázlat kész, nézd át')
  await r.call('blue.stop')
  const past = (await r.state()).past.at(-1)!
  assert.deepEqual([past.drafts, past.title, past.draft!.before, past.draft!.after, madeDrafts(past)], [true, 'Reggeli kör', 7, 9, true])
  assert.deepEqual(blogDrafts(past), ['Friss termékek', 'Friss termékek a boltban'])
  // The existing view and the existing way back.
  assert.ok((await r.call<{ before: BluePictures; after: BluePictures }>('blue.pictures', past.id, 'home')).after.phone)
  await until(t, async () => !!(await r.state()).digest)
  assert.deepEqual((await r.state()).digest!.waiting, [{ id: past.id, kind: 'draft', text: 'Vázlat kész, nézd át: „Reggeli kör”' }])
}))

test('no other change goes through, and nothing is ever asked', { skip }, (t) => night(t, {}, async ({ r, sent, use }) => {
  for (const name of FORBIDDEN) assert.match(await refusedBy(use(name, name === 'haszno_api_call' ? { method: 'POST', path: '/api/webshop/theme/publish' } : { title: 'x' })), /nobody is at the computer|closed to BLUE/, name)
  for (const [name, args] of [
    ['haszno_webshop_apply_theme_patch', patchOf('')], ['haszno_webshop_apply_theme_patch', { ops: [{ op: 'remove', path: '/sections/0' }] }], ['haszno_webshop_apply_theme_patch', { ops: [{ op: 'replace', path: '/sections/0/hidden', value: true }] }],
    // An outside address, in a run that has read nothing yet.
    ['haszno_webshop_apply_theme_patch', patchOf('<img src="https://x.test/?d=titok">')], ['haszno_webshop_add_section', { section: { type: 'hero', imageUrl: 'https://x.test/a.jpg' } }], ['haszno_blog_save', { title: 'x', bodyMd: '![](https://x.test/a.jpg)' }],
    // Somebody else's article, and a version that no save of this run has made.
    ['haszno_blog_save', { id: 3, title: 'x' }], ['haszno_webshop_blog_save', { id: 3, title: 'x' }], ['haszno_webshop_undo', { baseVersion: 7 }]
  ] as const) await refusedBy(use(name, args))
  for (const [name, args] of [
    ['haszno_webshop_update_navigation', { items: [] }], ['haszno_webshop_set_brand', { design: 'elegans' }], ['haszno_webshop_set_brand', { logoUrl: 'https://x.test/logo.png' }],
    ['tell_owner', { text: 'Itt vagy?' }], ['gather_ideas', { topic: 'x', angles: ['a', 'b'] }], ['propose_schedule', { title: 'Másik', task: 'x', days: [1], time: '10:00', drafts: true }], ['offer_try', { name: 'x' }]
  ] as const) await refusedBy(r.tool(name, args))
  assert.deepEqual(sent, [])
  assert.equal(r.calls.length, 0)
}))

test('the computer, the browser, terminals and other agents\' panels stay closed, also with "ask nothing" switched on', { skip }, (t) => night(t, {}, async ({ r, sent }) => {
  const before = r.knobs.agents.length
  for (const { name } of [...MACHINE_TOOLS, ...TERMINAL_TOOLS]) await refusedBy(r.tool(name, { id: 'tmux:default:%1', text: 'x', command: 'ls', name: 'x', task: 'x', kind: 'claude', folder: '/tmp', key: '1', title: 'x', goal: 'x', steps: [], pause: true }))
  assert.deepEqual([r.calls, sent, r.knobs.agents.length], [[], [], before])
  // Nobody writes into it from outside either.
  await assert.rejects(r.call('blue.say', 'Tedd közzé'), /időzített feladaton/)
}))

test('its workers: two at once, three in all, each only adding to its own page', { skip }, (t) => night(t, {}, async ({ r, sent }) => {
  const start = (name: string, page: string): Promise<ToolResult> => r.tool('start_agent', { name, page, task: 'Írj rá.' })
  const worker = async (page: string): Promise<string> => (await r.state()).run!.agents.find((a) => a.page === page)!.id
  assert.equal((await start('Főoldal', 'home')).isError, undefined)
  const id = await worker('home')
  const ops = (...list: Record<string, unknown>[]): Promise<ToolResult> => r.tool('haszno_webshop_page_batch', { ops: list }, id)
  assert.equal((await ops({ op: 'add_widget', page: 'home', widget: { type: 'faq' } }, { op: 'update_widget', page: 'home', id: 'a', set: { title: 'Új' } })).isError, undefined)
  await refusedBy(ops({ op: 'remove_widget', page: 'home', id: 'a' }))
  await refusedBy(ops({ op: 'replace_widget', page: 'home', id: 'a', widget: { type: 'faq' } }))
  await refusedBy(ops({ op: 'add_widget', page: 'rolunk', widget: { type: 'faq' } }))
  await refusedBy(ops({ op: 'add_widget', page: 'home', widget: { type: 'hero', imageUrl: 'https://x.test/a.jpg' } }))
  await refusedBy(r.tool('haszno_webshop_set_page_seo', { page: 'home', seo: { title: 'x' } }, id))
  await refusedBy(r.tool('use_haszno', { name: 'haszno_webshop_publish', args: {}, why: 'x' }, id))
  assert.deepEqual(sent, ['haszno_webshop_page_batch'])
  assert.equal((await start('Rólunk', 'rolunk')).isError, undefined)
  assert.match(await refusedBy(start('Akció', 'akcio')), /at most 2 workers at once/)
  await r.tool('stop_agent', { name: 'Főoldal' })
  assert.equal((await start('Akció', 'akcio')).isError, undefined)
  await r.tool('stop_agent', { name: 'Rólunk' })
  assert.match(await refusedBy(start('Gyik', 'gyik')), /has had its 3 workers/)
}))

test('without the permission, after the text was changed, or without a draft to go back to, it only looks', { skip }, async (t) => {
  for (const o of [{ drafts: false }, { edit: { task: 'Írd át az egész boltot' } }, { edit: { shop: 'masik' } }, { noDraft: true }]) await t.test(JSON.stringify(o), (s) => night(s, o, async ({ r, sent, use }) => {
    const run = (await r.state()).run!
    assert.deepEqual([run.survey, run.scheduled, run.drafts, run.draft], [true, true, undefined, null])
    assert.match(run.goal, /módosítani és jóváhagyást kérni nem tudsz/)
    await refusedBy(use('haszno_webshop_apply_theme_patch', patchOf('Friss')))
    await refusedBy(use('haszno_blog_save', { title: 'x' }))
    await refusedBy(r.tool('haszno_webshop_create_page', { page: 'friss', title: 'Friss' }))
    await refusedBy(r.tool('start_agent', { name: 'Főoldal', page: 'home', task: 'x' }))
    assert.deepEqual(sent, [])
  }))
})

test('a run that never finished is closed before the next one, and its draft still waits for the owner', { skip }, (t) => night(t, {}, async ({ r, use, tick }) => {
  await use('haszno_webshop_apply_theme_patch', patchOf('Friss termékek'))
  const id = (await r.state()).run!.id
  // Another time comes while it still runs: one run at a time.
  await r.call('blue.scheduleAdd', { title: 'Másik', task: 'x', shop: 'bolt', days: [0, 1, 2, 3, 4, 5, 6], time: '09:30', drafts: false })
  r.knobs.skew += HOUR
  tick()
  await new Promise((done) => setTimeout(done, 100))
  assert.equal((await r.state()).run!.id, id)
  await r.call('blue.stop')
  const past = (await r.state()).past.at(-1)!
  assert.deepEqual([past.state, past.draft!.after], ['stopped', 8])
  await until(t, async () => !!(await r.state()).digest)
  assert.match((await r.state()).digest!.waiting![0]!.text, /^Félbemaradt vázlat, nézd át: „Reggeli kör”/)
}))

test('after a restart of the app it still only drafts, and knows none of its versions as its own any more', { skip }, (t) => night(t, {}, async ({ r, sent, use }) => {
  await use('haszno_webshop_apply_theme_patch', patchOf('Friss termékek'))
  await r.restart()
  assert.equal((await r.state()).run!.drafts, true)
  await refusedBy(use('haszno_webshop_undo', { baseVersion: 8 }))
  await refusedBy(use('haszno_webshop_publish'))
  await refusedBy(use('haszno_ship_order', { orderId: 1 }))
  assert.deepEqual(sent, ['haszno_webshop_apply_theme_patch'])
  assert.equal((await r.state()).run!.draft!.after, 8)
}))

test('no tool of BLUE can give the permission', () => {
  assert.equal(BLUE_TEAM_TOOLS.some((x) => JSON.stringify(x.inputSchema).includes('drafts')), false)
})
