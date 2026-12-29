import { MODELS, EFFORTS, type Brain } from '../blue-code/shared/brain'
export * from '../blue-code/shared/brain'

/** What we recommend, and what holds until the owner chooses. */
export const RECOMMENDED: Brain = { model: 'opus', effort: 'medium' }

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
