// Which Claude BLUE and its web team think with, and how hard. Pure; shared by the window and the main process.
// The names are Claude Code's own: its aliases follow the newest model of that name, so an app that is not updated does not stay on an old one.

/** own: nothing is told to Claude Code, it starts with what the owner's account and version choose. */
export const MODELS = ['opus', 'sonnet', 'haiku', 'own'] as const
export type Model = (typeof MODELS)[number]
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]
export interface Brain { model: Model; effort: Effort }
/** What we recommend, and what holds until the owner chooses. */
export const RECOMMENDED: Brain = { model: 'opus', effort: 'medium' }

export const MODEL_WORD: Record<Model, string> = { opus: 'Opus 5.6', sonnet: 'Sonnet 5.6', haiku: 'Haiku 5.5', own: 'Claude Code szerint' }
export const EFFORT_WORD: Record<Effort, string> = { low: 'Alacsony', medium: 'Közepes', high: 'Magas', xhigh: 'Nagyon magas', max: 'Maximális' }

/** With "own" Claude Code is told nothing, so there is no effort to name. */
export const brainWords = (b: Brain): string => b.model === 'own' ? MODEL_WORD.own : `${MODEL_WORD[b.model]}, ${EFFORT_WORD[b.effort].toLowerCase()} gondolkodás`

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v)
/** Whatever is not known becomes null: a wrong word must never reach the command line. */
export function parseBrain(v: unknown): Brain | null {
  const { model, effort } = (typeof v === 'object' && v !== null ? v : {}) as { model?: unknown; effort?: unknown }
  return oneOf(MODELS, model) && oneOf(EFFORTS, effort) ? { model, effort } : null
}
/** As the phone sends it: „opus medium”. */
export function brainOf(text: string): Brain | null {
  const [model, effort, ...more] = text.split(' ')
  return more.length ? null : parseBrain({ model, effort })
}

/** The first Claude Code that knows --effort for certain, and the first that knows the level between high and max. */
const EFFORT_SINCE = [2, 1, 72], XHIGH_SINCE = [2, 1, 111]
/** "2.1.358 (Claude Code)" against the first version that knows something. No version: as an old one. */
export function from(version: string, since: readonly number[]): boolean {
  const have = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim())?.slice(1).map(Number)
  if (!have) return false
  const at = since.findIndex((n, i) => have[i] !== n)
  return at < 0 || have[at]! > since[at]!
}
/** What Claude Code is started with. An older one stops at an option it does not know, so it is not told of it. */
export function brainFlags({ model, effort }: Brain, version: string): string[] {
  if (model === 'own') return []
  const level = effort === 'xhigh' && !from(version, XHIGH_SINCE) ? 'high' : effort
  return ['--model', model, ...(from(version, EFFORT_SINCE) ? ['--effort', level] : [])]
}
