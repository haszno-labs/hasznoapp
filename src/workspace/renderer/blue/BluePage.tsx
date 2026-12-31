// BLUE's page: the sidebar and one reading column — the start screen, the running team or an earlier conversation.
import { memo, useEffect, useRef, useState } from 'react'
import type { BlueScheduleInput, BlueShop, BlueStore, BlueState } from '../../types'
import { api } from '../api'
import { Modal, cx, errorText } from '../shell/ui'
import { COLUMN, Past } from './Conversation'
import { Approvals } from './Approvals'
import { useWaiting } from './Inbox'
import { Knowledge } from './Knowledge'
import { Machine } from './Machine'
import { Btn, Skeleton } from './parts'
import { Settings } from './Settings'
import { SECTION_WORD, type SectionId } from './settingsSections'
import { Side } from './Side'
import { stillPicked, type Picked } from './ready-recipes'
import { Start } from './Start'
import { Team, type Tab } from './Team'
import { Timeline } from './Timeline'
import { MicShown } from './Voice'
import { Work, useWork } from './Work'

const PANELS_KEY = 'blue.panels'
export type Screen = 'talk' | 'machine' | 'work' | 'timeline' | 'knowledge' | 'approvals'
const savedTab = (): Tab => { try { return localStorage.getItem(PANELS_KEY) === '1' ? 'panels' : 'chat' } catch { return 'chat' } }

/** onShown: the first view is on the screen. memo: the projects and terminals of the workspace do not draw this page again. */
export const BluePage = memo(function BluePage({ onShown, onClaude }: { onShown: () => void; onClaude: (projectIds: string[]) => void }) {
  const [state, setState] = useState<BlueState | null>(null)
  const [error, setError] = useState('')
  const [shops, setShops] = useState<BlueShop[]>([])
  const [shop, setShop] = useState('')
  const [stores, setStores] = useState<BlueStore[]>([])
  /** The connected store chosen instead of a webshop, by its id. */
  const [store, setStore] = useState<number | null>(null)
  const [goal, setText] = useState('')
  /** The recipe that was put into the field; its words may have been changed since. */
  const [picked, setPicked] = useState<Picked | null>(null)
  const setGoal = (text: string): void => { setText(text); setPicked((p) => stillPicked(p, text)) }
  const [fresh, setFresh] = useState(0)
  const [tab, setTabState] = useState<Tab>(savedTab)
  const [pastId, setPastId] = useState<string | null>(null)
  /** Open, and on which section; null: on the first one. */
  const [settings, setSettings] = useState<{ at: SectionId | null } | null>(null)
  const [screen, setScreen] = useState<Screen>('talk')
  const [query, setQuery] = useState('')
  /** „Időzítés” at a recipe: the new schedule "Tudástár" opens with. */
  const [plan, setPlan] = useState<BlueScheduleInput | null>(null)
  /** The earlier conversation was opened from this page: "Vissza" leads there. */
  const from = useRef<'timeline' | 'approvals' | null>(null)
  /** The agent that is open on "Gépem". */
  const [agent, setAgent] = useState<string | null>(null)
  const drafts = useRef<Record<string, string>>({})
  const [asking, setAsking] = useState<{ to: 'stop' | 'new'; run: string | null } | null>(null)
  /** A start was asked for; the state that says so comes a moment later. */
  const [busy, setBusy] = useState(false)
  const fail = (err: unknown): void => setError(errorText(err))
  const waiting = useWaiting(state?.machine ?? false)
  const work = useWork(state?.machine ?? false, screen === 'work')

  useEffect(() => {
    const load = (): void => void api.blue.state().then(setState, fail)
    load()
    // The key is made in the main window: look again when the owner comes back.
    window.addEventListener('focus', load)
    const off = api.blue.onState(setState)
    return () => { window.removeEventListener('focus', load); off() }
  }, [])
  const shown = state !== null || error !== ''
  useEffect(() => {
    if (!shown) return
    // A hidden window has no idle time, so not later than a second.
    const id = requestIdleCallback(onShown, { timeout: 1000 })
    return () => cancelIdleCallback(id)
  }, [shown, onShown])
  const account = state?.account ?? null
  const runId = state?.run?.id
  // Another account has other webshops: the old list goes at once, and an answer that was still on its way is dropped.
  useEffect(() => { setShops([]); setShop(''); setStores([]); setStore(null) }, [account])
  useEffect(() => {
    if (!account) return
    let current = true
    api.blue.stores().then((list) => {
      if (!current) return
      setStores(list)
      setStore((id) => list.some((x) => x.id === id) ? id : null)
    }, (err) => { if (current) fail(err) })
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
    from.current = null
    setTabState((t) => t === 'changes' ? 'chat' : t)
  }, [runId])

  const setTab = (next: Tab): void => {
    setTabState(next)
    // Remembering is a convenience: without storage the page just opens on the conversation.
    try { localStorage.setItem(PANELS_KEY, next === 'panels' ? '1' : '0') } catch { /* private mode or a full disk */ }
  }
  /** Also given to buttons as it is, so what comes may be their click. */
  const openSettings = (at?: unknown, or: SectionId | null = null): void => setSettings({ at: typeof at === 'string' && at in SECTION_WORD ? at as SectionId : or })
  const openStart = (): void => { setScreen('talk'); setPastId(null); setGoal(''); setFresh((n) => n + 1) }
  const openAgent = (id: string): void => { setAgent(id); setScreen('machine') }
  const openCurrent = (): void => { setScreen('talk'); setPastId(null); setTab('chat') }
  const openPast = (id: string): void => { from.current = screen === 'timeline' || screen === 'approvals' ? screen : null; setScreen('talk'); setPastId(id) }
  const back = (): void => { setPastId(null); if (from.current) setScreen(from.current) }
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
      screen={screen} onChat={openCurrent} onMachine={() => setScreen('machine')} onWork={() => setScreen('work')} working={work.working} onTimeline={() => setScreen('timeline')} onKnowledge={() => { setPlan(null); setScreen('knowledge') }} onApprovals={() => setScreen('approvals')} waiting={waiting}
      onCurrent={openCurrent} onPast={openPast}
      onShow={(id, zoom) => { setScreen('talk'); setPastId(null); setTab('panels'); void api.blue.show(id, zoom).catch(fail) }}
      onSettings={openSettings} />}
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {error && <div role="alert" className="flex items-center gap-3 border-b border-border bg-destructive/15 px-4 py-2 text-destructive">
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{error}</span><Btn onClick={() => setError('')}>Rendben</Btn></div>}
      {screen === 'timeline' && state && <Timeline state={state} query={query} setQuery={setQuery} onCurrent={openCurrent} onPast={openPast} onSettings={openSettings} />}
      {screen === 'knowledge' && state && <Knowledge state={state} shops={shops} plan={plan} onSettings={openSettings} onError={fail} />}
      {screen === 'approvals' && state && <Approvals state={state} onCurrent={openCurrent} onPast={openPast} onSettings={openSettings} onError={fail} />}
      {screen === 'machine' && state && <Machine state={state} selected={agent} onSelect={setAgent} drafts={drafts} onBack={() => setScreen('talk')} onSettings={(at?: unknown) => openSettings(at, 'machine')} onError={fail} onClaude={onClaude} />}
      {screen === 'work' && state && <Work state={state} work={work} onBack={() => setScreen('talk')} onSettings={(at?: unknown) => openSettings(at, 'machine')} onError={fail} />}
      {/* Only hidden under the other screens: what was typed or read there stays. */}
      <MicShown.Provider value={screen === 'talk'}><div className={screen === 'talk' ? 'contents' : 'hidden'}>
      {!state ? !error && <div role="status" className={cx(COLUMN, 'pt-[12vh]')}><span className="sr-only">BLUE betöltése…</span><div className="flex flex-col items-center gap-4"><Skeleton className="size-20 rounded-full" /><Skeleton className="h-7 w-64 max-w-full" /><Skeleton className="h-36 w-full rounded-[30px]" /></div></div>
        : run ? <Team state={state} run={run} past={past} tab={tab} onTab={setTab} onBack={back} onStop={() => ask('stop')} onAgent={openAgent} onSettings={openSettings} onError={fail} />
          : past ? <Past run={past} state={state} onBack={back} onSettings={openSettings} onError={fail} />
            : <Start key={fresh} state={state} busy={busy} setBusy={setBusy} goal={goal} setGoal={setGoal} picked={picked} setPicked={setPicked} shops={shops} shop={shop} setShop={setShop} stores={stores} store={store} setStore={setStore} onStop={() => stop('stop')} waiting={waiting} onMachine={() => setScreen('machine')} onPast={openPast} onAgent={openAgent} onKnowledge={() => { setPlan(null); setScreen('knowledge') }} onPlan={(next) => { setPlan(next); setScreen('knowledge') }} onCurrent={openCurrent} onSettings={openSettings} onError={fail} />}
      </div></MicShown.Provider>
    </div>
    {settings && state && <Settings state={state} shop={state.run?.shop ?? (shop || null)} at={settings.at ?? undefined} onClose={() => setSettings(null)} onError={fail} />}
    {question && <Modal label={question === 'new' ? 'Új beszélgetés' : 'Csapat leállítása'} onClose={() => setAsking(null)} className="w-[min(420px,92vw)]"><div className="p-5">
      <h2 className="text-base font-semibold">{question === 'new' ? 'Új beszélgetést kezdesz?' : 'Leállítod a csapatot?'}</h2>
      <p className="mt-2 text-muted-foreground">{question === 'new' && 'Előbb a mostani csapat leáll. '}Minden panel bezárul. Az elmentett vázlatok megmaradnak.</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2"><Btn autoFocus onClick={() => setAsking(null)}>Mégse</Btn>
        <Btn danger onClick={() => stop(question)}>{question === 'new' ? 'Leállítás és új' : 'Leállítás'}</Btn></div>
    </div></Modal>}
  </section>
})
