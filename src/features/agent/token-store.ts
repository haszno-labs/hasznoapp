import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { isPairResult } from './pairing'
import type { PairResult } from './types'

interface SafeStorage {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(value: Buffer): string
  getSelectedStorageBackend?(): string
}

const keyringError = 'A rendszer kulcstartója nem érhető el. Oldd fel vagy állítsd be, majd próbáld újra a párosítást.'

export function createTokenStore(file: string, safeStorage: SafeStorage, withheld: () => boolean = () => false): {
  get(): PairResult | null
  set(value: PairResult): void
  clear(): void
} {
  function canEncrypt(): boolean {
    if (!safeStorage.isEncryptionAvailable()) return false
    // Electron may report encryption available even when Linux falls back to a public hardcoded key.
    const backend = process.platform === 'linux' ? safeStorage.getSelectedStorageBackend?.() : undefined
    return backend !== 'basic_text' && backend !== 'unknown'
  }

  return {
    get() {
      try {
        if (withheld() || !canEncrypt()) return null
        const value: unknown = JSON.parse(safeStorage.decryptString(readFileSync(file)))
        if (!isPairResult(value)) return null
        if (value.expiresAt !== null && Date.parse(value.expiresAt) <= Date.now()) return null
        return value
      } catch {
        return null
      }
    },
    set(value) {
      let encrypted: Buffer
      try {
        if (!canEncrypt()) throw new Error(keyringError)
        encrypted = safeStorage.encryptString(JSON.stringify(value))
      } catch {
        throw new Error(keyringError)
      }

      const temp = `${file}.${randomUUID()}.tmp`
      try {
        writeFileSync(temp, encrypted, { mode: 0o600, flag: 'wx' })
        renameSync(temp, file)
      } catch {
        rmSync(temp, { force: true })
        throw new Error('Nem sikerült menteni a Haszno-kulcsot. Próbáld újra a párosítást.')
      }
    },
    clear() {
      rmSync(file, { force: true })
    }
  }
}
