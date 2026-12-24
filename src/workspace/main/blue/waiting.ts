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
const tidy = (lines: string[]): string => lines.map((l) => l.replace(/^[\s│|╭╰●]+|[\s│|]+$/g, '')).filter((l) => l && !RULE.test(l)).join('\n').slice(0, 900).trim()

/** Claude's recap runs over several lines, up to the next marked one; the agent may go on after it by itself. */
function notRecap(): (l: string) => boolean {
  let recap = false
  return (l) => {
    if (/^\s*[※●•✻✽✶✢∷⎿]/.test(l)) recap = /^\s*※/.test(l)
    return !recap
  }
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
  const at = lines.findIndex((l, i) => i >= from && prompt(l, i))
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
