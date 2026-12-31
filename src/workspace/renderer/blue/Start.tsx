// The first screen: BLUE's live mark, one question and a large composer; under it what is known today, and the recipes.
import { useRef, useState } from 'react'
import { Search, Square, Undo2 } from 'lucide-react'
import type { BlueScheduleInput, BlueShop, BlueStore, BlueState, BlueWaiting } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { BlueMark, moodOf } from './BlueMark'
import { BudgetField, limitOf, NO_WISH } from './Budget'
import { COLUMN } from './Conversation'
import { CreditTrouble } from './Credits'
import { Digest } from './Digest'
import { Today } from './Inbox'
import { firstScreen } from './notes'
import { Fold } from './marks'
import { missing } from './model'
import { Offers } from './Offer'
import { Btn, Composer, CopyLine, Flags, Limit, TopBar, type OnError } from './parts'
import { PickRow, Recipes, SaveRecipe } from './Recipes'
import { isLoaded, isRecipe, planOf, type Picked } from './ready-recipes'
import { chosenPlace, shopChoices } from './shopChoices'
import { Tidy } from './Tidy'

interface Props { state: BlueState; busy: boolean; setBusy: (busy: boolean) => void; goal: string; setGoal: (goal: string) => void; /** The recipe the field was filled with. */ picked: Picked | null; setPicked: (recipe: Picked | null) => void; shops: BlueShop[]; shop: string; setShop: (shop: string) => void; /** The connected ones; store: the id of the one chosen instead of a webshop. */ stores: BlueStore[]; store: number | null; setStore: (id: number | null) => void; onStop: () => void; /** Opens the new-schedule form with these words. */ onPlan: (plan: BlueScheduleInput) => void; waiting: BlueWaiting[]; onMachine: () => void; onPast: (id: string) => void; onAgent: (id: string) => void; onKnowledge: () => void; onCurrent: () => void; onSettings: () => void; onError: OnError }

export function Start({ state, busy, setBusy, goal, setGoal, picked, setPicked, shops, shop, setShop, stores, store, setStore, onStop, onPlan, waiting, onMachine, onPast, onAgent, onKnowledge, onCurrent, onSettings, onError }: Props) {
  const box = useRef<HTMLTextAreaElement>(null)
  const need = missing(state)
  /** The key is being asked for: a second click would only be told to wait. */
  const [connecting, setConnecting] = useState(false)
  /** What stood in the field before a recipe came into it. */
  const [replaced, setReplaced] = useState<{ text: string; picked: Picked | null } | null>(null)
  const [saved, setSaved] = useState(false)
  const [wish, setWish] = useState(NO_WISH)
  const working = busy || state.starting
  const places = shopChoices(shops, stores)
  const chosen = chosenPlace(places, shop, store)
  const place = (value: string): void => {
    const next = places.find((p) => p.value === value)
    setStore(next?.store ?? null)
    if (next?.shop) setShop(next.shop)
  }
  /** What stands there is the owner's own words: neither a recipe as it is nor a command. */
  const savable = !!goal.trim() && !goal.startsWith('/') && !isRecipe(goal, state.recipes)
  const loaded = isLoaded(goal, state.recipes, picked?.id, picked?.loaded)
  const start = (): void => {
    if (need || working || !goal.trim()) return
    setBusy(true)
    const limit = limitOf(wish.text), budget = limit === null || !wish.unit ? null : { unit: wish.unit, limit }
    api.blue.start(goal, chosen?.store ? null : shop || null, picked?.id, picked?.loaded, chosen?.store, budget).then(() => { setGoal(''); setWish(NO_WISH); setReplaced(null) }, onError).finally(() => setBusy(false))
  }
  const survey = (): void => {
    if (need || working || chosen?.store) return
    setBusy(true)
    api.blue.survey(shop || null).catch(onError).finally(() => setBusy(false))
  }
  const { parts, items, more } = firstScreen(state, waiting)
  const known = parts.length > 0 || items.length > 0 || more.length > 0
  /** The owner's own words are not lost under a recipe. */
  const pick = (from: Picked): void => {
    if (goal.trim() && !isRecipe(goal, state.recipes)) setReplaced({ text: goal, picked })
    fill(from.task, from)
  }
  const fill = (text: string, from: Picked | null): void => {
    setSaved(false)
    setGoal(text)
    setPicked(from)
    requestAnimationFrame(() => { const el = box.current; el?.focus(); el?.setSelectionRange(0, 0); el?.scrollTo(0, 0) })
  }
  const recipes = <Recipes own={state.recipes} all={known} disabled={working} onPick={pick} onPlan={(r) => onPlan(planOf(r, shop || null))} onError={onError}>
    <div className="border-y border-border py-0.5"><PickRow disabled={!!need || working || !!chosen?.store} onClick={survey} icon={Search} title="Nézd át a webshopom"
      about={`Azonnal indul: BLUE megmondja, mit érdemes javítani, és közben semmin nem változtat.${chosen?.store ? ' Csak Hasznóban épített webshopra indítható.' : ''}`} /></div>
  </Recipes>

  return <>
    <TopBar>
      <Flags state={state} onSettings={onSettings} />
      {working && <Btn onClick={onStop}><Square aria-hidden />Leállítás</Btn>}
    </TopBar>
    <div className="relative min-h-0 flex-1 overflow-y-auto">
      <div className={cx(COLUMN, 'flex flex-col gap-6 pb-16')}>
        <header className="flex flex-col items-center gap-3 pt-[4vh] text-center">
          <BlueMark mood={moodOf(state)} size={48} className="size-12" />
          <h1 className="text-xl font-semibold tracking-tight text-balance">Mit csináljon a csapat?</h1>
        </header>
        {need && <div className="rounded-2xl bg-card p-4 ring-1 ring-border">
          <h2 className="text-base font-semibold">{need.title}</h2>
          <p className="mt-1 text-sm leading-[1.5] text-muted-foreground">{need.text}</p>
          {need.copy && <div className="mt-3"><CopyLine text={need.copy} /></div>}
          {need.connect && <Btn primary className="mt-3" disabled={connecting} onClick={() => { setConnecting(true); void api.blue.connect().catch(onError).finally(() => setConnecting(false)) }}>{connecting ? 'Kérés folyamatban…' : need.connect}</Btn>}
          {/* The window lists all of it at once, with the commands of this computer. */}
          <Btn quiet className="mt-3" onClick={() => void api.needs().catch(onError)}>Mi hiányzik még?</Btn>
        </div>}
        <CreditTrouble state={state} onError={onError} />
        <div>
          <div className={state.limit ? 'mb-2' : undefined}><Limit text={state.limit} /></div>
          <Composer inputRef={box} autoFocus label="Mit csináljon BLUE?" send="Indítás" value={goal} onChange={(text) => { setGoal(text); setSaved(false) }} onSend={start} disabled={working} blocked={!!need || working || !goal.trim()} rows={3} commands={() => api.blue.commands(null)}
            placeholder="Írd le, mit szeretnél a boltodban.">
            {places.length > 1 ? <select aria-label="Webshop" value={chosen?.value} onChange={(e) => place(e.target.value)} className="min-h-11 max-w-full min-w-0 rounded-full bg-transparent px-2 text-muted-foreground hover:bg-secondary">
              {places.map((p) => <option key={p.value} value={p.value} className="bg-popover">{p.label}</option>)}</select>
              : <span className="min-w-0 truncate px-2 text-muted-foreground">{places[0]?.label}</span>}
          </Composer>
          {!need && <BudgetField wish={wish} onWish={setWish} store={!!chosen?.store} credits={state.credits?.on === true} onError={onError} />}
          {!working && (replaced || savable) && <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
            {replaced && <Btn quiet onClick={() => { fill(replaced.text, replaced.picked); setReplaced(null) }} className="flex items-center gap-2 [&_svg]:size-4"><Undo2 aria-hidden />Vissza az előző szöveghez</Btn>}
            {savable && <SaveRecipe task={goal} picked={picked} onSaved={() => { setSaved(true); box.current?.focus() }} onError={onError} />}
          </div>}
          <p role="status" className={loaded ? 'mt-2 text-busy' : 'sr-only'}>{loaded && 'Ez a szöveg betöltött fájlból jött, ezért BLUE most csak a boltodat látja, és külső címhez vagy blogcikkhez a jóváhagyásodat kéri. Ha átírod és receptként elmented, a sajátod lesz.'}</p>
          <p role="status" className={saved && goal ? 'mt-2 text-right text-muted-foreground' : 'sr-only'}>{saved && goal && 'Elmentettem a receptjeid közé.'}</p>
          {working && <p role="status" className="mt-2 flex items-center justify-center gap-2 text-muted-foreground"><span aria-hidden className="size-2 rounded-full bg-identity motion-safe:animate-pulse" />BLUE indul, ez eltarthat pár másodpercig.</p>}
          {/* Always there: the focus and the announcement need it after the last answer too. */}
          <div className={!state.asks.length && state.offers.length ? 'mt-6' : undefined}><Offers offers={state.asks.length ? [] : state.offers} onError={onError} /></div>
        </div>
        {!state.asks.length && state.tidy && <Tidy tidy={state.tidy} onError={onError} />}
        {known ? <>
          {parts.length > 0 && <Digest state={state} parts={parts} onCurrent={onCurrent} onPast={onPast} onAgent={onAgent} onKnowledge={onKnowledge} onError={onError} />}
          {(items.length > 0 || more.length > 0) && <Today items={items} more={more} state={state} waiting={waiting} disabled={!!need || working} onMachine={onMachine} onPast={onPast} onSettings={onSettings} onError={onError} />}
          <Fold label="Receptek"><div className="pt-1">{recipes}</div></Fold>
        </> : <section aria-labelledby="recipes-h"><h2 id="recipes-h" className="px-3 pb-4 text-sm text-muted-foreground">Receptek: a szöveg a mezőbe kerül, átírhatod, és te indítod el.</h2>{recipes}</section>}
        <p className="text-center text-xs text-muted-foreground">{chosen?.store ? 'BLUE ezen a bekötött boltodon dolgozik. Minden változtatásra előbb rákérdez.' : 'BLUE az egész boltodat látja. A weboldal változásai vázlatba kerülnek; ami élesben változtatna, arra előbb rákérdez.'}</p>
      </div>
    </div>
  </>
}
