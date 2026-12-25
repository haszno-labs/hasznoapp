// What the „Kiadás” window says about haszno.com's release. Pure, so it is testable under plain node.

export interface ReleaseInput {
  /** live.json of the release script: what is live now. */
  live: { version: string; commit: string; builtAt: string } | null
  /** `systemctl --user show` of the service: ActiveState, SubState, ExecMainExitTimestamp. */
  service: Record<string, string>
  /** The release script holds its lock: also true for one started by hand. */
  locked: boolean
  /** Titles of the merged changes that are not live yet, newest first; null: could not be read. */
  waiting: string[] | null
  /** Last line of the release's log. */
  lastLine: string
  /** When the timer releases next; '' when unknown. */
  next: string
}

export interface ReleaseView {
  state: 'running' | 'failed' | 'waiting' | 'current' | 'unknown'
  title: string
  detail: string
  live: string
  next: string
  waiting: string[]
  more: number
  canStart: boolean
}

export const MAX_TITLES = 12

export function parseProperties(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const at = line.indexOf('=')
    if (at > 0) out[line.slice(0, at)] = line.slice(at + 1).trim()
  }
  return out
}

export function parseLive(json: string): ReleaseInput['live'] {
  try {
    const v = JSON.parse(json) as Record<string, unknown>
    const { version, commit, builtAt } = v
    if (typeof version !== 'string' || typeof commit !== 'string' || typeof builtAt !== 'string') return null
    return /^[0-9a-f]{40}$/.test(commit) ? { version, commit, builtAt } : null
  } catch {
    return null
  }
}

/** /proc/locks: does anyone hold a lock on this inode? Trying the lock instead could turn a starting release away. */
export const lockHeld = (procLocks: string, inode: number): boolean =>
  procLocks.split('\n').some((l) => !l.includes('->') && l.trim().split(/\s+/)[5]?.split(':')[2] === String(inode))

/** „Fri 2026-12-25 11:32:02 CET”, in this machine's own time zone. */
export function systemdTime(text: string): number | null {
  const m = /(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)/.exec(text)
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null
}

/** The last sentence the release script wrote ("[2026-…] text"), not the build's output, without 40-character ids. */
export function lastSentence(log: string): string {
  const line = log.split('\n').map((l) => /^\[\d{4}-[^\]]*\]\s+(.+)$/.exec(l)?.[1]).filter(Boolean).at(-1) ?? ''
  return line.replace(/^release: \S+ → \S+ \((.+)\)$/, 'Készül a $1 verzió.').replace(/\b([0-9a-f]{7})[0-9a-f]{33}\b/g, '$1').slice(0, 300)
}

const when = (value: string): string => {
  const t = new Date(value)
  // Not a formatter made once: that costs every start of the app more than the window it is for.
  return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('hu-HU', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function describeRelease(i: ReleaseInput): ReleaseView {
  const waiting = i.waiting ?? []
  const base = {
    live: i.live ? `${i.live.version}${when(i.live.builtAt) ? ` (${when(i.live.builtAt)})` : ''}` : 'ismeretlen',
    next: i.next,
    waiting: waiting.slice(0, MAX_TITLES),
    more: Math.max(0, waiting.length - MAX_TITLES)
  }
  const count = waiting.length === 1 ? '1 kész változás vár' : `${waiting.length} kész változás vár`
  // Between two tries of a failed release systemd says „activating” too.
  const retrying = i.service.SubState === 'auto-restart'
  if (i.locked || !retrying && ['activating', 'active', 'reloading'].includes(i.service.ActiveState)) {
    return { ...base, state: 'running', title: 'Kiadás folyamatban…', detail: i.lastLine, canStart: false }
  }
  // A release started by hand after the failed one is newer than the failure.
  const ended = systemdTime(i.service.ExecMainExitTimestamp ?? '')
  const failed = i.service.ActiveState === 'failed' && !(i.live && ended && Date.parse(i.live.builtAt) > ended)
  if (retrying) {
    // A start is only queued by systemd here: the button would do nothing.
    return { ...base, state: 'failed', title: 'Az utolsó kiadás nem sikerült', detail: `Negyedórán belül magától újra próbálja. ${i.lastLine}`.trim(), canStart: false }
  }
  if (i.waiting === null && failed) {
    return { ...base, state: 'failed', title: 'Az utolsó kiadás nem sikerült', detail: i.lastLine, canStart: true }
  }
  if (i.waiting === null) {
    return { ...base, state: 'unknown', title: 'Nem látszik, mi vár kiadásra', detail: 'A változások listáját nem sikerült lekérni.', canStart: true }
  }
  if (waiting.length === 0 && failed) {
    return { ...base, state: 'failed', title: 'Az utolsó kiadás ellenőrzése nem sikerült', detail: i.lastLine, canStart: true }
  }
  if (waiting.length === 0) {
    return { ...base, state: 'current', title: 'Minden kész változás élesben van', detail: '', canStart: false }
  }
  if (failed) {
    return { ...base, state: 'failed', title: 'Az utolsó kiadás nem sikerült', detail: `${count}. ${i.lastLine}`.trim(), canStart: true }
  }
  return { ...base, state: 'waiting', title: count, detail: '', canStart: true }
}
