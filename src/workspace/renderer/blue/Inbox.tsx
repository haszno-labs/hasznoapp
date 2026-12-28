// What waits for the owner outside the current conversation: other agents' questions, and "Ma" on the first screen.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, History, Lightbulb, MessageCircleQuestion, Smartphone, SquareArrowOutUpRight, X, type LucideIcon } from 'lucide-react'
import { spentLine } from '../../spent'
import type { BlueState, BlueSuggestion, BlueWaiting } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { runTitle } from '../../timed-drafts'
import { Rows, StatePill, Tile } from './marks'
import { changedPages, day, hasChanges, outcome, pageName, PHONE_LINK, type TodayItem } from './model'
import { Btn, IconBtn, type OnError } from './parts'
import { Permission } from './Permission'

/** The open questions of the owner's other agents; empty while the whole-computer switch is off. */
export function useWaiting(on: boolean): BlueWaiting[] {
  const [list, setList] = useState<BlueWaiting[]>([])
  useEffect(() => {
    if (!on) { setList([]); return }
    let mounted = true
    // A failed look keeps the last list; the next one comes in ten seconds.
    const load = (): void => { if (!document.hidden) void api.blue.waiting().then((l) => { if (mounted) setList(l) }, () => undefined) }
    load()
    const timer = window.setInterval(load, 10_000)
    document.addEventListener('visibilitychange', load)
    return () => { mounted = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', load) }
  }, [on])
  return list
}

/** Three lines for each until it is opened: the question then stands there whole, and can be selected. A permission can be given right here when all of it can be read;
 *  the first such row is open by itself. Anything else is answered in the agent's own window. */
export function Waiting({ list, onError }: { list: BlueWaiting[]; onError: OnError }) {
  /** undefined: the owner has not opened or closed any. */
  const [open, setOpen] = useState<string | null>()
  const first = useRef<string>(undefined)
  const shown = open !== undefined && (open === null || list.some((w) => w.id === open)) ? open : (list.find((w) => w.id === first.current && w.choice) ?? list.find((w) => w.choice))?.id
  // The one that is read stays: another that comes before it does not take its place.
  useEffect(() => { first.current = shown ?? undefined })
  // Who was opened by hand and has gone does not come back opened.
  const gone = !!open && !list.some((w) => w.id === open)
  useEffect(() => { if (gone) setOpen(undefined) }, [gone])
  return <Rows><ul className="divide-y divide-border">{list.map((w) => {
    const opened = w.id === shown
    const jump = (): void => void api.blue.showWaiting(w.id).catch(onError)
    return <li key={w.id} className={cx('relative py-1.5 pl-3 text-sm [overflow-wrap:anywhere] motion-safe:animate-rise', !opened && 'hover:bg-secondary/60')}>
      <div className="flex items-start">
        {/* Closed, the whole row opens it. */}
        <button type="button" aria-expanded={opened} title={opened ? undefined : w.text} onClick={() => setOpen(opened ? null : w.id)} className={cx('min-w-0 flex-1 rounded-md text-left', !opened && "after:absolute after:inset-0 after:content-['']")}>
          <span dir="auto" className={cx('block text-read leading-5 font-medium', !opened && 'truncate')}>{w.title}</span>
          <StatePill state={w.kind} className="mt-0.5" />
        </button>
        {(!opened || w.choice) && <IconBtn label={`Odaugrom: ${w.title}`} title="Odaugrom: a terminálodban előtérbe hozza ezt a panelt" onClick={jump} className="z-10 mr-0.5"><SquareArrowOutUpRight /></IconBtn>}
      </div>
      {opened && <p dir="auto" className="mt-1 pr-3 text-xs text-muted-foreground">{w.where}</p>}
      {opened && w.choice ? <Permission key={w.choice.id} agent={w.id} choice={w.choice} onError={onError} className="mt-1 pr-3" />
        : <p dir="auto" className={cx('mt-0.5 pr-3 text-xs select-text', opened ? 'whitespace-pre-wrap' : 'truncate text-muted-foreground')}>{w.text}</p>}
      {opened && !w.choice && <Btn title="A terminálodban előtérbe hozza ezt a panelt" onClick={jump} className="mt-2 mb-1">Odaugrom<SquareArrowOutUpRight aria-hidden /></Btn>}
    </li>
  })}</ul></Rows>
}

const Item = ({ icon: Icon, tone, sign, children }: { icon: LucideIcon; tone?: 'wait' | 'quiet'; sign?: string; children: ReactNode }): ReactNode =>
  <li className="flex gap-3 px-4 py-3 motion-safe:animate-rise"><Tile tone={tone} className={sign}><Icon /></Tile>
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 text-sm [overflow-wrap:anywhere]">{children}</div></li>

const Text = ({ children }: { children: ReactNode }): ReactNode => <div className="min-w-[min(200px,100%)] flex-1">{children}</div>
/** The first line of a row, the size of the phone's. */
const HEAD = 'text-read leading-5.5 font-medium'

interface Props { items: TodayItem[]; more: BlueSuggestion[]; state: BlueState; waiting: BlueWaiting[]; disabled: boolean; onMachine: () => void; onPast: (id: string) => void; onSettings: () => void; onError: OnError }

/** At most four things that are really known and the summary above has not said; the further suggestions open under them. */
export function Today({ items, more, state, waiting, disabled, onMachine, onPast, onSettings, onError }: Props) {
  const [all, setAll] = useState(false)
  const act = (id: string, take: boolean): void => void api.blue.suggestion(id, take).catch(onError)
  const suggestion = (s: BlueSuggestion): ReactNode => <Item key={s.id} icon={Lightbulb}>
    <Text><p dir="auto" className={HEAD}>{s.title}</p>
      <p dir="auto" className="mt-0.5 text-muted-foreground">{s.why}</p>
      <details open className="text-xs text-muted-foreground"><summary className="min-h-11 cursor-pointer content-center">{[s.store?.name ?? s.shop, s.page && pageName(s.page)].filter(Boolean).join(' · ') || 'Egész webshop'} · pontos feladat</summary>
        <p dir="auto" className="whitespace-pre-wrap select-text">{s.task}</p></details></Text>
    <div className="ml-auto flex gap-1"><Btn disabled={disabled} onClick={() => act(s.id, true)}>Csináld meg</Btn>
      <IconBtn label="Nem kell" onClick={() => act(s.id, false)}><X /></IconBtn></div>
  </Item>
  const first = waiting[0]
  return <section aria-labelledby="today"><h2 id="today" className="px-1 text-sm font-semibold text-muted-foreground">Ma</h2>
    <Rows className="mt-2"><ul className="divide-y divide-border">
      {items.map((item) => item.kind === 'waiting' ? first && <Item key="waiting" icon={MessageCircleQuestion} tone="wait">
        <Text><p className={HEAD}>{waiting.length === 1 ? 'Egy ügynök vár rád' : `${waiting.length} ügynök vár rád`}</p>
          <p dir="auto" className="line-clamp-2 text-muted-foreground">{first.title}: {first.text}</p></Text>
        <Btn onClick={onMachine} className="ml-auto">Megnézem</Btn>
      </Item>
        : item.kind === 'phone' ? <Item key="phone" icon={Smartphone} sign="text-busy!">
          <Text><div role="status"><p className={HEAD}>A telefonos elérés most nem él</p><p className="text-muted-foreground">{state.phone.note ?? PHONE_LINK[state.phone.link]}</p></div></Text>
          <Btn onClick={onSettings} className="ml-auto">Beállítás</Btn>
        </Item>
          : item.kind === 'suggestion' ? suggestion(item.suggestion)
            : <Item key="last" icon={History}>
              <Text><p dir="auto" className={cx('line-clamp-2', HEAD)}>{runTitle(item.run)}</p>
                <p className="text-muted-foreground">Legutóbb, {day(item.run.createdAt)} · {outcome(item.run)}{hasChanges(item.run) && ` · ${item.run.draft!.undone ? 'visszavonva' : `módosult: ${changedPages(item.run).map(pageName).join(', ')}`}`}</p>
                <p className="text-xs text-muted-foreground">{spentLine(item.run.spent)}</p></Text>
              <Btn quiet onClick={() => onPast(item.run.id)} className="ml-auto">Megnyitom<ArrowRight aria-hidden /></Btn>
            </Item>)}
      {all && more.map(suggestion)}
    </ul></Rows>
    {!all && more.length > 0 && <Btn quiet onClick={() => setAll(true)} className="mt-1">Még {more.length} javaslat</Btn>}
  </section>
}
