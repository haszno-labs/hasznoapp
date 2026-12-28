// What waits for the owner outside the current conversation: other agents' questions, and "Ma" on the first screen.
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, History, Lightbulb, MessageCircleQuestion, Smartphone, X, type LucideIcon } from 'lucide-react'
import { spentLine } from '../../spent'
import type { BlueState, BlueSuggestion, BlueWaiting } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { runTitle } from '../../timed-drafts'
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

/** A permission can be given right here when all of it can be read; anything else is answered in the agent's own window. */
export function Waiting({ list, onError }: { list: BlueWaiting[]; onError: OnError }) {
  return <ul className="divide-y divide-border">{list.map((w) => <li key={w.id} className="px-3 py-2 [overflow-wrap:anywhere]">
    <p dir="auto" className="font-medium">{w.title}</p>
    <p className="text-xs text-muted-foreground">{w.kind === 'permission' ? 'Engedélyt kér' : 'Kérdez'} · {w.where}</p>
    {w.choice ? <Permission key={w.choice.id} agent={w.id} choice={w.choice} onError={onError} className="mt-1" />
      : <p dir="auto" className="mt-1 line-clamp-4 text-xs whitespace-pre-wrap text-muted-foreground select-text">{w.text}</p>}
    <Btn title="A terminálodban előtérbe hozza ezt a panelt" onClick={() => void api.blue.showWaiting(w.id).catch(onError)} quiet className="mt-1 -ml-3 text-identity-fg!">Odaugrom</Btn>
  </li>)}</ul>
}

const Item = ({ icon: Icon, tone, children }: { icon: LucideIcon; tone?: string; children: ReactNode }): ReactNode =>
  <li className="flex gap-3 py-3 motion-safe:animate-rise"><Icon aria-hidden className={cx('mt-1 size-4 shrink-0', tone ?? 'text-muted-foreground')} />
    <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-3 gap-y-1 text-sm [overflow-wrap:anywhere]">{children}</div></li>

const Text = ({ children }: { children: ReactNode }): ReactNode => <div className="min-w-[200px] flex-1">{children}</div>

interface Props { items: TodayItem[]; more: BlueSuggestion[]; state: BlueState; waiting: BlueWaiting[]; disabled: boolean; onMachine: () => void; onPast: (id: string) => void; onSettings: () => void; onError: OnError }

/** At most four things that are really known and the summary above has not said; the further suggestions open under them. */
export function Today({ items, more, state, waiting, disabled, onMachine, onPast, onSettings, onError }: Props) {
  const [all, setAll] = useState(false)
  const act = (id: string, take: boolean): void => void api.blue.suggestion(id, take).catch(onError)
  const suggestion = (s: BlueSuggestion): ReactNode => <Item key={s.id} icon={Lightbulb} tone="text-identity-fg">
    <Text><p dir="auto" className="font-medium">{s.title}</p>
      <p dir="auto" className="mt-0.5 text-muted-foreground">{s.why}</p>
      <details open className="text-xs text-muted-foreground"><summary className="min-h-11 cursor-pointer content-center">{[s.store?.name ?? s.shop, s.page && pageName(s.page)].filter(Boolean).join(' · ') || 'Egész webshop'} · pontos feladat</summary>
        <p dir="auto" className="whitespace-pre-wrap select-text">{s.task}</p></details></Text>
    <div className="ml-auto flex gap-1"><Btn disabled={disabled} onClick={() => act(s.id, true)}>Csináld meg</Btn>
      <IconBtn label="Nem kell" onClick={() => act(s.id, false)}><X /></IconBtn></div>
  </Item>
  const first = waiting[0]
  return <section aria-labelledby="today"><h2 id="today" className="text-xs font-medium text-muted-foreground">Ma</h2>
    <ul className="mt-1 divide-y divide-border">
      {items.map((item) => item.kind === 'waiting' ? first && <Item key="waiting" icon={MessageCircleQuestion} tone="text-claude">
        <Text><p className="font-medium text-claude">{waiting.length === 1 ? 'Egy ügynök vár rád' : `${waiting.length} ügynök vár rád`}</p>
          <p dir="auto" className="line-clamp-2 text-muted-foreground">{first.title}: {first.text}</p></Text>
        <Btn onClick={onMachine} className="ml-auto">Megnézem</Btn>
      </Item>
        : item.kind === 'phone' ? <Item key="phone" icon={Smartphone} tone="text-busy">
          <Text><div role="status"><p className="font-medium">A telefonos elérés most nem él</p><p className="text-muted-foreground">{state.phone.note ?? PHONE_LINK[state.phone.link]}</p></div></Text>
          <Btn onClick={onSettings} className="ml-auto">Beállítás</Btn>
        </Item>
          : item.kind === 'suggestion' ? suggestion(item.suggestion)
            : <Item key="last" icon={History}>
              <Text><p dir="auto" className="line-clamp-2 font-medium">{runTitle(item.run)}</p>
                <p className="text-muted-foreground">Legutóbb, {day(item.run.createdAt)} · {outcome(item.run)}{hasChanges(item.run) && ` · ${item.run.draft!.undone ? 'visszavonva' : `módosult: ${changedPages(item.run).map(pageName).join(', ')}`}`}</p>
                <p className="text-xs text-muted-foreground">{spentLine(item.run.spent)}</p></Text>
              <Btn quiet onClick={() => onPast(item.run.id)} className="ml-auto">Megnyitom<ArrowRight aria-hidden /></Btn>
            </Item>)}
      {all && more.map(suggestion)}
    </ul>
    {!all && more.length > 0 && <Btn quiet onClick={() => setAll(true)} className="-ml-3">Még {more.length} javaslat</Btn>}
  </section>
}
