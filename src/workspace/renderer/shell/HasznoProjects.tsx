import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Link2, Plus } from 'lucide-react'
import type { HasznoRepos } from '../../types'
import { api } from '../api'
import { Btn } from '../blue/parts'
import { Turning } from '../blue/marks'
import { Button } from './ui'

const AGAIN_MS = 60_000

/** The webshop repositories linked in Haszno that are not among the projects yet. `onAdded` runs when the list grew. */
export function useHasznoProjects(count: number | null, onAdded: () => Promise<void>, fail: (err: unknown) => void) {
  const [found, setFound] = useState<HasznoRepos | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const last = useRef(0)
  const added = useRef(onAdded)
  added.current = onAdded

  const look = useCallback(async () => {
    last.current = Date.now()
    try {
      const next = await api.projects.haszno()
      // Signed out or offline: ask again as soon as the owner comes back to this window.
      if (next.state !== 'ok') last.current = 0
      await added.current()
      setFound(next)
    } catch { last.current = 0; setFound({ state: 'failed', repos: [] }) }
  }, [])
  const ready = count !== null
  // Also after a project was added or taken off the list by hand.
  useEffect(() => { if (ready) void look() }, [ready, count, look])
  useEffect(() => {
    const again = (): void => { if (ready && Date.now() - last.current > AGAIN_MS) void look() }
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [ready, look])

  const add = async (names: string[]): Promise<void> => {
    try {
      for (const name of names) {
        setBusy(name)
        await api.projects.addHaszno(name)
        await added.current()
      }
    } catch (err) { fail(err) } finally {
      setBusy(null)
      await look()
    }
  }
  return { found, busy, add }
}

export function HasznoProjects({ found, busy, add, empty }: ReturnType<typeof useHasznoProjects> & { empty?: boolean }) {
  // Right after the last project was taken off, the old answer has nothing to show yet.
  if (!found || (found.state === 'ok' && found.linked !== 0 && found.repos.length === 0)) return empty ? <p role="status" className="mt-4 flex w-full items-center justify-center gap-2 text-muted-foreground"><Turning className="size-4" />Webshopprojektek keresése a Hasznóban…</p> : null
  if (found.repos.length === 0) {
    if (!empty) return null
    const text = found.state === 'signed-out' ? 'Jelentkezz be a Haszno ablakában, és a webshopjaid projektjei itt maguktól megjelennek.'
      : found.state === 'not-owner' ? 'A webshopok projektjeit csak a bolt tulajdonosa kérheti le a Hasznóból.'
        : found.state === 'failed' ? 'A Hasznóból most nem sikerült lekérni a webshopjaid projektjeit. Ha visszatérsz ebbe az ablakba, újra megpróbáljuk.'
          : 'Még nincs GitHub-tároló kötve a webshopjaidhoz a Hasznóban.'
    return <div className="mt-4 flex w-full max-w-sm flex-col items-center gap-3 text-center text-muted-foreground">
      <p>{text}</p>
      {found.state === 'ok' && <Btn onClick={() => void api.projects.linkHaszno()}><Link2 />Összekötés a Hasznóban</Btn>}
    </div>
  }
  return <section aria-label="Webshopjaid a Hasznóból" className={empty ? 'mt-4 w-full max-w-sm rounded-2xl bg-card p-3 text-left ring-1 ring-border' : 'mt-1 border-t border-border pt-2'}>
    <header className="flex h-8 items-center gap-2 pl-1.5">
      <h3 className="min-w-0 flex-1 truncate font-medium text-muted-foreground">Webshopjaid a Hasznóból</h3>
      {found.repos.length > 1 && <Button disabled={busy !== null} className="h-7! rounded-full! bg-foreground/10! px-3 hover:bg-foreground/15! disabled:opacity-60" onClick={() => void add(found.repos.map((r) => r.fullName))}>Mind</Button>}
    </header>
    <ul>
      {found.repos.map(({ fullName, here }) => {
        const label = `${fullName} ${here ? 'hozzáadása' : 'letöltése'}${busy === fullName ? ' folyamatban' : ''}`
        return <li key={fullName} className="flex h-9 items-center gap-2 pl-1.5">
          <span className="min-w-0 flex-1 truncate" title={fullName}>{fullName.split('/')[1]}</span>
          <Button disabled={busy !== null} aria-label={label} title={label} className="h-7! rounded-full! bg-foreground/10! px-3 hover:bg-foreground/15! disabled:opacity-60" onClick={() => void add([fullName])}>
            {busy === fullName ? <><Turning className="size-4" />{here ? 'Hozzáadás…' : 'Letöltés…'}</>
              : here ? <><Plus />Hozzáadás</> : <><Download />Letöltés</>}
          </Button>
        </li>
      })}
    </ul>
    {found.repos.some((r) => !r.here) && <p className="px-1.5 pt-1 text-xs text-muted-foreground">A letöltött projektek a saját mappád Haszno mappájába kerülnek.</p>}
  </section>
}
