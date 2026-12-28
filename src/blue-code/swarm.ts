// The team in BLUE Code: who works, on what, for how long and with how many tokens; and what is said of the figures at the end.
import type { CodeScreen, CodeSwarm, CodeUsed, CodeWorker } from '../workspace/main/blue/control'
import { badge, ICON } from './brand'
import { allOf, arrows, freeOf, intoOf } from './counter'
import { amber, blue, bold, cyan, digits, dim, fit, fitting, oneLine, red, took, tokens, width, wrap } from './text'
import { toolOf } from './view'

const UNKNOWN = 'token: nem ismert'
const over = (w: CodeWorker): boolean => w.state === 'done' || w.state === 'stopped' || w.state === 'failed'
const MARK: Record<CodeWorker['state'], string> = { working: blue('◐'), waiting: amber(bold('!')), idle: dim('○'), queued: dim('·'), done: cyan('✓'), stopped: dim('■'), failed: red('✕') }
const WORD: Record<CodeWorker['state'], string> = { working: 'dolgozik', waiting: 'rád vár', idle: 'pihen', queued: 'sorra vár', done: 'kész', stopped: 'leállt', failed: 'nem sikerült' }
/** What a server's tool is called by the server itself. */
const toolWord = (tool: string): string => toolOf(oneLine(tool).replace(/^mcp__.*?__/, ''))[0]
const doing = (w: CodeWorker): string => w.state !== 'working' ? WORD[w.state] : w.tool ? toolWord(w.tool) : 'gondolkodik'
function lasted(w: CodeWorker, now: number): string {
  const from = Date.parse(w.since ?? ''), to = w.ended ? Date.parse(w.ended) : over(w) ? NaN : now
  return w.state === 'queued' || w.state === 'idle' || Number.isNaN(from) || Number.isNaN(to) ? '' : took(to - from)
}
/** head: what it does stands before the figures, not under them. more: what its helpers come to, in shorter and shorter words. */
function figures(w: CodeWorker, room: number, now: number, long: boolean, head: boolean, more: readonly string[] = []): string {
  const used = w.used && allOf(w.used), amount = used === null ? [w.state === 'queued' ? '' : UNKNOWN] : used ? [`${tokens(used, long)} token`, tokens(used)] : []
  const parts = fitting([{ forms: head ? [doing(w)] : [], rank: w.state === 'waiting' ? 0 : over(w) ? 1.5 : 3 }, { forms: w.tools ? [`${w.tools} hívás`] : [], rank: 4 }, { forms: amount, rank: used === null ? 5 : 1 }, { forms: [lasted(w, now)], rank: 2 }, { forms: more, rank: 1.7 }], room)
  return parts.map((p) => w.state === 'waiting' && p === WORD.waiting ? amber(p) : dim(p)).join(dim(' · '))
}

interface Branch { worker: CodeWorker; helpers: CodeWorker[] }
const branches = (s: CodeSwarm): Branch[] => { const top = s.workers[0]?.key; return s.workers.filter((w) => w.under === top).map((worker) => ({ worker, helpers: s.workers.filter((w) => w.under === worker.key) })) }
/** The other agents of the computer are not at work for BLUE. */
const others = (s: CodeScreen, swarm: CodeSwarm): CodeScreen['agents'] => s.agents.filter((_, i) => !swarm.workers.some((w) => w.row === i + 1))

/** Whether there is a team to show: somebody beside BLUE, until the run is over and nobody is at work any more. */
export const swarms = (s: CodeScreen): boolean => !!s.swarm && s.swarm.workers.length > 1 && (s.state === 'running' || s.state === 'waiting' || s.swarm.workers.some((w) => w.state === 'working' || w.state === 'waiting'))
/** The team as a tree. most: how many rows there are; with fewer than it needs, first what each does goes into its own row, then the helpers become a number, then the finished ones give way. */
export function swarmRows(s: CodeScreen, columns: number, most: number, now: number): string[] {
  const swarm = s.swarm, top = swarm?.workers[0]
  if (!swarm || !top || most < 1) return []
  const all = branches(swarm), rest = others(s, swarm), long = columns >= 60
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
    return `${blue(lead)}${MARK[w.state]} ${dim(number)}${sign}${over(w) ? dim(cut) : cut}${project}${said ? `${' '.repeat(Math.max(0, room - width(cut) - width(project)))}  ${said}` : ''}`
  }
  const wideOf = (list: readonly CodeWorker[], withProject: boolean): number => Math.min(Math.max(8, Math.floor(columns * 0.42)), Math.max(1, ...list.map((w) => width(oneLine(w.name)) + (withProject && w.project ? width(oneLine(w.project)) + 2 : 0))))
  const tree = (list: readonly Branch[], detail: 2 | 1 | 0, after: boolean): string[] => {
    const wide = wideOf(list.map((b) => b.worker), columns >= 80)
    return list.flatMap(({ worker, helpers }, i) => {
      const end = i === list.length - 1 && !after, side = end ? '   ' : '│  ', under = detail === 2 && !over(worker) && worker.state !== 'queued'
      const spent = helpers.reduce((n, h) => n + (h.used ? allOf(h.used) : 0), 0), folded = detail || !helpers.length ? [] : [...(spent ? [`+${helpers.length} segéd: ${tokens(spent, long)}`] : []), `+${helpers.length} segéd`]
      const inner = wideOf(helpers, false)
      return [row(worker, end ? '└─ ' : '├─ ', wide, !under, folded), ...(under ? [`${blue(side)}${dim('⎿')} ${worker.state === 'waiting' ? amber(fit(doing(worker), columns - 5)) : dim(fit(doing(worker), columns - 5))}`] : []),
        ...(detail ? helpers.map((h, n) => row(h, `${side}${n === helpers.length - 1 ? '└─ ' : '├─ '}`, inner, true)) : [])]
    })
  }
  const room = most - 1 - beside.length
  for (const detail of [2, 1, 0] as const) { const rows = tree(all, detail, false); if (rows.length <= room) return [blueRow, ...rows, ...beside] }
  // Those at work first, then the ones that ended last.
  const rank = (b: Branch): number => over(b.worker) ? 2 : b.worker.state === 'queued' || b.worker.state === 'idle' ? 1 : 0
  const order = [...all].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? Date.parse(b.worker.ended ?? '') - Date.parse(a.worker.ended ?? '') || 0 : 0))
  const keep = Math.max(0, most - 2), shown = all.filter((b) => order.slice(0, keep).includes(b)), hidden = all.filter((b) => !shown.includes(b)), busy = hidden.filter((b) => b.worker.state === 'working').length
  const last = `└─ +${hidden.length} további${busy ? `, ${busy} dolgozik` : ''}: /tokenek`
  return [blueRow, ...tree(shown, 0, true), ...(most > 1 ? [dim(fit(last, columns))] : [])]
}

/** What Haszno charged, as far as it said so. */
const credits = (c: { credits: number; unsaid: number }): string => c.credits ? `${c.unsaid ? 'legalább ' : ''}${c.credits.toLocaleString('hu-HU')} Haszno-kredit` : c.unsaid ? 'Haszno-kredit: nem ismert' : ''
/** One row after an answer: what it took since the owner's last message. */
export function closingRow(s: CodeScreen, columns: number): string[] {
  const t = s.swarm?.turn, u = t?.used
  if (!t || !u || !allOf(u)) return []
  const long = columns >= 60, end = Math.max(Date.parse(t.last ?? '') || 0, ...s.messages.filter((m) => m.from === 'blue').map((m) => Date.parse(m.at) || 0))
  const parts = [`${s.swarm!.missing ? 'legalább ' : ''}${tokens(allOf(u), long)} token`, arrows(u, long), ...(u.calls ? [`${u.calls} modellhívás`] : []), ...(end ? [took(end - Date.parse(t.since))] : []), ...(credits(t) ? [credits(t)] : [])]
  // Broken between the figures, never within one.
  const rows: string[] = []
  for (const p of parts) if (rows.length && width(rows.at(-1)!) + 3 + width(p) <= columns - 3) rows.push(`${rows.pop()} · ${p}`); else rows.push(fit(p, columns - 3))
  return rows.map((r, i) => `${i ? ' ' : cyan('Σ')}  ${dim(r)}`)
}

/** What the figures mean; in /help. */
export const MEANING = 'A token egy szám: minden, ami a modellbe bement (↑, a gyorsítótárból újraolvasott is) és amit írt (↓). Az app is így számol. Minden hívás újraolvassa az addigi beszélgetést, ezért nő gyorsan: a /tokenek külön mutatja, mennyi jött a gyorsítótárból.'
const when = (iso: string | null): string => { const d = new Date(iso ?? ''), two = (n: number): string => String(n).padStart(2, '0'); return Number.isNaN(d.getTime()) ? '' : `, megújul: ${d.getMonth() + 1}. ${d.getDate()}. ${two(d.getHours())}:${two(d.getMinutes())}` }
const pad = (text: string, to: number): string => text + ' '.repeat(Math.max(0, to - width(text)))
/** The table of /tokenek: one row for each, the sums under it. On a narrow screen two rows for each. */
export function useRows(s: CodeScreen, columns: number): string[] {
  const swarm = s.swarm
  if (!swarm) return []
  const list = [...swarm.workers.slice(0, 1).map((w) => ({ w, deep: 0 })), ...branches(swarm).flatMap(({ worker, helpers }) => [{ w: worker, deep: 1 }, ...helpers.map((h) => ({ w: h, deep: 2 }))])]
  const free = (w: CodeWorker): string => { const f = freeOf(w.context); return f !== null ? `${f}% szabad` : '–' }
  const wide = columns >= 84, middle = columns >= 56, n = (v: number): string => columns >= 96 ? digits(v) : tokens(v)
  const heads = wide ? ['modell', 'új be', 'tárba be', 'tárból be', 'ki', 'összesen', 'kontextus'] : ['modell', 'be', 'tárból', 'ki', 'összesen']
  const cells = (u: CodeUsed | null, context: string): string[] => {
    const calls = u?.calls === undefined ? '–' : digits(u.calls)
    if (!u) return wide ? ['–', '–', '–', '–', '–', 'nem ismert', context] : ['–', '–', '–', '–', 'nem ismert']
    return wide ? [calls, n(u.input), n(u.cacheWrite), n(u.cacheRead), n(u.output), n(allOf(u)), context] : [calls, n(intoOf(u)), n(u.cacheRead), n(u.output), n(allOf(u))]
  }
  const rows = list.map(({ w, deep }) => ({ name: `${'  '.repeat(Math.max(0, deep - 1))}${oneLine(w.name)}`, cells: cells(w.used, free(w)) }))
  const sum = { name: 'Összesen', cells: cells(swarm.total, '') }
  const out = [bold(blue(fit('Tokenek ebben a beszélgetésben', columns)))]
  if (middle) {
    const sizes = heads.map((h, i) => Math.max(width(h), ...[...rows, sum].map((r) => width(r.cells[i]!)))), taken = sizes.reduce((a, b) => a + b + 2, 0)
    const first = Math.max(6, Math.min(columns - taken, Math.max(8, ...rows.map((r) => width(r.name))))), line = (name: string, c: readonly string[]): string => fit(`${pad(fit(name, first), first)}${c.map((x, i) => `  ${x.padStart(sizes[i]!)}`).join('')}`, columns)
    out.push(dim(line('Ki', heads)), dim('─'.repeat(Math.min(columns, first + taken))), ...rows.map((r) => line(r.name, r.cells)), dim('─'.repeat(Math.min(columns, first + taken))), bold(line(sum.name, sum.cells)))
  } else for (const r of [...rows, sum]) {
    const [calls, into, cached, wrote, all] = r.cells
    out.push((r === sum ? bold : (x: string) => x)(fit(r.name, columns)), ...(all === 'nem ismert' ? ['nem ismert'] : [`${all} token`, `↑ ${into} ↓ ${wrote}`, `tárból: ${cached}`, ...(calls === '–' ? [] : [`${calls} modellhívás`])]).map((x) => dim(`  ${fit(x, columns - 2)}`)))
  }
  const say = (text: string): void => { out.push(...wrap(text, columns).map(dim)) }
  out.push('')
  if (swarm.team && swarm.total && allOf(swarm.team) !== allOf(swarm.total)) say(`Ebből BLUE és a webes csapata: ${tokens(allOf(swarm.team), true)} token, ezt mutatja az app is. A többi a gépen megnyitott ügynököké.`)
  if (swarm.missing) say(`${swarm.missing} ügynök használata nem ismert, az összeg ezért legalább ennyi.`)
  if (credits(swarm)) say(credits(swarm))
  const left = freeOf(swarm.workers[0]?.context ?? s.context)
  if (left !== null) say(`BLUE kontextusából szabad: ${left}%`)
  for (const l of s.limits ?? []) say(`A Claude-keretből maradt (${l.label}): ${l.left}%${when(l.resetsAt)}`)
  say(`Modell: ahányszor a modellt hívta. Be: ami bement, ${wide ? 'külön az új, a gyorsítótárba (tár) írt és az onnan olvasott' : 'ebből „tárból”, amit a gyorsítótárból olvasott'}. Ki: amit a modell írt. Összesen: minden együtt, az app is így számol.`)
  return out
}
