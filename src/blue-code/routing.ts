import type { Brain } from '../workspace/brain'
import { fold } from '../workspace/renderer/shell/model'

export function chooseBrain(task: string): Brain {
  const words = fold(task)
  if (/architekt|architect|migrac|migration|security|biztonsag|versenyhelyzet|deadlock|refaktor|refactor/.test(words)) return { model: 'opus', effort: 'high' }
  if (words.length < 150 && /\b(?:eliras(?:t|ok|okat)?|typo|fordits(?:d|a)?|translate|foglal[dj] ossze|summari[sz]e)\b/.test(words)) return { model: 'haiku', effort: 'low' }
  return { model: 'sonnet', effort: 'medium' }
}
