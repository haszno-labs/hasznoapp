// A scheduled run that may save drafts. Nobody is at the screen, so this is a list of what runs: anything not named here, and
// anything an ordinary run would ask the owner about, is refused. The run stays a look-around for everything else.
import { createHash } from 'node:crypto'
import { articleKey, holdsEmpty, isBlog, keepsRest, savesDraft, type OwnSaves } from './reach'
import { isObject, isWrite, type ToolDef } from './logic'

/** Ties the owner's yes to one text and one webshop: with either changed, the kept mark fits no longer. */
export const draftMark = (task: string, shop: string | null): string => createHash('sha256').update(JSON.stringify([task, shop])).digest('hex')

/** Ops of a page batch that only add, move or change a text; the rest removes, replaces or hides. */
const ADDS = new Set(['add_widget', 'move_widget', 'duplicate_widget', 'add_section', 'wrap_in_section', 'add_column', 'set_column_widths'])
const CHANGES = new Set(['update_page', 'update_widget'])

/** A single value that takes something out of sight, or puts another layout in the place of the whole shop's. */
const hides = (field: string, value: unknown): boolean =>
  field === 'hideOn' || field === 'design' || field === 'checkoutStyle' || (field === 'hidden' && value !== false) || (field === 'showInNav' && value !== true)
const oneValue = (field: string, value: unknown): boolean =>
  keepsRest({ op: 'replace', path: `/${field}`, value }) && !holdsEmpty(value) && !hides(field, value)

const NOBODY = 'Nobody is at the computer in this run, so it only adds and rewrites: '
const LATER = ' Leave it as it is and say in your report what you would change.'
const no = (what: string): string => `Refused: ${NOBODY}${what}.${LATER}`

/** Why the team's own tool (page batch, new page, SEO, picture, brand, menu) does not run here; null when it may. */
export function teamDraftRefusal(tool: string, args: Record<string, unknown>, own: OwnSaves): string | null {
  switch (tool) {
    case 'haszno_webshop_create_page': return null
    case 'haszno_webshop_attach_image': return holdsEmpty(args) ? no('an empty field would remove something') : null
    // It takes the place of all the metadata a page had.
    case 'haszno_webshop_set_page_seo': return typeof args.page === 'string' && own.pages.has(args.page) && !holdsEmpty(args) ? null : no('SEO data is replaced as a whole, so it is written only for a page made in this run')
    case 'haszno_webshop_set_brand': return Object.entries(args).every(([k, v]) => k === 'slug' || k === 'baseVersion' || oneValue(k, v)) ? null : no('the design of the whole shop is not replaced, and no field is emptied')
    // What its list leaves out goes out of the menu.
    case 'haszno_webshop_update_navigation': return no('the menu is not replaced; a new page comes into it with showInNav')
    case 'haszno_webshop_page_batch': {
      for (const op of Array.isArray(args.ops) ? args.ops as unknown[] : [null]) {
        const name = isObject(op) ? String(op.op) : ''
        if (ADDS.has(name)) continue
        if (!isObject(op) || !CHANGES.has(name)) return no(`${name || 'this op'} removes, replaces or hides something`)
        const set = op.set
        if (!isObject(set) || !Object.keys(set).length || !Object.entries(set).every(([k, v]) => oneValue(k, v))) return no(`${name} may set only single texts, numbers and switches; a list or an object takes the place of the whole old one, and an empty value removes it`)
      }
      return null
    }
    default: return no('this tool is not for it')
  }
}

/** The same for a tool of use_haszno: true only for a save that an ordinary run makes without asking, and that hides nothing. */
export function savesTimedDraft(tool: ToolDef, args: Record<string, unknown>, own: OwnSaves): boolean {
  if (isWrite(tool.name) || !savesDraft(tool, args, own)) return false
  if (isBlog(tool.name)) return args.id === undefined || own.articles.has(articleKey(tool.name, args.id))
  return (Array.isArray(args.ops) ? args.ops as unknown[] : []).every((op) =>
    isObject(op) && typeof op.path === 'string' && !hides(op.path.slice(op.path.lastIndexOf('/') + 1), op.value))
}
