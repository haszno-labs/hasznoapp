// Pure rules for the remembered sign-in (no electron import) so they can be unit tested under plain node.
// Electron has no password manager: the app keeps the last accepted e-mail + password encrypted with the OS keyring
// (safeStorage). The password never goes back to the page: main reads it from the sign-in request itself and later
// signs in with it on the page's behalf; the page only ever learns the saved e-mail.
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { stripLang } from '../auth-guard-logic'
import { isInternalUrl } from '../url-policy'

export interface SavedLogin { email: string; password: string }

export interface SafeStorage {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
  getSelectedStorageBackend?(): string
}

export function isSavedLogin(value: unknown): value is SavedLogin {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return typeof v.email === 'string' && typeof v.password === 'string' &&
    v.email.length > 0 && v.email.length <= 200 && v.password.length > 0 && v.password.length <= 200
}

/** Only the app's own sign-in page (haszno.com/belepes, any language prefix) may read or change the saved sign-in. */
export function isSignInPage(url: string, appUrl: string): boolean {
  if (!isInternalUrl(url, appUrl)) return false
  const u = URL.parse(url)
  return u !== null && /^\/belepes\/?$/.test(stripLang(u.pathname))
}

export function createSavedLoginStore(file: string, safeStorage: SafeStorage, platform: NodeJS.Platform = process.platform): {
  get(): SavedLogin | null
  set(value: SavedLogin): boolean
  clear(): void
} {
  function canEncrypt(): boolean {
    if (!safeStorage.isEncryptionAvailable()) return false
    // Linux may "encrypt" with a public hardcoded key when no keyring is unlocked: never store a password then.
    // Fail closed: a Linux build that cannot name its backend is treated as having none.
    if (platform !== 'linux') return true
    const backend = safeStorage.getSelectedStorageBackend?.()
    return backend !== undefined && backend !== 'basic_text' && backend !== 'unknown'
  }
  return {
    get() {
      try {
        if (!canEncrypt()) return null
        const value: unknown = JSON.parse(safeStorage.decryptString(readFileSync(file)))
        return isSavedLogin(value) ? { email: value.email, password: value.password } : null
      } catch {
        return null
      }
    },
    set(value) {
      if (!isSavedLogin(value) || !canEncrypt()) return false
      const temp = `${file}.${randomUUID()}.tmp`
      try {
        writeFileSync(temp, safeStorage.encryptString(JSON.stringify({ email: value.email, password: value.password })), { mode: 0o600, flag: 'wx' })
        renameSync(temp, file)
        return true
      } catch {
        rmSync(temp, { force: true })
        return false
      }
    },
    clear() {
      rmSync(file, { force: true })
    }
  }
}

/** The e-mail + password of a sign-in request body (the page's own JSON POST to /api/auth/login), or null. */
export function parseLoginBody(uploadData: ReadonlyArray<{ bytes?: Buffer }> | undefined): SavedLogin | null {
  if (!uploadData?.length) return null
  try {
    const raw = Buffer.concat(uploadData.map((p) => p.bytes ?? Buffer.alloc(0)))
    if (raw.length > 4096) return null
    const value: unknown = JSON.parse(raw.toString('utf8'))
    if (typeof value !== 'object' || value === null) return null
    const v = value as Record<string, unknown>
    const login = { email: typeof v.email === 'string' ? v.email.trim() : '', password: v.password }
    return isSavedLogin(login) ? login : null
  } catch {
    return null
  }
}

/** Auto sign-in at start: only when the session is gone (false), the setting is not off and a saved login exists. */
/**
 * Automatic sign-in at startup: only when signed out, the setting is on, a pair is saved — and the user did not sign
 * out on purpose (`signedOut`): an explicit „Kijelentkezés” must not be undone by the next start (shared computers).
 */
export function shouldAutoLogin(i: {
  signedIn: boolean | null; setting: boolean | undefined; hasSaved: boolean; signedOut: boolean
  /** Locked by the auto-lock: never signs in by itself. */
  locked?: boolean
  /** „Touch ID kérése” is on and available: the prompt must not run inside startUrl's budget, so the button asks. */
  confirm?: boolean
}): boolean {
  return i.signedIn === false && i.setting !== false && i.hasSaved && !i.signedOut && !i.locked && !i.confirm
}

/** The confirm setting only counts where the OS can really prompt (macOS Touch ID); never faked elsewhere. */
export function confirmIsActive(setting: boolean, touchAvailable: boolean): boolean {
  return setting && touchAvailable
}

export type SavedSignInDecision = 'allow' | 'touch' | 'refuse'

/**
 * May the saved pair be used by the page's signIn()? Locked: only after Touch ID (refused when there is none).
 * Not locked: Touch ID first only when the setting is on and available.
 */
export function decideSavedSignIn(i: { locked: boolean; confirmSetting: boolean; touchAvailable: boolean }): SavedSignInDecision {
  if (i.locked) return i.touchAvailable ? 'touch' : 'refuse'
  return confirmIsActive(i.confirmSetting, i.touchAvailable) ? 'touch' : 'allow'
}

/** The page may learn the saved e-mail unless the saved sign-in is refused (locked without Touch ID). */
export function mayOfferSavedEmail(decision: SavedSignInDecision): boolean {
  return decision !== 'refuse'
}

/** After a decision: does a sign-in request go out? Cancelled / failed Touch ID → no. */
export function mayUseSavedPair(decision: SavedSignInDecision, touchPassed: boolean): boolean {
  return decision === 'allow' || (decision === 'touch' && touchPassed)
}

/** Idle time long enough to lock: setting on, signed in (known), not locked yet. */
export function shouldAutoLock(i: { minutes: number; idleSeconds: number; signedIn: boolean | null; locked: boolean }): boolean {
  return i.minutes > 0 && i.signedIn === true && !i.locked && Number.isFinite(i.idleSeconds) && i.idleSeconds >= i.minutes * 60
}

/**
 * Every endpoint that can finish a sign-in: password, the 2FA code step, passkey, and a new registration. Watching
 * only the password step would leave the signed-out and locked markers set for 2FA and passkey users.
 */
export const SIGN_IN_PATHS = ['/api/auth/login', '/api/auth/login/2fa', '/api/auth/passkeys/login/verify', '/api/auth/qr/exchange', '/api/auth/register'] as const

/**
 * A page sign-in answered 200 only completes the sign-in when the session really exists afterwards: an answer that
 * just asks for the 2FA code is a 200 too, and must clear neither the signed-out nor the locked marker.
 */
export function signInCompleted(status: number, signedInAfter: boolean | null): boolean {
  return status >= 200 && status < 300 && signedInAfter === true
}

/**
 * The lock itself, with everything it touches injected. The markers are written first (a crash half-way still
 * leaves the app locked); a failed logout request (offline) never stops the local cookie removal or the page change.
 */
export async function performLock(d: {
  setMarkers(): void
  logout(): Promise<void>
  removeSessionCookies(): Promise<void>
  afterSignedOut(): void
  showSignIn(): void
}): Promise<{ logoutFailed: boolean }> {
  d.setMarkers()
  let logoutFailed = false
  try { await d.logout() } catch { logoutFailed = true }
  try { await d.removeSessionCookies() } catch { /* best effort: the markers still keep the lock */ }
  d.afterSignedOut()
  d.showSignIn()
  return { logoutFailed }
}

/** Marker file „the user signed out on purpose”: written after a successful sign-out, removed by the next sign-in. */
export function createSignedOutMarker(file: string, fsx: { existsSync(f: string): boolean; writeFileSync(f: string, d: string, o: { mode: number }): void; rmSync(f: string, o: { force: boolean }): void }) {
  return {
    isSet: (): boolean => { try { return fsx.existsSync(file) } catch { return false } },
    set: (): void => { try { fsx.writeFileSync(file, new Date().toISOString(), { mode: 0o600 }) } catch { /* best effort */ } },
    clear: (): void => { try { fsx.rmSync(file, { force: true }) } catch { /* best effort */ } },
  }
}

export type SignInOutcome = 'ok' | 'two-factor' | 'rejected' | 'error'

/** What the API's answer to POST /api/auth/login means. Only a plain Me (numeric id) counts as signed in. */
export function classifySignIn(status: number, body: unknown): SignInOutcome {
  // Only 401 means „wrong e-mail or password” (the pair is deleted). A 403 can come from a proxy, a firewall or a
  // temporary restriction: the pair is kept and the sign-in page is shown.
  if (status === 401) return 'rejected'
  if (status === 403) return 'error'
  if (status !== 200) return 'error'
  const b = typeof body === 'object' && body !== null ? body as Record<string, unknown> : null
  if (!b) return 'error'
  if (Object.keys(b).some((k) => /two.?factor|2fa|mfa|totp|challenge/i.test(k))) return 'two-factor'
  return typeof b.id === 'number' && b.demo !== true ? 'ok' : 'error'
}

/** Remember / forget only for a sign-in the page announced in the last minute. */
export const ARM_MS = 60_000

/** The IPC gate: the main window's own top frame, and that frame is on the sign-in page. */
export function isTrustedSignInSender(e: { sender: unknown; senderFrame: { url: string } | null | undefined; mainFrame: unknown }, windowContents: unknown, appUrl: string): boolean {
  return windowContents != null && e.sender === windowContents && !!e.senderFrame && e.senderFrame === e.mainFrame && isSignInPage(e.senderFrame.url, appUrl)
}

/**
 * Remember / forget a sign-in the page announced: `arm` before the page's request, `before` for each sign-in request
 * (only those from the main window's top frame count), `completed` / `failed` when it ends. Stores only after a 200.
 */
export function createLoginCapture(store: { set(v: SavedLogin): boolean; clear(): void }, now: () => number = Date.now) {
  let armed: { keep: boolean; until: number } | null = null
  const pending = new Map<number, SavedLogin>()
  return {
    arm(keep: boolean) { armed = { keep, until: now() + ARM_MS } },
    before(id: number, fromOwnTopFrame: boolean, method: string, uploadData: ReadonlyArray<{ bytes?: Buffer }> | undefined) {
      if (!armed || armed.until <= now() || !fromOwnTopFrame || method !== 'POST') return
      const login = parseLoginBody(uploadData)
      if (login) pending.set(id, login)
    },
    completed(id: number, statusCode: number) {
      const login = pending.get(id)
      pending.delete(id)
      if (!login || !armed || statusCode !== 200) return
      const keep = armed.keep
      armed = null
      if (keep) store.set(login)
      else store.clear()
    },
    failed(id: number) { pending.delete(id) },
    pendingCount: () => pending.size
  }
}

/**
 * First start of a version with automatic sign-in: a pair saved by an older version (which had no signed-out marker)
 * may belong to someone who signed out on purpose. Signed out at that first start → treat it as an explicit sign-out
 * once, so updating never reopens an account; the next manual sign-in turns automatic sign-in on again.
 */
export function upgradeTreatsAsSignedOut(i: { firstRun: boolean; hasSaved: boolean; signedIn: boolean | null }): boolean {
  return i.firstRun && i.hasSaved && i.signedIn === false
}
