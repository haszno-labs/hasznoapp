// A plan under way: how far it is, and its steps under each other on a line, each with its state, its check and whom it waits for.
import { useState, type AnimationEvent } from 'react'
import { Check, ChevronRight, CircleAlert, CircleCheck, CircleHelp, CircleX, ListChecks } from 'lucide-react'
import type { BlueRun } from '../../types'
import { cx } from '../shell/ui'
import { STEP } from './fleet'
import { Numbered, Pill, Tile, Turning } from './marks'
import { DrawnCheck } from './parts'
import { news, order, planLine, stepsWord, takeApproval, type News, type Order } from './planLayout'

type Step = NonNullable<BlueRun['plan']>['steps'][number]

const BAR: Record<Step['state'], string> = { waiting: 'bg-input', working: 'bg-live motion-safe:animate-pulse', done: 'bg-ok', failed: 'bg-destructive' }

export function Plan({ plan, onAgent }: { plan: NonNullable<BlueRun['plan']>; onAgent: (id: string) => void }) {
  const { steps } = plan
  const flow = order(steps)
  const moving = useNews(steps)
  return <section aria-label="A terv" className="rounded-2xl bg-card p-4 ring-1 ring-border [overflow-wrap:anywhere]">
    <header className="flex items-center gap-3">
      <Tile><ListChecks /></Tile>
      <div className="min-w-0 flex-1">
        <h2 dir="auto" className="text-base font-semibold">Terv: {plan.title}</h2>
        <p className="text-sm text-muted-foreground">{planLine(steps.map((s) => s.state))}{flow.free && ' · Egyszerre futhatnak'}</p>
      </div>
    </header>
    <div aria-hidden className="mt-3 flex gap-1">{steps.map((s, i) => <span key={i} className={cx('h-1 flex-1 rounded-full', BAR[s.state])} />)}</div>
    <ol className="mt-4">{steps.map((s, i) => <Numbered key={i} n={i + 1} last={flow.free || i === steps.length - 1}>
      <StepRow i={i} step={s} flow={flow} onAgent={onAgent} light={moving.lit.indexOf(i)} draw={moving.drawn.includes(i)} onSeen={moving.seen} />
    </Numbered>)}</ol>
  </section>
}

/** Whom a step waits for, and, until it is over, who may run beside it. When all run at once, that is said once for all of them. */
export const flowWords = ({ waits, beside, free }: Order, i: number, state: Step['state'] = 'waiting'): string =>
  [waits[i].length > 0 && `${state === 'waiting' ? 'Erre vár' : 'Előtte'}: ${stepsWord(waits[i])}`, !free && state !== 'done' && state !== 'failed' && beside[i].length > 0 && `Egyszerre futhat: ${stepsWord(beside[i])}`].filter(Boolean).join(' · ')

/** What started or finished while this picture was looked at (or right after the yes). Each step plays each once. */
function useNews(steps: readonly Step[]): News & { seen: (kind: keyof News, i: number) => void } {
  const states = steps.map((s) => s.state)
  const key = states.join()
  const [at, setAt] = useState(() => {
    const first = news(null, states, takeApproval())
    return { key, states, ever: first, playing: first }
  })
  if (at.key !== key) {
    const next = news(at.states, states, false)
    const add = (kind: keyof News): number[] => next[kind].filter((i) => !at.ever[kind].includes(i))
    const lit = add('lit')
    const drawn = add('drawn')
    setAt({ key, states, ever: { lit: [...at.ever.lit, ...lit], drawn: [...at.ever.drawn, ...drawn] }, playing: { lit: [...at.playing.lit, ...lit], drawn: [...at.playing.drawn, ...drawn] } })
  }
  const seen = (kind: keyof News, i: number): void => setAt((a) => ({ ...a, playing: { ...a.playing, [kind]: a.playing[kind].filter((x) => x !== i) } }))
  return { ...at.playing, seen }
}

const CHECK = {
  ok: { Icon: CircleCheck, word: 'Ellenőrzés rendben', colour: 'text-ok' },
  bad: { Icon: CircleX, word: 'Ellenőrzés elbukott', colour: 'text-destructive' },
  none: { Icon: CircleHelp, word: 'Nem lehetett ellenőrizni', colour: 'text-muted-foreground' }
}

function StepRow({ i, step, flow, onAgent, light, draw, onSeen }: {
  i: number; step: Step; flow: Order; onAgent: (id: string) => void
  /** Its place among the steps lighting up, or -1. */ light: number; draw: boolean; onSeen: (kind: keyof News, i: number) => void
}) {
  const { state, agent } = step
  const check = step.check && CHECK[step.check.ok === true ? 'ok' : step.check.ok === false ? 'bad' : 'none']
  const words = flowWords(flow, i, state)
  const body = <>
    <span className="flex w-full items-start gap-2">
      <span className={cx('min-w-0 flex-1 text-read leading-6 font-medium', state === 'waiting' && 'text-muted-foreground')}><span className="sr-only">{i + 1}. lépés: </span><span dir="auto">{step.name}</span></span>
      {state === 'failed' ? <Pill tone="bad" icon={<CircleAlert aria-hidden />}>{STEP.failed.word}</Pill>
        : <span className="flex min-h-6 shrink-0 items-center gap-2 text-sm text-muted-foreground">{STEP[state].word}
          <span className="grid size-5 place-items-center" onAnimationEnd={() => onSeen('drawn', i)}>
            {state === 'done' ? draw ? <DrawnCheck className="size-4.5 text-ok" /> : <Check aria-hidden className="size-4.5 text-ok" /> : state === 'working' ? <Turning /> : <span aria-hidden className="size-2 rounded-full bg-input" />}</span>
        </span>}
      <ChevronRight aria-hidden className={cx('mt-1 size-4 shrink-0 text-muted-foreground', !agent && 'invisible')} />
    </span>
    {check && step.check && <span className={cx('flex items-start gap-1.5 text-sm', check.colour)}>
      <check.Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0"><span className="sr-only">{check.word}: </span><span dir="auto">{step.check.text || check.word}</span></span>
    </span>}
    {words && <span className="text-xs text-muted-foreground">{words}</span>}
  </>
  const shared = {
    className: cx('-mx-2 -my-1.5 flex min-h-11 w-[calc(100%+1rem)] flex-col items-start gap-0.5 rounded-xl px-2 py-1.5 text-left', light >= 0 && 'motion-safe:animate-light'),
    style: light >= 0 ? { animationDelay: `${Math.min(light, 8) * 180}ms`, animationFillMode: 'backwards' } : undefined,
    onAnimationEnd: (e: AnimationEvent) => { if (e.target === e.currentTarget) onSeen('lit', i) }
  }
  return agent
    ? <button type="button" title="Megnyitás a Gépem képernyőn" onClick={() => onAgent(agent)} {...shared} className={cx(shared.className, 'hover:bg-secondary')}>{body}</button>
    : <div {...shared}>{body}</div>
}
