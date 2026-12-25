// A panel's own conversation as the owner's phone shows it: what may stand in it, and what is taken out of its words before
// they leave the computer. Its words come from the program's own record (record.ts), or from its screen.
import { short } from './far'
import { oneLine, visible } from './logic'
import { hideSecrets } from './machine'
import { hideMore, homeless } from './secrets'

export type ChatItem = { /** The same between two readings. */ id: string; at?: string } & (
  | { kind: 'owner' | 'blue' | 'agent' | 'screen'; text: string }
  | ChatTool)
export interface ChatTool { kind: 'tool'; tool: string; title: string; state: 'working' | 'done' | 'failed'; /** Lines. */ added?: number; removed?: number; input?: string; output?: string }
export interface Chat { source: 'record' | 'screen'; /** Oldest first. */ items: ChatItem[]; /** Earlier ones were left out. */ more?: true }

export const ITEMS_MAX = 200
/** Of the whole chat as JSON, in bytes; the server takes a little more. */
export const CHAT_MAX = 96 * 1024
export const TEXT_MAX = { owner: 4000, blue: 4000, agent: 8000, screen: 6000, tool: 80, title: 200, input: 600, output: 1500 }
const LINES_MAX = 1_000_000

/** So much more than what may go is looked at: hiding keys and paths makes a text shorter. */
const MORE = 2000
/** Hiding takes long on a long text without spaces, and this runs in the app's main process. */
const RUN = /[\w.+-]{400,}/g
// eslint-disable-next-line no-control-regex
const COLOURS = /\x1b(?:\[[0-9;:?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?)/g
const plain = (t: string): string => visible(t.replace(COLOURS, '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ')).replace(/[\ud800-\udfff]/gu, '\ufffd')
/** Without the word it was cut in: half a key no longer looks like one. */
function wholeWords(t: string): string {
  let end = t.length
  while (end > 0 && !/\s/.test(t[end - 1]!)) end--
  if (end) return t.slice(0, end)
  for (end = t.length; end > 0 && !/["',;{}]/.test(t[end - 1]!);) end--
  return t.slice(0, end)
}
/** An open chat is read again every few seconds and most of it is the same: what was cleaned lately is not cleaned again. */
const cleaned = new Map<string, { max: number; out: string; round: number }>()
const ROUNDS = 6
let round = 0
function forgetOld(): void {
  round++
  for (const [text, c] of cleaned) if (c.round < round - ROUNDS) cleaned.delete(text)
}
/** A text as it may leave: no control characters, no key, no folder. Lines and Markdown stay; one that was cut ends with a sign. */
export function words(text: string, max: number): string {
  if (text.length < 100) return cleanWords(text, max)
  const before = cleaned.get(text), out = before?.max === max ? before.out : cleanWords(text, max)
  cleaned.set(text, { max, out, round })
  return out
}
function cleanWords(text: string, max: number): string {
  const look = max + MORE
  let t = plain(text.slice(0, 3 * look))
  const cut = text.length > 3 * look || t.length > look
  if (cut) t = wholeWords(t.slice(0, look))
  t = short(homeless(hideSecrets(hideMore(t.replace(RUN, (r) => /\d/.test(r) && /[a-z]/i.test(r) ? '[elrejtve]' : `${r.slice(0, 100)}…`))))).replace(/^(?: *\n)+/, '').trimEnd()
  if (!cut && t.length <= max) return t
  t = t.slice(0, max - 6).replace(/[\ud800-\udbff]$/, '')
  // A code block that is cut must not take the rest of the page with it.
  return (t.match(/^ {0,3}```/gm)?.length ?? 0) % 2 ? `${t}\n…\n\`\`\`` : `${t}…`
}

const lines = (n: number | undefined): number | undefined => n === undefined || !Number.isFinite(n) ? undefined : Math.min(LINES_MAX, Math.max(0, Math.trunc(n)))
/** The names of tools are the program's, not anybody's words; anything else is treated as such. */
const toolName = (t: string): string => /^[\w.:-]{1,80}$/.test(t) ? t : oneLine(words(t, TEXT_MAX.tool)).trim() || '?'
function clean(item: ChatItem): ChatItem | null {
  const head = { id: item.id, ...(item.at ? { at: item.at } : {}) }
  if (item.kind !== 'tool') {
    const text = words(item.text, TEXT_MAX[item.kind])
    return text.trim() ? { ...head, kind: item.kind, text } : null
  }
  const title = oneLine(words(item.title, TEXT_MAX.title)).trim()
  const [input, output] = [words(item.input ?? '', TEXT_MAX.input), words(item.output ?? '', TEXT_MAX.output)]
  const [added, removed] = [lines(item.added), lines(item.removed)]
  return { ...head, kind: 'tool', tool: toolName(item.tool), title, state: item.state, ...(added === undefined ? {} : { added }), ...(removed === undefined ? {} : { removed }),
    ...(input && input.trim() !== title ? { input } : {}), ...(output ? { output } : {}) }
}

const bytes = (v: unknown): number => Buffer.byteLength(JSON.stringify(v)) + 1
/** The newest items, cleaned, as many as the server takes: first the words of the oldest tools give way, then the oldest items. */
export function fitChat(source: Chat['source'], raw: readonly ChatItem[], more = false): Chat {
  forgetOld()
  const items: ChatItem[] = []
  let from = raw.length
  while (from > 0 && items.length < ITEMS_MAX) {
    const item = clean(raw[--from]!)
    if (item) items.push(item)
  }
  items.reverse()
  let size = bytes({ source, items: [], more: true }) + items.reduce((all, item) => all + bytes(item), 0)
  for (let i = 0; i < items.length && size > CHAT_MAX; i++) {
    const item = items[i]!
    if (item.kind !== 'tool' || !(item.input || item.output)) continue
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
