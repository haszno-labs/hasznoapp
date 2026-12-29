// What BLUE Code writes: the finished part of the conversation once, for good, and below it what still moves.
import type { CodeScreen } from '../workspace/main/blue/control'
import { badge, gradient, ICON, mark, ribbon } from './brand'
import { allOf, arrows, freeOf } from './counter'
import { markdown } from './markdown'
import { longIn, amber, blue, bold, cyan, dim, fit, fitting, oneLine, plain, red, took, tokens, width, wrap } from './text'

/** What was sent from here, by its words as BLUE got them, and as it was typed. Whatever else came through the socket, another program may have sent. */
export type Sent = ReadonlyMap<string, string>
export const withFolder = (text: string, folder: string | null): string => folder ? `${text}\n\n[Mappa: ${folder}]` : text

/** Its name in the list, and what BLUE does while it runs. */
const TOOLS: [string, string, RegExp][] = [
  ['Ügynök indítása', 'Ügynököt indít', /^start_(?:agent|machine)$/], ['Üzenet az ügynöknek', 'Az ügynöknek ír', /^message_/],
  ['Ügynökök megnézése', 'Az ügynököket nézi', /^(?:list_agents|list_machine|read_agent|read_machine|prompt_machine|follow_machine|rig_machine)$/],
  ['Ellenőrzés', 'Ellenőriz', /^check_/], ['Terv', 'Tervez', /plan$/], ['Parancs', 'Parancsot futtat', /^run_command$/], ['Raj', 'Rajt irányít', /workflow$/],
  ['Pull request', 'A pull requesten dolgozik', /pull/], ['Lezárás', 'Lezárja, ami kész', /^(?:stop|close|interrupt)_|^finish/]
]
export const toolOf = (tool: string): readonly [string, string, RegExp?] => TOOLS.find(([, , r]) => r.test(tool)) ?? [oneLine(tool).replace(/^haszno_/, ''), 'Dolgozik']

type Step = CodeScreen['steps'][number]
/** rows: made when they are asked for, as most items were written long ago. gap: a message, or nothing, came before it. */
export interface Item { key: string; rows: () => string[]; over: boolean; said: boolean; gap: boolean; step?: Step }

const RAIL = blue('│')
/** Each of its own form too, for whom the colours say nothing. */
const MARKS: Record<Step['state'], string> = { working: blue('◐'), done: cyan('✓'), failed: red('✕'), refused: dim('⊘') }
/** Steps of the same kind behind each other are one: what they were about in the first row, the result of the last one in the second. */
function stepRows(all: Step[], columns: number, now: number): string[] {
  const s = all.at(-1)!, who = s.from === 'BLUE' ? '' : oneLine(s.from), room = columns - 5
  const name = fit(`${who ? `${who} · ` : ''}${toolOf(s.tool)[0]}`, room - (who ? 2 : 0) - (all.length > 1 ? 5 : 0)) + (all.length > 1 ? ` ×${all.length}` : '')
  const about = [...new Set(all.map((x) => oneLine(plain(x.input ?? '').trim().split('\n')[0]!.replace(/^(?:name|command|task|text|agent|title|id): /, ''))).filter(Boolean))].join(' · ')
  const time = s.state === 'working' ? `  ${took(now - Math.min(...all.map((x) => Date.parse(x.at) || now)))}` : '', left = room - (who ? 2 : 0) - width(name) - 2 - width(time)
  const said = plain(s.output ?? '').split('\n').filter((l) => l.trim())
  const result = s.state === 'working' ? '' : s.state === 'refused' ? 'Nem futott le.' : said.length ? `${oneLine(said[0]!)}${said.length > 1 ? ` (+${said.length - 1} sor)` : ''}` : s.state === 'failed' ? 'Nem sikerült.' : ''
  const row = `${RAIL}  ${MARKS[s.state]} ${who ? `${badge(who)} ` : ''}${name}${about && left > 3 ? `  ${dim(fit(about, left))}` : ''}${left >= -2 ? dim(time) : ''}`
  return [row, ...(result ? [`${RAIL}    ${(s.state === 'failed' ? red : dim)(fit(result, room))}`] : [])]
}
const STOPPED = /^BLUE (?:hiba miatt )?megállt/
/** The app says that BLUE stopped with an error: a card with what happened, and on its own row what to do. */
function stoppedRows(text: string, columns: number): string[] {
  if (columns < 30) return fault(text, columns)
  const title = text.startsWith('BLUE hiba') ? 'BLUE hiba miatt megállt' : 'BLUE megállt', body = text.replace(/^BLUE (?:hiba miatt )?megállt(?:, mert|\.)?\s*/, '')
  // What Claude Code said is quoted and may hold anything: the next step is looked for behind it.
  const quoted = body.includes('A Claude Code üzenete:') ? body.lastIndexOf('”') + 1 : 0
  const step = [...body.matchAll(/(?<=^|\. )(?:Ha|Jelentkezz|Nézd|Töltsd|Állítsd|Nyisd|Írj|Írd) /g)].find((m) => m.index >= quoted)?.index ?? body.length
  const cause = body.slice(0, step).trim(), next = body.slice(step).trim(), inner = Math.min(columns, 76) - 4
  const row = (t: string): string => `${red('┃')} ${t}${' '.repeat(Math.max(0, inner - width(t)))} ${red('┃')}`
  return [red(`┏━ ${bold(`✕ ${title}`)} ${'━'.repeat(Math.max(0, inner - width(title) - 3))}┓`),
    ...(cause ? wrap(cause[0]!.toLocaleUpperCase('hu') + cause.slice(1), inner).map(row) : []), ...(cause && next ? [row('')] : []),
    ...(next ? wrap(next, inner - 2).map((r, i) => row(`${i ? ' ' : bold('→')} ${r}`)) : []), red(`┗${'━'.repeat(inner + 2)}┛`)]
}
function messageRows(m: CodeScreen['messages'][number], columns: number, sent: Sent): string[] {
  const own = m.from === 'passed' ? sent.get(oneLine(m.text)) : undefined, text = plain(own ?? m.text).trim(), room = Math.max(1, columns - 3)
  if (m.from === 'blue') return markdown(text, room).map((r, i) => i ? r && `   ${r}` : `${ICON} ${r}`)
  if (m.from === 'app') return STOPPED.test(text) ? stoppedRows(oneLine(text), columns) : wrap(text, room).map((r, i) => `${dim(i ? ' ' : '▪')}  ${r}`)
  // Another program's words are not the owner's: no bar of the owner's before them.
  if (m.from === 'passed' && own === undefined) return wrap(text, room).map((r, i) => dim(`${i ? ' ' : '›'}  ${r}`))
  return ownRows(text, columns)
}
export const ownRows = (text: string, columns: number): string[] => wrap(text, Math.max(1, columns - 3)).map((r) => `${cyan('▌')}  ${bold(r)}`)
/** What BLUE Code itself has to say. */
export const note = (text: string, columns: number): string[] => wrap(oneLine(text), Math.max(1, columns - 3)).map((r, i) => dim(`${i ? ' ' : '·'}  ${r}`))
export const fault = (text: string, columns: number): string[] => wrap(oneLine(text), Math.max(1, columns - 3)).map((r, i) => red(`${i ? ' ' : '✕'}  ${r}`))

/** Messages and steps in the order they came. Those of the same moment keep it: a message before the steps it brought. */
export function itemsOf(s: CodeScreen, columns: number, now: number, sent: Sent = new Map()): Item[] {
  // Not by who it is from: after shop data the names are others.
  const count = new Map<string, number>()
  const key = (k: string): string => { const n = count.get(k) ?? 0; count.set(k, n + 1); return `${s.run}/${k}/${n}` }
  const all: (Omit<Item, 'gap'> & { at: string })[] = [
    ...s.messages.map((m) => ({ at: m.at, key: key(`m${m.at}`), said: true, over: true, rows: () => messageRows(m, columns, sent) })),
    ...s.steps.map((x) => ({ at: x.at, key: key(`s${x.at}${x.tool}`), said: false, over: x.state !== 'working', rows: () => stepRows([x], columns, now), step: x }))
  ]
  return all.map((x, i) => ({ ...x, i })).sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.i - b.i).map(({ at: _, i: _i, ...x }, n, sorted) => ({ ...x, gap: x.said || sorted[n - 1]?.said !== false }))
}
/** One row for both: a fault or a refusal always has its own. */
const alike = (a: Item, b: Item): boolean => !!a.step && !!b.step && !b.gap && a.step.tool === b.step.tool && a.step.from === b.step.from && a.step.state === b.step.state && (a.step.state === 'done' || a.step.state === 'working')
/** afterStep: right above it a step stands already. */
export function paper(items: Item[], columns: number, now: number, afterStep = false): string[] {
  const out: string[] = []
  for (let i = 0; i < items.length;) {
    const from = i++
    while (i < items.length && alike(items[i - 1]!, items[i]!)) i++
    if (items[from]!.said || !(from ? !items[from - 1]!.said : afterStep)) out.push('')
    out.push(...(i - from > 1 ? stepRows(items.slice(from, i).map((x) => x.step!), columns, now) : items[from]!.rows()))
  }
  return out
}
/** So many steps wait for others of their kind; the app keeps the last 40, and what falls off that list would be written piece by piece. */
const HELD = 20
/** Up to the first one still at work: the steps behind it wait, so that nothing stands in the wrong order. A message does not, nor what came before it: it can be long, and is what the owner waits for.
 *  busy: more may come, and the last steps wait for others of their kind, as what is written stays as it is. */
export function settled(items: Item[], written: ReadonlySet<string>, busy = false): { over: Item[]; open: Item[] } {
  const left = items.filter((i) => !written.has(i.key)), at = left.findIndex((i) => !i.over)
  let to = at < 0 ? left.length : Math.max(at, left.map((i) => i.said).lastIndexOf(true) + 1)
  const next = left[to]
  if (busy && left[to - 1]?.step?.state === 'done' && (!next || (!next.gap && next.step?.tool === left[to - 1]!.step!.tool && next.step.from === left[to - 1]!.step!.from))) {
    let held = to - 1
    while (held > 0 && alike(left[held - 1]!, left[held]!)) held--
    if (to - held < HELD) to = held
  }
  return { over: left.filter((x, i) => i < to && x.over), open: left.filter((x, i) => i >= to || !x.over) }
}

export function workRow(s: CodeScreen, columns: number, now: number): string[] {
  if (s.state !== 'running') return []
  const since = Date.parse(s.messages.filter((m) => m.from === 'me' || m.from === 'passed').at(-1)?.at ?? '') || now
  const open = s.steps.filter((x) => x.state === 'working'), own = open.filter((x) => x.from === 'BLUE').at(-1)
  const band = ribbon(now / 150), u = s.swarm?.turn.used, all = u ? allOf(u) : 0
  // On a narrow screen the word gives way to the number.
  const word = fit(`${own ? toolOf(own.tool)[1] : open.length ? 'A csapat dolgozik' : 'Gondolkodik'}…`, Math.max(8, columns - width(band) - 1 - (all ? 8 : 0)))
  const free = freeOf(contextOf(s))
  // An app from before the figures of the swarm tells the context of BLUE alone.
  const long = longIn(columns), amount = u && all ? [arrows(u, long), `${tokens(all, long)} token`, tokens(all, long)] : !s.swarm && s.context ? [`${tokens(s.context.used, long)} token`] : []
  const parts = fitting([{ forms: [took(now - since)], rank: 1 }, { forms: amount, rank: 0 }, { forms: free === null ? [] : [`kontextus: ${free}% szabad`], rank: free !== null && free <= 20 ? 0.5 : 2 }], columns - width(band) - width(word) - 3)
  return ['', `${band} ${bold(blue(word))}${parts.length ? `  ${parts.map((p) => amount.includes(p) ? p : dim(p)).join(dim(' · '))}` : ''}`]
}
/** The hook that tells which record is BLUE's comes at the end of its first turn, its status line sooner. */
const contextOf = (s: CodeScreen): { used: number; max?: number } | null => s.swarm?.workers[0]?.context ?? s.context

type Agent = CodeScreen['agents'][number]
const STATE: Record<Agent['state'], string> = { working: `${blue('◐')} dolgozik`, waiting: amber(`${bold('!')} rád vár`), idle: dim('○ pihen') }
export function agentRows(s: CodeScreen, columns: number, most: number): string[] {
  if (!s.agents.length || most < 2) return []
  const shown = s.agents.slice(0, s.agents.length > most - 1 ? most - 2 : most - 1), rest = s.agents.length - shown.length
  const first = String(shown.length).length + 1, names = shown.map((a) => [oneLine(a.name), a.project ? oneLine(a.project) : ''] as const)
  const room = Math.max(1, columns - first - 15), wide = Math.min(room, Math.max(0, ...names.map(([a, b]) => width(a) + (b ? width(b) + 2 : 0))))
  const rows = shown.map((a, i) => {
    const name = fit(names[i]![0], wide), left = wide - width(name) - 2, project = names[i]![1] && left > 3 ? fit(names[i]![1], left) : ''
    return `${dim(`${i + 1}.`.padStart(first))} ${badge(names[i]![0])} ${a.state === 'waiting' ? amber(name) : name}${project ? `  ${dim(project)}` : ''}${' '.repeat(Math.max(0, wide - width(name) - (project ? width(project) + 2 : 0)))}  ${STATE[a.state]}`
  })
  return [bold(blue(fit(`Ügynökök · ${s.agents.length}`, columns))), ...rows, ...(rest ? [dim(fit(`${' '.repeat(first)} +${rest} további: /agents`, columns))] : [])]
}
/** What waits for the owner's yes. most: with fewer rows than the card needs, one row says it. */
export function askRows(s: CodeScreen, columns: number, most = 99): string[] {
  if (!s.asks.length || most < 1) return []
  const shown = s.asks.slice(0, 3), title = 'Jóváhagyásodra vár', where = 'Engedélyezd a Haszno appban vagy a telefonodon.'
  if (most < shown.length + 5 || columns < 30) return [amber(fit(`! ${title}: ${oneLine(s.asks[0]!)}${s.asks.length > 1 ? ` (+${s.asks.length - 1})` : ''}`, columns))]
  const inner = Math.min(columns, 76) - 4
  const row = (t: string, paint: (s: string) => string): string => `${amber('┃')} ${paint(t)}${' '.repeat(Math.max(0, inner - width(t)))} ${amber('┃')}`
  return ['', `${amber(`┏━ ${bold(title)} ${'━'.repeat(Math.max(0, inner - width(title) - 1))}┓`)}`, ...shown.map((a) => row(fit(`! ${oneLine(a)}`, inner), bold)),
    ...(s.asks.length > 3 ? [row(`  +${s.asks.length - 3} további`, dim)] : []), ...wrap(where, inner).map((r) => row(r, dim)), amber(`┗${'━'.repeat(inner + 2)}┛`)]
}

/** rows: how high the window is. The large mark is for one that has the room. */
export function head(about: { version: string; folder: string; shop: string | null }, columns: number, rows = 24): string[] {
  const name = (left: number): string => { const v = about.version && left > 10 + about.version.length ? `  ${dim(about.version)}` : ''; return left < 9 ? '' : `${bold(gradient('BLUE Code'))}${v}` }
  if (columns < 30 || rows < 12) return [`${ICON} ${name(columns - 3)}`]
  const large = columns >= 50 && rows >= 18, picture = mark(large ? 'large' : 'small'), wide = width(picture[0]!), left = columns - wide - 3
  const words = [name(left), dim(fit(about.folder, left)), ...(about.shop ? [dim(fit(oneLine(about.shop), left))] : [])]
  const keys = '/ parancsok · ? billentyűk', hint = large && left > keys.length + 25 ? `Írd le, mit szeretnél.  ${keys}` : keys
  const beside = large ? ['', ...words, ...Array<string>(4 - words.length).fill(''), dim(fit(hint, left))] : [...words, ...Array<string>(3 - words.length).fill(''), dim(fit(hint, left))]
  return ['', ...picture.map((p, i) => beside[i] ? `${p}   ${beside[i]}` : p)]
}

const STANDS: Record<CodeScreen['state'], string> = { none: `${dim('○')} BLUE készen áll`, running: `${blue('◐')} BLUE dolgozik`, waiting: amber(`${bold('!')} BLUE rád vár`), finished: `${cyan('✓')} BLUE elkészült`, stopped: `${dim('■')} BLUE leállt` }
/** BLUE's turn ended with an error: the words under the box, shorter for a narrower window, and in the empty box. */
const TROUBLE: Record<NonNullable<CodeScreen['trouble']>, { stands: string[]; box: string }> = {
  signin: { stands: ['BLUE megállt: a Claude Code nincs bejelentkezve', 'BLUE megállt: nincs bejelentkezve', 'nincs bejelentkezve'], box: 'Enter: bejelentkezés' },
  limit: { stands: ['BLUE megállt: elfogyott a Claude-keret', 'elfogyott a Claude-keret', 'elfogyott a keret'], box: 'Ha megújult a keret, írj újra…' },
  other: { stands: ['BLUE megállt hibával', 'BLUE megállt'], box: 'Írj újra, hogy folytassa…' }
}
/** Under the text box: how it stands, and as much of the rest as there is room for. */
export function statusRow(s: CodeScreen | null, away: boolean, columns: number): string {
  const working = s?.agents.filter((a) => a.state === 'working').length ?? 0
  const trouble = s?.trouble && TROUBLE[s.trouble].stands
  const state = away ? red('✕ nincs kapcsolat a Haszno appal') : trouble ? red(`✕ ${trouble.find((w) => width(w) + 2 <= columns) ?? trouble.at(-1)!}`) : s ? STANDS[s.state] : dim('○ kapcsolódás…')
  const long = longIn(columns), all = s?.swarm?.total, free = s?.state === 'running' ? null : freeOf(s && contextOf(s)), left = s?.limits ?? [], least = [...left].sort((a, b) => a.left - b.left)[0]
  const more = fitting([
    { forms: s?.state === 'running' && !away ? ['2× Esc: leállítás'] : [], rank: 1 },
    { forms: all && allOf(all) ? [`${tokens(allOf(all), long)} token`, tokens(allOf(all), long)] : !s?.swarm && s?.context ? [`${tokens(s.context.used, long)} token`] : [], rank: 0 },
    { forms: free === null ? [] : [`kontextus: ${free}% szabad`], rank: 3 },
    { forms: least ? [`keretből maradt: ${left.map((l) => `${oneLine(l.label)} ${l.left}%`).join(', ')}`, `${oneLine(least.label)}: ${least.left}% maradt`] : [], rank: 2 },
    { forms: working && !s?.swarm ? [`${working} ügynök dolgozik`] : [], rank: 4 }, { forms: s?.shop ? [fit(oneLine(s.shop), 24)] : [], rank: 5 },
    { forms: s?.credits ? ['Haszno-kredittel'] : [], rank: 3 }
  ], columns - width(state) - 3)
  if (width(state) > columns) return fit(plain(state), columns)
  const row = state + more.map((m) => dim(` · ${m}`)).join(''), n = width(row)
  const help = '? billentyűk'
  return n + 3 + help.length <= columns ? `${row}${' '.repeat(columns - n - help.length)}${dim(help)}` : row
}
/** What BLUE offers as the next message. None that would be a command here: those words are BLUE's, and Enter would run them. */
export const offers = (s: CodeScreen | null): string[] => (s?.prompts ?? []).map(oneLine).filter((p) => p && !/^[/!]/.test(p))
/** The first of them stands in the empty box, with the key that takes it. */
export const offered = (p: string, columns: number): string => { const key = '  (Tab)'; return columns < 24 ? fit(p, columns) : fit(p, columns - key.length) + key }
export const placeholder = (s: CodeScreen | null): string => s?.trouble ? TROUBLE[s.trouble].box : s?.state === 'running' ? 'Írhatsz közben is, BLUE megkapja…' : s?.state === 'waiting' ? 'Válaszolj BLUE-nak…' : 'Írd le, mit szeretnél…'

/** rows: what is typed, cut to `boxRoom`. x: how far the first letter is from the edge. */
export const boxRoom = (columns: number, framed: boolean): number => columns - (framed && columns >= 30 ? 6 : 2)
export function inputBox(rows: string[], first: boolean, columns: number, framed: boolean, empty: string, off = false): { rows: string[]; x: number } {
  const room = boxRoom(columns, framed), line = off ? dim : gradient, side = off ? dim : blue
  const sign = (i: number): string => i || !first ? ' ' : (off ? dim : cyan)(bold('›'))
  const words = empty ? [dim(fit(empty, room - 1))] : rows
  if (!framed) return { rows: words.map((r, i) => `${sign(i)} ${r}`), x: 2 }
  if (columns < 30) return { rows: [line('─'.repeat(columns)), ...words.map((r, i) => `${sign(i)} ${r}`), line('─'.repeat(columns))], x: 2 }
  return { rows: [line(`╭${'─'.repeat(columns - 2)}╮`), ...words.map((r, i) => `${side('│')} ${sign(i)} ${r}${' '.repeat(Math.max(0, room - width(r)))} ${(off ? dim : cyan)('│')}`), line(`╰${'─'.repeat(columns - 2)}╯`)], x: 4 }
}
