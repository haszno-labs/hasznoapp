// BLUE's way to the rest of Haszno: which tool only reads, which is never run, and what the owner is shown before a
// change. Pure parts; the rules are applied in the app, never by the prompt.
import type { BlueHasznoAsk } from '../../types'
import { cleanText, isObject, isWrite, visible, type ToolDef } from './logic'

/** An ask dies after this. */
export const ASK_MS = 60 * 60_000
export const ASKS_MAX = 5
export const FOUND_MAX = 12
const ROWS_MAX = 100
const DETAILS_MAX = 20_000

/** Only the server's own word makes a tool a read. Anything else, and anything without it, is a write. */
export const isRead = (tool: ToolDef): boolean => tool.annotations?.readOnlyHint === true

/** Keys, tokens, accounts and the team: never, also not with the owner's yes. */
const REFUSED = new Set([
  'haszno_account_configure', 'haszno_auth_revoke_token', 'haszno_catalog_connect_supplier',
  'haszno_peers_invite_create', 'haszno_peers_invite_accept', 'haszno_peers_invite_list'
])
const CLOSED_PATH = /^(?:(?:api[-_])?(?:tokens?|keys?)|auth|oauth|team|members?|invites?|accounts?|sessions?|credentials?|secrets?|device|device-code|pair|pairing)$|api[-_]?key|token|secret|password|credential/i

/** For the generic call only, for every method: also whole words inside a segment, and what costs money or gives access. */
const CLOSED_API = /(?:^|[-_.])(?:o?auth\d?|logins?|keys?|passkeys?|teams?|members?|memberships?|invit(?:es?|ations?)|accounts?|users?|sessions?|admins?|billing|pay|payments?|payouts?|purchas(?:es?|ing)|invoice[-_]?providers?|checkouts?|subscri(?:be|bers?|ptions?)|credits?|wallets?)(?:[-_.]|$)/i
/** Addresses that make or hand out a secret, whatever they call it: a new one also ends the old one, and what used it stops. */
const MAKES_KEY = /integration|rotat|regenerat|reissue|webhook/i
/** On the paths of modules and plans these words start a subscription. */
const PLAN_PATH = /(?:^|[-_.])(?:modules?|plans?|billing)(?:[-_.]|$)/i
const STARTS_PLAN = /activat|enabl|subscri|upgrad|resum/i
/** BLUE's own link to the phone, and the ways a call could be sent on inside another one, past this list. */
const CLOSED_ROOT = /^\/api\/(?:blue|mcp|agent\/(?:api-calls|actions))(?:\/|$)/i
/** Of those, the queue of Haszno's Jóváhagyás page: BLUE may tell the owner what waits there, with a tool that can only read. */
const APPROVAL_QUEUE = /^\/api\/agent\/(?:api-calls|actions)(?:\/|$)/i
/** A field that hands over a key: connecting a service is the owner's own step. Any name that ends in "key" counts (agentKey). */
const KEY_FIELD = /token|secret|passw|credential|jelsz|(?:api|access|private|consumer|license)[-_]?key|keys?[-_]*$/i
const holdsKey = (v: unknown): boolean => Array.isArray(v) ? v.some(holdsKey) : isObject(v) && Object.entries(v).some(([k, x]) => KEY_FIELD.test(k) || holdsKey(x))
const HIDDEN = '[hidden by the app]'
/**
 * An answer of the generic call without the value of any field that is named like a key: a new secret must not reach BLUE, its
 * messages, the phone or a log. JSON inside a text counts too. Haszno cuts a long answer in the middle, and what is no longer
 * whole JSON ends before the first such name.
 */
export function hideKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(hideKeys)
  if (isObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, KEY_FIELD.test(k) ? HIDDEN : hideKeys(x)]))
  if (typeof v !== 'string') return v
  if (/^\s*[[{"]/.test(v)) try { return JSON.stringify(hideKeys(JSON.parse(v))) } catch { /* cut, or no JSON */ }
  for (const m of v.matchAll(/["']([^"'\\]+)\\*["']\s*:/g)) if (KEY_FIELD.test(m[1])) return v.slice(0, m.index) + HIDDEN
  return v
}
const API_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

/** Anything but a GET through the generic call: always the owner's yes, for this one call, at high risk. */
export const isApiChange = (name: string, args: Record<string, unknown>): boolean => name === 'haszno_api_call' && args.method !== 'GET'
/** Addresses that work on one webshop of the account. Without its number Haszno takes the oldest one, whatever this run is about. */
const WEBSHOP_ADDRESS = /^\/api\/(?:webshop|bundles)/i
/** Of those, the changes known to obey ?webshop=. The rest go by an id of their own, or belong to the whole account. */
const OBEYS_WEBSHOP = new RegExp(`^(?:${[
  'PATCH /api/webshop', 'PUT /api/webshop/(?:slug|theme)', 'POST /api/webshop/(?:provision|products/sync)', 'POST /api/webshop/theme/(?:undo|restore|github-pr|changes/\\d+/(?:revert|reapply))',
  'POST /api/webshop/domains(?:/\\d+/verify)?', 'DELETE /api/webshop/domains/\\d+', 'POST /api/bundles', '(?:PATCH|DELETE) /api/bundles/\\d+'
].join('|')})$`)
export const isWebshopChange = (name: string, args: Record<string, unknown>): boolean => isApiChange(name, args) && typeof args.path === 'string' && WEBSHOP_ADDRESS.test(args.path)
/** The same call tied to this webshop, whichever one it named; null when it cannot be tied. */
export function pinApi(args: Record<string, unknown>, webshopId: number | null): Record<string, unknown> | null {
  const query = args.query ?? {}
  if (webshopId === null || !isObject(query) || !OBEYS_WEBSHOP.test(`${String(args.method)} ${String(args.path)}`)) return null
  return { ...args, query: { ...query, webshop: String(webshopId) } }
}
/** The number of a webshop in the answer of haszno_webshop_list. Never 0: Haszno reads that as "none named". */
export function webshopIdOf(shops: unknown, slug: string | null): number | null {
  const list: unknown[] = isObject(shops) && Array.isArray(shops.items) ? shops.items : []
  const shop = slug === null ? undefined : list.find((s) => isObject(s) && typeof s.slug === 'string' && s.slug.toLowerCase() === slug.toLowerCase())
  return isObject(shop) && typeof shop.id === 'number' && Number.isInteger(shop.id) && shop.id > 0 ? shop.id : null
}
/** A haszno.com article that waits for the Haszno team, or may: saving it takes it out of their queue. */
export const mayWaitForReview = (article: Record<string, unknown>): boolean =>
  !['draft', 'rejected', 'published'].includes(String(article.state)) || (article.submittedAt !== null && article.submittedAt !== undefined)

/** The generic call in one spelling, with what the owner must read first at the top. */
export function apiArgs(name: string, args: Record<string, unknown>): Record<string, unknown> {
  if (name !== 'haszno_api_call' || typeof args.method !== 'string') return args
  const { method, path, ...rest } = args
  return { method: method.toUpperCase(), path, ...rest }
}

/** Why this call is never made, or null. */
export function refusedCall(name: string, args: Record<string, unknown>): string | null {
  if (REFUSED.has(name)) return 'Keys, tokens, accounts and the team are closed to BLUE. The owner does this in Haszno.'
  if (name !== 'haszno_api_call') return null
  const method = typeof args.method === 'string' ? args.method.toUpperCase() : ''
  if (!API_METHODS.has(method)) return 'method must be GET, POST, PUT, PATCH or DELETE.'
  if (typeof args.path === 'string' && APPROVAL_QUEUE.test(args.path)) return 'This address is closed to BLUE. What waits on the Jóváhagyás page is read with haszno_list_approvals (use_haszno); only the owner decides there.'
  // No encoded or unusual signs, no empty or dot segments: the path that is judged is the path that is asked for.
  if (typeof args.path !== 'string' || !/^\/api(?:\/[\w-][\w.-]*)+$/.test(args.path) || CLOSED_ROOT.test(args.path)) return 'This address is closed to BLUE.'
  const parts = args.path.split('/')
  // Only there does the app read the price itself and put it on the owner's card.
  if (method !== 'GET' && /^\/api\/shop\/studio\/generations$/i.test(args.path)) return 'Order from the Stúdió with haszno_studio_generate (use_haszno): the owner sees the price there.'
  if (parts.some((s) => CLOSED_PATH.test(s) || CLOSED_API.test(s) || MAKES_KEY.test(s)) || (parts.some((s) => PLAN_PATH.test(s)) && parts.some((s) => STARTS_PLAN.test(s)))) return 'This address is closed to BLUE.'
  if (method !== 'GET' && (parts.some((s) => /^(?:dis)?connect$/i.test(s)) || holdsKey([args.body, args.query]))) return 'Keys, passwords and connecting accounts are closed to BLUE. The owner does this in Haszno.'
  return null
}

/** The same on Haszno's own pages, in both languages of their addresses. */
const CLOSED_PAGE = /kulcs|jelszo|csapat|tagok|munkatars|meghiv|fiok|profil|beallit|biztonsag|szamlaz|elofizet|asztali-app|parosit|setting|billing|subscription|payment|security|profile/
/** A page BLUE may put no picture of into the chat: where Haszno shows keys, accounts, the team or billing, and anything that is no web page. */
export function closedPage(address: string, origin: string): boolean {
  const url = URL.parse(address)
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return true
  // An admin or support host of any site: Haszno's team console (visitors' names, e-mail addresses, chats), and the restaurant
  // admin that Haszno serves on a customer's own admin host, with the live kitchen link on it.
  if (/^(?:admin|support)\./.test(url.hostname)) return true
  const own = new URL(origin).hostname
  if (url.hostname !== own && !url.hostname.endsWith(`.${own}`)) return false
  let path: string
  try { path = plain(decodeURIComponent(`${url.pathname}/${url.hash.slice(1)}`)) } catch { return true }
  const parts = path.split(/[/?#&=]+/).filter(Boolean)
  if (parts.some((s) => CLOSED_PATH.test(s) || CLOSED_PAGE.test(s))) return true
  // The whole signed-in app and the team's console are closed. A word list missed the pages that show a new key, the webhook
  // token and the plan, and a list of open pages missed the ones that print a key after one click (the webshop editor, the
  // restaurant's tables and kitchen link). Public pages, webshops and drafts are what a picture is for.
  return parts.slice(0, 2).some((s) => s === 'app' || s === 'admin')
}

const SIGN_IN_HOST = /^(?:accounts|login|signin|auth|sso|idp?)\./
const SIGN_IN = /^(?:wp-)?(?:log[-_]?in|sign[-_]?in|signon|sso|auth|oauth2?|authorize|otp[-_](?:code|kod|login|verif\w*|challenge)|password|jelszo|belep(?:es)?|bejelentkez(?:es)?|prihlasenie|prihlaseni|anmelden|anmeldung|autentificare|logowanie)(?:\.\w+)?$|(?:^|[-_])(?:2fa|mfa|totp|two[-_]factor)(?:$|[-_])/
/** A page where one signs in, by its address; the fields on the page itself are looked at in the browser. */
export function signInPage(address: string): boolean {
  const url = URL.parse(address)
  if (!url) return false
  let path: string
  try { path = plain(decodeURIComponent(`${url.pathname}/${url.hash.slice(1)}`)) } catch { return true }
  return SIGN_IN_HOST.test(url.hostname) || path.split(/[/?#&=]+/).some((s) => SIGN_IN.test(s))
}

const TITLES: Readonly<Record<string, string>> = {
  haszno_webshop_publish: 'Webshop közzététele', haszno_webshop_unpublish_page: 'Oldal levétele', haszno_webshop_apply_theme_patch: 'Webshop megjelenésének módosítása',
  haszno_webshop_update_content: 'Webshop szövegeinek módosítása', haszno_webshop_add_section: 'Új szakasz a webshopon', haszno_webshop_remove_section: 'Szakasz törlése a webshopról',
  haszno_webshop_reorder_sections: 'Szakaszok átrendezése', haszno_webshop_duplicate_page: 'Oldal másolása', haszno_webshop_undo: 'Webshop-vázlat visszaállítása', haszno_webshop_blog_save: 'Webshop-blogbejegyzés mentése',
  haszno_blog_publish: 'Blogbejegyzés közzététele', haszno_blog_unpublish: 'Blogbejegyzés levétele', haszno_blog_save: 'Blogbejegyzés mentése', haszno_blog_submit: 'Blogbejegyzés beküldése',
  haszno_catalog_create_product: 'Új termék felvétele', haszno_catalog_update_product: 'Termék módosítása', haszno_catalog_bulk_edit_products: 'Termékek tömeges módosítása',
  haszno_catalog_apply_recommended_prices: 'Ajánlott árak beállítása', haszno_catalog_reprice_shop: 'Árak újraszámolása', haszno_catalog_set_shop_pricing: 'Árazási szabály módosítása',
  haszno_catalog_push_to_shop: 'Termékek feltöltése a boltba', haszno_catalog_toggle_listing: 'Termék listázásának átkapcsolása', haszno_catalog_approve_proposals: 'Javaslatok elfogadása',
  haszno_products_update: 'Termék módosítása', haszno_products_apply_prices: 'Árak beállítása', haszno_products_set_listing: 'Termék listázásának módosítása',
  haszno_ship_order: 'Rendelés feladása', haszno_approve_order: 'Rendelés jóváhagyása', haszno_reject_order: 'Rendelés elutasítása', haszno_cancel_order: 'Rendelés törlése',
  haszno_forward_order: 'Rendelés továbbítása', haszno_create_order_invoice: 'Számla készítése', haszno_create_order_shipping_label: 'Szállítási címke készítése',
  haszno_mark_order_cod_refused: 'Utánvét elutasítottnak jelölése', haszno_reply_to_conversation: 'Válasz egy vásárlónak', haszno_mark_conversation_read: 'Beszélgetés olvasottnak jelölése',
  haszno_update_conversation_status: 'Beszélgetés állapotának módosítása', haszno_resolve_dispatch_delay_alert: 'Késési figyelmeztetés lezárása',
  haszno_create_coupon: 'Új kupon', haszno_update_coupon: 'Kupon módosítása', haszno_delete_coupon: 'Kupon törlése', haszno_set_shipping_rules: 'Szállítási szabályok módosítása',
  haszno_update_shop_settings: 'Bolt beállításainak módosítása', haszno_set_approval_threshold: 'Jóváhagyási határ módosítása', haszno_update_notification_prefs: 'Értesítések módosítása',
  haszno_update_loyalty_settings: 'Hűségprogram módosítása', haszno_account_update_settings: 'Árrés-beállítások módosítása',
  haszno_booking_publish: 'Időpontfoglaló közzététele', haszno_booking_apply_setup: 'Időpontfoglaló beállítása', haszno_booking_upsert_service: 'Szolgáltatás mentése',
  haszno_booking_delete_service: 'Szolgáltatás törlése', haszno_booking_upsert_resource: 'Naptár vagy munkatárs mentése', haszno_booking_delete_resource: 'Naptár vagy munkatárs törlése',
  haszno_booking_set_hours: 'Nyitvatartás módosítása', haszno_booking_add_closure: 'Zárva tartás felvétele', haszno_booking_set_theme: 'Időpontfoglaló megjelenése',
  haszno_shop_create_ad: 'Új hirdetés', haszno_shop_update_ad: 'Hirdetés módosítása', haszno_shop_set_ad_status: 'Hirdetés állapotának módosítása', haszno_shop_renew_ad: 'Hirdetés megújítása',
  haszno_shop_reply_inquiry: 'Válasz egy érdeklődőnek', haszno_shop_send_inquiry: 'Érdeklődés küldése', haszno_shop_send_message: 'Üzenet küldése', haszno_shop_send_chat_message: 'Csevegőüzenet küldése',
  haszno_shop_make_chat_offer: 'Ajánlat küldése', haszno_shop_respond_chat_offer: 'Válasz egy ajánlatra', haszno_shop_delete_inquiry: 'Érdeklődés törlése',
  haszno_modules_enable: 'Modul bekapcsolása', haszno_modules_disable: 'Modul kikapcsolása', haszno_modules_activate: 'Modul előfizetése', haszno_modules_cancel: 'Modul lemondása',
  haszno_memory_remember: 'Megjegyzés elmentése', haszno_memory_forget: 'Megjegyzés törlése', haszno_data_put: 'Adat mentése', haszno_data_delete: 'Adat törlése', haszno_data_delete_collection: 'Adatgyűjtemény törlése',
  haszno_marketing_video_create: 'AI-videó készítése', haszno_studio_generate: 'AI-kép vagy videó készítése a Stúdióban', haszno_marketing_video_register: 'Kész videó felvétele a Marketingvideók közé',
  haszno_list_approvals: 'Jóváhagyásra váró tételek', haszno_api_call: 'Lekérdezés a Haszno API-ból'
}
export const titleOf = (tool: ToolDef): string => TITLES[tool.name]
  ?? (cleanText(tool.annotations?.title ?? tool.title, 120) || cleanText(cleanText(tool.description, 500).split(/(?<=[.!?])\s|\n/)[0], 120) || tool.name)

/** Money, orders, publishing and what goes out to customers. */
const HIGH_WORD = /(?:^|_)(?:publish|unpublish|order|orders|invoice|price|prices|pricing|reprice|reply|send|offer|chat|coupon|push|forward|refund|cancel|delete|remove|billing|ship|shipping|message|modules|loyalty)(?:_|$)/
const HIGH = new Set([
  'haszno_catalog_update_product', 'haszno_products_update', 'haszno_products_set_listing', 'haszno_catalog_toggle_listing', 'haszno_catalog_bulk_edit_products',
  'haszno_catalog_run_rule', 'haszno_rules_run', 'haszno_rules_run_all', 'haszno_rules_trigger', 'haszno_proposals_approve', 'haszno_catalog_approve_proposals',
  'haszno_shop_create_ad', 'haszno_shop_set_ad_status', 'haszno_shop_accept_counter', 'haszno_shop_counter_offer', 'haszno_shop_reply_inquiry',
  'haszno_set_approval_threshold', 'haszno_account_update_settings'
])
export const riskOf = (tool: ToolDef): BlueHasznoAsk['risk'] =>
  tool.annotations?.destructiveHint === true || HIGH.has(tool.name) || (tool.name !== 'haszno_api_call' && HIGH_WORD.test(tool.name)) ? 'high' : 'normal'

/**
 * Saves of a DRAFT that run without the owner's yes; everything not named here is asked. Each only makes a new draft version
 * (or, for an article, an unpublished one), and the server marks none of them destructive. The other draft saves (page batch,
 * new page, page SEO, picture, brand, menu) are the team's own tools: guardCall judges them, and they ask nothing either.
 * Not here, though they too touch only the draft: removing a section or a page, and haszno_webshop_update_content: its doc takes
 * the place of the shop's name, tagline and every product text at once, and what it leaves out is gone.
 */
const DRAFT_SAVES = new Set([
  'haszno_webshop_apply_theme_patch', 'haszno_webshop_add_section', 'haszno_webshop_reorder_sections',
  'haszno_webshop_duplicate_page', 'haszno_webshop_undo', 'haszno_webshop_blog_save', 'haszno_blog_save'
])
/** The owner's Vászon: only the owner sees it, and what is put or moved there can be taken off again. Taking something off is asked. */
export const isCanvas = (name: string): boolean => name === 'haszno_canvas_put' || name === 'haszno_canvas_change'
/** A place in a list, by number or at its end. */
const LIST_PLACE = /^(?:-|\d+)$/
/** Single values that hold more than themselves: a shorter list, a widget of another kind (its other fields go), an address, all the CSS. */
const HEAVY_FIELD = new Set(['length', 'type', 'kind', 'id', 'slug', 'customCss'])
/** Only what is sure to take nothing out: a new item in a list, or one text, number or switch. "add" on a field that is there
 *  already overwrites it at the server, so it is judged as a replace. Anything else is asked. */
export function keepsRest(op: unknown): boolean {
  if (!isObject(op) || (op.op !== 'add' && op.op !== 'replace') || typeof op.path !== 'string' || !/^(?:\/[\w-]+)+$/.test(op.path)) return false
  const leaf = op.path.slice(op.path.lastIndexOf('/') + 1), { value } = op
  if (LIST_PLACE.test(leaf)) return op.op === 'add' && value !== undefined && value !== null
  return !HEAVY_FIELD.has(leaf) && (typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && value.trim() !== ''))
}
/** What a reader sees of a text: no tags or comments, and no space or sign without a shape, however it is written. */
export const bare = (t: string): string => t.replace(/<!--[\s\S]*?(?:-->|$)|<\/?[a-z][^>]*(?:>|$)/gi, ' ').replace(/&(?:nbsp|[a-z\d]*sp|zwn?j|shy|lrm|rlm|#\w+);/gi, ' ').replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, '')
/** Nothing in it, at any depth: null, a text without a visible sign ("<p></p>" too), an empty list or object. Sent over something, it removes that. */
export const holdsEmpty = (v: unknown): boolean => v === null || (typeof v === 'string' && !/[\p{L}\p{N}\p{P}\p{S}]/u.test(bare(v))) ||
  (Array.isArray(v) ? !v.length || v.some(holdsEmpty) : isObject(v) && (!Object.keys(v).length || Object.values(v).some(holdsEmpty)))

/** What the run's own saves have made, by the answers of Haszno. Kept in memory only: after a restart the owner is asked. */
export interface OwnSaves { /** Articles BLUE created, each with the updatedAt of its last free save. */ articles: Map<string, string>; /** Versions of the webshop draft. */ versions: Set<number>; /** Slugs of the pages made in it. */ pages: Set<string> }
export const noSaves = (): OwnSaves => ({ articles: new Map(), versions: new Set(), pages: new Set() })
/** The two blogs number their articles apart. */
export const articleKey = (tool: string, id: unknown): string => `${tool}:${JSON.stringify(id)}`
const BLOG_SAVES = new Set(['haszno_blog_save', 'haszno_webshop_blog_save'])
/** Notes what a save has made. free: it ran without a yes, so an article with an id was BLUE's own already. */
export function noteSave(own: OwnSaves, tool: string, args: Record<string, unknown>, answer: string, free: boolean): void {
  let v: unknown
  try { v = JSON.parse(answer) } catch { return }
  if (!isObject(v) || outcomeOf(answer) !== 'ran') return
  if (BLOG_SAVES.has(tool)) {
    // An existing article the owner said yes to does not become BLUE's.
    if (typeof v.id === 'number' && typeof v.updatedAt === 'string' && (args.id === undefined || free)) own.articles.set(articleKey(tool, v.id), v.updatedAt)
  } else if ((isWrite(tool) || DRAFT_SAVES.has(tool) || tool === 'haszno_webshop_remove_section' || tool === 'haszno_webshop_update_content') && Number.isInteger(v.version) && args.dryRun !== true) {
    own.versions.add(v.version as number)
    const page = tool === 'haszno_webshop_create_page' ? args.page : tool === 'haszno_webshop_duplicate_page' ? args.newPage : null
    if (typeof page === 'string') own.pages.add(page)
  }
}

export function savesDraft(tool: ToolDef, args: Record<string, unknown>, own: OwnSaves = noSaves()): boolean {
  if (isCanvas(tool.name)) return tool.annotations?.destructiveHint === false
  // The server's word is needed here too: without it a tool counts as destructive.
  if (!DRAFT_SAVES.has(tool.name) || tool.annotations?.destructiveHint !== false) return false
  // haszno_blog_save changes a published article only with confirm; without it the server saves drafts alone.
  if ('confirm' in args) return false
  if (Object.values(args).some(holdsEmpty)) return false
  // Articles have no earlier versions to go back to, so only a new one, or one that BLUE made in this run, is written freely.
  if (isBlog(tool.name) && args.id !== undefined && !own.articles.has(articleKey(tool.name, args.id))) return false
  // The version must come from a save of this run: any other one, also a number BLUE has only read, may be the owner's own work.
  if (tool.name === 'haszno_webshop_undo' && !(typeof args.baseVersion === 'number' && own.versions.has(args.baseVersion))) return false
  const ops = args.ops ?? []
  return Array.isArray(ops) && ops.every(keepsRest)
}
/** An article is no part of the webshop's design draft, which "before and after" and the undo are about. */
export const isBlog = (name: string): boolean => /^haszno_(?:webshop_)?blog_/.test(name)

/** What a call without an error has really done: Haszno may only have tried it (dry), or put it on its own approval page (queued). */
export function outcomeOf(answer: string): 'ran' | 'dry' | 'queued' {
  try {
    const v: unknown = JSON.parse(answer)
    if (isObject(v)) return v.dryRun === true ? 'dry' : v.pending === true && typeof v.actionId === 'number' ? 'queued' : 'ran'
  } catch { /* plain words */ }
  return 'ran'
}

/** The arguments without signs that hide or turn words around: what the owner reads is what runs. */
export function cleanArgs(v: unknown): unknown {
  if (typeof v === 'string') return visible(v)
  if (Array.isArray(v)) return v.map(cleanArgs)
  return isObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [visible(k), cleanArgs(x)])) : v
}

/** The arguments as rows, whole; null when they are too much for a person to read before saying yes. */
export function askDetails(args: Record<string, unknown>): BlueHasznoAsk['details'] | null {
  const rows: BlueHasznoAsk['details'] = []
  const walk = (v: unknown, label: string): void => {
    if (Array.isArray(v) && v.length) return v.forEach((x, i) => walk(x, `${label}[${i + 1}]`))
    if (isObject(v) && Object.keys(v).length) return Object.entries(v).forEach(([k, x]) => walk(x, label ? `${label}.${k}` : k))
    rows.push({ label, value: typeof v === 'string' && v ? v : JSON.stringify(v) })
  }
  for (const [k, v] of Object.entries(args)) walk(v, k)
  return rows.length > ROWS_MAX || JSON.stringify(rows).length > DETAILS_MAX ? null : rows
}

/** The same arguments in one spelling, whatever the order of their names. */
export const canonical = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) =>
  isObject(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x)

export const askOf = (tool: ToolDef, details: BlueHasznoAsk['details'], why: string, id: string, at: string, args: Record<string, unknown> = {}): BlueHasznoAsk => {
  const change = isApiChange(tool.name, args)
  return { id, kind: 'haszno', tool: tool.name, title: change ? `Módosítás a Haszno API-n át (${String(args.method)})` : titleOf(tool), why, details, risk: change ? 'high' : riskOf(tool), at }
}

const plain = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The tools whose name, Hungarian name or description holds the words of the query; the best first. */
export function findTools(tools: readonly ToolDef[], query: string, hidden: (name: string) => boolean): { name: string; description: string; inputSchema: Record<string, unknown>; needsApproval: boolean }[] {
  const words = [...new Set(plain(query).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && w !== 'haszno'))]
  return tools.filter((t) => !hidden(t.name) && !REFUSED.has(t.name)).map((t) => {
    const name = plain(t.name), title = plain(TITLES[t.name] ?? ''), about = plain(t.description ?? '')
    return { t, score: words.reduce((sum, w) => sum + (name.includes(w) ? 4 : 0) + (title.includes(w) ? 3 : 0) + (about.includes(w) ? 1 : 0), 0) }
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, FOUND_MAX)
    // Whether it can run without a yes at all; the arguments decide in the end.
    .map(({ t }) => ({ name: t.name, description: cleanText(t.description, 700), inputSchema: t.inputSchema, needsApproval: !isRead(t) && !savesDraft(t, { baseVersion: 0 }, { ...noSaves(), versions: new Set([0]) }) }))
}
