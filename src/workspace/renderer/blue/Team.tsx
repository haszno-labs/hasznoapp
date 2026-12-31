// A running team: tabs over one column (the conversation, what changed, the tmux panels), the asks and the composer under it.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ExternalLink, FileText, Square } from 'lucide-react'
import type { BlueRun, BlueState } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { TerminalView } from '../terminal/TerminalView'
import { Asks } from './Asks'
import { BlueMark, moodOf } from './BlueMark'
import { Budget } from './Budget'
import { Answer, Bubble, COLUMN, Opened, Past, Steps, Under, type Now } from './Conversation'
import { CreditTrouble } from './Credits'
import { ClaudeSignin } from './ClaudeSignin'
import { Pill } from './marks'
import { clock, hasChanges, whoName } from './model'
import { Offers } from './Offer'
import { Btn, Composer, ContextLine, CopyLine, Flags, IconBtn, Limit, TopBar, type OnError } from './parts'
import { Ideas } from './Ideas'
import { Plan } from './Plan'
import { Compare, ResultActions, UNDONE } from './Result'
import { Shot, Shots } from './Shot'
import { Spent } from './Spent'
import { StartCard } from './StartCard'
import { lastClock, repeats, standing, turns } from './talk'
import { Tidy } from './Tidy'
import { Workflow } from './Workflow'

export type Tab = 'chat' | 'changes' | 'panels'

interface Props { state: BlueState; run: BlueRun; past: BlueRun | null; tab: Tab; onTab: (tab: Tab) => void; onBack: () => void; onStop: () => void; /** Opens an agent of the plan on the "Gépem" screen. */ onAgent: (id: string) => void; onSettings: () => void; onError: OnError }

export function Team({ state, run, past, tab: wanted, onTab, onBack, onStop, onAgent, onSettings, onError }: Props) {
  const [terminalId, setTerminalId] = useState<string | null>(null)
  const [text, setText] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const [sending, setSending] = useState(false)
  const [undo, setUndo] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const blue = run.agents.find((a) => a.id === 'blue')
  const alive = !!blue && blue.state !== 'stopped'
  /** BLUE itself could not begin. */
  const unborn = state.starts.find((s) => s.agent === 'blue')
  const start = unborn ?? state.starts[0]
  const finished = run.state === 'finished'
  const changed = hasChanges(run)
  const tab: Tab = wanted === 'changes' && !changed ? 'chat' : wanted
  const panels = !past && tab === 'panels'
  const openTab = (next: Tab): void => { setUndo(false); onTab(next) }

  useEffect(() => {
    let mounted = true
    if (panels && blue?.pane) api.blue.terminal().then((t) => { if (mounted) setTerminalId(t.id) }, onError)
    return () => { mounted = false }
  }, [panels, run.id, blue?.pane]) // eslint-disable-line react-hooks/exhaustive-deps
  // The view ends when the owner detaches from tmux in it (Ctrl-b d); the team goes on, so show it again.
  useEffect(() => {
    if (!panels || !terminalId || !alive) return
    let timer: number | undefined
    const off = api.terminals.onExit((id) => {
      if (id === terminalId) timer = window.setTimeout(() => void api.blue.terminal().then((t) => setTerminalId(t.id), onError), 1000)
    })
    return () => { off(); window.clearTimeout(timer) }
  }, [panels, terminalId, alive]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = run.messages.length
  const stands = standing(state, run)
  const prompts = !past && alive && !unborn && !state.asks.length ? run.prompts ?? [] : []
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [count, run.state, tab, past, state.asks[0]?.id, start?.id, prompts.join('\n')])

  // The card of the work comes and goes under the last words: whoever reads there keeps seeing the end, whoever reads further up is left alone.
  useEffect(() => { const el = list.current; if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 400) el.scrollTo({ top: el.scrollHeight }) }, [stands.busy])

  const send = (): void => {
    if (!text.trim() || sending || !alive || unborn) return
    setSending(true)
    api.blue.say(text).then(() => setText(''), onError).finally(() => setSending(false))
  }

  // The result shows the summary; the same words as a message would only repeat it.
  const messages = finished && run.summary ? run.messages.filter((m) => !(m.from === 'blue' && m.to === 'owner' && !m.picture && m.text === run.summary)) : run.messages
  const goalShown = messages.some((m) => m.from === 'owner' && m.text === run.goal)
  const talk = turns(messages)
  const again = repeats(messages)
  const finalAnswer = messages.findLast((m) => m.kind === 'message' && m.to === 'owner')
  const mood = alive ? moodOf(state) : 'rest'
  /** While somebody works; since: the request it is about. */
  const now: Now | null = stands.busy ? { sign: <BlueMark mood={mood} className="size-6" />, since: talk.at(-1)?.ask?.at ?? run.createdAt, note: stands.word === 'Dolgozik…' ? '' : stands.word } : null
  const shopName = useShopName(run)
  const tabs: [Tab, string][] = [['chat', 'Beszélgetés'], ...(changed ? [['changes', 'Változások'] as [Tab, string]] : []), ['panels', 'Panelek']]

  return <>
    <TopBar left={past ? <Btn quiet onClick={onBack}><ArrowLeft aria-hidden />Vissza a mostanihoz</Btn>
      : <span className="flex min-h-11 items-center gap-2 text-read font-semibold"><BlueMark className="size-5.5" />BLUE</span>}
      middle={!past && <nav aria-label="BLUE nézetei" className="relative flex max-w-full">
        {/* The grey ground is 32 px high, the buttons on it 44 to press. */}
        <span aria-hidden className="absolute inset-x-0 inset-y-1.5 rounded-[9px] bg-sign" />
        {tabs.map(([id, label]) => <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => openTab(id)}
          className={cx('group/seg relative min-h-11 min-w-11 px-0.5 text-sm', tab === id ? 'font-medium' : 'text-muted-foreground hover:text-foreground')}>
          <span className={cx('flex h-7 items-center rounded-[7px] px-3', tab === id && 'bg-seg-on shadow-sm')}>{label}</span></button>)}</nav>}>
      <Flags state={state} onSettings={onSettings} />
      <IconBtn className="sign" label="Szerkesztő megnyitása" onClick={() => void api.blue.openEditor().catch(onError)}><ExternalLink /></IconBtn>
      {/* An earlier conversation on the screen is not what this would stop. */}
      {!past && <IconBtn className="sign" label="Csapat leállítása" onClick={onStop}><Square /></IconBtn>}
    </TopBar>

    {past ? <Past run={past} state={state} onBack={onBack} onSettings={onSettings} onError={onError} inTeam />
      : tab === 'changes' ? <div className="mx-auto flex min-h-0 w-full max-w-[1100px] flex-1 flex-col">
        {run.draft!.undone ? <p className={cx(COLUMN, 'py-8 text-muted-foreground')}>{UNDONE}</p>
          : <Compare key={`${run.id}-${run.draft!.after}-${undo}`} run={run} askUndo={undo} canUndo={run.state !== 'running'} onError={onError} />}
      </div>
        : tab === 'panels' ? <section aria-label="Terminálpanelek" className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 bg-terminal">{terminalId && <TerminalView key={terminalId} terminalId={terminalId} active={false} title="BLUE csapatának paneljei" />}</div>
          <footer className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
            <span>Saját terminálban is megnyithatod:</span><div className="min-w-[200px] flex-1"><CopyLine text={state.attachCommand} /></div>
          </footer>
        </section>
          : <div ref={list} role="log" aria-label="Üzenetek" tabIndex={0} className="relative min-h-24 flex-1 overflow-y-auto">
            {/* relative: words only for a screen reader stay inside what scrolls, else the whole window could. */}
            <div className={cx(COLUMN, 'flex flex-col gap-6 py-8')}>
              {!goalShown && <Bubble meta="A feladat">{run.goal}</Bubble>}
              <Opened />
              {talk.map((turn, i) => {
                const last = i === talk.length - 1, summary = last && finished ? run.summary : null
                // The card of the work in progress stands last: after an answer it begins without steps.
                const tail = turn.parts.at(-1)
                const parts = (last && now && !(tail && 'steps' in tail) ? [...turn.parts, { steps: [] }] : turn.parts).filter((p) => !('answer' in p && again.hidden.has(p.answer)))
                return <div key={i} className="flex flex-col gap-6">
                  {turn.ask && <Bubble above={turn.ask.picture && turn.ask.pictures?.length ? <Shots runId={run.id} ids={[turn.ask.picture, ...turn.ask.pictures]} className="justify-end" /> : undefined}
                    meta={<><span className={turn.ask.from === 'owner' ? 'sr-only' : undefined}>{whoName(run, turn.ask.from)} · </span><time className="on-hover tabular-nums">{clock(turn.ask.at)}</time></>}>{turn.ask.text}</Bubble>}
                  {turn.ask?.picture && !turn.ask.pictures?.length && <div className="ml-auto w-full max-w-[85%] sm:max-w-xs"><Shot runId={run.id} id={turn.ask.picture} caption="A képed" /></div>}
                  {turn.ask?.file && <p className="ml-auto flex max-w-[85%] items-center gap-2 text-sm text-muted-foreground"><FileText aria-hidden className="size-4 shrink-0" /><span className="min-w-0 truncate">{turn.ask.file.name}</span></p>}
                  {(parts.length > 0 || summary || (last && (finished || !now))) && <article aria-label="BLUE válasza" className="flex flex-col gap-4">
                    {parts.map((part, j) => {
                      if ('steps' in part) return <Steps key={j} run={run} steps={part.steps} now={last && j === parts.length - 1 ? now : null} />
                      const m = part.answer, next = parts[j + 1]
                      return <div key={j} className="msg flex flex-col gap-4">
                        <div>{m.from !== 'blue' && <p className="mb-1 text-xs text-muted-foreground">{whoName(run, m.from)}</p>}{m.picture ? <Shot runId={run.id} id={m.picture} caption={m.text} video={m.video} /> : <Answer>{m.text}</Answer>}</div>
                        {/* Under the last of what was said together, and wherever it has to say how often. */}
                        {(again.times.has(m) || (!(next && 'answer' in next) && !(j === parts.length - 1 && summary))) && <Under text={m.text} time={clock(m.at)} times={again.times.get(m)} last={m === finalAnswer} />}
                      </div>
                    })}
                    {summary && <Answer>{summary}</Answer>}
                    {last && finished && (summary || changed) && <div className="flex flex-col gap-1">
                      {summary && <Under text={summary} time={lastClock(run)} last />}
                      <div className="flex flex-wrap items-center gap-2 empty:hidden"><ResultActions run={run} onLook={(u) => { setUndo(u); onTab('changes') }} onError={onError} /></div>
                    </div>}
                    {last && finished && <div className="-my-2"><Spent spent={run.spent} credits={run.credits} /></div>}
                    {last && !now && <Stands word={stands.word} tone={stands.tone} mark={<BlueMark mood={mood} className="size-5 shrink-0" />} />}
                  </article>}
                </div>
              })}
              {!talk.length && (now ? <Steps run={run} steps={[]} now={now} /> : <Stands word={stands.word} tone={stands.tone} mark={<BlueMark mood={mood} className="size-5 shrink-0" />} />)}
              {run.ideas && <Ideas key={run.ideas.startedAt} ideas={run.ideas} use={alive && !past ? (title) => { setText((now) => `${now.trimEnd()}${now.trim() && '\n'}Ezt az ötletet valósítsd meg: ${title}`); box.current?.focus() } : undefined} />}
              {run.plan && <Plan key={[run.plan.title, ...run.plan.steps.map((s) => s.name)].join('\n')} plan={run.plan} onAgent={onAgent} />}
              {run.workflow && <Workflow key={run.workflow.id} workflow={run.workflow} onStop={past ? undefined : () => void api.blue.stopWorkflow().catch(onError)} />}
              {/* What the owner may say next, drawn as their own message that is not sent yet. It only goes into the box, and never stands
                  beside an ask, whose yes is on its card. While something is written there it is paler and cannot be clicked. */}
              {prompts.length > 0 && <div role="group" aria-label="BLUE javasolt üzenetei" aria-live="off" className="flex flex-col items-end gap-2">
                {prompts.map((p) => <button key={p} type="button" disabled={!!text.trim()} title="Az üzenetmezőbe teszi, nem küldi el" onClick={() => { setText((now) => now.trim() ? now : p); box.current?.focus() }}
                  className="min-h-11 max-w-[85%] rounded-[20px] rounded-br-[6px] border border-input px-4 py-2.5 text-left text-read leading-6 whitespace-pre-wrap text-muted-foreground transition-opacity duration-200 [overflow-wrap:anywhere] enabled:hover:bg-secondary enabled:hover:text-foreground disabled:cursor-default disabled:opacity-50 motion-reduce:transition-none">{p}</button>)}
              </div>}
            </div>
          </div>}

    {/* Under every tab, and never remounted by one: an ask stays in sight, and what was read of it stays read. */}
    <div className={cx(COLUMN, 'flex min-h-0 flex-col gap-2 pt-1 pb-4')}>
      {!past && start && <StartCard key={start.id} start={start} onError={onError} onPanel={() => { openTab('panels'); void api.blue.show(start.agent, true).catch(onError) }} />}
      <Asks asks={state.asks} onError={onError} />
      {!past && state.budget && <Budget budget={state.budget} onStop={onStop} onError={onError} />}
      {/* Never on top of an ask. */}
      {!past && <Offers offers={state.asks.length ? [] : state.offers} onError={onError} />}
      {!past && !state.asks.length && state.tidy && <Tidy tidy={state.tidy} onError={onError} />}
      {!alive && !unborn && <p role="alert" className="rounded-2xl bg-pill-bad px-4 py-3 text-destructive">BLUE leállt. Állítsd le a csapatot, és indítsd újra.</p>}
      {!past && <CreditTrouble state={state} onError={onError} />}
      {!past && state.trouble === 'signin' && <ClaudeSignin key={run.id} onError={onError} />}
      {!past && <Limit text={state.limit} />}
      {!past && <ContextLine context={state.context} />}
      {!past && <Composer inputRef={box} label="Üzenet BLUE-nak" send="Küldés" value={text} onChange={setText} onSend={send} disabled={!alive || !!unborn} blocked={sending || !alive || !!unborn || !text.trim()} rows={1} commands={() => api.blue.commands(null)}
        placeholder={unborn ? 'BLUE még nem indult el.' : alive ? 'Írj BLUE-nak' : 'BLUE leállt.'}><span className="min-w-0 truncate px-2 text-xs text-muted-foreground">{shopName}</span></Composer>}
    </div>
  </>
}

/** Where BLUE stands while it does not work: the last line of the conversation, with its mark. */
function Stands({ word, tone, mark }: { word: string; tone: 'wait' | 'bad' | 'quiet'; mark: ReactNode }) {
  return <div className="flex min-h-8 items-center gap-2.5 text-muted-foreground">{mark}{tone === 'quiet' ? <p>{word}</p> : <Pill tone={tone}>{word}</Pill>}</div>
}

/** The run knows only the address of its webshop; until its name is known (or when nobody tells it) the address stands there. */
function useShopName({ shop, store }: BlueRun): string | null {
  const [name, setName] = useState<string | null>(null)
  const ask = store ? null : shop
  useEffect(() => {
    setName(null)
    if (!ask) return
    let mounted = true
    api.blue.shops().then((list) => { if (mounted) setName(list.find((s) => s.slug === ask)?.name ?? null) }, () => undefined)
    return () => { mounted = false }
  }, [ask])
  return store?.name ?? name ?? shop
}
