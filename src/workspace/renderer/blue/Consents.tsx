// „Mi hiányzik még?”: Claude Code's own questions that wait for the owner, all in one list. The button only opens terminals;
// the owner answers there.
import { useState } from 'react'
import type { ClaudeConsents } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { COLUMN } from './Conversation'
import { Btn } from './parts'
import { usePoll } from './poll'

export function Consents({ onOpen }: { onOpen: (projectIds: string[]) => void }) {
  /** undefined: not looked yet. null: Claude's settings cannot be read. */
  const [found, setFound] = useState<ClaudeConsents | null>()
  usePoll(() => api.consents().then(setFound, () => setFound(null)), 5000)
  if (found === undefined || (found && !found.folders.length)) return null
  const waiting = found ? found.folders.filter((f) => !found.signedIn || !f.trusted) : []
  // Signing in once serves every folder: until then one terminal is enough.
  const open = found?.signedIn ? waiting : waiting.slice(0, 1)

  return <section aria-label="Mi hiányzik még?" className={cx(COLUMN, 'max-h-[45%] shrink-0 overflow-y-auto pt-3')}>
    <div className="rounded-2xl bg-card px-4 py-3 ring-1 ring-border">
      <h2 className="text-sm font-semibold">Mi hiányzik még?</h2>
      {!found ? <p className="mt-1 text-muted-foreground">A Claude beállításait most nem sikerült elolvasni.</p>
        : !waiting.length ? <p className="mt-1 text-muted-foreground">Semmi: a Claude be van jelentkezve, és minden projektmappában megbízik.</p>
          : <>
            <p className="mt-1 text-muted-foreground">{found.signedIn ? 'A Claude be van jelentkezve.' : 'A Claude még nincs bejelentkezve.'} A kérdéseire a terminálban te válaszolsz.</p>
            <ul className="mt-2 divide-y divide-border">{found.folders.map((f) => <li key={f.projectId} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
              <bdi className="min-w-0 font-medium [overflow-wrap:anywhere]">{f.name}</bdi>
              <span className="text-xs text-muted-foreground">{f.trusted ? found.signedIn ? 'Rendben' : 'Bejelentkezés hiányzik' : 'Még nem bízik a mappában'}</span>
            </li>)}</ul>
            <Btn primary className="mt-2" onClick={() => onOpen(open.map((f) => f.projectId))}>Megnyitom mindet</Btn>
          </>}
    </div>
  </section>
}
