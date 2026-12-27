// A scheduled run that may save drafts. Nobody is at the screen, so this is a list of what runs, field by field, held against what
// Haszno does with each (applyPageOps, applyThemePatch): something new that can be seen, another place on the same page, or one
// text or brand colour written anew. Whatever is not named here is refused, also where an ordinary run would save it unasked.
import { createHash } from 'node:crypto'
import { articleKey, bare, holdsEmpty, savesDraft, type OwnSaves } from './reach'
import { isObject, isWrite, type ToolDef } from './logic'

/** Ties the owner's yes to one text and one webshop: with either changed, the kept mark fits no longer. */
export const draftMark = (task: string, shop: string | null): string => createHash('sha256').update(JSON.stringify([task, shop])).digest('hex')

/** The wording of a widget. Its other single values are left out on purpose: how many products it shows, a switch or a date can
 *  hide it, and addresses, amounts, contact data, the text of a consent and a customer's own words are not BLUE's to change unseen. */
const TEXTS = ['heading', 'subheading', 'title', 'subtitle', 'text', 'html', 'kicker', 'accent', 'label', 'caption', 'placeholder', 'emptyText', 'ctaText', 'buttonText', 'imageAlt', 'alt', 'q', 'a']
const BRAND = ['primaryColor', 'secondaryColor', 'fontFamily', 'displayFontFamily']
const LIST = '/(?:pages/\\d+/)?sections', WIDGET = `${LIST}/\\d+(?:/columns/\\d+/widgets/\\d+)?`, AT = '(?:-|\\d+)'
const REWRITES = new RegExp(`^(?:/brand/(?:${BRAND.join('|')})|/pages/\\d+/description|${WIDGET}(?:/(?:items|scenes)/\\d+)?/(?:${TEXTS.join('|')}))$`)
const NEW_WIDGET = new RegExp(`^${LIST}/${AT}$`), NEW_ITEM = new RegExp(`^${WIDGET}/(?:items|links|words)/${AT}$`)

/** A link goes to a page of the webshop, as "/akcio". A picture always needs a whole address, so none comes in. */
const ADDRESS = /https?:|\bwww\./i
/** Haszno keeps only these tags of a text; of some others it throws away what stands in them too. */
const OTHER_TAG = /<(?!\/?(?:a|b|i|em|strong|p|ul|ol|li|br|h[2-4])\b)[/!?a-z]/i
/** A text that says something: one that is all tags, spaces or a lone dash would empty the place it is written to. */
const says = (v: unknown): boolean => typeof v === 'string' && !OTHER_TAG.test(v) && /[\p{L}\p{N}]/u.test(bare(v)) && !ADDRESS.test(v)
/** Nothing in it, at any depth, is hidden: what is moved into a hidden column is gone from the page. And no footer: the webshop
 *  shows only the first one, so a second takes the place of the owner's. */
const inSight = (v: unknown): boolean => Array.isArray(v) ? v.every(inSight)
  : isObject(v) ? Object.entries(v).every(([k, x]) => k !== 'hidden' && k !== 'hideOn' && !(k === 'type' && x === 'footer') && inSight(x))
    : typeof v !== 'string' || !ADDRESS.test(v)
const newWidget = (v: unknown): boolean => isObject(v) && typeof v.type === 'string' && inSight(v)
/** The webshop has a contact page of its own there, until a custom one takes its place. */
const taken = (page: unknown): boolean => page === 'kapcsolat'

const LATER = ' Leave it as it is and say in your report what you would change.'
const no = (what: string): string => `Refused: nobody is at the computer in this run, so it only adds and rewrites: ${what}.${LATER}`
const TAKEN = 'the contact page of the webshop is not replaced'

function opRefusal(op: unknown, own: OwnSaves): string | null {
  if (!isObject(op)) return no('ops must be a list of ops')
  switch (op.op) {
    case 'add_widget': return newWidget(op.widget) ? null : no('a new widget is not hidden, is no footer, and holds no whole address (a link is "/page", a picture is for the owner to add)')
    case 'add_section': return inSight(op) ? null : no('a new section is not hidden')
    case 'duplicate_widget': return null
    // The page does not say of every column whether it is hidden, or on which screens.
    case 'move_widget': return !('toColumnId' in op) && (op.toPage === undefined || op.toPage === op.page) ? null : no('a widget moves up or down where it is, never to another page, into a column or out of one')
    case 'update_widget':
      return isObject(op.set) && Object.keys(op.set).length > 0 && Object.entries(op.set).every(([k, v]) => TEXTS.includes(k) && says(v)) ? null
        : no(`update_widget sets only the wording of a widget (${TEXTS.join(', ')}), each to a text that says something, without a whole address`)
    case 'update_page': {
      const mine = typeof op.page === 'string' && own.pages.has(op.page)
      const may = (k: string, v: unknown): boolean => k === 'description' ? says(v) : mine && (k === 'showInNav' ? typeof v === 'boolean' : (k === 'title' || k === 'navLabel') && says(v))
      return isObject(op.set) && Object.keys(op.set).length > 0 && Object.entries(op.set).every(([k, v]) => may(k, v)) ? null
        : no('of a page that was there before only the description is rewritten: its title and its place in the menu stay')
    }
    default: return no(`${typeof op.op === 'string' ? op.op : 'this op'} removes, replaces, hides or squeezes something that is there`)
  }
}

/** Why the team's own tool (page batch, new page, SEO, picture, brand, menu) does not run here; null when it may. */
export function teamDraftRefusal(tool: string, args: Record<string, unknown>, own: OwnSaves): string | null {
  switch (tool) {
    case 'haszno_webshop_create_page': return taken(args.page) ? no(TAKEN) : null
    // Haszno does not say whether the widget has a picture, and the old one would go.
    case 'haszno_webshop_attach_image': return no('no picture is put in or swapped')
    // It takes the place of all the metadata a page had.
    case 'haszno_webshop_set_page_seo': return typeof args.page === 'string' && own.pages.has(args.page) && !holdsEmpty(args) && inSight(args) ? null : no('SEO data is replaced as a whole, so it is written only for a page made in this run')
    case 'haszno_webshop_set_brand': return Object.entries(args).every(([k, v]) => k === 'slug' || k === 'baseVersion' || (BRAND.includes(k) && says(v))) ? null : no('of the brand only colours and fonts change, not the logo or the design')
    // What its list leaves out goes out of the menu.
    case 'haszno_webshop_update_navigation': return no('the menu is not replaced; a new page comes into it with showInNav')
    case 'haszno_webshop_page_batch': {
      if (!Array.isArray(args.ops) || !args.ops.length) return no('ops must be a list of ops')
      for (const op of args.ops as unknown[]) { const why = opRefusal(op, own); if (why) return why }
      return null
    }
    default: return no('this tool is not for it')
  }
}

const patches = (op: unknown): boolean => isObject(op) && typeof op.path === 'string' && (REWRITES.test(op.path) ? says(op.value)
  : op.op === 'add' && (NEW_WIDGET.test(op.path) ? newWidget(op.value) : NEW_ITEM.test(op.path) && inSight(op.value)))

/** The same for a tool of use_haszno: of the saves that an ordinary run makes without asking, the ones that pass here too. */
export function savesTimedDraft(tool: ToolDef, args: Record<string, unknown>, own: OwnSaves): boolean {
  if (isWrite(tool.name) || !savesDraft(tool, args, own)) return false
  switch (tool.name) {
    case 'haszno_blog_save': case 'haszno_webshop_blog_save': return args.id === undefined || own.articles.has(articleKey(tool.name, args.id))
    // Its paths count places, so without the version they were counted in, a text could land in another widget.
    case 'haszno_webshop_apply_theme_patch': return typeof args.baseVersion === 'number' && Array.isArray(args.ops) && args.ops.length > 0 && args.ops.every(patches)
    case 'haszno_webshop_add_section': return newWidget(args.section)
    case 'haszno_webshop_duplicate_page': return !taken(args.newPage)
    // Only the order: Haszno wants every section named once. And back only past a save of this run (savesDraft).
    case 'haszno_webshop_reorder_sections': case 'haszno_webshop_undo': return true
    default: return false
  }
}

/** Somebody else, so the owner, saved between two versions of this run's: going back takes that along. */
export const othersBetween = (from: number, to: number, mine: ReadonlySet<number>): boolean => to - from - 1 > [...mine].filter((n) => n > from && n < to).length
