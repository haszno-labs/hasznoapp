// A scheduled run with „Vázlatot is készíthet”: what it may save, and that nothing else gets through while nobody is there.
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { test, type TestContext } from 'node:test'
import type { BlueApprovals } from '../../approvals'
import type { BluePictures } from '../../types'
import { blogDrafts, madeDrafts, runTitle } from '../../timed-drafts'
import { outcome } from '../../renderer/blue/model'
import { othersBetween, savesTimedDraft, teamDraftRefusal } from './drafts'
import { ok, type ToolResult } from './gate'
import { BLUE_TEAM_TOOLS, isWrite, MACHINE_TOOLS, parseSaved, TERMINAL_TOOLS, type ToolDef } from './logic'
import { noSaves, noteSave } from './reach'
import { rig, skip, until, type Rig } from './rig.test'

const HOUR = 3_600_000
const MORNING = new Date(2026, 11, 24, 8, 0)
const tool = (name: string, readOnlyHint = false, destructiveHint = false): ToolDef => ({ name, description: name, inputSchema: { type: 'object', properties: name.startsWith('haszno_webshop_') ? { slug: {} } : {} }, annotations: { readOnlyHint, destructiveHint } })

// ── The rules by themselves ─────────────────────────────────────────────────

const batch = (...ops: unknown[]): string | null => teamDraftRefusal('haszno_webshop_page_batch', { ops }, noSaves())
const set = (value: Record<string, unknown>) => ({ op: 'update_widget', page: 'home', id: 'a', set: value })
/** What would take something out of the owner's sight, or empty it, wherever a new thing or a text may stand. */
const HIDES = [{ hidden: true }, { hidden: false }, { hideOn: ['mobile'] }, { hideOn: [] }]
const EMPTY = ['', ' ', ' \u200b', '\u3164', '-', '…', '<p></p>', '<p>&nbsp;</p>', '<h2><br></h2>', '&#8203;', '&#x200b;', '<!-- szöveg -->', '<!-- szöveg', '<script>szöveg</script>', '<style>szöveg</style>', '<p', null, 0, 5, true, false, {}, [], ['szöveg'], undefined]
const OUTSIDE = ['Nézd meg: www.evil.test', '<a href="https://haszno.com/x">itt</a>', 'https://haszno.com/kep.jpg', 'http://x.test']

test('a worker may add what is seen, move up and down, and rewrite the wording', () => {
  for (const op of [
    { op: 'add_widget', page: 'home', widget: { type: 'richText', html: 'x' }, position: 1 }, { op: 'add_widget', page: 'home', widget: { type: 'cta', heading: 'Akció', buttonText: 'Megnézem', buttonUrl: '/akcio' }, into: { columnId: 'c' } },
    { op: 'add_widget', page: 'home', widget: { type: 'section', columns: [{ width: 6, widgets: [{ type: 'faq', items: [{ q: 'a', a: 'b' }] }] }, { widgets: [] }] } },
    { op: 'duplicate_widget', page: 'home', id: 'a' }, { op: 'move_widget', page: 'home', id: 'a', position: 0 }, { op: 'move_widget', page: 'home', toPage: 'home', id: 'a', position: 0 }, { op: 'add_section', page: 'home', columns: 2 },
    set({ title: 'Új cím', html: '<p>Friss <strong>kenyér</strong>, <a href="/kenyer">nézd meg</a></p>' }), { op: 'update_page', page: 'rolunk', set: { description: 'Rólunk' } }
  ]) assert.equal(batch(op), null, JSON.stringify(op))
})

test('removing, replacing, hiding, emptying and squeezing are refused, whatever the op is called', () => {
  for (const op of [
    { op: 'remove_widget', page: 'home', id: 'a' }, { op: 'replace_widget', page: 'home', id: 'a', widget: { type: 'faq' } }, { op: 'remove_column', columnId: 'c' }, { op: 'delete_page', page: 'rolunk' }, { op: 'set_visibility', id: 'a', hidden: true }, { op: 'set_visibility', id: 'a' },
    { op: 'create_page', slug: 'uj', title: 'Új' }, { op: 'some_new_op', page: 'home' }, {}, null, 'x', set({}), { op: 'update_widget', page: 'home', id: 'a' },
    // The owner's hero in one twelfth of the page, on another page, in a column that may be hidden, or a hidden one shown.
    { op: 'wrap_in_section', page: 'home', ids: ['a'], columns: [1, 11] }, { op: 'wrap_in_section', page: 'home', ids: ['a'] }, { op: 'set_column_widths', sectionId: 's', widths: [1, 11] }, { op: 'add_column', sectionId: 's' },
    { op: 'move_widget', page: 'home', id: 'a', toColumnId: 'c' }, { op: 'move_widget', page: 'home', id: 'a', toColumnId: null }, { op: 'move_widget', page: 'home', id: 'a', toPage: 'rolunk' },
    // The webshop shows only its first footer.
    { op: 'add_widget', page: 'home', widget: { type: 'footer', text: 'Más' }, position: 0 }, { op: 'add_widget', page: 'home' }, { op: 'add_widget', page: 'home', widget: { heading: 'x' } },
    ...HIDES.flatMap((h) => [
      { op: 'add_widget', page: 'home', widget: { type: 'faq', ...h } }, { op: 'add_widget', page: 'home', widget: { type: 'section', ...h, columns: [{ widgets: [] }] } }, { op: 'add_widget', page: 'home', widget: { type: 'section', columns: [{ widgets: [], ...h }] } },
      { op: 'add_widget', page: 'home', widget: { type: 'section', columns: [{ widgets: [{ type: 'faq', ...h }] }] } }, { op: 'add_section', page: 'home', columns: 2, ...h }, set(h), set({ title: 'jó', ...h })
    ]),
    ...[...EMPTY, ...OUTSIDE].flatMap((v) => [set({ html: v }), set({ title: 'jó', text: v }), { op: 'update_page', page: 'rolunk', set: { description: v } }]),
    ...OUTSIDE.map((v) => ({ op: 'add_widget', page: 'home', widget: { type: 'hero', heading: 'x', imageUrl: v } })),
    // One value each, and still not a wording: they show less, hide by a date, or say another amount, contact or opinion.
    ...[{ limit: 1 }, { suggestions: false }, { source: 'recent' }, { endsAt: '2020-01-01T00:00:00Z' }, { startsAt: '2030-01-01T00:00:00Z' }, { saleId: 2 }, { threshold: 1 }, { columns: 3 }, { imageUrl: '/kep.jpg' }, { url: '/x.mp4' }, { product: 'x' }, { category: 'x' }, { ctaUrl: '/x' },
      { email: 'a@b.hu' }, { phone: '+36 1 234 5678' }, { mapUrl: '/x' }, { consentText: 'Igen' }, { quote: 'Remek' }, { style: 'space' }, { style: { gap: 'none' } }, { items: [{ q: 'a', a: 'b' }] }, { type: 'faq' }, { id: 'b' }, { filters: ['x'] }].map(set),
    ...[{ showInNav: false }, { showInNav: true }, { navLabel: 'Más' }, { title: 'Más' }, { slug: 'mas' }, { description: 'jó', navLabel: null }, {}].map((x) => ({ op: 'update_page', page: 'rolunk', set: x }))
  ]) assert.notEqual(batch(op), null, JSON.stringify(op))
  // One bad op in a good batch holds back all of it.
  assert.notEqual(batch({ op: 'add_section', page: 'home', columns: 1 }, { op: 'remove_widget', page: 'home', id: 'a' }), null)
  for (const ops of ['x', [], undefined]) assert.notEqual(teamDraftRefusal('haszno_webshop_page_batch', { ops }, noSaves()), null)
})

test('the shop-wide tools: a new page, colours and fonts yes; menu, logo, pictures, another design and what an older page is called no', () => {
  const own = noSaves(), can = (name: string, args: Record<string, unknown>): boolean => teamDraftRefusal(name, args, own) === null
  const page = (value: Record<string, unknown>, slug = 'akcio'): boolean => can('haszno_webshop_page_batch', { ops: [{ op: 'update_page', page: slug, set: value }] })
  assert.equal(can('haszno_webshop_create_page', { slug: 'bolt', page: 'akcio', title: 'Akció' }), true)
  // There the webshop shows a page of its own until then.
  assert.equal(can('haszno_webshop_create_page', { slug: 'bolt', page: 'kapcsolat', title: 'Kapcsolat' }), false)
  assert.deepEqual([can('haszno_webshop_set_page_seo', { page: 'akcio', seo: { title: 'Akció' } }), page({ navLabel: 'Akció' })], [false, false])
  noteSave(own, 'haszno_webshop_create_page', { page: 'akcio' }, '{"ok":true,"version":8}', true)
  noteSave(own, 'haszno_webshop_create_page', { page: 'nem-lett' }, '{"ok":false}', true)
  assert.deepEqual([page({ navLabel: 'Akció', showInNav: true }), page({ title: 'Akció', showInNav: false }), page({ navLabel: null }), page({ slug: 'mas' }), page({ navLabel: 'Akció' }, 'nem-lett')], [true, true, false, false, false])
  const seo = (value: unknown, slug = 'akcio'): boolean => can('haszno_webshop_set_page_seo', { page: slug, seo: value })
  assert.deepEqual([seo({ title: 'Akció' }), seo(null), seo({ title: '' }), seo({ title: 'x', image: 'https://haszno.com/kep.jpg' }), seo({ title: 'x' }, 'nem-lett'), seo({ title: 'x' }, 'rolunk')], [true, false, false, false, false, false])
  const brand = (value: Record<string, unknown>): boolean => can('haszno_webshop_set_brand', { slug: 'bolt', baseVersion: 0, ...value })
  assert.equal(brand({ primaryColor: '#0f766e', secondaryColor: '#f0fdfa', fontFamily: 'Inter', displayFontFamily: 'Lora' }), true)
  for (const value of [{ design: 'elegans' }, { primaryColor: '#0f766e', design: 'elegans' }, { logoUrl: 'https://haszno.com/logo.png' }, { fontFamily: '' }, { some_new_field: 'x' }]) assert.equal(brand(value), false, JSON.stringify(value))
  assert.equal(can('haszno_webshop_update_navigation', { items: [{ page: 'akcio' }] }), false)
  // Whether a picture is there already Haszno does not tell.
  assert.equal(can('haszno_webshop_attach_image', { page: 'home', widgetId: 'a', url: '/kep.jpg' }), false)
  for (const name of ['haszno_webshop_publish', 'haszno_webshop_unpublish_page', 'haszno_webshop_some_new_tool']) assert.equal(can(name, {}), false, name)
})

const own8 = (): ReturnType<typeof noSaves> => { const own = noSaves(); own.articles.set('haszno_blog_save:20', 'v1'); own.versions.add(8); return own }
const saves = (name: string, args: Record<string, unknown> = {}): boolean => savesTimedDraft(tool(name), args, own8())
const patch = (path: string, value: unknown, op = 'replace'): boolean => saves('haszno_webshop_apply_theme_patch', { baseVersion: 7, ops: [{ op, path, value }] })

test('a theme patch reaches the wording, the brand and the ends of a list, and no other path', () => {
  for (const [path, value] of [
    ['/brand/primaryColor', '#0f766e'], ['/brand/fontFamily', 'Inter'], ['/sections/0/heading', 'Új'], ['/sections/12/html', '<p>Új</p>'], ['/pages/1/sections/0/title', 'Új'], ['/pages/1/description', 'Új'],
    ['/sections/0/columns/1/widgets/2/text', 'Új'], ['/sections/0/items/3/a', 'Új'], ['/pages/0/sections/1/scenes/0/heading', 'Új']
  ] as const) for (const op of ['replace', 'add']) assert.equal(patch(path, value, op), true, `${op} ${path}`)
  for (const [path, value] of [['/sections/-', { type: 'faq' }], ['/sections/0', { type: 'faq' }], ['/pages/1/sections/-', { type: 'faq' }], ['/sections/0/items/-', { q: 'a', a: 'b' }], ['/sections/0/words/1', 'Friss'], ['/sections/4/links/-', { label: 'Akció', url: '/akcio' }]] as const) {
    assert.equal(patch(path, value, 'add'), true, path)
    assert.equal(patch(path, value), false, path)
  }
  for (const [path, value] of [
    // The whole webshop's switches, menu, layout and extras.
    ['/announcementBar/enabled', false], ['/announcementBar/text', 'x'], ['/announcementBar/link', '/x'], ['/productPage/reviews', false], ['/productPage/layout', 'stacked'], ['/productPage/related', 'off'], ['/mobileNav', 'dock'], ['/mobileNav/style', 'dock'], ['/checkoutStyle', 'egyoldalas'],
    ['/boosters/freeShippingFrom', 1], ['/boosters/x', true], ['/design', 'elegans'], ['/customCss', 'a{}'], ['/pageTexts/cartTitle', 'x'], ['/popup/enabled', false], ['/brand/logoUrl', 'x'], ['/brand', 'x'], ['/some_new_field', 'x'],
    // Pages: what they are called, where they stand, and a whole one.
    ['/pages/1/showInNav', false], ['/pages/1/showInNav', true], ['/pages/1/navLabel', 'x'], ['/pages/1/title', 'x'], ['/pages/1/slug', 'x'], ['/pages/1/seo/title', 'x'], ['/pages/-', { slug: 'x', title: 'x', sections: [] }],
    // One value of a widget that shows less of it.
    ['/sections/0/hidden', true], ['/sections/0/hidden', false], ['/sections/0/hideOn/-', 'mobile'], ['/sections/0/columns/0/hidden', true], ['/sections/0/columns/0/hideOn/-', 'mobile'], ['/sections/0/columns/0/width', 1], ['/sections/0/columns/-', { widgets: [] }],
    ['/sections/0/limit', 1], ['/sections/0/filters/-', 'x'], ['/sections/0/categories/-', 'x'], ['/sections/0/endsAt', '2020-01-01T00:00:00Z'], ['/sections/0/imageUrl', '/x'], ['/sections/0/items/0/quote', 'Remek'], ['/sections/0/items/0/value', '1 Ft'], ['/sections/0/form/fields/-', { name: 'x' }], ['/sections/0/form/title', 'x'],
    ['/sections/0/blocks/0/text', 'x'], ['/sections/length', 1], ['/sections/0/type', 'faq'], ['/sections/0/title/', 'x'], ['/x/sections/0/title', 'x'], ['//sections/0/title', 'x'], ['/sections/0/~0title', 'x']
  ] as const) for (const op of ['replace', 'add']) assert.equal(patch(path, value, op), false, `${op} ${path}`)
  for (const v of [...EMPTY, ...OUTSIDE]) for (const path of ['/sections/0/html', '/brand/fontFamily', '/pages/1/description']) assert.equal(patch(path, v), false, `${path} ${JSON.stringify(v)}`)
  for (const h of HIDES) for (const v of [{ type: 'faq', ...h }, { type: 'section', columns: [{ widgets: [], ...h }] }]) assert.deepEqual([patch('/sections/-', v, 'add'), saves('haszno_webshop_add_section', { section: v })], [false, false], JSON.stringify(v))
  assert.deepEqual([patch('/sections/0', { type: 'footer', text: 'Más' }, 'add'), patch('/sections/0/title', undefined, 'remove'), patch('/sections/0', { heading: 'x' }, 'add')], [false, false, false])
  // Places are counted in one version; and one bad op holds back the good one.
  const good = { op: 'replace', path: '/sections/0/title', value: 'Új' }
  assert.deepEqual([{ ops: [good] }, { baseVersion: 7, ops: [good, { op: 'replace', path: '/design', value: 'x' }] }, { baseVersion: 7, ops: [] }, { baseVersion: 7 }].map((args) => saves('haszno_webshop_apply_theme_patch', args)), [false, false, false, false])
})

test('of the other tools only the free draft saves, and of those none that hides or stands in for something', () => {
  assert.deepEqual([{ type: 'faq', items: [{ q: 'a', a: 'b' }] }, { type: 'footer', text: 'Más' }, { type: 'hero', heading: 'x', imageUrl: 'https://haszno.com/kep.jpg' }, { heading: 'x' }, undefined].map((section) => saves('haszno_webshop_add_section', { section, position: 'start' })), [true, false, false, false, false])
  assert.deepEqual(['akcio-masolat', 'kapcsolat'].map((newPage) => saves('haszno_webshop_duplicate_page', { page: 'akcio', newPage })), [true, false])
  assert.equal(saves('haszno_webshop_reorder_sections', { page: 'home', sectionIds: ['b', 'a'] }), true)
  assert.deepEqual([saves('haszno_blog_save', { title: 'Új' }), saves('haszno_blog_save', { id: 20, title: 'Saját' }), saves('haszno_blog_save', { id: 3, title: 'Másé' }), saves('haszno_blog_save', { title: 'Új', confirm: true })], [true, true, false, false])
  assert.deepEqual([saves('haszno_webshop_undo', { baseVersion: 8 }), saves('haszno_webshop_undo', { baseVersion: 7 }), saves('haszno_webshop_undo')], [true, false, false])
  for (const name of FORBIDDEN) assert.equal(saves(name, { title: 'x' }), false, name)
})

test('a version between this run\'s own ones is somebody else\'s', () => {
  const between = (from: number, to: number, ...mine: number[]): boolean => othersBetween(from, to, new Set(mine))
  assert.deepEqual([between(7, 8, 8), between(7, 9, 8, 9), between(7, 9, 9), between(8, 10, 8, 10), between(9, 10, 10), between(7, 1e12, 1e12)], [false, false, true, true, false, true])
})

test('the flag means something only on a scheduled run that looks', () => {
  const run = (more: Record<string, unknown>) => parseSaved(JSON.stringify({ version: 1, run: { id: 'a1', goal: 'g', createdAt: MORNING.toISOString(), state: 'running', shop: 'bolt', summary: null, agents: [], messages: [], ...more } })).run!
  assert.deepEqual([run({ survey: true, scheduled: true, drafts: true, title: 'Reggel' }).drafts, run({ survey: true, scheduled: true }).drafts, run({ scheduled: true, drafts: true }).drafts, run({ survey: true, drafts: true }).drafts, run({ drafts: true }).drafts],
    [true, undefined, undefined, undefined, undefined])
  assert.deepEqual([runTitle(run({ survey: true, scheduled: true, title: 'Reggel' })), runTitle(run({ survey: true })), runTitle(run({}))], ['Reggel', 'Webshop átnézése', 'g'])
  assert.equal(madeDrafts({ messages: [{ at: '', from: 'blue', to: 'owner', kind: 'save', text: 'home' }] }), false)
  const draft = { slug: 'bolt', webshopId: 3, before: 7, after: 9, undone: false, mixed: true }
  assert.deepEqual([run({ draft }).draft, run({ draft: { ...draft, mixed: 1 } }).draft!.mixed, run({ survey: true, scheduled: true, drafts: true, seen: true }).seen, run({ seen: true }).seen], [draft, undefined, true, undefined])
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

interface Night { r: Rig; /** The changes that reached Haszno, by name. */ sent: string[]; /** The owner saves the draft in the browser. */ elsewhere: () => void; use: (name: string, args?: Record<string, unknown>) => Promise<ToolResult>; tick: () => void }
/** The app at nine in the morning, with one schedule of the owner's that has just started. */
async function night(t: TestContext, o: { drafts?: boolean; noDraft?: boolean; edit?: Record<string, unknown>; /** The webshop Haszno answers with. */ answers?: string; /** What the owner does while the run is starting. */ during?: (r: Rig, id: string) => unknown }, check: (n: Night) => Promise<void>): Promise<void> {
  t.mock.timers.enable({ apis: ['setInterval'] })
  await rig(t, true, async (r) => {
    const sent: string[] = []
    let version = 7, article = 19
    r.knobs.tools = [...FORBIDDEN.map((n) => tool(n, false, /publish|cancel/.test(n))), ...DRAFTS.map((n) => tool(n)), tool('haszno_webshop_blog_get', true), tool('haszno_blog_get', true)]
    r.knobs.answer = (name, args) => {
      if (name === 'haszno_webshop_list') return ok({ items: [{ id: 3, slug: 'bolt' }, { id: 4, slug: 'masik' }] })
      if (name === 'haszno_webshop_inspect') return ok({ slug: o.answers ?? 'bolt', draftVersion: o.noDraft ? 'x' : version })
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
    const id = (await r.state()).schedules[0]!.id
    if (o.edit) await r.call('blue.scheduleEdit', id, { ...input, drafts: undefined, ...o.edit })
    let done = !o.during
    r.knobs.shop = async () => { if (!done) { done = true; await o.during!(r, id) } }
    r.knobs.skew += HOUR
    const tick = (): void => t.mock.timers.tick(10 * 60_000)
    tick()
    await until(t, async () => { const s = await r.state(); return done && !s.starting && (!!s.run || !!o.during) })
    await check({ r, sent, tick, elsewhere: () => { version++ }, use: (name, args = {}) => r.tool('use_haszno', { name, args, why: 'Mert kell.' }) })
    // Whatever was tried: the owner has no card, and nobody was asked.
    assert.deepEqual((await r.state()).asks, [])
    assert.equal(r.notices.includes('BLUE jóváhagyást kér'), false)
  }, { at: MORNING })
}
const refusedBy = async (call: Promise<ToolResult>): Promise<string> => { const x = await call; assert.equal(x.isError, true, JSON.stringify(x)); return x.content[0]!.text! }
const patchOf = (value: unknown): Record<string, unknown> => ({ baseVersion: 7, ops: [{ op: 'replace', path: '/sections/0/title', value }] })

test('each save of a scheduled run is in the log of approvals first; where that cannot be written nothing is saved, and taking it back is marked', { skip }, (t) => night(t, {}, async ({ r, sent, use }) => {
  const log = async (): Promise<unknown[]> => (await r.call<BlueApprovals>('blue.approvals')).list.map((e) => [e.answer, e.from, e.outcome, e.draft === true])
  assert.equal((await use('haszno_webshop_apply_theme_patch', patchOf('Friss termékek'))).isError, undefined)
  assert.equal((await use('haszno_blog_save', { title: 'Friss termékek', bodyMd: 'Szöveg' })).isError, undefined)
  assert.deepEqual(await log(), [['free', 'schedule', 'done', false], ['free', 'schedule', 'done', true]])
  assert.equal((await r.tool('finish_run', { summary: 'Van vázlat.' })).isError, undefined)
  const { id } = (await r.state()).run!
  // A folder stands where the file should: nothing can be written there, whoever runs this.
  const dir = path.join(r.box, 'blue'), at = path.join(dir, readdirSync(dir).find((n) => /^approvals-.*\.json$/.test(n))!), was = readFileSync(at)
  rmSync(at)
  mkdirSync(path.join(at, 'x'), { recursive: true })
  assert.match(await refusedBy(use('haszno_webshop_apply_theme_patch', { ...patchOf('Még frissebb'), baseVersion: 8 })), /could not write this down/)
  assert.equal(sent.length, 2)
  rmSync(at, { recursive: true })
  writeFileSync(at, was)
  await r.call('blue.stop')
  await r.call('blue.undo', id)
  assert.deepEqual((await log()).at(-1), ['free', 'schedule', 'undone', true])
}))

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
  await until(t, async () => !!(await r.state()).digest)
  assert.deepEqual((await r.state()).digest!.waiting, [{ id: past.id, kind: 'draft', text: 'Vázlat kész, nézd át: „Reggeli kör”' }])
  assert.equal(outcome(past, Date.parse(past.createdAt)), 'Vázlat kész, nézd át')
  // The existing view and the existing way back. Once looked at, nothing asks for a look any more, also after a restart.
  assert.ok((await r.call<{ before: BluePictures; after: BluePictures }>('blue.pictures', past.id, 'home')).after.phone)
  await until(t, async () => !(await r.state()).digest?.waiting)
  await r.restart()
  assert.equal(outcome((await r.state()).past.at(-1)!, Date.parse(past.createdAt)), 'Kész')
}))

test('the owner\'s own save during the run is noted, so that going back does not take it along unsaid', { skip }, async (t) => {
  const save = async ({ use }: Night, text: string): Promise<void> => { assert.equal((await use('haszno_webshop_apply_theme_patch', patchOf(text))).isError, undefined) }
  const draft = async ({ r }: Night): Promise<unknown[]> => { const d = (await r.state()).run!.draft!; return [d.before, d.after, d.mixed] }
  await t.test('nobody else', (s) => night(s, {}, async (n) => {
    await save(n, 'Egy')
    // What it knows of its own versions is gone with a restart; the last one is written down.
    await n.r.restart()
    await save(n, 'Kettő')
    assert.deepEqual(await draft(n), [7, 9, undefined])
  }))
  await t.test('before its first save', (s) => night(s, {}, async (n) => { n.elsewhere(); await save(n, 'Egy'); assert.deepEqual(await draft(n), [7, 9, true]) }))
  await t.test('between two of them, and it stays noted', (s) => night(s, {}, async (n) => {
    await save(n, 'Egy'); n.elsewhere(); await save(n, 'Kettő'); await save(n, 'Három')
    await n.r.restart()
    assert.deepEqual(await draft(n), [7, 11, true])
  }))
})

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
  const edit = (more: Record<string, unknown>) => (r: Rig, id: string) => r.call('blue.scheduleEdit', id, more)
  for (const [name, o] of Object.entries({
    'not allowed': { drafts: false }, 'another text': { edit: { task: 'Írd át az egész boltot' } }, 'another webshop': { edit: { shop: 'masik' } }, 'no webshop by name': { edit: { shop: null } }, 'no draft': { noDraft: true }, 'the answer is about another webshop': { answers: 'masik' },
    // While Haszno is asked for the draft: taken back, or given for other words than this run has.
    'taken back in the last moment': { during: edit({ drafts: false }) }, 'given for other words in the last moment': { during: edit({ task: 'Írd át az egész boltot', drafts: true }) }
  })) await t.test(name, (s) => night(s, o, async ({ r, sent, use }) => {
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

test('switched off, deleted, or another account while it starts: it does not begin', { skip }, async (t) => {
  for (const [name, during] of Object.entries({
    off: (r: Rig, id: string) => r.call('blue.scheduleTurn', id, false), deleted: (r: Rig, id: string) => r.call('blue.scheduleRemove', id), 'another account': (r: Rig) => { r.knobs.token = 'masik-kulcs' }
  })) await t.test(name, (s) => night(s, { during }, async ({ r, sent, tick }) => {
    assert.deepEqual([(await r.state()).run, sent], [null, []])
    tick()
    await new Promise((done) => setTimeout(done, 100))
    assert.equal((await r.state()).run, null)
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
