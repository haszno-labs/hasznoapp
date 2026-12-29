import { useRef, useState } from 'react'
import type { AgentLoginState } from '../../types'
import { api } from '../api'
import { ClaudeLogo } from '../shell/PayerLogos'
import { Btn, type OnError } from './parts'
import { usePoll } from './poll'

export function ClaudeSignin({ onError }: { onError: OnError }) {
  const [state, setState] = useState<AgentLoginState>({ phase: 'idle' })
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const code = useRef<HTMLInputElement>(null)
  const active = state.phase === 'opening' || state.phase === 'waiting' || state.phase === 'checking'
  const attempt = active ? state.attempt : undefined
  const generation = useRef(0)
  usePoll(async () => {
    const mine = generation.current
    try {
      const next = await api.blue.signinState(attempt)
      if (mine !== generation.current) return
      setState(old => {
        if (old.phase === 'waiting' && next.phase === 'waiting' && old.url === next.url) return old
        if (old.phase === 'failed' && next.phase === 'failed' && !next.message) return old
        return { ...next, attempt }
      })
    } catch (err) { onError(err) }
  }, busy ? null : 750)
  const act = (request: Promise<AgentLoginState>): void => {
    generation.current++
    setCopied(false)
    setBusy(true)
    void request.then(next => {
      generation.current++
      setState(active && next.phase !== 'idle' ? { ...next, attempt } : next)
    }, onError).finally(() => setBusy(false))
  }
  return <div className="space-y-2 rounded-2xl bg-card px-4 py-3 ring-1 ring-border motion-safe:animate-rise">
    <div className="flex flex-wrap items-center gap-3">
      <ClaudeLogo className="size-6" />
      <h2 className="flex-1 text-read font-semibold">A Claude Code kijelentkezett</h2>
      {active ? attempt && <Btn disabled={busy} onClick={() => act(api.blue.signinCancel(attempt))}>Mégse</Btn>
        : <Btn primary disabled={busy} onClick={() => act(api.blue.signin())}>Belépés</Btn>}
    </div>
    <p role="status" className="text-muted-foreground">{active && !attempt ? 'Egy másik ablakban már folyamatban van a belépés.'
      : state.phase === 'opening' ? 'Megnyitom a böngészőt…' : state.phase === 'checking' ? 'Ellenőrzöm a belépést…'
      : state.phase === 'waiting' ? state.message ?? 'Lépj be a böngésződben. Ha nem nyílt meg, másold be ezt a linket.'
      : state.phase === 'failed' && state.message ? state.message : 'Lépj be újra, hogy BLUE folytathassa a munkát.'}</p>
    {attempt && state.phase === 'waiting' && <>
      {state.url && <Btn onClick={() => void navigator.clipboard.writeText(state.url!).then(() => setCopied(true), onError)}>
        {copied ? 'Kimásolva' : 'Belépési link másolása'}
      </Btn>}
      <form className="flex items-center gap-2" onSubmit={(event) => {
        event.preventDefault()
        if (busy || !code.current?.value) return
        act(api.blue.signinCode(attempt, code.current.value))
        code.current.value = ''
      }}>
        <input ref={code} type="password" autoComplete="off" maxLength={4096} required aria-label="Belépési kód" placeholder="Ha kaptál kódot, másold ide"
          className="min-h-11 min-w-0 flex-1 rounded-xl bg-background px-3 ring-1 ring-input" />
        <Btn type="submit" primary disabled={busy}>Kód elküldése</Btn>
      </form>
    </>}
  </div>
}
