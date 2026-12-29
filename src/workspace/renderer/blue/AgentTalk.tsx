// The conversation of one agent as the owner's phone shows it: words in bubbles, answers as formatted text, the work between them in one
// quiet line. It is read again and again, so a part that did not change is not drawn again and the place of reading stays.
import { Component, Fragment, createRef, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { BlueChat, BlueMachineRow } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { Edited, Question, Step, Steps, TodosNow, type Opened } from './AgentSteps'
import { Bubble, COLUMN, Under } from './Conversation'
import { groupOf } from './fleet'
import { Turning } from './marks'
import { Markdown } from './Markdown'
import { clock } from './model'
import { Btn } from './parts'
import { usePoll } from './poll'
import { STOPPED, alike, askedOf, dayName, daysOf, joined, planNow, planOf, rowsOf, withEarlier, type Said } from './agent-talk'
import { turnsOf, type TurnEdits } from './turnFiles'

/** Stretches of a record with nothing to show in them: so many are passed with one press. */
const EMPTY = 5
type Earlier = 'idle' | 'loading' | 'failed'
export interface Talk { /** undefined: not looked yet. null: only the screen can be read. */ chat: BlueChat | null | undefined; earlier: Earlier; load: () => void; /** The reader is at the newest lines. */ atEnd: RefObject<boolean> }

/** An agent's conversation, looked at again every 3 seconds; a worker of a swarm has none. */
export function useTalk({ id, kind, cloud }: BlueMachineRow): Talk {
  const none = kind === 'worker' || !!cloud
  const [chat, setChat] = useState<Talk['chat']>(none ? null : undefined)
  const [earlier, setEarlier] = useState<Earlier>('idle')
  const atEnd = useRef(true), latest = useRef(chat), open = useRef(true), loading = useRef(false)
  const put = useCallback((next: Talk['chat']): void => { latest.current = next; if (open.current) setChat(next) }, [])
  useEffect(() => { open.current = true; return () => { open.current = false } }, [])
  // One look that found nothing is no reason to take the conversation away from who reads it.
  const missed = useRef(0)
  const miss = (): void => { if (++missed.current > 1 || !latest.current) put(null) }
  usePoll(() => api.blue.machineChat(id).then((next) => {
    if (next.source === 'screen') return miss()
    missed.current = 0
    put(joined(latest.current ?? null, next, atEnd.current))
  }, miss), none ? null : 3000)
  const load = useCallback((): void => {
    if (loading.current) return
    loading.current = true
    setEarlier('loading')
    void (async () => {
      for (let passed = 0; passed < EMPTY && open.current; passed++) {
        const mark = latest.current?.before
        if (!mark) return
        const page = await api.blue.machineChat(id, mark)
        if (latest.current) put(withEarlier(latest.current, mark, page))
        if (page.items.length) return
      }
    })().then(() => 'idle' as const, () => 'failed' as const).then((how) => { loading.current = false; if (open.current) setEarlier(how) })
  }, [id, put])
  return { chat, earlier, load, atEnd }
}

/** Follows the newest lines only while the reader is at the end; earlier ones that come in above move nothing. A class, because only
 *  getSnapshotBeforeUpdate sees where things were just before they change. */
class Reading extends Component<{ chat: BlueChat; /** What stands at the end changes with it too. */ state: string; atEnd: RefObject<boolean>; children: ReactNode }, object, { fromEnd: number; atEnd: boolean; above: boolean } | null> {
  private box = createRef<HTMLDivElement>()
  private sizes: ResizeObserver | null = null

  private look = (): void => { const el = this.box.current; if (el) this.props.atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }
  private toEnd = (): void => { const el = this.box.current; if (el) el.scrollTop = el.scrollHeight }

  componentDidMount(): void {
    this.props.atEnd.current = true
    this.toEnd()
    // The box under it grows with what is written into it, and the window changes too.
    this.sizes = new ResizeObserver(() => { if (this.props.atEnd.current) this.toEnd() })
    if (this.box.current) this.sizes.observe(this.box.current)
  }
  componentWillUnmount(): void { this.sizes?.disconnect(); this.props.atEnd.current = true }

  getSnapshotBeforeUpdate({ chat, state }: { chat: BlueChat; state: string }): { fromEnd: number; atEnd: boolean; above: boolean } | null {
    const el = this.box.current, first = chat.items[0]?.id, { items } = this.props.chat
    if (!el || (chat.items === items && state === this.props.state)) return null
    this.look()
    return { fromEnd: el.scrollHeight - el.scrollTop, atEnd: this.props.atEnd.current, above: items[0]?.id !== first && items.some((i) => i.id === first) }
  }
  componentDidUpdate(_props: unknown, _state: unknown, was?: { fromEnd: number; atEnd: boolean; above: boolean } | null): void {
    const el = this.box.current
    if (el && was?.above) el.scrollTop = el.scrollHeight - was.fromEnd
    else if (was?.atEnd) this.toEnd()
    this.look()
  }

  render(): ReactNode {
    return <div ref={this.box} data-talk tabIndex={0} role="region" aria-label="Beszélgetés" onScroll={this.look} className="min-h-28 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">{this.props.children}</div>
  }
}

/** Longer than this is folded: an order of BLUE is often pages long. */
const LONG = { chars: 700, lines: 12 }
/** The owner's words, or an order of BLUE: exactly as they were written. */
const Words = memo(function Words({ item, opened }: { item: Said; opened: Opened }) {
  const { text, at, kind, id } = item, open = opened.has(id), folds = text.length > LONG.chars || text.split('\n', LONG.lines + 1).length > LONG.lines
  const who = kind === 'blue' ? <span className="font-semibold text-identity-fg">BLUE</span> : <span className="sr-only">Te</span>
  return <Bubble meta={<>{who}{at && <span className="on-hover">{kind === 'blue' && ' · '}{clock(at)}</span>}</>}>
    <span className={folds && !open ? 'line-clamp-[10]' : undefined}>{text}</span>
    {folds && <button type="button" aria-expanded={open} onClick={(e) => opened.toggle(e, [id], !open)} className="-mb-2 block min-h-11 text-sm font-medium text-white underline underline-offset-2">{open ? 'Kevesebb' : 'Teljes üzenet'}</button>}
  </Bubble>
})

/** A turn is put together anew at every change of the conversation, its steps are not. */
const sameTurn = (a?: TurnEdits, b?: TurnEdits): boolean => a === b || (!!a && !!b && a.cut === b.cut && a.early === b.early && a.helped === b.helped && alike(a.tools, b.tools))
interface AnswerProps { item: Said; last: boolean; /** What the turn it ends has edited. */ turn?: TurnEdits; /** With turn only: a step that opens is no reason to draw the others. */ opened?: Opened }
const Answer = memo(function Answer({ item, last, turn, opened }: AnswerProps) {
  const at = item.at && clock(item.at), edited = turn && opened && <Edited turn={turn} id={item.id} opened={opened} />
  if (item.kind === 'owner') return <div><p className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden className="size-2.5 rounded-[3px] bg-muted-foreground" />Félbeszakítva{at && <span className="text-xs">{at}</span>}</p>{edited}</div>
  return <article className="min-w-0">
    <h3 className="sr-only">{['Az ügynök', at].filter(Boolean).join(' · ')}</h3>
    <Markdown text={item.text} answer />
    {edited}
    {last && <div className="mt-3"><Under text={item.text} time={at || ''} last /></div>}
  </article>
}, (a, b) => a.item === b.item && a.last === b.last && a.opened === b.opened && sameTurn(a.turn, b.turn))

/** state: of the agent, as the list knows it. */
export const AgentTalk = memo(function AgentTalk({ chat, state, earlier, load, atEnd, opened }: Omit<Talk, 'chat'> & { chat: BlueChat; state: string; opened: Opened }) {
  const { items } = chat, works = groupOf(state) === 'working', /** Its turn goes on; one that has ended with a question has said its last words. */ live = works || state === 'permission'
  const { rows, now } = useMemo(() => rowsOf(items, live), [items, live])
  const plan = useMemo(() => live ? planNow(items) : null, [items, live])
  const turns = useMemo(() => turnsOf(items, !live, !!chat.more), [items, live, chat.more])
  const days = daysOf(rows), steps = now.filter((t) => !askedOf(t) && !(plan && planOf(t)))
  return <Reading chat={chat} state={state} atEnd={atEnd}><div className={cx(COLUMN, 'flex flex-col gap-4 py-5')}>
    {chat.more && <div className="flex flex-col items-center text-center text-xs text-muted-foreground">
      {earlier === 'failed' && <p role="alert" className="text-destructive">A korábbi üzeneteket most nem sikerült elolvasni.</p>}
      {/* Not disabled while it loads: the focus would be lost. */}
      {chat.before ? <Btn quiet aria-disabled={earlier === 'loading' || undefined} onClick={load}>{earlier === 'loading' && <Turning className="size-4" />}{earlier === 'failed' ? 'Újra' : 'Korábbiak betöltése'}</Btn> : <p>A korábbi üzenetek a terminálban olvashatók.</p>}
      <p role="status" className="sr-only">{earlier === 'loading' ? 'Betöltöm a korábbiakat…' : ''}</p>
    </div>}
    {rows.map((row) => <Fragment key={row.key}>
      {days.has(row.key) && <p className="self-center pt-1 text-xs font-medium text-muted-foreground">{dayName(days.get(row.key)!)}</p>}
      {/* Their lines have room of their own: with the full gap they would stand too far from the words. */}
      {'tools' in row ? <div className="-my-1.5 min-w-0"><Steps tools={row.tools} opened={opened} /></div>
        : row.item.kind === 'blue' || (row.item.kind === 'owner' && !STOPPED.test(row.item.text)) ? <Words item={row.item} opened={opened} />
          : <Answer item={row.item} last={row.last} turn={turns.get(row.key)} opened={turns.has(row.key) ? opened : undefined} />}
    </Fragment>)}
    {steps.map((t) => <div key={t.id} className="-my-1.5 min-w-0"><Step tool={t} opened={opened} now={works ? 'works' : 'waits'} /></div>)}
    {works && !steps.length && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Turning className="size-4" />Dolgozik…</p>}
    {plan && <TodosNow plan={plan} opened={opened} />}
    {now.map((t) => { const asked = askedOf(t); return asked && <Question key={t.id} asked={asked} /> })}
  </div></Reading>
})
