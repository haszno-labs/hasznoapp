// BLUE's page: the start screen, or the running team.
import { useEffect, useState } from 'react'
import type { BlueState } from '../../types'
import { api } from '../api'
import { errorText } from '../shell/ui'
import { Btn } from './parts'
import { Start } from './Start'
import { Team } from './Team'

export function BluePage() {
  const [state, setState] = useState<BlueState | null>(null)
  const [error, setError] = useState('')
  const fail = (err: unknown): void => setError(errorText(err))

  useEffect(() => {
    const load = (): void => void api.blue.state().then(setState, fail)
    load()
    // The key is made in the main window: look again when the owner comes back.
    window.addEventListener('focus', load)
    const off = api.blue.onState(setState)
    return () => { window.removeEventListener('focus', load); off() }
  }, [])

  return <section aria-label="BLUE" className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
    {error && <div role="alert" className="flex items-center gap-3 border-b border-border bg-destructive/15 px-4 py-2 text-destructive">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{error}</span><Btn onClick={() => setError('')}>Rendben</Btn></div>}
    {state ? state.run && !state.starting ? <Team state={state} run={state.run} onError={fail} /> : <Start state={state} onError={fail} />
      : !error && <p role="status" className="p-6 text-muted-foreground">BLUE betöltése…</p>}
  </section>
}
