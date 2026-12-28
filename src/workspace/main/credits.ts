// The credits of whoever is signed in in the main window. Asked with that window's session, as its own menu does; no key is involved.
import { parseCredits, type CreditState } from '../credits'
import type { WorkspaceMainContext } from '../types'

export const CREDIT_PAGE = '/app/api-egyenleg'
/** The same as on the website. The window asks at every focus and whenever an agent stops; a click asks at once. */
const FRESH_MS = 30_000

export interface CreditsDeps {
  /** A GET on haszno.com with the main window's session. */
  get(path: string): Promise<Response>
  /** Shows a page of haszno.com in the main window. */
  openPage(path: string): void
  onAccountChange(listener: () => void): () => void
  /** The main window loaded a page anew: so it does when its user goes to another shop of the same account, and credits belong to the shop. */
  onPageLoad(listener: () => void): () => void
  now?(): number
}

/** null: nobody is signed in, or this member may not see the shop's credits. A failure rejects, and the screen keeps its last number. */
export function installCredits(main: Pick<WorkspaceMainContext, 'handle' | 'send'>, deps: CreditsDeps): { /** Some have just been spent. */ refresh(): void; dispose(): void } {
  const now = deps.now ?? Date.now
  let cache: { at: number; credits: Promise<CreditState | null> } | null = null
  /** Goes up when what is asked for may be another shop's. */
  let owner = 0
  const load = async (): Promise<CreditState | null> => {
    const res = await deps.get('/api/blue/cloud/credits')
    if ([401, 403, 404].includes(res.status)) return null
    if (!res.ok) throw new Error('A kredited most nem olvasható.')
    return parseCredits(await res.json())
  }
  main.handle('credits.get', async (refresh) => {
    for (let fresh = refresh === true; ; fresh = false) {
      const mine = owner
      // A failure is kept as long, so that a server in trouble is not asked again and again.
      if (!cache || fresh || now() - cache.at >= FRESH_MS) cache = { at: now(), credits: load() }
      try {
        const credits = await cache.credits
        if (mine === owner) return credits
      } catch (err) {
        if (mine === owner) throw err
      }
    }
  })
  main.handle('credits.open', () => deps.openPage(CREDIT_PAGE))
  const drop = (other: boolean) => (): void => { owner++; cache = null; main.send('credits.changed', other) }
  const off = [deps.onAccountChange(drop(true)), deps.onPageLoad(drop(false))]
  return { refresh: drop(false), dispose: () => { for (const f of off) f() } }
}
