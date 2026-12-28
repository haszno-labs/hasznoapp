// A running team: tabs over one column (the conversation, what changed, the tmux panels), the asks and the composer under it.
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ExternalLink, FileText, Square } from 'lucide-react'
import type { BlueMessage, BlueRun, BlueState } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { TerminalView } from '../terminal/TerminalView'
import { Asks } from './Asks'
import { BlueMark, moodOf, type Mood } from './BlueMark'
import { Answer, Bubble, COLUMN, CopyAnswer, Past, Steps } from './Conversation'
import { CreditTrouble } from './Credits'
import { clock, hasChanges, outcome, turns, whoName } from './model'
import { Offers } from './Offer'
import { Btn, Composer, ContextLine, CopyLine, Flags, IconBtn, Limit, TopBar, type OnError } from './parts'
import { Ideas } from './Ideas'
import { Plan } from './Plan'
import { Compare, ResultActions, UNDONE } from './Result'
import { Shot, Shots } from './Shot'
import { Spent } from './Spent'
import { StartCard } from './StartCard'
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
  const prompts = !past && alive && !unborn && !state.asks.length ? run.prompts ?? [] : []
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [count, run.state, tab, past, state.asks[0]?.id, start?.id, prompts.join('\n')])

  const send = (): void => {
    if (!text.trim() || sending || !alive || unborn) return
    setSending(true)
    api.blue.say(text).then(() => setText(''), onError).finally(() => setSending(false))
  }

  // The result shows the summary; the same words as a message would only repeat it.
  const messages = finished && run.summary ? run.messages.filter((m) => !(m.from === 'blue' && m.to === 'owner' && !m.picture && m.text === run.summary)) : run.messages
  const goalShown = messages.some((m) => m.from === 'owner' && m.text === run.goal)
  const talk = turns(messages)
  const now = unborn ? unborn.kind === 'none' || unborn.kind === 'tools' ? 'BLUE nem indult el' : 'Még nem indult el, rád vár' : !alive ? 'BLUE leállt' : state.asks.length ? 'A válaszodra vár'
    : finished ? run.drafts ? outcome(run) : run.survey ? 'Átnézte a webshopod' : 'Kész'
      : run.drafts ? 'Időzített feladaton dolgozik, csak vázlatot menthet' : run.survey ? 'Átnézi a webshopod, semmin nem változtat' : blue?.state === 'working' || run.ideas?.state === 'running' || run.workflow?.state === 'running' ? 'Dolgozik…' : 'Várakozik'
  const mood = alive ? moodOf(state) : 'rest'
  const tabs: [Tab, string][] = [['chat', 'Beszélgetés'], ...(changed ? [['changes', 'Változások'] as [Tab, string]] : []), ['panels', 'Panelek']]

  return <>
    <TopBar left={past ? <Btn quiet onClick={onBack}><ArrowLeft aria-hidden />Vissza a mostanihoz</Btn>
      : <nav aria-label="BLUE nézetei" className="flex gap-1 sm:gap-4">{tabs.map(([id, label]) => <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => openTab(id)}
        className={cx('relative min-h-12 min-w-11 px-1 text-sm', tab === id ? "font-medium after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-foreground after:content-['']" : 'text-muted-foreground hover:text-foreground')}>{label}</button>)}</nav>}>
      <Flags state={state} onSettings={onSettings} />
      <IconBtn label="Szerkesztő megnyitása" onClick={() => void api.blue.openEditor().catch(onError)}><ExternalLink /></IconBtn>
      {/* An earlier conversation on the screen is not what this would stop. */}
      {!past && <IconBtn label="Csapat leállítása" onClick={onStop}><Square /></IconBtn>}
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
          : <div ref={list} role="log" aria-label="Üzenetek" tabIndex={0} className="min-h-24 flex-1 overflow-y-auto">
            <div className={cx(COLUMN, 'flex flex-col gap-6 py-8')}>
              {!goalShown && <Bubble meta="A feladat">{run.goal}</Bubble>}
              {talk.map((turn, i) => {
                const last = i === talk.length - 1
                const summary = last && finished ? run.summary : null
                const answer = summary ?? turn.answers.at(-1)?.text
                return <div key={i} className="flex flex-col gap-4">
                  {turn.ask && <Bubble above={turn.ask.picture && turn.ask.pictures?.length ? <Shots runId={run.id} ids={[turn.ask.picture, ...turn.ask.pictures]} className="my-1 justify-end" /> : undefined} meta={<>{whoName(run, turn.ask.from)} · <time>{clock(turn.ask.at)}</time></>}>{turn.ask.text}</Bubble>}
                  {turn.ask?.picture && !turn.ask.pictures?.length && <div className="ml-auto w-full max-w-[85%] sm:max-w-xs"><Shot runId={run.id} id={turn.ask.picture} caption="A képed" /></div>}
                  {turn.ask?.file && <p className="ml-auto flex max-w-[85%] items-center gap-2 text-sm text-muted-foreground"><FileText aria-hidden className="size-4 shrink-0" /><span className="min-w-0 truncate">{turn.ask.file.name}</span></p>}
                  <article aria-label="BLUE válasza" className="flex flex-col gap-2">
                    <Status run={run} steps={turn.steps} label={last ? now : 'Kész'} mood={last ? mood : null} />
                    {turn.answers.map((m, j) => <div key={`${m.at}-${j}`}>{m.from !== 'blue' && <p className="text-xs text-muted-foreground">{whoName(run, m.from)}</p>}{m.picture ? <Shot runId={run.id} id={m.picture} caption={m.text} video={m.video} /> : <Answer>{m.text}</Answer>}</div>)}
                    {summary && <Answer>{summary}</Answer>}
                    {(answer || (last && finished && changed)) && <div className="-ml-3 flex flex-wrap items-center gap-1">
                      {answer && <CopyAnswer text={answer} />}
                      {last && finished && <ResultActions run={run} onLook={(u) => { setUndo(u); onTab('changes') }} onError={onError} />}
                    </div>}
                    {last && finished && <Spent spent={run.spent} credits={run.credits} />}
                  </article>
                </div>
              })}
              {!talk.length && <Status run={run} steps={[]} label={now} mood={mood} />}
              {run.ideas && <Ideas key={run.ideas.startedAt} ideas={run.ideas} use={alive && !past ? (title) => { setText((now) => `${now.trimEnd()}${now.trim() && '\n'}Ezt az ötletet valósítsd meg: ${title}`); box.current?.focus() } : undefined} />}
              {run.plan && <Plan key={[run.plan.title, ...run.plan.steps.map((s) => s.name)].join('\n')} plan={run.plan} onAgent={onAgent} />}
              {run.workflow && <Workflow key={run.workflow.id} workflow={run.workflow} onStop={past ? undefined : () => void api.blue.stopWorkflow().catch(onError)} />}
              {/* What the owner may say next, drawn as their own message that is not sent yet. It only goes into the box, and never stands
                  beside an ask, whose yes is on its card. While something is written there it is paler and cannot be clicked. */}
              {prompts.length > 0 && <div role="group" aria-label="BLUE javasolt üzenetei" aria-live="off" className="flex flex-col items-end gap-2">
                {prompts.map((p) => <button key={p} type="button" disabled={!!text.trim()} title="Az üzenetmezőbe teszi, nem küldi el" onClick={() => { setText((now) => now.trim() ? now : p); box.current?.focus() }}
                  className="min-h-11 max-w-[85%] rounded-3xl border border-input px-4 py-2.5 text-left text-read leading-6 whitespace-pre-wrap text-muted-foreground transition-opacity duration-200 [overflow-wrap:anywhere] enabled:hover:bg-secondary enabled:hover:text-foreground disabled:cursor-default disabled:opacity-50 motion-reduce:transition-none">{p}</button>)}
              </div>}
            </div>
          </div>}

    {/* Under every tab, and never remounted by one: an ask stays in sight, and what was read of it stays read. */}
    <div className={cx(COLUMN, 'flex min-h-0 flex-col gap-2 pt-1 pb-4')}>
      {!past && start && <StartCard key={start.id} start={start} onError={onError} onPanel={() => { openTab('panels'); void api.blue.show(start.agent, true).catch(onError) }} />}
      <Asks asks={state.asks} onError={onError} />
      {/* Never on top of an ask. */}
      {!past && <Offers offers={state.asks.length ? [] : state.offers} onError={onError} />}
      {!past && !state.asks.length && state.tidy && <Tidy tidy={state.tidy} onError={onError} />}
      {!alive && !unborn && <p role="alert" className="rounded-lg bg-destructive/15 px-3 py-2 text-destructive">BLUE leállt. Állítsd le a csapatot, és indítsd újra.</p>}
      {!past && <CreditTrouble state={state} onError={onError} />}
      {!past && <Limit text={state.limit} />}
      {!past && <ContextLine context={state.context} />}
      {!past && <Composer inputRef={box} label="Üzenet BLUE-nak" send="Küldés" value={text} onChange={setText} onSend={send} disabled={!alive || !!unborn} blocked={sending || !alive || !!unborn || !text.trim()} rows={1} commands={() => api.blue.commands(null)}
        placeholder={unborn ? 'BLUE még nem indult el.' : alive ? 'Írj BLUE-nak' : 'BLUE leállt.'}><span className="min-w-0 truncate px-2 text-xs text-muted-foreground">{run.store?.name ?? run.shop}</span></Composer>}
    </div>
  </>
}

/** Where BLUE stands now, with its mark beside it; the mark's light is the sign of live work. */
/** An earlier turn has no mark, but is the same component: steps the owner opened stay open when a new turn arrives. */
function Status({ run, steps, label, mood }: { run: BlueRun; steps: BlueMessage[]; label: string; mood: Mood | null }) {
  return <div className="flex items-start gap-2">
    {mood && <BlueMark mood={mood} className={cx('size-6 shrink-0', steps.length ? 'mt-2.5' : 'mt-1')} />}
    <div className="min-w-0 flex-1"><Steps run={run} steps={steps} label={label} /></div>
  </div>
}
