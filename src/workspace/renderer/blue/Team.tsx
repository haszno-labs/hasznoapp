// A running team: tabs over one column (the conversation, what changed, the tmux panels), the asks and the composer under it.
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, ExternalLink, Square } from 'lucide-react'
import type { BlueRun, BlueState } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { TerminalView } from '../terminal/TerminalView'
import { Asks } from './Asks'
import { Answer, Bubble, COLUMN, CopyAnswer, Past, Steps } from './Conversation'
import { STEP } from './fleet'
import { clock, hasChanges, turns, whoName } from './model'
import { Btn, Composer, CopyLine, Flags, IconBtn, TopBar, type OnError } from './parts'
import { Compare, ResultActions, UNDONE } from './Result'

export type Tab = 'chat' | 'changes' | 'panels'

interface Props { state: BlueState; run: BlueRun; past: BlueRun | null; tab: Tab; onTab: (tab: Tab) => void; onBack: () => void; onStop: () => void; /** Opens an agent of the plan on the "Gépem" screen. */ onAgent: (id: string) => void; onSettings: () => void; onError: OnError }

export function Team({ state, run, past, tab: wanted, onTab, onBack, onStop, onAgent, onSettings, onError }: Props) {
  const [terminalId, setTerminalId] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [undo, setUndo] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const blue = run.agents.find((a) => a.id === 'blue')
  const alive = !!blue && blue.state !== 'stopped'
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
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [count, run.state, tab, past, state.asks[0]?.id])

  const send = (): void => {
    if (!text.trim() || sending || !alive) return
    setSending(true)
    api.blue.say(text).then(() => setText(''), onError).finally(() => setSending(false))
  }

  // The result shows the summary; the same words as a message would only repeat it.
  const messages = finished && run.summary ? run.messages.filter((m) => !(m.from === 'blue' && m.to === 'owner' && m.text === run.summary)) : run.messages
  const goalShown = messages.some((m) => m.from === 'owner' && m.text === run.goal)
  const talk = turns(messages)
  const now = !alive ? 'BLUE leállt' : state.asks.length ? 'A válaszodra vár'
    : finished ? run.survey ? 'Átnézte a webshopod' : 'Kész'
      : run.survey ? 'Átnézi a webshopod, semmin nem változtat' : blue?.state === 'working' ? 'Dolgozik…' : 'Várakozik'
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
                  {turn.ask && <Bubble meta={<>{whoName(run, turn.ask.from)} · <time>{clock(turn.ask.at)}</time></>}>{turn.ask.text}</Bubble>}
                  <article aria-label="BLUE válasza" className="flex flex-col gap-2">
                    <Steps run={run} steps={turn.steps} label={last ? now : 'Kész'} live={last && alive && !finished && blue?.state === 'working'} />
                    {turn.answers.map((m, j) => <div key={`${m.at}-${j}`}>{m.from !== 'blue' && <p className="text-xs text-muted-foreground">{whoName(run, m.from)}</p>}<Answer>{m.text}</Answer></div>)}
                    {summary && <Answer>{summary}</Answer>}
                    {(answer || (last && finished && changed)) && <div className="-ml-3 flex flex-wrap items-center gap-1">
                      {answer && <CopyAnswer text={answer} />}
                      {last && finished && <ResultActions run={run} onLook={(u) => { setUndo(u); onTab('changes') }} onError={onError} />}
                    </div>}
                  </article>
                </div>
              })}
              {!talk.length && <Steps run={run} steps={[]} label={now} live={alive && !finished} />}
              {run.plan && <Plan plan={run.plan} onAgent={onAgent} />}
            </div>
          </div>}

    {/* Under every tab, and never remounted by one: an ask stays in sight, and what was read of it stays read. */}
    <div className={cx(COLUMN, 'flex min-h-0 flex-col gap-2 pt-1 pb-4')}>
      <Asks asks={state.asks} onError={onError} />
      {!alive && <p role="alert" className="rounded-lg bg-destructive/15 px-3 py-2 text-destructive">BLUE leállt. Állítsd le a csapatot, és indítsd újra.</p>}
      {!past && <Composer label="Üzenet BLUE-nak" send="Küldés" value={text} onChange={setText} onSend={send} disabled={!alive} blocked={sending || !alive || !text.trim()} rows={1}
        placeholder={alive ? 'Írj BLUE-nak' : 'BLUE leállt.'}><span className="min-w-0 truncate px-2 text-xs text-muted-foreground">{run.shop}</span></Composer>}
    </div>
  </>
}

function Plan({ plan, onAgent }: { plan: NonNullable<BlueRun['plan']>; onAgent: (id: string) => void }) {
  const line = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-1 text-left'
  return <section aria-label="A terv" className="rounded-xl bg-card p-2 ring-1 ring-border [overflow-wrap:anywhere]">
    <h2 dir="auto" className="px-2 py-1 font-semibold">Terv: {plan.title}</h2>
    <ol>{plan.steps.map((s, i) => {
      const body = <><span aria-hidden className={cx('size-2 shrink-0 rounded-full', STEP[s.state].dot)} /><span dir="auto" className="min-w-0 flex-1">{i + 1}. {s.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{STEP[s.state].word}</span></>
      return <li key={i}>{s.agent
        ? <button type="button" title="Megnyitás a Gépem képernyőn" onClick={() => onAgent(s.agent!)} className={cx(line, 'hover:bg-secondary')}>{body}<ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" /></button>
        : <div className={line}>{body}<span aria-hidden className="size-4 shrink-0" /></div>}</li>
    })}</ol>
  </section>
}
