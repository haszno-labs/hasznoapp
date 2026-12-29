// The team in BLUE Code: who works, on what, for how long and with how many tokens; and what is said of the figures at the end.
import type { CodeScreen, CodeSwarm, CodeUsed, CodeWorker } from '../workspace/main/blue/control'
import { badge, ICON } from './brand'
import { allOf, arrows, freeOf, intoOf } from './counter'
import { amber, blue, bold, cyan, digits, dim, fit, fitting, longIn, oneLine, red, took, tokens, width, wrap } from './text'
import { toolOf } from './view'

const UNKNOWN = 'token: nem ismert'
const over = (w: CodeWorker): boolean => w.state === 'done' || w.state === 'stopped' || w.state === 'failed'
const MARK: Record<CodeWorker['state'], string> = { working: blue('◐'), waiting: amber(bold('!')), idle: dim('○'), queued: dim('·'), done: cyan('✓'), stopped: dim('■'), failed: red('✕') }
const WORD: Record<CodeWorker['state'], string> = { working: 'dolgozik', waiting: 'rád vár', idle: 'pihen', queued: 'sorra vár', done: 'kész', stopped: 'leállt', failed: 'nem sikerült' }
/** What a server's tool is called by the server itself. */
const toolWord = (tool: string): string => toolOf(oneLine(tool).replace(/^mcp__.*?__/, ''))[0]
const doing = (w: CodeWorker): string => w.state !== 'working' ? WORD[w.state] : w.tool ? toolWord(w.tool) : 'gondolkodik'
/** All its work in the run, as its tokens are; the time since the owner's last message stands beside the tokens since then. */
function lasted(w: CodeWorker, now: number): string {
  const from = Date.parse(w.since ?? ''), to = w.ended ? Date.parse(w.ended) : over(w) ? NaN : now
  return w.under === null || w.state === 'queued' || w.state === 'idle' || Number.isNaN(from) || Number.isNaN(to) ? '' : took(to - from + (w.before ?? 0))
}
/** head: what it does stands before the figures, not under them. In its own panel even a known zero is worth showing. */
export function figures(w: CodeWorker, room: number, now: number, long: boolean, head: boolean | 'panel', more: readonly string[] = []): string {
  const used = w.used && allOf(w.used), amount = used === null ? [w.state === 'queued' ? '' : UNKNOWN] : used || head === 'panel' ? [`${tokens(used, long)} token`, tokens(used)] : []
  const tools = w.tools || (head === 'panel' && w.tools === 0) ? [`${w.tools} hívás`] : []
  const parts = fitting([{ forms: head === true ? [doing(w)] : [], rank: w.state === 'waiting' ? 0 : over(w) ? 1.5 : 3 }, { forms: tools, rank: 4 }, { forms: amount, rank: used === null ? 5 : 1 }, { forms: [lasted(w, now)], rank: 2 }, { forms: more, rank: 1.7 }], room)
  return parts.map((p) => w.state === 'waiting' && p === WORD.waiting ? amber(p) : dim(p)).join(dim(' · '))
}

interface Branch { worker: CodeWorker; helpers: CodeWorker[] }
const branches = (s: CodeSwarm): Branch[] => { const top = s.workers[0]?.key; return s.workers.filter((w) => w.under === top).map((worker) => ({ worker, helpers: s.workers.filter((w) => w.under === worker.key) })) }
/** The other agents of the computer are not at work for BLUE. */
const others = (s: CodeScreen, swarm: CodeSwarm): CodeScreen['agents'] => s.agents.filter((_, i) => !swarm.workers.some((w) => w.row === i + 1))

/** Whether there is a team to show: somebody beside BLUE, until the run is over and nobody is at work any more. */
export const swarms = (s: CodeScreen): boolean => !!s.swarm && s.swarm.workers.length > 1 && (s.state === 'running' || s.state === 'waiting' || s.swarm.workers.some((w) => w.state === 'working' || w.state === 'waiting'))
/** Keep the live list to one line. A worker with its own panel also occurs in agents. */
export function agentSummary(s: CodeScreen, columns: number): string[] {
  const swarm = swarms(s) ? s.swarm : null
  const states = swarm
    ? [...others(s, swarm), ...swarm.workers.slice(1).filter(w => !over(w))]
    : s.agents
  if (!states.length) return []
  const count = (state: CodeWorker['state']) => states.filter(a => a.state === state).length
  const waits = count('waiting'), many = (state: CodeWorker['state'], rank: number) => ({ forms: count(state) ? [`${count(state)} ${WORD[state]}`] : [], rank })
  // Who waits for the owner stands first; in a narrow window the less telling parts give way whole.
  const said = fitting([{ forms: waits ? [`! ${waits} ${WORD.waiting}`] : [], rank: 0 }, { forms: [`Ügynökök: ${states.length}`], rank: 1 }, many('working', 2), many('queued', 4), many('idle', 5), { forms: ['/agents'], rank: 3 }], columns)
  return said.length ? [said.map((p, i) => (waits && !i ? amber : dim)(p)).join(dim(' · '))] : []
}

/** The team as a tree. most: how many rows there are. With fewer than it needs, first the helpers that are over become a number, then what each
 *  does goes into its own row, then those give way that are not at work: the ones that ended first before the others. */
export function swarmRows(s: CodeScreen, columns: number, most: number, now: number): string[] {
  const swarm = s.swarm, top = swarm?.workers[0]
  if (!swarm || !top || most < 1) return []
  const all = branches(swarm), rest = others(s, swarm), long = longIn(columns)
  const blueRow = `${ICON} ${bold('BLUE')}${width('BLUE') + 5 < columns ? `  ${figures(top, columns - 9, now, long, true)}` : ''}`
  const waits = rest.filter((a) => a.state === 'waiting').length
  const beside = !rest.length ? [] : [(waits ? amber : dim)(fit(`+${rest.length} másik ügynök a gépen${waits ? `, ${waits} rád vár` : ''}: /agents`, columns))]
  const numberOf = (w: CodeWorker): string => w.row && columns >= 50 ? `${w.row}. ` : '', numbers = Math.max(0, ...all.map((b) => width(numberOf(b.worker))))
  /** The names of the same depth end in one column, also of one without a number, whose panel is closed. */
  const row = (w: CodeWorker, lead: string, wide: number, head: boolean, more: readonly string[] = []): string => {
    const name = oneLine(w.name), number = numberOf(w), sign = columns >= 40 && w.under === top.key ? `${badge(name)} ` : ''
    const before = width(lead) + 2 + width(number) + width(sign), room = Math.max(1, Math.min(wide + (w.under === top.key ? numbers - width(number) : 0), columns - before)), cut = fit(name, room)
    const project = w.project && width(cut) + width(w.project) + 2 <= room ? `  ${dim(oneLine(w.project))}` : '', left = columns - before - room - 2
    const said = figures(w, left, now, long, head, more)
    return `${blue(lead)}${MARK[w.state]} ${dim(number)}${sign}${w.state === 'waiting' ? amber(cut) : over(w) ? dim(cut) : cut}${project}${said ? `${' '.repeat(Math.max(0, room - width(cut) - width(project)))}  ${said}` : ''}`
  }
  const wideOf = (list: readonly CodeWorker[], withProject: boolean): number => Math.min(Math.max(8, Math.floor(columns * 0.42)), Math.max(1, ...list.map((w) => width(oneLine(w.name)) + (withProject && w.project ? width(oneLine(w.project)) + 2 : 0))))
  const sumOf = (list: readonly CodeWorker[]): number => list.reduce((n, h) => n + (h.used ? allOf(h.used) : 0), 0)
  /** Helpers in one number, in shorter and shorter words. */
  const folded = (list: readonly CodeWorker[]): string[] => {
    if (!list.length) return []
    const words = `+${list.length} ${list.every(over) ? 'kész ' : ''}segéd`, spent = sumOf(list)
    return [...(spent ? [`${words}: ${tokens(spent, long)}`] : []), words, `+${list.length} segéd`]
  }
  /** detail 2: what each does under it. shows: which helpers have a row. own: the rest of them has one too, else it stands in the row of the one they help. */
  const tree = (list: readonly Branch[], detail: 2 | 1, shows: (h: CodeWorker) => boolean, own: boolean, after: boolean): string[] => {
    const wide = wideOf(list.map((b) => b.worker), columns >= 80)
    return list.flatMap(({ worker, helpers }, i) => {
      const end = i === list.length - 1 && !after, side = end ? '   ' : '│  ', under = detail === 2 && !over(worker) && worker.state !== 'queued'
      const seen = helpers.filter(shows), rest = folded(helpers.filter((h) => !shows(h))), last = own && rest.length > 0, inner = wideOf(seen, false)
      return [row(worker, end ? '└─ ' : '├─ ', wide, !under, own ? [] : rest), ...(under ? [`${blue(side)}${dim('⎿')} ${worker.state === 'waiting' ? amber(fit(doing(worker), columns - 5)) : dim(fit(doing(worker), columns - 5))}`] : []),
        ...seen.map((h, n) => row(h, `${side}${n === seen.length - 1 && !last ? '└─ ' : '├─ '}`, inner, true)),
        ...(last ? [`${blue(`${side}└─ `)}${dim(fit(rest.find((r) => width(r) <= columns - 6) ?? rest.at(-1)!, columns - 6))}`] : [])]
    })
  }
  const room = most - 1 - beside.length, works = (w: CodeWorker): boolean => !over(w)
  for (const [detail, shows] of [[2, () => true], [2, works], [1, works]] as const) { const rows = tree(all, detail, shows, true, false); if (rows.length <= room) return [blueRow, ...rows, ...beside] }
  // Each its row as far as they go: those at work, their helpers at work, who waits for work, then the ones that ended last.
  const rank = (b: Branch): number => /^(?:working|waiting)$/.test(b.worker.state) || b.helpers.some(works) ? 0 : over(b.worker) ? 2 : 1
  // Keep the numbers in place, but when space runs out keep a question before other work.
  const order = [...all].sort((a, b) => rank(a) - rank(b) || Number(b.worker.state === 'waiting') - Number(a.worker.state === 'waiting') || (rank(a) === 2 ? Date.parse(b.worker.ended ?? '') - Date.parse(a.worker.ended ?? '') || 0 : 0)), first = order.filter((b) => rank(b) === 0)
  const units = [...first.map((b) => b.worker), ...first.flatMap((b) => b.helpers.filter(works)), ...order.slice(first.length).map((b) => b.worker)]
  const fill = (n: number): Set<CodeWorker> => new Set(units.slice(0, Math.max(0, n)))
  // The row that says who is missing is needed only where somebody is.
  const whole = fill(most - 1), kept = all.every((b) => whole.has(b.worker)) ? whole : fill(most - 2)
  const shown = all.filter((b) => kept.has(b.worker)), hidden = all.filter((b) => !kept.has(b.worker)), busy = hidden.filter((b) => b.worker.state === 'working').length
  const last = `└─ +${hidden.length} ${hidden.every((b) => over(b.worker)) ? 'kész' : 'további'}${busy ? `, ${busy} dolgozik` : ''}: /tokenek`
  return [blueRow, ...tree(shown, 1, (h) => kept.has(h), false, hidden.length > 0), ...(hidden.length && most > 1 ? [dim(fit(last, columns))] : [])]
}

/** What Haszno charged, as far as it said so. */
const credits = (c: { credits: number; unsaid: number }, write: (n: number) => string): string => c.credits ? `${c.unsaid ? 'legalább ' : ''}${c.credits < 1000 ? c.credits.toLocaleString('hu-HU', { maximumFractionDigits: 2 }) : write(c.credits)} Haszno-kredit` : c.unsaid ? 'Haszno-kredit: nem ismert' : ''
/** One row after an answer: what it took since the owner's last message. again: there has been one for the same message, and this holds it too. */
export function closingRow(s: CodeScreen, columns: number, again = false): string[] {
  const t = s.swarm?.turn, u = t?.used
  if (!t || !u || !allOf(u)) return []
  const long = longIn(columns), write = (n: number): string => tokens(n, long), end = Math.max(Date.parse(t.last ?? '') || 0, ...s.messages.filter((m) => m.from === 'blue').map((m) => Date.parse(m.at) || 0))
  // While somebody is still at work there will be more of it.
  const sofar = again || s.swarm!.workers.some((w) => w.under !== null && w.state === 'working')
  const parts = [`${sofar ? 'eddig összesen ' : ''}${s.swarm!.missing || t.part ? 'legalább ' : ''}${write(allOf(u))} token`, arrows(u, long), ...(u.calls ? [`${u.calls} modellhívás`] : []), ...(end ? [took(end - Date.parse(t.since))] : []), ...(credits(t, write) ? [credits(t, write)] : [])]
  // Broken between the figures, never within one.
  const rows: string[] = []
  for (const p of parts) if (rows.length && width(rows.at(-1)!) + 3 + width(p) <= columns - 3) rows.push(`${rows.pop()} · ${p}`); else rows.push(fit(p, columns - 3))
  return rows.map((r, i) => `${i ? ' ' : cyan('Σ')}  ${dim(r)}`)
}

/** What the figures mean; in /help. */
export const MEANING = 'A token egy szám: minden, ami a modellbe bement (↑, a gyorsítótárból újraolvasott is) és amit írt (↓). Az app is így számol. Minden hívás újraolvassa az addigi beszélgetést, ezért nő gyorsan: a /tokenek külön mutatja, mennyi jött a gyorsítótárból.'
const when = (iso: string | null): string => { const d = new Date(iso ?? ''), two = (n: number): string => String(n).padStart(2, '0'); return Number.isNaN(d.getTime()) ? '' : `, megújul: ${d.getMonth() + 1}. ${d.getDate()}. ${two(d.getHours())}:${two(d.getMinutes())}` }
const pad = (text: string, to: number): string => text + ' '.repeat(Math.max(0, to - width(text)))
/** The table of /tokenek: one row for each, the sums under it; to the last token where there is room. On a narrow screen the figures stand under the name. */
export function useRows(s: CodeScreen, columns: number): string[] {
  const swarm = s.swarm
  if (!swarm) return []
  const list = [...swarm.workers.slice(0, 1).map((w) => ({ w, deep: 0 })), ...branches(swarm).flatMap(({ worker, helpers }) => [{ w: worker, deep: 1 }, ...helpers.map((h) => ({ w: h, deep: 2 }))])]
  const free = (w: CodeWorker): string => { const f = freeOf(w.context); return f !== null ? `${f}% szabad` : '–' }
  const long = longIn(columns)
  type Row = { name: string; cells: string[] }
  const table = (wide: boolean, n: (v: number) => string): { heads: string[]; rows: Row[]; sum: Row } => {
    const heads = wide ? ['modell', 'új be', 'tárba be', 'tárból be', 'írt', 'összesen', 'kontextus'] : ['modell', 'be', 'tárból', 'írt', 'összesen']
    const cells = (u: CodeUsed | null, context: string): string[] => {
      const calls = u?.calls === undefined ? '–' : digits(u.calls)
      if (!u) return wide ? ['–', '–', '–', '–', '–', 'nem ismert', context] : ['–', '–', '–', '–', 'nem ismert']
      return wide ? [calls, n(u.input), n(u.cacheWrite), n(u.cacheRead), n(u.output), n(allOf(u)), context] : [calls, n(intoOf(u)), n(u.cacheRead), n(u.output), n(allOf(u))]
    }
    const rows = list.map(({ w, deep }) => ({ name: `${'  '.repeat(Math.max(0, deep - 1))}${oneLine(w.name)}`, cells: cells(w.used, free(w)) }))
    if (swarm.more) rows.push({ name: `+${swarm.more.count} további`, cells: cells(swarm.more.used, '–') })
    return { heads, rows, sum: { name: 'Összesen', cells: cells(swarm.total, '') } }
  }
  const sized = (t: ReturnType<typeof table>): number[] => t.heads.map((h, i) => Math.max(width(h), ...[...t.rows, t.sum].map((r) => width(r.cells[i]!))))
  // Enough of each name to know it by.
  const fits = (t: ReturnType<typeof table>): boolean => sized(t).reduce((a, b) => a + b + 2, 0) + Math.min(16, Math.max(8, ...t.rows.map((r) => width(r.name)))) <= columns
  const wide = columns >= 84 && fits(table(true, digits)), exact = wide || (columns >= 56 && fits(table(false, digits))), middle = exact || (columns >= 56 && !long)
  const { heads, rows, sum } = table(wide, exact ? digits : (v) => tokens(v, long))
  const out = [bold(blue(fit('Tokenek ebben a beszélgetésben', columns)))]
  if (middle) {
    const sizes = sized({ heads, rows, sum }), taken = sizes.reduce((a, b) => a + b + 2, 0)
    const first = Math.max(6, Math.min(columns - taken, Math.max(8, ...rows.map((r) => width(r.name))))), line = (name: string, c: readonly string[]): string => fit(`${pad(fit(name, first), first)}${c.map((x, i) => `  ${x.padStart(sizes[i]!)}`).join('')}`, columns)
    out.push(dim(line('Ki', heads)), dim('─'.repeat(Math.min(columns, first + taken))), ...rows.map((r) => line(r.name, r.cells)), dim('─'.repeat(Math.min(columns, first + taken))), bold(line(sum.name, sum.cells)))
  } else for (const r of [...rows, sum]) {
    const [calls, into, cached, wrote, all] = r.cells
    out.push((r === sum ? bold : (x: string) => x)(fit(r.name, columns)), ...(all === 'nem ismert' ? ['nem ismert'] : [`${all} token`, `↑ ${into} ↓ ${wrote}`, `tárból: ${cached}`, ...(calls === '–' ? [] : [`${calls} modellhívás`])]).map((x) => dim(`  ${fit(x, columns - 2)}`)))
  }
  const say = (text: string): void => { out.push(...wrap(text, columns).map(dim)) }
  out.push('')
  if (swarm.team && swarm.total && allOf(swarm.team) !== allOf(swarm.total)) say(`Ebből BLUE és a webes csapata: ${tokens(allOf(swarm.team), long)} token, ezt mutatja az app is. A többi a gépen megnyitott ügynököké.`)
  if (swarm.missing) say(`${swarm.missing} ügynök használata nem ismert, az összeg ezért legalább ennyi.`)
  if (swarm.part) say('Az app újraindulása előttről nincs meg minden adat, az összeg ezért legalább ennyi.')
  if (credits(swarm, digits)) say(credits(swarm, digits))
  const left = freeOf(swarm.workers[0]?.context ?? s.context)
  if (left !== null) say(`BLUE kontextusából szabad: ${left}%`)
  for (const l of s.limits ?? []) say(`A Claude-keretből maradt (${l.label}): ${l.left}%${when(l.resetsAt)}`)
  say(`Modell: ahányszor a modellt hívta. Be: ami bement, ${wide ? 'külön az új, a gyorsítótárba (tár) írt és az onnan olvasott' : 'ebből „tárból”, amit a gyorsítótárból olvasott'}. Írt: amit a modell írt. Összesen: minden együtt, az app is így számol.`)
  return out
}
