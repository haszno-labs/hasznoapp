// The files an agent has edited in a turn, for the box under its last answer; no React here. It never says more than is known: a
// number or a sum is missing where nobody has counted it.
import type { BlueChatItem, BlueChatTool } from '../../types'
import { SIGNED, STOPPED, sortOf, type Sort, type Tool } from './agent-talk'

/** The edits of a turn, and why there may be others that are not in it. */
export interface TurnEdits { tools: Tool[]
  /** It began before the oldest message that is here. */ cut: boolean
  /** There were edits before a message that came between two steps: of this turn, or of one that broke off there. */ early?: true
  /** Helpers have edited files, or may have. */ helped?: true }

/** A helper that is told to go on, one of Codex, and a whole workflow of them: nobody tells what these have edited. */
const UNTOLD = /^(?:SendMessage|spawn_agent|Workflow)$/

/** The edits of each turn that is over, by the id of its last answer, or of the line that says that the owner stopped it.
 *  over: nothing more is to come after the last answer. more: earlier messages are not here. */
export function turnsOf(items: readonly BlueChatItem[], over: boolean, more: boolean): Map<string, TurnEdits> {
  const turns = new Map<string, TurnEdits>()
  let tools: Tool[] = [], helped = false, known = false
  let answer: string | null = null, last: string | null = null
  /** The last item is a step. Words that come now were read between two steps, or the turn broke off there: the chat does not tell which. */
  let between = false
  let cut = more, early = false
  const end = (id: string): void => {
    // Without edits of its own a turn has no files to show, but those before the message, and those of helpers, must not go unsaid.
    if (tools.length || early || known) turns.set(id, { tools, cut, ...(early && { early }), ...(helped && { helped }) })
    tools = []
    answer = null
    helped = known = between = cut = early = false
  }
  for (const item of items) {
    if (item.kind === 'agent' || item.kind === 'tool') last = item.id
    if (item.kind === 'tool') {
      answer = null
      between = true
      if (sortOf(item.tool) === 'edit' && item.state === 'done') tools.push(item)
      else if (item.helpers) helped = known = true
      else if (UNTOLD.test(item.tool)) helped = true
    } else if (item.kind === 'agent') { answer = item.id; between = false }
    else if (item.kind === 'owner' && STOPPED.test(item.text)) end(item.id)
    else if (answer) end(answer)
    else if (between) {
      early ||= tools.length > 0
      tools = []
    } else cut = false
  }
  if (answer) end(answer)
  // What the owner writes to an agent at work waits below its last words: they need not be the last ones of the turn.
  if (!over && last) turns.delete(last)
  return turns
}

interface Lines { added: number; removed: number }
interface Part { name: string; /** So many more files are in it, and their names or lines are not known. */ others?: number; lines?: Lines; text?: string; /** Not all of its lines are here. */ short: boolean }
export interface TurnFile { key: string; name: string; /** Its folder, when another file of the turn has the same name. */ folder?: string; others?: number
  /** So many edits have this name, and they need not be of one file. */ edits?: number; lines?: Lines; /** One for each edit that has its lines here. */ texts: string[]; short: boolean }

const count = (text: string): Lines => { const lines = text.split('\n'); return { added: lines.filter((l) => l.startsWith('+')).length, removed: lines.filter((l) => l.startsWith('-')).length } }
/** The app ends a text it has cut with this sign (main/blue/chat.ts). */
const ends = (text: string): boolean => /…(?:\n```)?$/.test(text)
/** As the app counts them: the end of the last line is no line more. */
const inLines = (text: string): string => text.replace(/\n$/, '')
/** A file written where there was none: every line of it was added. Of a text that was cut nobody knows. */
const isNew = ({ tool, input = '', added, removed }: BlueChatTool): boolean => tool === 'Write' && removed === 0 && !!input && !ends(input) && added === inLines(input).split('\n').length

/** The files of a patch of Codex: "a.ts:", and under it lines with a sign. */
function filesIn(patch: string): { name: string; text: string }[] {
  const files: { name: string; lines: string[] }[] = []
  for (const line of patch.split('\n')) {
    const name = /^[^-+ ].*(?=:$)/.exec(line)?.[0]
    if (name) files.push({ name, lines: [] }); else files[files.length - 1]?.lines.push(line)
  }
  return files.map(({ name, lines }) => ({ name, text: lines.join('\n') }))
}

/** What one call has changed. Of a patch the numbers are of all its files together: the single ones get them only when their lines add up to them. */
function partsOf(call: Tool): Part[] {
  const { tool, title, input = '', added, removed } = call
  const lines = added !== undefined && removed !== undefined ? { added, removed } : undefined
  const [, first = title, more] = (tool === 'apply_patch' && /^(.+) \(\+(\d+)\)$/.exec(title)) || []
  if (!more) {
    if (!title) return []
    // What was written as a whole has no signs. Unless the file is new, nobody knows here which of its lines are.
    const signed = signedOf(call), here = count(signed)
    return [{ name: title, lines, text: signed || undefined, short: !input || (lines && !signed.startsWith(' ') ? here.added < lines.added || here.removed < lines.removed : ends(input)) }]
  }
  const files = filesIn(input)
  if (files.length !== Number(more) + 1 || files[0]!.name !== first || new Set(files.map(({ name }) => name)).size !== files.length)
    return [{ name: first, others: Number(more), lines, text: input || undefined, short: !input || ends(input) }]
  const counts = files.map(({ text }) => count(text)), sum = (of: keyof Lines): number => counts.reduce((n, c) => n + c[of], 0)
  const adds = !!lines && sum('added') === lines.added && sum('removed') === lines.removed
  return files.map(({ name, text }, i) => {
    // One that was deleted has no lines in a patch: nobody has counted them.
    const known = adds && counts[i]!.added + counts[i]!.removed > 0
    return { name, ...(known && { lines: counts[i]! }), text: text || undefined, short: !text || (!known && ends(text)) }
  })
}
/** The lines of an edit, each with its sign. */
export const signedOf = (call: BlueChatTool): string => !call.input || SIGNED.includes(call.tool) ? call.input ?? '' : inLines(call.input).replace(/^/gm, isNew(call) ? '+' : ' ')

/** The files of a turn, each once, in the order they were first edited. n: how many; null when that is not known. */
export function filesOf({ tools, cut, early, helped }: TurnEdits): { files: TurnFile[]; n: number | null } {
  const each = tools.map((tool) => partsOf(tool).map((part) => ({ ...part, tool })))
  const named = new Map<string, (string | undefined)[]>()
  for (const { others, name, tool } of each.flat()) if (!others) named.set(name, [...named.get(name) ?? [], tool.file])
  const files = new Map<string, TurnFile>()
  for (const { tool, name, others, lines, text, short } of each.flat()) {
    const ids = named.get(name) ?? [], known = !!others || ids.length === 1 || ids.every(Boolean)
    // Which files a patch holds that cannot be taken apart is not known: no other edit is added to them.
    const key = others ? `${tool.id}|${name}` : known && tool.file || name
    const file = files.get(key)
    if (!file) files.set(key, { key, name, ...(tool.folder && { folder: tool.folder }), ...(others && { others }), ...(!known && { edits: ids.length }), ...(known && lines && { lines }), texts: text ? [text] : [], short })
    else {
      file.lines = file.lines && lines ? { added: file.lines.added + lines.added, removed: file.lines.removed + lines.removed } : undefined
      if (text) file.texts.push(text)
      file.short ||= short
    }
  }
  const all = [...files.values()]
  for (const file of all) if (file.edits || !all.some((other) => other !== file && !other.others && other.name === file.name)) delete file.folder
  const patch = all.find(({ others }) => others)
  const sure = !cut && !early && !helped && all.every(({ edits }) => !edits) && each.every(({ length }) => length) && !(patch && all.length > 1)
  return { files: all, n: !sure ? null : patch ? patch.others! + 1 : all.length }
}

// ── A row of tools in a few words ───────────────────────────────────────────

const TOLD: Record<Sort, (n: number) => string> = {
  run: (n) => `${n} parancs futtatva`, edit: (n) => `${n} fájl szerkesztve`, read: (n) => `${n} fájl elolvasva`, search: (n) => `${n} keresés`,
  web: (n) => `${n} webes keresés`, help: (n) => `${n} segítő ügynök`, plan: () => 'teendők frissítve', other: (n) => `${n} más lépés`
}
/** What matters most to the owner comes first. */
const ORDER: Sort[] = ['edit', 'help', 'run', 'web', 'other', 'read', 'search', 'plan']

/** "2 fájl szerkesztve, 3 parancs"; of many sorts only the first: "2 fájl szerkesztve, még 9 lépés". A file edited twice is one file; where
 *  only its name tells, the edits are counted. */
export function summaryOf(tools: readonly Tool[]): string {
  const sorts = new Map<Sort, string[]>()
  for (const { tool, title, id } of tools) sorts.set(sortOf(tool), [...(sorts.get(sortOf(tool)) ?? []), title || id])
  if (sorts.size > 1) sorts.delete('plan')
  const [first = 'other', second, third] = ORDER.filter((sort) => sorts.has(sort))
  const edits = tools.filter(({ tool }) => sortOf(tool) === 'edit')
  const edited = edits.length ? filesOf({ tools: edits, cut: false }).n : null
  const count = (sort: Sort): number => sort === 'read' ? new Set(sorts.get(sort)).size : sorts.get(sort)?.length ?? 0
  const words = [first !== 'edit' ? TOLD[first](count(first)) : edited === null ? `${edits.length} szerkesztés` : TOLD.edit(edited)]
  if (third || second === 'other') words.push(`még ${[...sorts].reduce((all, [sort, titles]) => sort === first ? all : all + titles.length, 0)} lépés`)
  // In second place in fewer words: after "2 fájl szerkesztve" it is clear what was read.
  else if (second) words.push(second === 'run' ? `${count(second)} parancs` : second === 'read' && edited !== null ? `${count(second)} elolvasva` : TOLD[second](count(second)))
  const text = words.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
