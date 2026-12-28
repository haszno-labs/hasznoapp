// /modell: which Claude BLUE thinks with, and how hard.
import { brainWords, EFFORT_WORD, EFFORTS, MODELS, MODEL_WORD, type Brain, type Effort, type Model } from '../workspace/brain'
import type { CodeScreen } from '../workspace/main/blue/control'
import { fold } from '../workspace/renderer/shell/model'
import { cyan, dim, wrap } from './text'

const effortOf = (t: string): Effort | undefined => EFFORTS.find((e) => t === e || t === fold(EFFORT_WORD[e]))
const modelOf = (t: string): Model | undefined => MODELS.find((m) => t === m || (m === 'own' && t === 'sajat'))
/** „sonnet”, „magas”, „opus nagyon magas”: what is not named stays as it is. null: a word it does not know. */
export function brainFrom(text: string, now: Brain): Brain | null {
  const words = fold(text).trim().split(/\s+/), model = modelOf(words[0]!), rest = (model ? words.slice(1) : words).join(' ')
  if (!rest) return model ? { ...now, model } : null
  const effort = effortOf(rest)
  return effort && model !== 'own' ? { model: model ?? now.model, effort } : null
}
export function brainRows(b: NonNullable<CodeScreen['brain']>, columns: number): string[] {
  const same = b.now && brainWords(b.now) === brainWords(b.next)
  return [
    ...(b.now ? wrap(`Ebben a beszélgetésben: ${brainWords(b.now)}.${same ? ' A következő is ezzel indul.' : ''}`, columns) : []),
    ...(same ? [] : wrap(`A következő beszélgetés ezzel indul: ${brainWords(b.next)}.`, columns)),
    ...wrap(`Modell: ${MODELS.map((m) => m === 'own' ? 'saját' : m).join(', ')} (${MODELS.filter((m) => m !== 'own').map((m) => MODEL_WORD[m]).join(', ')}, vagy amit a Claude Code magától választ)`, columns).map(dim),
    ...wrap(`Gondolkodás: ${EFFORTS.map((e) => EFFORT_WORD[e].toLowerCase()).join(', ')}`, columns).map(dim),
    ...wrap('Így: /modell sonnet magas', columns).map(cyan)
  ]
}
