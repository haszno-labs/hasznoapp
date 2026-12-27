// What BLUE Code writes: the finished part of the conversation once, for good, and below it what still moves.
import type { CodeScreen } from '../workspace/main/blue/control'
import { amber, blue, bold, dim, fit, green, oneLine, plain, pretty, red, took, tokens, width, wrap } from './text'

/** What was sent from here, by its words as BLUE got them, and as it was typed. Whatever else came through the socket, another program may have sent. */
export type Sent = ReadonlyMap<string, string>
export const withFolder = (text: string, folder: string | null): string => folder ? `${text}\n\n[Mappa: ${folder}]` : text

const TOOLS: [string, RegExp][] = [
  ['Ügynök indítása', /^start_(?:agent|machine)$/], ['Üzenet az ügynöknek', /^message_/], ['Ügynökök megnézése', /^(?:list_agents|list_machine|read_agent|read_machine|prompt_machine|follow_machine|rig_machine)$/],
  ['Ellenőrzés', /^check_/], ['Terv', /plan$/], ['Parancs', /^run_command$/], ['Raj', /workflow$/], ['Pull request', /pull/], ['Lezárás', /^(?:stop|close|interrupt)_|^finish/]
]
const toolName = (tool: string): string => TOOLS.find(([, r]) => r.test(tool))?.[0] ?? tool.replace(/^haszno_/, '')

/** rows: made when they are asked for, as most items were written long ago. */
export interface Item { key: string; rows: () => string[]; over: boolean; said: boolean }

type Step = CodeScreen['steps'][number]
function stepRows(s: Step, columns: number, now: number): string[] {
  const dot = { working: dim, done: green, failed: red, refused: amber }[s.state]('●')
  const name = (s.from === 'BLUE' ? '' : `${oneLine(s.from)} · `) + toolName(s.tool), about = oneLine(plain(s.input ?? '').trim().split('\n')[0]!.replace(/^(?:name|command|task|text|agent|title|id): /, ''))
  const head = fit(name, columns - 2), left = columns - 4 - width(head)
  const said = plain(s.output ?? '').split('\n').filter((l) => l.trim())
  const result = s.state === 'working' ? `fut… ${took(now - Date.parse(s.at))}` : s.state === 'refused' ? 'nem futott le' : said.length ? `${said[0]!.trim()}${said.length > 1 ? ` (+${said.length - 1} sor)` : ''}` : s.state === 'failed' ? 'nem sikerült' : 'kész'
  return [`${dot} ${bold(head)}${about && left > 3 ? dim(`(${fit(about, left)})`) : ''}`, (s.state === 'failed' ? red : s.state === 'refused' ? amber : dim)(`  ⎿ ${fit(result, columns - 4)}`)]
}
function messageRows(m: CodeScreen['messages'][number], columns: number, sent: Sent): string[] {
  const own = m.from === 'passed' ? sent.get(oneLine(m.text)) : undefined, rows = wrap(plain(own ?? m.text).trim(), columns - 2)
  if (m.from === 'passed' && own === undefined) return rows.map((r, i) => dim(`${i ? ' ' : '›'} ${r}`))
  if (m.from === 'me' || m.from === 'passed') return rows.map((r, i) => i ? `  ${bold(r)}` : `${blue('❯')} ${bold(r)}`)
  const words = m.from === 'app' ? rows.map(dim) : pretty(rows)
  return words.map((r, i) => i ? `  ${r}` : `${m.from === 'app' ? dim('●') : '●'} ${r}`)
}
/** Messages and steps in the order they came. Those of the same moment keep it: a message before the steps it brought. */
export function itemsOf(s: CodeScreen, columns: number, now: number, sent: Sent = new Map()): Item[] {
  // Not by who it is from: after shop data the names are others.
  const count = new Map<string, number>()
  const key = (k: string): string => { const n = count.get(k) ?? 0; count.set(k, n + 1); return `${s.run}/${k}/${n}` }
  return [
    ...s.messages.map((m) => ({ at: m.at, key: key(`m${m.at}`), said: true, over: true, rows: () => messageRows(m, columns, sent) })),
    ...s.steps.map((x) => ({ at: x.at, key: key(`s${x.at}${x.tool}`), said: false, over: x.state !== 'working', rows: () => stepRows(x, columns, now) }))
  ].map((x, i) => ({ ...x, i })).sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.i - b.i).map(({ key: k, over, said, rows }, n, all) => ({ key: k, over, said, rows: () => said || all[n - 1]?.said !== false ? ['', ...rows()] : rows() }))
}
/** Up to the first one still at work: the steps behind it wait, so that nothing stands in the wrong order. A message does not, nor what came before it: it can be long, and is what the owner waits for. */
export function settled(items: Item[], written: ReadonlySet<string>): { over: Item[]; open: Item[] } {
  const left = items.filter((i) => !written.has(i.key)), at = left.findIndex((i) => !i.over)
  const to = at < 0 ? left.length : Math.max(at, left.map((i) => i.said).lastIndexOf(true) + 1)
  return { over: left.filter((x, i) => i < to && x.over), open: left.filter((x, i) => i >= to || !x.over) }
}

const SIGNS = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢']
const WORDS = ['Blütyköl', 'Blombinál', 'Blortyog', 'Gondolkodik', 'Szervez', 'Utánanéz']
const STATE: Record<CodeScreen['agents'][number]['state'], string> = { working: 'dolgozik', waiting: 'rád vár', idle: 'pihen' }
export function workRow(s: CodeScreen, columns: number, now: number): string[] {
  if (s.state !== 'running') return []
  const since = Date.parse(s.messages.filter((m) => m.from === 'me' || m.from === 'passed').at(-1)?.at ?? '') || now
  const more = [took(now - since), ...(s.context ? [`${tokens(s.context.used)} token`] : [])].join(' · ')
  const word = `${WORDS[Math.floor(since / 1000) % WORDS.length]}…`
  return ['', `${amber(`${SIGNS[Math.floor(now / 150) % SIGNS.length]} ${word}`)}${dim(fit(` (${more})`, columns - width(word) - 2))}`]
}
export function agentRows(s: CodeScreen, columns: number, most: number): string[] {
  if (!s.agents.length || most < 2) return []
  const shown = s.agents.slice(0, s.agents.length > most - 1 ? most - 2 : most - 1), rest = s.agents.length - shown.length
  const rows = shown.map((a, i) => {
    const tree = !rest && i === shown.length - 1 ? '└─' : '├─', state = STATE[a.state]
    const words = fit([`${i + 1}. ${oneLine(a.name)}`, a.project && oneLine(a.project)].filter(Boolean).join(' · '), columns - 8 - state.length)
    return `${dim(tree)} ${(a.state === 'working' ? blue : a.state === 'waiting' ? amber : dim)('◆')} ${words}  ${(a.state === 'waiting' ? amber : dim)(state)}`
  })
  return [`${blue('◆')} ${bold(`Ügynökök · ${s.agents.length}`)}`, ...rows, ...(rest ? [dim(`└─ +${rest} további: /agents`)] : [])]
}
export function askRows(s: CodeScreen, columns: number): string[] {
  if (!s.asks.length) return []
  return ['', ...s.asks.slice(0, 3).map((a) => amber(fit(`● Jóváhagyásodra vár: ${oneLine(a)}`, columns))), dim(fit('  ⎿ Válasz: a Haszno appban vagy a telefonon.', columns))]
}
export function head(folder: string, columns: number): string[] {
  const inner = Math.min(columns, 56) - 4
  const row = (s: string, paint: (s: string) => string): string => { const t = fit(s, inner); return `${blue('│')} ${paint(t)}${' '.repeat(Math.max(0, inner - width(t)))} ${blue('│')}` }
  return [blue(`╭${'─'.repeat(inner + 2)}╮`), row('✻ BLUE Code', bold), row(folder, dim), row('/help: mit tudok itt', dim), blue(`╰${'─'.repeat(inner + 2)}╯`)]
}
const HELP = `Írd le, mit szeretnél, és Enter. BLUE a gépeden dolgozik, és ügynököket is nyit hozzá.

/claude feladat   új Claude-ügynök ebben a mappában
/plan cél         terv, szétosztva az ügynökök között
/agents           az összes ügynök
/agent 2          a 2. ügynök képernyőjének vége
/stop             BLUE és a csapata leáll
/clear            üres képernyő
/exit             kilépés (BLUE tovább dolgozik)
!parancs          bármilyen parancs, itt helyben

Kétszer Esc: leállítás · ↑ ↓: korábbi üzeneteid · Alt+Enter vagy \\ és Enter: új sor · Ctrl+C kétszer: kilépés`
/** On a narrow screen what a command does stands under it. */
export const helpRows = (columns: number): string[] => HELP.split('\n').flatMap((r) => {
  const m = columns < 64 ? /^(\S+(?: \S+)?) {2,}(.+)$/.exec(r) : null
  return m ? [m[1]!, ...wrap(m[2]!, columns - 2).map((x) => `  ${dim(x)}`)] : wrap(r, columns)
})
