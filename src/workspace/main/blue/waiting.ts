import { CODEX_KEYS, CODEX_TOP, lastWhere, mainPart, RULE, steady, TOP, wants } from '../../../blue-code/shared/waiting'
export * from '../../../blue-code/shared/waiting'

/**
 * The permission or choice that stands open on this screen, to tell it from any other one: its rows from its top to the last,
 * without the breaks and the mark that moves with the arrow keys. It may hold a key or a password, so it is never shown.
 * cancels: one Escape certainly only refuses it. The program says so itself under the choices; where "no" would end the program,
 * as in its question about a folder, Escape does that too.
 */
export function openRequest(screen: string): { text: string; cancels: boolean } | null {
  if (wants(screen)?.kind !== 'permission') return null
  const rows = mainPart(screen).split('\n').map((l) => l.trimEnd())
  const chosen = lastWhere(rows, (l) => /^\s*[│|]?\s*[❯›]\s*\S/.test(l))
  // A question may have one more rule among its choices: its top is above the first of them.
  const first = lastWhere(rows.slice(0, chosen + 1), (l) => /^\s*[│|]?\s*(?:[❯›]\s*)?1[.)]\s/.test(l))
  const above = rows.slice(0, first < 0 ? chosen + 1 : first)
  const codex = CODEX_KEYS.test(rows.filter(Boolean).at(-1) ?? '')
  const top = codex ? above.findIndex((l) => CODEX_TOP.test(l)) : lastWhere(above, (l) => TOP.test(l))
  const asked = rows.slice(Math.max(0, top))
  const below = chosen < 0 ? '' : rows.slice(chosen).join(' ').replace(/[\s│]+/g, ' ')
  const leaves = asked.some((l) => /^\s*[│|]?\s*(?:[❯›]\s*)?(?:\d+[.)]\s+)?No, (?:exit|quit)\b/i.test(l))
  return { text: steady(asked.join(' ')).replace(/[\s❯›]+/g, ''), cancels: !leaves && /\besc to cancel\b|\(esc\)/i.test(below) }
}

/** Claude Code is in the middle of a turn: so it says under its input line. */
export const isBusy = (screen: string): boolean => screen.split('\n').filter((l) => l.trim()).slice(-8).some((l) => /esc to interrupt/.test(l))

/** What stands on Claude Code's screen instead of its first work. trust: it asks about a folder; steps: how many lines down (or up) from the marked choice "Yes" is. */
export type StartAsk = { kind: 'trust'; text: string; folder: string | null; home: boolean; steps: number } | { kind: 'login' | 'limit' | 'question'; text: string }

const TRUST = /^(?:trust (?:this|the)\b|do you trust\b|accessing workspace\b)/i
const YES_NO = /^([❯›]\s*)?(?:\d+[.)]\s*)?((?:Yes|No),.*)$/
/** Only the plain yes to the folder: a wider one ("trust every listed worktree") is not the app's to give. */
const ACCEPTS = /^yes, (?:proceed|i trust)\b/i
const LOGIN = /^(?:select login method|how do you want to sign in|paste code here|not logged in|please run \/login|login expired)/i
const LIMIT = /^(?:you[’']ve hit your\b.*\blimit|(?:\w+ )?(?:usage|session|weekly) limit reached|you[’']re out of\b.*\busage|your organization is out of usage)/i

/** given: the goal has reached Claude Code. Then only what it says itself counts (its lines carry a sign), not words of the goal. */
export function startAsk(screen: string, given: boolean): StartAsk | null {
  const raw = screen.split('\n').filter((l) => l.trim()).slice(-24)
  if (isBusy(screen)) return null
  const lines = raw.map((l) => l.replace(/^[\s│|]+|[\s│|]+$/g, ''))
  if (!given) {
    const at = lastWhere(lines, (l) => TRUST.test(l))
    const below = at < 0 ? [] : lines.slice(at + 1)
    const choices = below.flatMap((l, i) => { const m = YES_NO.exec(l); return m ? [{ i, marked: !!m[1], text: m[2] }] : [] })
    const marked = choices.findIndex((c) => c.marked), yes = choices.findIndex((c) => ACCEPTS.test(c.text))
    // The marked choice is the last such sign on the screen: further up it is a question that was answered.
    if (marked >= 0 && yes >= 0 && lastWhere(below, (l) => /^[❯›]/.test(l)) === choices[marked].i) {
      // With the yes itself: the owner reads what they agree to, and another wording is another question.
      const text = [...lines.slice(at, at + 1 + choices[0].i).filter((l) => !RULE.test(l)), choices[yes].text].join('\n')
      return { kind: 'trust', text, folder: /^(?:~|\/).*/m.exec(text)?.[0] ?? null, home: /home\s+folder/i.test(text), steps: yes - marked }
    }
  }
  const said = lines.filter((l) => !given || /^[⎿●⏺]/.test(l)).map((l) => l.replace(/^[^\p{L}]+/u, ''))
  for (const [kind, is] of [['login', LOGIN], ['limit', LIMIT]] as const) {
    const line = said.filter((l) => is.test(l)).at(-1)
    if (line) return { kind, text: line }
  }
  const other = given ? null : wants(screen)
  return other?.kind === 'permission' ? { kind: 'question', text: other.text } : null
}
