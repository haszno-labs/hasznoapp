// The credits of whoever is signed in in the main window. Asked with that window's session, as its own menu does; no key is involved.
import { parseCredits, type CreditState } from '../credits'
import type { WorkspaceMainContext } from '../types'

export const CREDIT_PAGE = '/app/api-egyenleg'
/** Agents that stop one after the other do not ask again each time. */
const FRESH_MS = 10_000

export interface CreditsDeps {
  /** A GET on haszno.com with the main window's session. */
  get(path: string): Promise<Response>
  /** Shows a page of haszno.com in the main window. */
  openPage(path: string): void
  onAccountChange(listener: () => void): () => void
  now?(): number
}

/** null: nobody is signed in, or this member may not see the shop's credits. A failure rejects, and the screen keeps its last number. */
export function installCredits(main: Pick<WorkspaceMainContext, 'handle' | 'send'>, deps: CreditsDeps): { dispose(): void } {
  const now = deps.now ?? Date.now
  let cache: { at: number; credits: Promise<CreditState | null> } | null = null
  const load = async (): Promise<CreditState | null> => {
    const res = await deps.get('/api/blue/cloud/credits')
    if ([401, 403, 404].includes(res.status)) return null
    if (!res.ok) throw new Error('A kredited most nem olvasható.')
    return parseCredits(await res.json())
  }
  main.handle('credits.get', async (refresh) => {
    for (;;) {
      if (!cache || refresh === true || now() - cache.at >= FRESH_MS) cache = { at: now(), credits: load() }
      const mine = cache
      refresh = false
      try {
        const credits = await mine.credits
        // Another account signed in meanwhile, or a newer question: this answer is nobody's any more.
        if (cache === mine) return credits
      } catch (err) {
        if (cache === mine) { cache = null; throw err }
      }
    }
  })
  main.handle('credits.open', () => deps.openPage(CREDIT_PAGE))
  return { dispose: deps.onAccountChange(() => { cache = null; main.send('credits.changed') }) }
}
