// The first screen: BLUE's live mark, one question and a large composer; under it what is known today, or example requests.
import { useRef, useState } from 'react'
import { ChartColumn, ChevronRight, Globe, Search, ShoppingBag, Square, Tag, Users, type LucideIcon } from 'lucide-react'
import type { BlueShop, BlueState, BlueWaiting } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { BlueMark, moodOf } from './BlueMark'
import { COLUMN } from './Conversation'
import { Digest } from './Digest'
import { Today } from './Inbox'
import { firstScreen } from './notes'
import { EXAMPLES, missing, type Area } from './model'
import { Offers } from './Offer'
import { Btn, Composer, CopyLine, Flags, Limit, TopBar, type OnError } from './parts'
import { Tidy } from './Tidy'

const AREA_ICON: Record<Area, LucideIcon> = { Weboldal: Globe, Rendelések: ShoppingBag, Árak: Tag, Vásárlók: Users, Statisztika: ChartColumn }

interface Props { state: BlueState; busy: boolean; setBusy: (busy: boolean) => void; goal: string; setGoal: (goal: string) => void; shops: BlueShop[]; shop: string; setShop: (shop: string) => void; onStop: () => void; waiting: BlueWaiting[]; onMachine: () => void; onPast: (id: string) => void; onAgent: (id: string) => void; onKnowledge: () => void; onCurrent: () => void; onSettings: () => void; onError: OnError }

export function Start({ state, busy, setBusy, goal, setGoal, shops, shop, setShop, onStop, waiting, onMachine, onPast, onAgent, onKnowledge, onCurrent, onSettings, onError }: Props) {
  const box = useRef<HTMLTextAreaElement>(null)
  const need = missing(state)
  /** The key is being asked for: a second click would only be told to wait. */
  const [connecting, setConnecting] = useState(false)
  const working = busy || state.starting
  const start = (): void => {
    if (need || working || !goal.trim()) return
    setBusy(true)
    api.blue.start(goal, shop || null).then(() => setGoal(''), onError).finally(() => setBusy(false))
  }
  const survey = (): void => {
    if (need || working) return
    setBusy(true)
    api.blue.survey(shop || null).catch(onError).finally(() => setBusy(false))
  }
  const example = 'flex min-h-11 w-full items-start gap-3 rounded-lg px-3 py-3 text-left text-sm text-muted-foreground hover:bg-secondary hover:text-foreground [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0'
  const { parts, items, more } = firstScreen(state, waiting)
  const known = parts.length > 0 || items.length > 0 || more.length > 0
  const examples = <ul>{EXAMPLES.map(({ area, text }) => {
    const Icon = AREA_ICON[area]
    return <li key={area}><button type="button" disabled={working} onClick={() => { setGoal(text); box.current?.focus() }} className={example}>
      <Icon aria-hidden /><span className="min-w-0"><span className="sr-only">{area}: </span>{text}</span></button></li>
  })}
    <li className="border-t border-border"><button type="button" disabled={!!need || working} onClick={survey} className={example}>
      <Search aria-hidden /><span className="min-w-0"><span className="text-foreground">Nézd át a webshopom.</span> BLUE megmondja, mit érdemes javítani, közben semmin nem változtat.</span></button></li>
  </ul>

  return <>
    <TopBar>
      <Flags state={state} onSettings={onSettings} />
      {working && <Btn onClick={onStop}><Square aria-hidden />Leállítás</Btn>}
    </TopBar>
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className={cx(COLUMN, 'flex flex-col gap-6 pb-10')}>
        <header className="flex flex-col items-center gap-5 pt-[8vh] text-center">
          <BlueMark mood={moodOf(state)} className="size-20" />
          <h1 className="text-2xl font-semibold tracking-tight text-balance">Mit csináljon a csapat?</h1>
        </header>
        {need && <div className="rounded-2xl p-4 ring-1 ring-busy/50">
          <h2 className="font-semibold">{need.title}</h2>
          <p className="mt-1 text-muted-foreground">{need.text}</p>
          {need.copy && <div className="mt-3"><CopyLine text={need.copy} /></div>}
          {need.connect && <Btn primary className="mt-3" disabled={connecting} onClick={() => { setConnecting(true); void api.blue.connect().catch(onError).finally(() => setConnecting(false)) }}>{connecting ? 'Kérés folyamatban…' : need.connect}</Btn>}
        </div>}
        <div>
          <div className={state.limit ? 'mb-2' : undefined}><Limit text={state.limit} /></div>
          <Composer inputRef={box} autoFocus label="Mit csináljon BLUE?" send="Indítás" value={goal} onChange={setGoal} onSend={start} disabled={working} blocked={!!need || working || !goal.trim()} rows={4}
            placeholder="Írd le, mit szeretnél a boltodban.">
            {shops.length > 1 ? <select aria-label="Webshop" value={shop} onChange={(e) => setShop(e.target.value)} className="min-h-11 max-w-full min-w-0 rounded-full bg-transparent px-2 text-muted-foreground hover:bg-secondary">
              {shops.map((s) => <option key={s.slug} value={s.slug} className="bg-popover">{s.name}</option>)}</select>
              : <span className="min-w-0 truncate px-2 text-muted-foreground">{shops[0]?.name}</span>}
          </Composer>
          {working && <p role="status" className="mt-2 flex items-center justify-center gap-2 text-muted-foreground"><span aria-hidden className="size-2 rounded-full bg-identity motion-safe:animate-pulse" />BLUE indul, ez eltarthat pár másodpercig.</p>}
          {/* Always there: the focus and the announcement need it after the last answer too. */}
          <div className={!state.asks.length && state.offers.length ? 'mt-6' : undefined}><Offers offers={state.asks.length ? [] : state.offers} onError={onError} /></div>
        </div>
        {!state.asks.length && state.tidy && <Tidy tidy={state.tidy} onError={onError} />}
        {known ? <>
          {parts.length > 0 && <Digest state={state} parts={parts} onCurrent={onCurrent} onPast={onPast} onAgent={onAgent} onKnowledge={onKnowledge} onError={onError} />}
          {(items.length > 0 || more.length > 0) && <Today items={items} more={more} state={state} waiting={waiting} disabled={!!need || working} onMachine={onMachine} onPast={onPast} onSettings={onSettings} onError={onError} />}
          <details className="group"><summary className="-mx-2 flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md px-2 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
            Mit kérhetsz még?<ChevronRight aria-hidden className="size-4 group-open:rotate-90 motion-safe:transition-transform" /></summary>{examples}</details>
        </> : <section aria-label="Példák"><h2 className="sr-only">Ilyeneket kérhetsz</h2>{examples}</section>}
        <p className="text-center text-xs text-muted-foreground">BLUE az egész boltodat látja. A weboldal változásai vázlatba kerülnek; ami élesben változtatna, arra előbb rákérdez.</p>
      </div>
    </div>
  </>
}
