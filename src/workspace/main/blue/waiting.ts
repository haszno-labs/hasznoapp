// What an agent in a tmux panel wants from its owner, read from its screen. Only for the owner's list: nothing here answers.
// No imports: `node` runs this file as it is, to try it on real panels.

export interface Wants { kind: 'permission' | 'question'; text: string }

const RULE = /^\s*[─━╭╰╌]{8}/
const HEADING = /^[\s●#*]*(?:(?:ami|még|most)\s+)*(?:rád vár|tőled (?:kell|kérek|várok)|döntés kell|döntésed kell|needs? (?:your|you)|waiting (?:for|on) you)/i
const NOTHING = /^[\s\-•*]*(?:(?:most|jelenleg)\s+)?(?:semmi|nincs|nem kell|nothing|none)(?![\p{L}])/iu
/** Claude Code's own lines around an answer: how long it took, tips, background work. */
const CHROME = /^\s*(?:[✻✽✶✢·]\s|⎿|※|⏵⏵|\d+ (?:shells?|tasks?) )/
/** After the answer: what the panel says about tools and background work. */
const AFTER = /^\s*(?:[✻✽✶✢·※∷]\s|(?:[●•]\s*)?(?:Background command|Agent "|MCP task|Running scheduled task|\w+\(.*))/
const CHOICE = /^\s*[│|]?\s*(?:[❯›]\s*)?\d+[.)]\s/
const CHOSEN = /^\s*[│|]?\s*[❯›]\s*\d+[.)]\s/
const ASKS = /\(y\/n\)|\[y\/n\]|enter to (?:confirm|select|submit)|space toggle/i

const lastWhere = (list: string[], is: (l: string) => boolean): number => list.map(is).lastIndexOf(true)
/** Only the drawn border goes: a plain | is a part of the command. */
const tidy = (lines: string[]): string => lines.map((l) => l.replace(/^[\s│╭╰●]+|[\s│]+$/g, '')).filter((l) => l && !RULE.test(l)).join('\n').slice(0, 900).trim()

/** Claude's recap runs over several lines, up to the next marked one; the agent may go on after it by itself. */
function notRecap(): (l: string) => boolean {
  let recap = false
  return (l) => {
    if (/^\s*[※●•✻✽✶✢∷⎿]/.test(l)) recap = /^\s*※/.test(l)
    return !recap
  }
}

/** The first line of auto mode's own question; its words. */
export const BLOCKED_TOP = /^ ?╭[─\s]*(run anyway\?.*?)[─╮\s]*$/i

/**
 * Where auto mode's own question stands: the box nearest above the input line. Claude Code draws it at the edge of the screen;
 * what an agent says or prints is indented by two at least, so a box in there is never this one. Null when another box or
 * something said stands between it and the input line. top -1: it begins above what was read. `lines` without the empty ones.
 */
export function blockedBox(lines: readonly string[]): { top: number; end: number } | null {
  const input = lines.map((l) => /^\s*[❯›]/.test(l)).lastIndexOf(true)
  if (input < 2 || !RULE.test(lines[input - 1]) || !lines.slice(input + 1).some((l) => RULE.test(l))) return null
  let end = input - 2
  while (end >= 0 && !/^ ?╰/.test(lines[end])) if (/^(?: ?[╭│]|\s*[●⏺❯›])/.test(lines[end--])) return null
  if (end < 0) return null
  let first = end
  while (first > 0 && /^ ?│/.test(lines[first - 1])) first--
  if (first > 0) return BLOCKED_TOP.test(lines[first - 1]) ? { top: first - 1, end } : null
  return /ctrl\+x/i.test(lines[end]) ? { top: -1, end } : null
}

/** `screen`: the end of the panel as plain text, long lines joined. Null while it works, or when it wants nothing. */
export function wants(screen: string): Wants | null {
  const lines = screen.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim())
  if (lines.slice(-8).some((l) => /esc to interrupt/.test(l))) return null

  // A prompt stands at the very end; the same words further up are an old answer.
  const from = Math.max(0, lines.length - 14)
  const box = lastWhere(lines, (l) => /^\s*[❯›]/.test(l))
  // With Claude's input box on the screen only auto mode's own question stands open; a choice above it is what the owner once typed.
  const ruled = box > 0 && RULE.test(lines[box - 1]) && lines.slice(box + 1).some((l) => RULE.test(l)) && !CHOSEN.test(lines[box])
  const prompt = (l: string, i: number): boolean => ruled ? /run anyway\?/i.test(l) : ASKS.test(l) || (CHOSEN.test(l) && (CHOICE.test(lines[i + 1] ?? '') || CHOICE.test(lines[i - 1])))
  // The box of a long command begins further up.
  const held = ruled ? blockedBox(lines) : null
  const at = held ? Math.max(0, held.top) : lines.findIndex((l, i) => i >= from && prompt(l, i))
  if (at >= 0) {
    let start = at
    // Up to the top of its box, over the dashed lines around the command; the box of a long command may begin above the screen.
    while (start > 0 && at - start < 24 && !/^\s*╭/.test(lines[start]) && !/^\s*[─━]{8}/.test(lines[start - 1])) start--
    const text = tidy(lines.slice(start, ruled && at < box ? box - 1 : undefined).filter((l) => !/^\s*[✻✽✶✢]\s/.test(l) && !/esc to|tab to amend|ctrl\+|space toggle|shift\+tab/i.test(l) && !/^\s*[│|]?\s*❯?\s*(?:\d+[.)]\s*)?(?:Yes|No)\b/.test(l)))
    return { kind: 'permission', text: text || 'Engedélyt kér.' }
  }

  // The answer ends where the input box begins, and starts after the owner's last message.
  if (box < 1) return null
  const end = RULE.test(lines[box - 1]) ? box - 1 : box
  const answer = lines.slice(lastWhere(lines.slice(0, end), (l) => /^\s*[❯›]\s*\S/.test(l)) + 1, end).filter(notRecap()).filter((l) => (!CHROME.test(l) || AFTER.test(l)) && !RULE.test(l))
  const heading = lastWhere(answer, (l) => HEADING.test(l))
  if (heading >= 0) {
    const same = answer[heading].replace(HEADING, '').replace(/^[^:]*:\s*/, '').replace(/^[\s*():.]+/, '')
    const rest = answer.slice(heading + 1)
    const stop = rest.findIndex((l) => AFTER.test(l))
    const body = [...(answer[heading].includes(':') && same ? [same] : []), ...(stop < 0 ? rest : rest.slice(0, stop))]
    if (body.length) return NOTHING.test(body[0]) ? null : { kind: 'question', text: tidy(body) }
  }
  // No heading: a question in the last lines.
  const said = answer.filter((l) => !AFTER.test(l))
  const asked = said.findIndex((l, i) => i >= said.length - 4 && /\?[\s*”"»)]*$/.test(l))
  if (asked < 0) return null
  // The question may have begun a line or two higher.
  let first = asked
  while (first > 0 && asked - first < 3 && !/[.!?:]$/.test(said[first - 1]) && !/^\s*[●•\-\d]/.test(said[first])) first--
  return { kind: 'question', text: tidy(said.slice(first)) }
}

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
  if (raw.slice(-8).some((l) => /esc to interrupt/.test(l))) return null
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
