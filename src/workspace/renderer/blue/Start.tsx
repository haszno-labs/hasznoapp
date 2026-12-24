// The first screen: one composer, what BLUE can do, and what already waits for the owner.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChartColumn, Globe, Search, Settings as Gear, ShoppingBag, Tag, Users, type LucideIcon } from 'lucide-react'
import type { BlueShop, BlueState } from '../../types'
import { api } from '../api'
import { Suggestions, Waiting } from './Inbox'
import { EXAMPLES, missing, PHONE_LINK, type Area } from './model'
import { Btn, CopyLine, Face, onEnter, type OnError } from './parts'
import { Changes } from './Result'
import { Settings } from './Settings'

const AREA_ICON: Record<Area, LucideIcon> = { Weboldal: Globe, Rendelések: ShoppingBag, Árak: Tag, Vásárlók: Users, Statisztika: ChartColumn }

export function Start({ state, onError }: { state: BlueState; onError: OnError }) {
  const [goal, setGoal] = useState('')
  const [shops, setShops] = useState<BlueShop[]>([])
  const [shop, setShop] = useState('')
  const [busy, setBusy] = useState(false)
  const [settings, setSettings] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const need = missing(state)
  const working = busy || state.starting
  const connected = state.access !== 'none'
  useEffect(() => {
    if (!connected) return
    api.blue.shops().then((list) => { setShops(list); setShop((s) => s || list[0]?.slug || '') }, onError)
  }, [connected]) // eslint-disable-line react-hooks/exhaustive-deps
  const start = (): void => {
    if (need || working || !goal.trim()) return
    setBusy(true)
    api.blue.start(goal, shop || null).catch(onError).finally(() => setBusy(false))
  }
  const last = state.past[state.past.length - 1]
  const work = state.past.filter((r) => !r.survey).at(-1)
  const survey = (): void => {
    if (need || working) return
    setBusy(true)
    api.blue.survey(shop || null).catch(onError).finally(() => setBusy(false))
  }
  const on = [state.machine && 'Egész gép', state.phone.on && 'Telefon', state.daily && 'Reggeli átnézés'].filter(Boolean).join(', ')

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="mx-auto flex max-w-[760px] flex-col gap-6 px-4 pt-3 pb-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-end gap-x-3">
        {on && <span className="text-xs text-muted-foreground">Bekapcsolva: {on}</span>}
        {state.phone.on && state.phone.link !== 'connected' && <span role="status" className="text-xs text-busy">Telefon: {state.phone.note ?? PHONE_LINK[state.phone.link]}</span>}
        <Btn onClick={() => setSettings(true)} className="bg-transparent! hover:bg-secondary!"><Gear aria-hidden />Beállítások</Btn>
      </div>
      <header className="flex items-center gap-4 pt-[3vh]">
        <Face className="size-12 [&_svg]:size-7" />
        <div className="min-w-0"><h1 className="text-2xl font-semibold text-balance">Mit csináljon a csapat?</h1>
          <p className="mt-1 text-muted-foreground">BLUE az egész boltodat látja. A weboldal vázlatán magától dolgozik, minden más módosítás előtt rákérdez.</p></div>
      </header>
      {need && <div className="rounded-xl bg-card p-4 ring-1 ring-busy/50">
        <h2 className="font-semibold">{need.title}</h2>
        <p className="mt-1 text-muted-foreground">{need.text}</p>
        {need.copy && <div className="mt-3"><CopyLine text={need.copy} /></div>}
        {need.connect && <Btn primary className="mt-3" onClick={() => void api.blue.connect().catch(onError)}>{need.connect}</Btn>}
      </div>}
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); start() }} className="rounded-2xl bg-card ring-1 ring-identity/50 focus-within:ring-2 focus-within:ring-identity">
        <textarea ref={box} autoFocus aria-label="Mit csináljon BLUE?" rows={4} maxLength={4000} value={goal} disabled={working} onChange={(e) => setGoal(e.target.value)} onKeyDown={onEnter(start)}
          placeholder="Írd le, mit szeretnél a boltodban." className="block w-full resize-none bg-transparent px-4 pt-4 text-[15px] outline-none! placeholder:text-muted-foreground" />
        <div className="flex flex-wrap items-center gap-2 p-2.5">
          {shops.length > 1 && <select aria-label="Webshop" value={shop} onChange={(e) => setShop(e.target.value)} className="min-h-11 max-w-full min-w-0 rounded-md bg-secondary px-3">
            {shops.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}</select>}
          {shops.length === 1 && <span className="min-w-0 truncate px-1.5 text-muted-foreground">{shops[0].name}</span>}
          <Btn primary type="submit" disabled={!!need || working || !goal.trim()} className="ml-auto min-w-28">{working ? 'Indulás…' : 'Indítás'}</Btn>
        </div>
      </form>
      {working && <p role="status" className="-mt-3 flex items-center gap-2 text-muted-foreground"><span aria-hidden className="size-2 rounded-full bg-identity motion-safe:animate-pulse" />BLUE indul, ez eltarthat pár másodpercig.</p>}
      <Waiting on={state.machine} onError={onError} />
      <Suggestions state={state} disabled={!!need || working} onError={onError} />
      <section aria-label="Példák"><h2 className="font-semibold">Ilyeneket kérhetsz</h2>
        <ul className="mt-2 divide-y divide-border border-y border-border">{EXAMPLES.map(({ area, text }) => {
          const Icon = AREA_ICON[area]
          return <li key={area}><button type="button" disabled={working} onClick={() => { setGoal(text); box.current?.focus() }}
            className="flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-1 py-2 text-left hover:bg-accent/30">
            <span className="flex w-28 shrink-0 items-center gap-2 text-xs text-muted-foreground"><Icon aria-hidden className="size-4 text-identity-fg" />{area}</span>
            <span className="min-w-[220px] flex-1">{text}</span></button></li>
        })}</ul></section>
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-[220px] flex-1"><span className="font-medium">Nem tudod, mivel kezdd?</span>
          <span className="mt-0.5 block text-muted-foreground">BLUE átnézi a webshopod, és megmondja, mit érdemes javítani. Közben semmin nem változtat.</span></p>
        <Btn disabled={!!need || working} onClick={survey}><Search aria-hidden />Nézd át</Btn>
      </div>
      {last && <section aria-label="Legutóbb" className="border-t border-border pt-4">
        <h2 className="font-semibold">Legutóbb</h2>
        <p className="mt-1 text-muted-foreground [overflow-wrap:anywhere]">{last.goal}</p>
        {last.summary && <p className="mt-2 whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{last.summary}</p>}
        {work && work !== last && <p className="mt-3 text-muted-foreground [overflow-wrap:anywhere]">Az utolsó munka: {work.goal}</p>}
        {work && <Changes run={work} onError={onError} className="mt-3" />}
      </section>}
      <p className="text-xs text-muted-foreground">A weboldal változásai vázlatba kerülnek. Ami élesben változtatna, arra BLUE előbb rákérdez.</p>
    </div>
    {settings && <Settings state={state} shop={shop || null} onClose={() => setSettings(false)} onError={onError} />}
  </div>
}
