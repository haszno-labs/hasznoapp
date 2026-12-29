// Which Claude BLUE and its web team think with, and how hard. Pure; shared by the window and the main process.
// The names are Claude Code's own: its aliases follow the newest model of that name, so an app that is not updated does not stay on an old one.

/** own: nothing is told to Claude Code, it starts with what the owner's account and version choose. */
export const MODELS = ['opus', 'sonnet', 'haiku', 'own'] as const
export type Model = (typeof MODELS)[number]
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]
export interface Brain { model: Model; effort: Effort }

export const MODEL_WORD: Record<Model, string> = { opus: 'Opus 5.6', sonnet: 'Sonnet 5.6', haiku: 'Haiku 5.5', own: 'Claude Code szerint' }
export const EFFORT_WORD: Record<Effort, string> = { low: 'Alacsony', medium: 'Közepes', high: 'Magas', xhigh: 'Nagyon magas', max: 'Maximális' }

/** With "own" Claude Code is told nothing, so there is no effort to name. */
export const brainWords = (b: Brain): string => b.model === 'own' ? MODEL_WORD.own : `${MODEL_WORD[b.model]}, ${EFFORT_WORD[b.effort].toLowerCase()} gondolkodás`
