// The folders of the runs, one for each. Whatever goes wrong while they are cleared away, the owner's next message still goes out.
import { readdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import * as path from 'node:path'

export function createRunFolders(dir: string, log: (message: string, err?: unknown) => void, remove: typeof rm = (...a) => rm(...a)) {
  /** Never throws. A program of the run may still write there for a moment, so it is tried again; what stays goes with the next sweep. */
  const clear = async (id: string): Promise<void> => {
    try { await remove(path.join(dir, id), { recursive: true, force: true, maxRetries: 4, retryDelay: 50 }) } catch (err) { log('blue: run folder', err) }
  }
  return {
    /** When a run ends and when the app starts: every folder but the one of the run that goes on. What could not go last time is tried again. */
    async sweep(live: string | null): Promise<void> {
      let names: string[]
      try { names = readdirSync(dir) } catch { return } // none yet
      for (const name of names) if (name !== live) await clear(name)
    }
  }
}
