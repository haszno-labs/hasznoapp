// How a conversation is told: what came after what, what goes on now, and by which name; no React here.
import type { BlueMessage, BlueRun, BlueState } from '../../types'
import { clock, outcome, pageName, whoName } from './model'

/** A stretch of the team's own talk and saves, or something said to the owner. */
export type Part = { steps: BlueMessage[] } | { answer: BlueMessage }
/** One request and what followed it, in the order it happened: a step never stands before an answer that was there first. */
export interface Turn { ask: BlueMessage | null; parts: Part[] }
export function turns(messages: readonly BlueMessage[]): Turn[] {
  const out: Turn[] = []
  for (const m of messages) {
    const asks = m.kind === 'message' && m.to === 'blue' && (m.from === 'owner' || m.from === 'machine')
    if (asks || !out.length) out.push({ ask: asks ? m : null, parts: [] })
    if (asks) continue
    const { parts } = out[out.length - 1], last = parts.at(-1)
    if (m.kind === 'message' && m.to === 'owner') parts.push({ answer: m })
    else if (last && 'steps' in last) last.steps.push(m)
    else parts.push({ steps: [m] })
  }
  return out
}

/** What the app said to the owner several times in a row, such as the same failure: it is drawn once, at the last time. Words of the
 *  owner or steps between them do not break the row; another answer does. */
export function repeats(messages: readonly BlueMessage[]): { hidden: Set<BlueMessage>; times: Map<BlueMessage, number> } {
  const hidden = new Set<BlueMessage>(), times = new Map<BlueMessage, number>()
  let before: BlueMessage | null = null
  for (const m of messages) {
    if (m.kind !== 'message' || m.to !== 'owner') continue
    if (before && m.from === 'app' && before.from === 'app' && m.text === before.text && !m.picture && !before.picture) {
      hidden.add(before)
      times.set(m, (times.get(before) ?? 1) + 1)
      times.delete(before)
    }
    before = m
  }
  return { hidden, times }
}

/** A page by the name of who works on it: „Tálak oldal”, not „talak”. */
export const pageTitle = (run: Pick<BlueRun, 'agents'>, page: string): string => page === 'home' ? 'Főoldal' : run.agents.find((a) => a.page === page)?.name || pageName(page)

/** What goes on now, from the newest step; an idea round or a workflow that began after it says more. text is an agent's: data only. */
export function nowOf(run: Pick<BlueRun, 'agents' | 'ideas' | 'workflow'>, steps: readonly BlueMessage[]): { title: string; text: string } {
  const step = steps.at(-1)
  const later = (x: { state: string; startedAt: string } | null | undefined): boolean => x?.state === 'running' && (!step || Date.parse(x.startedAt) >= Date.parse(step.at))
  if (later(run.workflow)) return { title: 'Fut a munkafolyamat', text: run.workflow!.title }
  if (later(run.ideas)) return { title: 'Ötleteket gyűjt', text: run.ideas!.topic }
  if (!step) return { title: 'BLUE dolgozik', text: '' }
  const who = whoName(run as BlueRun, step.from)
  if (step.kind === 'save') return { title: `${who}: vázlat mentve`, text: step.from === 'blue' ? pageTitle(run, step.text) : '' }
  return { title: step.to === 'blue' ? `${who} írt BLUE-nak` : `${who} írt neki: ${whoName(run as BlueRun, step.to)}`, text: step.text }
}

export interface Standing { word: string; tone: 'wait' | 'bad' | 'quiet'; /** Work goes on: the card stands there. */ busy: boolean }
/** Where BLUE stands at the end of its conversation: what needs the owner comes first. A schedule and a look-around also say what they may not do. */
export function standing(state: Pick<BlueState, 'starts' | 'asks'>, run: BlueRun): Standing {
  const blue = run.agents.find((a) => a.id === 'blue')
  const unborn = state.starts.find((s) => s.agent === 'blue')
  const at = (word: string, tone: Standing['tone'] = 'quiet', busy = false): Standing => ({ word, tone, busy })
  if (unborn) return unborn.kind === 'none' || unborn.kind === 'tools' ? at('BLUE nem indult el', 'bad') : at('Még nem indult el, rád vár', 'wait')
  if (!blue || blue.state === 'stopped') return at('BLUE leállt', 'bad')
  if (state.asks.length) return at('A válaszodra vár', 'wait')
  if (run.state === 'finished') {
    const word = run.drafts ? outcome(run) : run.survey ? 'Átnézte a webshopod' : 'Kész'
    return at(word, word.endsWith('nézd át') ? 'wait' : 'quiet')
  }
  if (run.drafts) return at('Időzített feladaton dolgozik, csak vázlatot menthet', 'quiet', true)
  if (run.survey) return at('Átnézi a webshopod, semmin nem változtat', 'quiet', true)
  const busy = blue.state === 'working' || run.ideas?.state === 'running' || run.workflow?.state === 'running' || run.agents.some((a) => a.state === 'working')
  return busy ? at('Dolgozik…', 'quiet', true) : blue.state === 'waiting' ? at('Rád vár', 'wait') : at('Várakozik')
}

/** „42 mp”, „5 p 4 mp”, „1 ó 12 p”. */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)) || 0, m = Math.floor(s / 60)
  return s < 60 ? `${s} mp` : m < 60 ? `${m} p ${s % 60} mp` : `${Math.floor(m / 60)} ó ${m % 60} p`
}

/** The time of the last thing written into a run: when its summary came. */
export const lastClock = (run: Pick<BlueRun, 'messages'>): string => clock(run.messages.at(-1)?.at ?? '')

const LANGUAGE: Record<string, string> = Object.fromEntries(([
  ['TypeScript', 'ts tsx mts cts typescript'], ['JavaScript', 'js jsx mjs cjs javascript'], ['JSON', 'json json5 jsonc'], ['CSS', 'css scss sass less'], ['HTML', 'html vue svelte astro'], ['XML', 'xml svg'],
  ['Bash', 'sh bash zsh shell console shell-session'], ['Python', 'py python'], ['Ruby', 'rb ruby'], ['YAML', 'yml yaml'], ['TOML', 'toml'], ['Dockerfile', 'docker dockerfile'], ['SQL', 'sql psql postgres postgresql mysql sqlite'],
  ['Diff', 'diff patch'], ['PHP', 'php'], ['Liquid', 'liquid'], ['Go', 'go golang'], ['Rust', 'rs rust'], ['Java', 'java'], ['Kotlin', 'kt kotlin'], ['Swift', 'swift'], ['C', 'c h'], ['C++', 'cpp c++ hpp'], ['C#', 'cs c# csharp'], ['Markdown', 'md markdown mdx'],
  ['Szöveg', 'txt text plain plaintext log output']
] as const).flatMap(([name, all]) => all.split(' ').map((x) => [x, name])))
/** What a language is called. One that is not known stays as the agent called it. */
export const languageName = (lang: string): string => Object.hasOwn(LANGUAGE, lang.toLowerCase()) ? LANGUAGE[lang.toLowerCase()] : lang || 'Kód'
