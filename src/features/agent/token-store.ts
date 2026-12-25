import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFileSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { isPairResult } from './pairing'
import type { PairResult } from './types'

interface SafeStorage {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
  getSelectedStorageBackend?(): string
}

const keyringError = 'A rendszer kulcstartója nem érhető el. Oldd fel vagy állítsd be, majd próbáld újra a párosítást.'

/** Whose key it is, as Haszno says. */
export interface Who { user: number; shop: number }
/** The name under which BLUE files what it keeps for an account; it stays when the same account and shop get a new key. */
interface Home extends Who { data: string }
/** What is left of a refused key. lost: nobody knew whose it was, so what was filed under it is not found again. */
interface Note { refused: true; homes: Home[]; lost?: true }
/** The encrypted file: the key, and what outlives it. */
interface Stored extends PairResult {
  data?: string
  /** What the owner allowed the phone was allowed for this. Another one after a refused key: the phone must be let in anew. */
  trust?: string
  who?: Who
  homes?: Home[]
  /** The last word about the key was a 401 without a reason: once its time is over it is not renewed without a click. */
  doubt?: true
  /** Haszno called it expired, whatever expiresAt says; a good answer takes that back. */
  over?: true
}
/** none: never paired. expired: may be renewed as ever. refused: only a click connects again. unreadable: nobody knows, so a click too. */
export type KeyStatus = 'locked' | 'none' | 'key' | 'expired' | 'refused' | 'unreadable'

const HOMES_MAX = 10
/** So many copies of unreadable key files are kept. */
const COPIES_MAX = 3
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isHome = (v: unknown): v is Home => {
  const h = v as Partial<Home> | null
  return !!h && isNumber(h.user) && isNumber(h.shop) && typeof h.data === 'string' && /^[0-9a-f]{32}$/.test(h.data)
}
/** As BLUE has always named an account: by its key. */
const nameOf = (token: string): string => createHash('sha256').update(token).digest('hex').slice(0, 32)

export function createTokenStore(file: string, safeStorage: SafeStorage, withheld: () => boolean = () => false): {
  get(): PairResult | null
  /** who: whose key it is; what was filed for the same account and shop is found again. trusted: it takes the place of a key that still worked. */
  set(value: PairResult, o?: { who?: Who | null; trusted?: boolean }): void
  clear(): void
  status(): KeyStatus
  /** The stored key, also an expired one; null while it must not be used. */
  stored(): string | null
  who(): Who | null
  /** Haszno has withdrawn exactly this key: it is forgotten, and only a note stays. False when another key is stored by now. */
  refuse(token: string): boolean
  /** Haszno says that this key is over its time, whatever the clock here says. */
  expire(token: string): boolean
  /** Haszno takes the key. */
  sure(token: string, who?: Who | null): void
  /** A 401 without a reason. */
  doubt(token: string): void
  /** What BLUE keeps would be found again with a new key of the same account and shop. */
  keeps(): boolean
  /** The names of the key for BLUE's data and for what the phone was allowed. */
  names(token: string): { data: string; trust: string }
} {
  /** For when the disk did not take the note, or the key waits in another account's file: none of these is used again. */
  const dead = new Set<string>(), over = new Set<string>()
  const names = new Map<string, { data: string; trust: string }>()

  function canEncrypt(): boolean {
    if (!safeStorage.isEncryptionAvailable()) return false
    // Electron may report encryption available even when Linux falls back to a public hardcoded key.
    const backend = process.platform === 'linux' ? safeStorage.getSelectedStorageBackend?.() : undefined
    return backend !== 'basic_text' && backend !== 'unknown'
  }
  /** The note of a refused key holds no secret and is plain text, so that it can be read without the keychain. */
  function note(raw: Buffer): Note | null {
    try {
      const v = JSON.parse(raw.toString('utf8')) as { refused?: unknown; homes?: unknown; lost?: unknown } | null
      return v?.refused === true ? { refused: true, homes: Array.isArray(v.homes) ? v.homes.filter(isHome) : [], ...(v.lost === true ? { lost: true } : {}) } : null
    } catch { return null }
  }
  function read(): Stored | Note | 'none' | 'unreadable' {
    let raw: Buffer
    try { raw = readFileSync(file) } catch (err) { return (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'none' : 'unreadable' }
    const refused = note(raw)
    if (refused) return refused
    try {
      const value: unknown = canEncrypt() ? JSON.parse(safeStorage.decryptString(raw)) : null
      if (!isPairResult(value)) return 'unreadable'
      const s = value as Stored
      const data = typeof s.data === 'string' ? s.data : nameOf(s.token)
      names.set(s.token, { data, trust: typeof s.trust === 'string' ? s.trust : data })
      return s
    } catch { return 'unreadable' }
  }
  const key = (): Stored | null => { const s = read(); return typeof s === 'object' && 'token' in s ? s : null }
  const ended = (s: Stored): boolean => !!s.over || over.has(s.token) || (s.expiresAt !== null && Date.parse(s.expiresAt) <= Date.now())
  const homesOf = (): Home[] => {
    const s = read()
    if (typeof s === 'string') return []
    const homes = (Array.isArray(s.homes) ? s.homes : []).filter(isHome)
    if (!('token' in s) || !s.who) return homes
    const { user, shop } = s.who
    return [...homes.filter((h) => h.user !== user || h.shop !== shop), { user, shop, data: names.get(s.token)!.data }].slice(-HOMES_MAX)
  }
  function write(content: Buffer | string): void {
    const temp = `${file}.${randomUUID()}.tmp`
    try {
      writeFileSync(temp, content, { mode: 0o600, flag: 'wx' })
      renameSync(temp, file)
    } catch (err) {
      rmSync(temp, { force: true })
      throw err
    }
  }
  /** Perhaps the keychain gives it out one day: what it names is not to be lost with it. Gives what undoes it. A file that
   *  can be neither copied nor moved is no reason to go on without a key. */
  function putAside(): () => void {
    const aside = `${file}.unreadable-${Date.now()}`
    try { copyFileSync(file, aside, constants.COPYFILE_EXCL); return () => rmSync(aside, { force: true }) } catch { /* moved then */ }
    try { renameSync(file, aside); return () => renameSync(aside, file) } catch { return () => undefined }
  }
  function dropOldCopies(): void {
    try {
      const start = `${basename(file)}.unreadable-`
      const copies = readdirSync(dirname(file)).filter((n) => n.startsWith(start) && /^\d+$/.test(n.slice(start.length)))
      copies.sort((a, b) => Number(b.slice(start.length)) - Number(a.slice(start.length)))
      for (const n of copies.slice(COPIES_MAX)) rmSync(join(dirname(file), n), { force: true })
    } catch { /* the next time */ }
  }
  function encrypted(value: Stored): Buffer {
    try {
      if (!canEncrypt()) throw new Error(keyringError)
      return safeStorage.encryptString(JSON.stringify(value))
    } catch {
      throw new Error(keyringError)
    }
  }
  /** False when this key is not the stored one any more; a disk that takes nothing is no reason to stop. */
  function change(token: string, to: (old: Stored) => Stored): boolean {
    const s = key()
    if (s?.token !== token) return false
    const next = to(s)
    if (next !== s) try { write(encrypted(next)) } catch { /* the caller remembers it until the app closes */ }
    return true
  }

  return {
    get() {
      if (withheld()) return null
      const s = key()
      if (!s || dead.has(s.token) || ended(s)) return null
      const { token, scope, expiresAt, shopName, chosen } = s
      return { token, scope, expiresAt, shopName, ...(chosen ? { chosen } : {}) }
    },
    set(value, { who = null, trusted = false } = {}) {
      const before = key()
      const homes = homesOf()
      const own = nameOf(value.token)
      const data = (who && homes.find((h) => h.user === who.user && h.shop === who.shop)?.data) ?? own
      const old = before && names.get(before.token)!
      const trust = trusted && old?.data === data ? old.trust : own
      // One step on the disk: before it everything is as it was, after it the new key has the old name.
      const content = encrypted({ ...value, data, trust, homes, ...(who ? { who } : {}) })
      const back = read() === 'unreadable' ? putAside() : null
      try {
        write(content)
      } catch {
        try { back?.() } catch { /* it stays beside */ }
        throw new Error('Nem sikerült menteni a Haszno-kulcsot. Próbáld újra a párosítást.')
      }
      if (back) dropOldCopies()
      names.set(value.token, { data, trust })
    },
    clear() {
      rmSync(file, { force: true })
    },
    status() {
      if (withheld()) return 'locked'
      const s = read()
      if (typeof s === 'string') return s
      if (!('token' in s) || dead.has(s.token)) return 'refused'
      if (!ended(s)) return 'key'
      return s.doubt ? 'refused' : 'expired'
    },
    stored() {
      const s = withheld() ? null : key()
      return s && !dead.has(s.token) ? s.token : null
    },
    who: () => key()?.who ?? null,
    refuse(token) {
      dead.add(token)
      if (key()?.token !== token) return false
      // In the key's own place, so that the note goes with the account when another one signs in.
      try { write(JSON.stringify({ refused: true, homes: homesOf(), ...(key()?.who ? {} : { lost: true }) } satisfies Note)) } catch { /* `dead` holds until the app closes; then Haszno refuses it again */ }
      return true
    },
    expire(token) {
      over.add(token)
      return change(token, ({ doubt: _doubt, ...s }) => ({ ...s, over: true }))
    },
    sure(token, who) {
      over.delete(token)
      change(token, (s) => {
        const known = !who || (s.who?.user === who.user && s.who.shop === who.shop)
        if (known && !s.doubt && !s.over) return s
        const { doubt: _doubt, over: _over, ...rest } = s
        return { ...rest, ...(who ? { who } : {}) }
      })
    },
    doubt(token) {
      change(token, (s) => s.doubt ? s : { ...s, doubt: true })
    },
    keeps() {
      const s = read()
      if (typeof s === 'string') return s === 'none'
      return 'token' in s ? !!s.who : !s.lost
    },
    names(token) {
      if (!names.has(token)) read()
      return names.get(token) ?? { data: nameOf(token), trust: nameOf(token) }
    }
  }
}
