// When a downloaded update may restart the app by itself. Pure, so it is testable under plain node.

export const HIDDEN_MS = 60_000
export const AWAY_SECONDS = 10 * 60

export interface RestartState {
  enabled: boolean
  /** An update is downloaded and the app can install it itself. */
  ready: boolean
  /** An agent, a terminal or BLUE is working. */
  busy: boolean
  /** Another window of the app is on screen (diagnostics, a printed label…). */
  otherWindow: boolean
  /** The workspace is on screen; it opens again after the restart. */
  workspace: boolean
  /** The owner asked for the new version from their phone: they are not in front of the computer, so nothing is waited for. */
  asked: boolean
  /** How long the main window has been in the tray; null while it is on screen or minimized. */
  hiddenMs: number | null
  /** Seconds since the last key press or mouse move on the computer. */
  idleSeconds: number
  /** Something was typed on the page that is open now, or the page itself says so: it may not be saved. */
  typed: boolean
}

/** Only when nobody loses anything: no work runs, and the app is in the tray or its user is away from an untouched page. */
export function mayRestart(s: RestartState): boolean {
  if (!s.ready || s.busy) return false
  if (s.asked) return true
  if (!s.enabled || s.otherWindow || s.typed) return false
  return s.hiddenMs !== null && !s.workspace ? s.hiddenMs >= HIDDEN_MS : s.idleSeconds >= AWAY_SECONDS
}

/** An app that was in the tray comes back in the tray, and an open workspace opens again. A mark is only good for the restart it was made for. */
export const HIDDEN_MARK_MS = 10 * 60_000
export function markValid(raw: string, now: number): boolean {
  const at = Number(raw)
  return raw.trim() !== '' && Number.isFinite(at) && now - at >= 0 && now - at < HIDDEN_MARK_MS
}
