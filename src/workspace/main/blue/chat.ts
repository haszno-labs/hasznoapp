// A panel's own conversation as the owner's phone shows it: what may stand in it, and what is taken out of its words before
// they leave the computer. Its words come from the program's own record (record.ts), or from its screen.
import type { BlueCommand } from '../../types'
import { FILE_KEY } from './edited-file'
import { short } from './far'
import { oneLine, visible } from './logic'
import { hideSecrets } from './machine'
import { hideMore, homeless } from './secrets'

export type ChatItem = { /** The same between two readings. */ id: string; at?: string } & (
  | { kind: 'owner' | 'blue' | 'agent' | 'screen'; text: string }
  | ChatTool)
export interface ChatTool { kind: 'tool'; tool: string; title: string; state: 'working' | 'done' | 'failed'; /** Lines. */ added?: number; removed?: number; input?: string; output?: string
  /** Of an edit of one file (edited-file.ts): never the way there. */ file?: string; folder?: string
  /** A helper that has edited files, or may have. */ helpers?: true }
export interface Chat { source: 'record' | 'screen'; /** Oldest first. */ items: ChatItem[]; /** Earlier ones were left out. */ more?: true
  /** …and can be asked for with this mark (record.ts). */ before?: string;
  /** What the owner can run there with a slash (commands.ts); only for a server that takes it. */ commands?: BlueCommand[] }

export const ITEMS_MAX = 200
/** Of the whole chat as JSON, in bytes; the server takes a little more. */
export const CHAT_MAX = 96 * 1024
export const TEXT_MAX = { owner: 4000, blue: 4000, agent: 8000, screen: 6000, tool: 80, title: 200, input: 600, output: 1500 }
const FOLDER_MAX = 60
const LINES_MAX = 1_000_000

/** So much more than what may go is looked at: hiding keys and paths makes a text shorter. */
const MORE = 2000
/** So much of a long output is its end: there stands what came out of a test run. */
const OUTPUT_END = 1000
/** Hiding takes long on a long text without spaces, and this runs in the app's main process. */
const RUN = /[\w.+-]{400,}/g
// eslint-disable-next-line no-control-regex
const COLOURS = /\x1b(?:\[[0-9;:?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?)/g
const plain = (t: string): string => visible(t.replace(COLOURS, '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ')).replace(/[\ud800-\udfff]/gu, '\ufffd')
/** Without the word it was cut in: half a key no longer looks like one. */
export function wholeWords(t: string): string {
  const after = (...signs: string[]): number => Math.max(...signs.map((c) => t.lastIndexOf(c))) + 1
  return t.slice(0, after(' ', '\n') || after('"', "'", ',', ';', '{', '}'))
}
const hidden = (t: string): string => short(homeless(hideSecrets(hideMore(t.replace(RUN, (r) => /\d/.test(r) && /[a-z]/i.test(r) ? '[elrejtve]' : `${r.slice(0, 100)}…`))))).trimEnd()
/** A text as it may leave: no control characters, no key, no folder. Lines and Markdown stay; one that was cut ends with a sign.
 *  end: so much of its end is kept too, with the sign between the two. */
export function words(text: string, max: number, end = 0): string {
  const look = max + MORE, all = plain(end ? text : text.slice(0, 3 * look))
  const cut = all.length > look || (!end && text.length > 3 * look)
  let t = hidden(cut ? wholeWords(all.slice(0, look)) : all).replace(/^(?: *\n)+/, '')
  if (!cut && t.length <= max) return t
  if (end) {
    const first = t.slice(0, max - end - 3).replace(/[\ud800-\udbff]$/, '').trimEnd(), last = (cut ? hidden(all.slice(-look).replace(/^\S*/, '')) : t).slice(-end)
    return `${first && `${first}\n`}…\n${last.replace(/^(?:[^\n]{0,200}\n|[\udc00-\udfff])/, '')}`
  }
  t = t.slice(0, max - 6).replace(/[\ud800-\udbff]$/, '')
  // A code block that is cut must not take the rest of the page with it.
  return (t.match(/^ {0,3}```/gm)?.length ?? 0) % 2 ? `${t}\n…\n\`\`\`` : `${t}…`
}

const lines = (n: number | undefined): number | undefined => n === undefined || !Number.isFinite(n) ? undefined : Math.min(LINES_MAX, Math.max(0, Math.trunc(n)))
/** The names of tools are the program's, not anybody's words; anything else is treated as such. */
const toolName = (t: string): string => /^[\w.:-]{1,80}$/.test(t) ? t : oneLine(words(t, TEXT_MAX.tool)).trim() || '?'
/** Most of a chat was cleaned at the last look and is the same still. A step may have got its end since, or other words with the end it had. */
const cleaned = new WeakMap<ChatItem, { was: ChatItem; item: ChatItem | null }>()
export const same = (a: object, b: object): boolean => { const [x, y] = [Object.entries(a), new Map(Object.entries(b))]; return x.length === y.size && x.every(([k, v]) => y.get(k) === v) }
function clean(raw: ChatItem): ChatItem | null {
  const known = cleaned.get(raw)
  if (known && same(known.was, raw)) return known.item
  const item = cleanOne(raw)
  cleaned.set(raw, { was: { ...raw }, item })
  return item
}
function cleanOne(item: ChatItem): ChatItem | null {
  const head = { id: item.id, ...(item.at ? { at: item.at } : {}) }
  if (item.kind !== 'tool') {
    const text = words(item.text, TEXT_MAX[item.kind])
    return text.trim() ? { ...head, kind: item.kind, text } : null
  }
  const title = oneLine(words(item.title, TEXT_MAX.title)).trim()
  const [input, output] = [words(item.input ?? '', TEXT_MAX.input), words(item.output ?? '', TEXT_MAX.output, OUTPUT_END)]
  const [added, removed] = [lines(item.added), lines(item.removed)]
  const folder = oneLine(words(item.folder ?? '', FOLDER_MAX)).trim()
  return { ...head, kind: 'tool', tool: toolName(item.tool), title, state: item.state, ...(item.file && FILE_KEY.test(item.file) ? { file: item.file, ...(folder && !/[/\\]/.test(folder) ? { folder } : {}) } : {}), ...(item.helpers ? { helpers: true } : {}), ...(added === undefined ? {} : { added }), ...(removed === undefined ? {} : { removed }),
    ...(input && input.trim() !== title ? { input } : {}), ...(output ? { output } : {}) }
}

/** For a server that does not know these fields yet: it would refuse the whole chat. */
export const withoutFiles = (chat: Chat): Chat => ({ ...chat, items: chat.items.map((i) => { if (i.kind !== 'tool') return i; const { file: _file, folder: _folder, helpers: _helpers, ...rest } = i; return rest }) })

/** Cleans what fitChat will need, so that it finds all of it done: `pause` lets the app's other work go on in between. */
export async function cleanFirst(raw: readonly ChatItem[], pause: () => Promise<void> | null): Promise<void> {
  for (let from = raw.length, n = 0; from > 0 && n < ITEMS_MAX;) { if (clean(raw[--from]!)) n++; await pause() }
}

const isTodo = ({ tool, input = '' }: ChatTool): boolean => /^(?:TodoWrite|update_plan|TaskCreate|TaskUpdate)$/.test(tool) && /^\[[x> ]\] /.test(input)
const bytes = (v: unknown): number => Buffer.byteLength(JSON.stringify(v)) + 1
/** The newest items, cleaned, as many as the server takes: first the words of the oldest tools give way, then the oldest items. */
export function fitChat(source: Chat['source'], raw: readonly ChatItem[], more = false): Chat {
  const items: ChatItem[] = []
  let from = raw.length
  while (from > 0 && items.length < ITEMS_MAX) {
    const item = clean(raw[--from]!)
    if (item) items.push(item)
  }
  items.reverse()
  let size = bytes({ source, items: [], more: true }) + items.reduce((all, item) => all + bytes(item), 0)
  // The page shows the newest to-do list all the time.
  const newest = items.map((i) => i.kind === 'tool' && isTodo(i)).lastIndexOf(true)
  for (let i = 0; i < items.length && size > CHAT_MAX; i++) {
    const item = items[i]!
    if (item.kind !== 'tool' || i === newest || !(item.input || item.output)) continue
    const { input: _input, output: _output, ...bare } = item
    size -= bytes(item) - bytes(bare)
    items[i] = bare
  }
  let gone = 0
  while (gone < items.length && size > CHAT_MAX) size -= bytes(items[gone++]!)
  return { source, items: items.slice(gone), ...(more || from > 0 || gone ? { more: true as const } : {}) }
}

/** What stands on the panel's screen, its end. */
export function screenChat(screen: string): Chat {
  const text = short(homeless(hideMore(plain(screen)))).replace(/^(?: *\n)+/, '').trimEnd()
  const end = text.length > TEXT_MAX.screen ? text.slice(-TEXT_MAX.screen).replace(/^[^\n]*\n/, '').replace(/^[\udc00-\udfff]/, '') : text
  return { source: 'screen', items: end.trim() ? [{ id: 'screen', kind: 'screen', text: end }] : [] }
}
