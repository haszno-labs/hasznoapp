// An agent's own conversation, made ready for the screen: rows, days, the words for its tools, its to-do list, its question; no React
// here. The same rules as on the phone (haszno.com, web/src/pages/BlueAgent*.tsx), so that both say the same of the same work.
import type { BlueChat, BlueChatItem, BlueChatTool } from '../../types'

export type Tool = BlueChatItem & BlueChatTool
export type Said = Exclude<BlueChatItem, BlueChatTool>

// ── What is kept between two looks ──────────────────────────────────────────

/** The app sends the newest 200 at most. More than this only stays while the owner reads further up. */
const KEPT = 600

/** The app leaves the words of the oldest steps out when a chat grows: what is here already stays, so an opened step does not become empty. */
function same(was: BlueChatItem, now: BlueChatItem): boolean {
  const bare = was.kind === 'tool' && now.kind === 'tool' && now.input === undefined && now.output === undefined
  const [a, b] = [was, now].map((i) => new Map(Object.entries(i).filter(([k, v]) => v !== undefined && !(bare && (k === 'input' || k === 'output'))))) as [Map<string, unknown>, Map<string, unknown>]
  return a.size === b.size && [...a].every(([k, v]) => b.get(k) === v)
}

/** The very same things in the same order: nothing has to be drawn anew. */
export const alike = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

/** The newest look put after what was here before it. What did not change is the same object, and with nothing new the whole chat is.
 *  atEnd: the owner reads the newest lines, so the oldest may go. */
export function joined(kept: BlueChat | null, next: BlueChat, atEnd: boolean): BlueChat {
  if (!kept || kept.source !== next.source) return next
  const known = new Map(kept.items.map((i) => [i.id, i]))
  const items = next.items.map((i) => { const was = known.get(i.id); return was && same(was, i) ? was : i })
  const ids = new Set(items.map((i) => i.id)), first = items.find((i) => known.has(i.id))
  // Nothing in common: it has begun another conversation.
  const above = first ? kept.items.slice(0, kept.items.indexOf(known.get(first.id)!)).filter((i) => !ids.has(i.id)) : []
  // It begins where the kept one does: how far back was looked already stays, also over pages with nothing to show, up to the very
  // beginning. A way back that was lost is taken anew.
  if (!above.length && first && first.id === kept.items[0]?.id && (kept.before || !kept.more)) return alike(kept.items, items) ? kept : { ...kept, items }
  if (!above.length || (atEnd && above.length + items.length > KEPT)) {
    return alike(kept.items, items) && kept.more === next.more && kept.before === next.before ? kept : { ...next, items }
  }
  const all = [...above, ...items]
  return alike(kept.items, all) ? kept : { ...kept, items: all }
}

/** An earlier page put before the oldest item. The same chat when the page belongs to another one by now. */
export function withEarlier(kept: BlueChat, mark: string, page: BlueChat): BlueChat {
  if (kept.before !== mark) return kept
  const known = new Set(kept.items.map((i) => i.id))
  return { source: kept.source, items: [...page.items.filter((i) => !known.has(i.id)), ...kept.items], ...(page.more && { more: true as const }), ...(page.before && { before: page.before }) }
}

// ── Rows and days ───────────────────────────────────────────────────────────

export type TalkRow = { key: string; tools: Tool[] } | { key: string; item: Said; /** The last words of a turn. */ last: boolean }

/** What Claude Code writes in the owner's place when they stop it. */
export const STOPPED = /^\[Request interrupted by user(?: for tool use)?\]$/

/** Tools one after the other are one row. now: those at work, last of all. live: the agent works, or waits for the owner in the middle of it. */
export function rowsOf(items: readonly BlueChatItem[], live: boolean): { rows: TalkRow[]; now: Tool[] } {
  let until = items.length
  while (live && until > 0) { const i = items[until - 1]!; if (i.kind !== 'tool' || i.state !== 'working') break; until-- }
  const rows: TalkRow[] = []
  items.slice(0, until).forEach((item, i) => {
    const before = rows[rows.length - 1]
    if (item.kind !== 'tool') {
      const next = items[i + 1]
      rows.push({ key: item.id, item, last: next ? next.kind === 'owner' || next.kind === 'blue' : !live })
    } else if (before && 'tools' in before) before.tools.push(item)
    else rows.push({ key: item.id, tools: [item] })
  })
  return { rows, now: items.slice(until) as Tool[] }
}

/** "Ma", "Tegnap", or the date. */
export function dayName(iso: string, now = new Date()): string {
  const at = new Date(iso)
  const before = (days: number): string => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toDateString()
  if (at.toDateString() === before(0)) return 'Ma'
  if (at.toDateString() === before(1)) return 'Tegnap'
  return at.toLocaleDateString('hu', { month: 'long', day: 'numeric', ...(at.getFullYear() === now.getFullYear() ? { weekday: 'long' } : { year: 'numeric' }) })
}
/** The rows that begin another day, by key. A conversation of today alone needs no "Ma". */
export function daysOf(rows: readonly TalkRow[], now = new Date()): Map<string, string> {
  const days = new Map<string, string>(), dayOf = (iso: string): string => new Date(iso).toDateString()
  let day = now.toDateString()
  for (const row of rows) {
    const at = 'tools' in row ? row.tools[0]!.at : row.item.at
    if (!at || Number.isNaN(Date.parse(at)) || dayOf(at) === day) continue
    day = dayOf(at)
    days.set(row.key, at)
  }
  return days
}

// ── The names of tools ──────────────────────────────────────────────────────

export type Sort = 'run' | 'edit' | 'read' | 'search' | 'web' | 'help' | 'plan' | 'other'
/** Those that get a command to run. */
export const COMMANDS = ['Bash', 'shell', 'exec', 'exec_command', 'local_shell']
/** Their text has signs: + for a new line, - for one that is gone. */
export const SIGNED = ['Edit', 'MultiEdit', 'apply_patch']
const PLANS = ['TodoWrite', 'update_plan', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet']
/** The tools of Claude Code and Codex. */
const SORTS: Record<Exclude<Sort, 'other'>, { word: string; tools: string[] }> = {
  run: { word: 'Parancs', tools: [...COMMANDS, 'BashOutput', 'KillShell', 'write_stdin'] },
  edit: { word: 'Szerkesztés', tools: [...SIGNED, 'Write', 'NotebookEdit'] },
  read: { word: 'Olvasás', tools: ['Read', 'NotebookRead', 'read_file', 'view_image'] },
  search: { word: 'Keresés', tools: ['Grep', 'Glob', 'LS', 'ToolSearch'] },
  web: { word: 'Web', tools: ['WebSearch', 'WebFetch', 'web_search'] },
  help: { word: 'Segítő ügynök', tools: ['Task', 'Agent', 'spawn_agent'] },
  plan: { word: 'Teendők', tools: PLANS }
}
const SORT = new Map(Object.entries(SORTS).flatMap(([sort, { tools }]) => tools.map((tool) => [tool, sort as Sort] as const)))
export const sortOf = (tool: string): Sort => SORT.get(tool) ?? 'other'
const OTHERS = new Map([['AskUserQuestion', 'Kérdés neked'], ['request_user_input', 'Kérdés neked'], ['ExitPlanMode', 'Terv'], ['Skill', 'Útmutató'], ['SendMessage', 'Üzenet']])
export const spaced = (text: string): string => text.replace(/[_\s]+/g, ' ').trim()

/** What it is called: mcp__haszno__list_orders is "haszno · list orders", ReadNotifications is "Read notifications". */
export function nameOfTool(tool: string): string {
  const sort = sortOf(tool)
  if (sort !== 'other') return SORTS[sort].word
  const [name = '', ...before] = tool.replace(/^mcp__/, '').split('__').reverse()
  if (!before.length && !tool.startsWith('mcp__')) return OTHERS.get(tool) ?? (tool.includes('_') ? spaced(tool) : tool.replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`))
  // claude_ai_Gmail, plugin_github_github, Haszno_MCP; a server without a name has an id.
  const server = before.reverse().join(' ').replace(/^claude_ai_/, '').replace(/^plugin_.*_/, '').replace(/[_-]mcp$/i, '')
  if (!server || /^[\da-f-]{32,}$/i.test(server)) return spaced(name)
  const twice = name.toLowerCase().startsWith(`${server.toLowerCase()}_`) && name.length > server.length + 1
  return `${spaced(server)} · ${spaced(twice ? name.slice(server.length + 1) : name)}`
}

// ── How a step ended ────────────────────────────────────────────────────────

/** The owner has said no, in the panel or from the phone. */
const REFUSED = /^The user doesn't want to |^[^\n]{0,60}rejected by user/
export const isRefused = ({ state, output = '' }: Tool): boolean => state === 'failed' && REFUSED.test(output)
const WRONG = /\b(?:error|failed|fail|failure|fatal|cannot|can't|not found|no such|denied|refused|timed? ?out|exception|panic|unexpected)\b/i
/** The line of an output that says what went wrong, when one does. */
export function reasonOf(output = ''): string {
  const lines = output.split('\n').map((line) => line.trim()).filter((line) => line && !/^Exit code -?\d+$/.test(line))
  const line = lines.find((l) => WRONG.test(l) && !/\b0 (?:errors?|failed|failures?)\b/i.test(l)) ?? (lines.length === 1 ? lines[0]! : '')
  // Where in the code: the words after it matter more.
  return line.replace(/^\S+(?:\(\d+,\d+\)|:\d+):? +(?:- +)?(?=\S)/, '')
}
/** What failed and was not made up for: no later step of its kind (of its file) went well. The agent tries, and goes on. */
export const stillWrong = (tools: readonly Tool[]): Tool[] => tools.filter((tool, i) => tool.state === 'failed' && !tools.slice(i + 1).some((later) =>
  later.state === 'done' && sortOf(later.tool) === sortOf(tool.tool) && (sortOf(tool.tool) !== 'edit' || later.title === tool.title)))

const single = (text: string): string => text.replace(/\s+/g, ' ').trim()
/** Whether the title is a sentence, not a file, a pattern or a command. Claude Code tells some commands in its own words: without
 *  the command such a sentence is known by its first letters. */
export function isTold({ tool, title, input }: Tool): boolean {
  const sort = sortOf(tool)
  if (sort !== 'run') return sort !== 'edit' && sort !== 'read' && sort !== 'search'
  return input ? !single(input).startsWith(single(title.replace(/…$/, ''))) : /^\p{Lu}\p{Ll}/u.test(title)
}
/** The number of a task and the id of an agent say nothing to the owner; a message to an agent has its subject. */
export function stepTitle({ tool, title, input = '' }: Tool): string {
  if (sortOf(tool) === 'plan') return /^\d+$/.test(title) || title === SORTS.plan.word ? '' : title
  return tool === 'SendMessage' ? /^summary: (.+)$/m.exec(input)?.[1] ?? (/^(?=\S*\d)[\da-f-]{12,}$/i.test(title) ? '' : title) : title
}

// ── The to-do list ──────────────────────────────────────────────────────────

export type TodoState = 'done' | 'now' | 'todo'
export interface Todos { todos: { text: string; state: TodoState }[]; /** Its end did not come. */ cut: boolean }
const MARK: Record<string, TodoState> = { x: 'done', '>': 'now', ' ': 'todo' }
/** The list a step has left behind, a line for each: "[x] kész", "[>] ezen dolgozik", "[ ] hátravan". */
export function planOf({ tool, input = '' }: Tool): Todos | null {
  if (!PLANS.includes(tool)) return null
  const todos = input.split('\n').flatMap((line) => { const [, mark, text] = /^\[([ x>])\] (.+)$/.exec(line) ?? []; return text ? [{ text, state: MARK[mark!]! }] : [] })
  return todos.length ? { todos, cut: input.endsWith('…') } : null
}
/** The newest list, while something on it is still to be done. */
export function planNow(items: readonly BlueChatItem[]): Todos | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!, plan = item.kind === 'tool' && item.state !== 'failed' ? planOf(item) : null
    if (plan) return plan.todos.some(({ state }) => state !== 'done') ? plan : null
  }
  return null
}

// ── A question to the owner ─────────────────────────────────────────────────

export interface Asked { text: string; options: { label: string; note: string }[] }
/** A question of Claude Code that still stands, as its words and what can be chosen; several may be asked at once. */
export function askedOf({ tool, state, title, input = '' }: Tool): Asked[] | null {
  if (tool !== 'AskUserQuestion' || state !== 'working') return null
  // With more than one the title counts the others, and each stands above its own options.
  const many = / \(\+\d+\)$/.test(title), all: Asked[] = many ? [] : [{ text: title, options: [] }]
  for (const line of input.split('\n')) {
    const now = all[all.length - 1], option = /^- (.+)$/.exec(line)?.[1], last = now?.options[now.options.length - 1]
    if (option && now) {
      const at = option.indexOf(': ')
      now.options.push(at < 0 ? { label: option, note: '' } : { label: option.slice(0, at), note: option.slice(at + 2) })
    } else if (many && line.trim()) all.push({ text: line, options: [] })
    // The words of an option may go on in another line.
    else if (last && line.trim()) last.note = `${last.note} ${line.trim()}`.trim()
  }
  return all.length ? all : [{ text: title, options: [] }]
}
