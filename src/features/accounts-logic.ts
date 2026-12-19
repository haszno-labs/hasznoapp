// Several Haszno accounts in one app, pure part (no electron import; unit tested under plain node).
// Switching swaps the window's session cookie: the cookie of the account left behind is kept encrypted with the OS
// keyring, so coming back needs no password, 2FA code or passkey. Only accounts the user added or switched away from
// are kept. Signing out, or removing an account here, ends its session on the server.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import type { SafeStorage } from './saved-login-logic'

export const MAX_ACCOUNTS = 5

export interface Account { id: number; email: string; shopName: string }
/** `expires` (seconds) is missing for a session that must not outlive the app: such a cookie is never written to disk. */
export interface SessionCookie { value: string; expires?: number }
export interface StoredAccount extends Account { cookie: SessionCookie }

/** The signed-in account from GET /api/auth/me; false = signed out, null = unknown (offline, server error). */
export function readAccount(status: number, body: unknown): Account | false | null {
  if (status === 401) return false
  if (status !== 200 || typeof body !== 'object' || body === null) return null
  const b = body as Record<string, unknown>
  if (b.demo === true || typeof b.id !== 'number') return false
  return { id: b.id, email: typeof b.email === 'string' ? b.email : '', shopName: typeof b.shopName === 'string' ? b.shopName : '' }
}

function isStored(v: unknown): v is StoredAccount {
  if (typeof v !== 'object' || v === null) return false
  const a = v as Record<string, unknown>
  const c = a.cookie as Record<string, unknown> | null | undefined
  return Number.isInteger(a.id) && typeof a.email === 'string' && typeof a.shopName === 'string' &&
    typeof c === 'object' && c !== null && typeof c.value === 'string' && /^[!#-+\--:<-[\]-~]{1,4096}$/.test(c.value) &&
    (c.expires === undefined || typeof c.expires === 'number')
}

export function createAccountStore(file: string, safeStorage: SafeStorage, platform: NodeJS.Platform = process.platform, now: () => number = Date.now) {
  function canEncrypt(): boolean {
    if (!safeStorage.isEncryptionAvailable()) return false
    if (platform !== 'linux') return true
    const backend = safeStorage.getSelectedStorageBackend?.()
    return backend !== undefined && backend !== 'basic_text' && backend !== 'unknown'
  }
  let cache: StoredAccount[] | null = null
  const alive = (a: StoredAccount) => a.cookie.expires === undefined || a.cookie.expires * 1000 > now()
  function all(): StoredAccount[] {
    if (!cache) {
      try {
        const v: unknown = canEncrypt() ? JSON.parse(safeStorage.decryptString(readFileSync(file))) : []
        cache = Array.isArray(v) ? v.filter(isStored).slice(0, MAX_ACCOUNTS + 1) : []
      } catch {
        cache = []
      }
    }
    return cache.filter(alive)
  }
  function save(next: StoredAccount[]): void {
    cache = next
    const lasting = next.filter((a) => a.cookie.expires !== undefined)
    if (!lasting.length || !canEncrypt()) return rmSync(file, { force: true })
    const temp = `${file}.${randomUUID()}.tmp`
    try {
      writeFileSync(temp, safeStorage.encryptString(JSON.stringify(lasting)), { mode: 0o600, flag: 'wx' })
      renameSync(temp, file)
    } catch {
      rmSync(temp, { force: true })
    }
  }
  return {
    all,
    get: (id: number) => all().find((a) => a.id === id) ?? null,
    /**
     * False when the list is full: the caller must then not give up the session it wanted to keep.
     * `opening`: the kept account that is about to be opened; it makes room for this one.
     */
    put(a: StoredAccount, opening?: number): boolean {
      const rest = all().filter((x) => x.id !== a.id)
      if (!isStored(a) || rest.filter((x) => x.id !== opening).length >= MAX_ACCOUNTS) return false
      save([...rest, a])
      return true
    },
    remove: (id: number) => save(all().filter((a) => a.id !== id)),
  }
}

export interface AccountDeps {
  store: ReturnType<typeof createAccountStore>
  me(): Promise<Account | false | null>
  getCookie(): Promise<SessionCookie | null>
  setCookie(c: SessionCookie): Promise<void>
  removeCookie(): Promise<void>
  /** Leaves the current page so nothing on it can write with the next account's session; false = the page refused. */
  leavePage(): Promise<boolean>
  /** Cached answers of the previous account. */
  clearCaches(): Promise<void>
  /** Ends one kept session on the server; rejects when that could not be confirmed. */
  revoke(c: SessionCookie): Promise<void>
  /** Locked app / „Touch ID kérése”: may a kept session be opened now? */
  allowed(): Promise<boolean>
  /** `signedIn`: the app's page of the new account; otherwise the sign-in page. */
  show(page: 'app' | 'sign-in' | 'back'): void
  /** Another account (or none) is signed in now. */
  changed(account: Account | null): void
}

export type SwitchResult = 'ok' | 'sign-in' | 'busy' | 'refused' | 'offline' | 'unsaved' | 'full'

export function createAccounts(d: AccountDeps) {
  let active: Account | null = null
  let busy = false
  /** Signed out while a switch was under way: the account whose session is gone. */
  let left: number | null = null

  function setActive(next: Account | null): void {
    const other = active?.id !== next?.id
    active = next
    if (other) d.changed(next)
  }

  /** Asks the server who is signed in (null: nobody, unknown, or a switch is under way). Called at start and after every sign-in. */
  async function sync(): Promise<Account | null> {
    if (busy) return null
    const me = await d.me()
    if (busy || me === null) return null
    setActive(me || null)
    return active
  }

  /** Puts the current session away. 'ok' also when nobody is signed in. */
  async function stash(opening?: number): Promise<'ok' | 'offline' | 'full'> {
    const me = await d.me()
    if (me === null) return 'offline'
    const cookie = me && await d.getCookie()
    return !me || !cookie || d.store.put({ ...me, cookie }, opening) ? 'ok' : 'full'
  }

  async function exclusive(run: () => Promise<SwitchResult>): Promise<SwitchResult> {
    if (busy) return 'busy'
    busy = true
    try { return await run() } finally {
      busy = false
      if (left !== null) {
        d.store.remove(left)
        if (active?.id === left) setActive(null)
        left = null
      }
    }
  }

  /** Leaves the page and swaps the session; when a step fails, the previous session and page come back. */
  async function leaving(swap: () => Promise<SwitchResult>): Promise<SwitchResult> {
    const before = await d.getCookie()
    if (!(await d.leavePage())) return 'unsaved'
    try {
      return await swap()
    } catch {
      try { await (before ? d.setCookie(before) : d.removeCookie()) } finally { d.show('back') }
      return 'offline'
    }
  }

  return {
    sync,
    active: () => active,
    /** The signed-in account first, then the kept ones. */
    list(): Account[] {
      const rest = d.store.all().filter((a) => a.id !== active?.id).map(({ id, email, shopName }) => ({ id, email, shopName }))
      return active ? [active, ...rest] : rest
    },
    switchTo: (id: number) => exclusive(async () => {
      if (id === active?.id) return 'ok'
      const target = d.store.get(id)
      if (!target) return 'sign-in'
      if (!(await d.allowed())) return 'refused'
      const kept = await stash(id)
      if (kept !== 'ok') return kept
      return leaving(async () => {
        await d.setCookie(target.cookie)
        const me = await d.me()
        if (me === null) throw new Error('offline')
        await d.clearCaches()
        if (!me || me.id !== id) {
          // Ended meanwhile (password change, signed out from another device, expired).
          await d.removeCookie()
          d.store.remove(id)
          setActive(null)
          d.show('sign-in')
          return 'sign-in'
        }
        // The window holds this session now; it is put away again when the user leaves it.
        d.store.remove(id)
        setActive(me)
        d.show('app')
        return 'ok'
      })
    }),
    /** Keeps the current account and opens the sign-in page for another one. */
    addAnother: () => exclusive(async () => {
      const kept = await stash()
      if (kept !== 'ok') return kept
      return leaving(async () => {
        await d.removeCookie()
        await d.clearCaches()
        setActive(null)
        d.show('sign-in')
        return 'ok'
      })
    }),
    /** Forgets a kept account and ends its session. The signed-in account leaves with „Kijelentkezés”. */
    async remove(id: number): Promise<boolean> {
      const a = d.store.get(id)
      if (!a || id === active?.id) return true
      // Kept until the server confirmed, so a failed attempt can be repeated.
      try { await d.revoke(a.cookie) } catch { return false }
      d.store.remove(id)
      return true
    },
    /** The window signed out: its session is gone on the server, so it must not stay in the list. */
    signedOut(): void {
      if (busy) { left = active?.id ?? null; return }
      if (active) d.store.remove(active.id)
      setActive(null)
    },
  }
}

/**
 * The agent's key belongs to one account. `agent-token.enc` is always the signed-in account's key; the keys of the
 * others wait in `agent-token-<id>.enc`. A key whose owner was never
 * recorded could belong to anybody who used the app before, so it is dropped and the app has to be paired again.
 */
export function adoptAgentToken(userData: string, id: number): void {
  const main = path.join(userData, 'agent-token.enc')
  const ownerFile = path.join(userData, 'agent-token.owner')
  const of = (n: number) => path.join(userData, `agent-token-${n}.enc`)
  let owner: number | null = null
  try {
    const n = Number(readFileSync(ownerFile, 'utf8'))
    if (Number.isInteger(n) && n > 0) owner = n
  } catch { /* first run */ }
  if (owner === null) rmSync(main, { force: true })
  else if (owner !== id && existsSync(main)) renameSync(main, of(owner))
  // Written before the new key is put in place: stopping in between leaves the key waiting, never misfiled.
  writeFileSync(ownerFile, String(id), { mode: 0o600 })
  if (!existsSync(main) && existsSync(of(id))) renameSync(of(id), main)
}
