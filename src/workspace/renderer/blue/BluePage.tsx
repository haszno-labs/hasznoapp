// BLUE's page: the sidebar and one reading column — the start screen, the running team or an earlier conversation.
import { useEffect, useRef, useState } from 'react'
import type { BlueShop, BlueState } from '../../types'
import { api } from '../api'
import { Modal, errorText } from '../shell/ui'
import { Past } from './Conversation'
import { Machine } from './Machine'
import { Btn } from './parts'
import { Settings } from './Settings'
import { Side } from './Side'
import { Start } from './Start'
import { Team, type Tab } from './Team'

const PANELS_KEY = 'blue.panels'
const savedTab = (): Tab => { try { return localStorage.getItem(PANELS_KEY) === '1' ? 'panels' : 'chat' } catch { return 'chat' } }

export function BluePage() {
  const [state, setState] = useState<BlueState | null>(null)
  const [error, setError] = useState('')
  const [shops, setShops] = useState<BlueShop[]>([])
  const [shop, setShop] = useState('')
  const [goal, setGoal] = useState('')
  const [fresh, setFresh] = useState(0)
  const [tab, setTabState] = useState<Tab>(savedTab)
  const [pastId, setPastId] = useState<string | null>(null)
  const [settings, setSettings] = useState(false)
  /** The "Gépem" screen, and the agent that is open on it. */
  const [machine, setMachine] = useState(false)
  const [agent, setAgent] = useState<string | null>(null)
  const drafts = useRef<Record<string, string>>({})
  const [asking, setAsking] = useState<{ to: 'stop' | 'new'; run: string | null } | null>(null)
  /** A start was asked for; the state that says so comes a moment later. */
  const [busy, setBusy] = useState(false)
  const fail = (err: unknown): void => setError(errorText(err))

  useEffect(() => {
    const load = (): void => void api.blue.state().then(setState, fail)
    load()
    // The key is made in the main window: look again when the owner comes back.
    window.addEventListener('focus', load)
    const off = api.blue.onState(setState)
    return () => { window.removeEventListener('focus', load); off() }
  }, [])
  const account = state?.account ?? null
  const runId = state?.run?.id
  // Another account has other webshops: the old list goes at once, and an answer that was still on its way is dropped.
  useEffect(() => { setShops([]); setShop('') }, [account])
  useEffect(() => {
    if (!account) return
    let current = true
    api.blue.shops().then((list) => {
      if (!current) return
      setShops(list)
      setShop((s) => list.some((x) => x.slug === s) ? s : list[0]?.slug ?? '')
    }, (err) => { if (current) fail(err) })
    return () => { current = false }
  }, [account, fresh, runId])
  // A new team takes the screen from the earlier conversation that was open.
  useEffect(() => {
    if (!runId) return
    setPastId(null)
    setTabState((t) => t === 'changes' ? 'chat' : t)
  }, [runId])

  const setTab = (next: Tab): void => {
    setTabState(next)
    // Remembering is a convenience: without storage the page just opens on the conversation.
    try { localStorage.setItem(PANELS_KEY, next === 'panels' ? '1' : '0') } catch { /* private mode or a full disk */ }
  }
  const openStart = (): void => { setMachine(false); setPastId(null); setGoal(''); setFresh((n) => n + 1) }
  const openAgent = (id: string): void => { setAgent(id); setMachine(true) }
  const stop = (then: 'stop' | 'new'): void => {
    setAsking(null)
    void api.blue.stop().then(then === 'new' ? () => { openStart(); setTab('chat') } : undefined, fail)
  }

  const past = state?.past.find((r) => r.id === pastId) ?? null
  const run = state && !state.starting ? state.run : null
  const ask = (to: 'stop' | 'new'): void => setAsking({ to, run: runId ?? null })
  // The question is about the team it was asked for, never about one that came since.
  const question = asking && (asking.run === null || asking.run === runId) ? asking.to : null

  return <section aria-label="BLUE" className="flex min-h-0 min-w-0 flex-1 bg-background">
    {state && <Side state={state} pastId={past?.id ?? null} onError={fail}
      onNew={() => state.run || state.starting || busy ? ask('new') : openStart()}
      machine={machine} onMachine={() => setMachine(true)}
      onCurrent={() => { setMachine(false); setPastId(null); setTab('chat') }} onPast={(id) => { setMachine(false); setPastId(id) }}
      onShow={(id, zoom) => { setMachine(false); setPastId(null); setTab('panels'); void api.blue.show(id, zoom).catch(fail) }}
      onSettings={() => setSettings(true)} />}
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {error && <div role="alert" className="flex items-center gap-3 border-b border-border bg-destructive/15 px-4 py-2 text-destructive">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{error}</span><Btn onClick={() => setError('')}>Rendben</Btn></div>}
      {machine && state && <Machine state={state} selected={agent} onSelect={setAgent} drafts={drafts} onBack={() => setMachine(false)} onSettings={() => setSettings(true)} onError={fail} />}
      {/* Only hidden under "Gépem": what was typed or read there stays. */}
      <div className={machine ? 'hidden' : 'contents'}>
      {!state ? !error && <p role="status" className="p-6 text-muted-foreground">BLUE betöltése…</p>
        : run ? <Team state={state} run={run} past={past} tab={tab} onTab={setTab} onBack={() => setPastId(null)} onStop={() => ask('stop')} onAgent={openAgent} onSettings={() => setSettings(true)} onError={fail} />
          : past ? <Past run={past} state={state} onBack={() => setPastId(null)} onSettings={() => setSettings(true)} onError={fail} />
            : <Start key={fresh} state={state} busy={busy} setBusy={setBusy} goal={goal} setGoal={setGoal} shops={shops} shop={shop} setShop={setShop} onStop={() => stop('stop')} onSettings={() => setSettings(true)} onError={fail} />}
      </div>
    </div>
    {settings && state && <Settings state={state} shop={state.run?.shop ?? (shop || null)} onClose={() => setSettings(false)} onError={fail} />}
    {question && <Modal label={question === 'new' ? 'Új beszélgetés' : 'Csapat leállítása'} onClose={() => setAsking(null)} className="w-[min(420px,92vw)]"><div className="p-5">
      <h2 className="text-base font-semibold">{question === 'new' ? 'Új beszélgetést kezdesz?' : 'Leállítod a csapatot?'}</h2>
      <p className="mt-2 text-muted-foreground">{question === 'new' && 'Előbb a mostani csapat leáll. '}Minden panel bezárul. Az elmentett vázlatok megmaradnak.</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2"><Btn autoFocus onClick={() => setAsking(null)}>Mégse</Btn>
        <Btn danger onClick={() => stop(question)}>{question === 'new' ? 'Leállítás és új' : 'Leállítás'}</Btn></div>
    </div></Modal>}
  </section>
}
