// A plan as a small picture: columns by what waits for what, joined by lines; a list with a line on the left when it is narrow.
import { useLayoutEffect, useRef, useState, type AnimationEvent } from 'react'
import { Check, ChevronRight, CircleCheck, CircleHelp, CircleX } from 'lucide-react'
import type { BlueCheck, BlueRun } from '../../types'
import { cx } from '../shell/ui'
import { STEP } from './fleet'
import { DrawnCheck } from './parts'
import { layout, news, takeApproval, type News } from './planLayout'

type State = keyof typeof STEP
interface Node { name: string; after?: number[]; state?: State; agent?: string | null; check?: BlueCheck; program?: 'claude' | 'codex'; account?: string; ownTree?: boolean; inFolder?: boolean; panel?: string }

export function Plan({ plan, onAgent }: { plan: NonNullable<BlueRun['plan']>; onAgent: (id: string) => void }) {
  return <section aria-label="A terv" className="rounded-xl bg-card p-3 ring-1 ring-border [overflow-wrap:anywhere]">
    <h2 dir="auto" className="mb-2 px-1 font-semibold">Terv: {plan.title}</h2>
    <Picture steps={plan.steps} onAgent={onAgent} />
  </section>
}

/** small: the plan before it starts, on the card that asks for it. */
export function Picture({ steps, small, onAgent }: { steps: readonly Node[]; small?: boolean; onAgent?: (id: string) => void }) {
  const { columns, links, waits } = layout(steps)
  const box = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  const [paths, setPaths] = useState<string[]>([])
  const shape = JSON.stringify([columns, links])
  const min = small ? 124 : 148

  // Measured only when a size changes, never on a refresh that changed nothing.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const node = (key: string): HTMLElement | null => el.querySelector(`[data-node="${key}"]`)
    const draw = (): void => {
      if (!el.clientWidth) return
      const fits = columns.length > 1 && el.clientWidth >= Math.max(NARROW, columns.length * (min + GAP) - GAP)
      setWide(fits)
      const next = !fits || !wide ? [] : links.map((chain) => {
        const at = chain.map(node)
        if (at.some((n) => !n)) return ''
        const [first, ...rest] = at as HTMLElement[]
        let x = first.offsetLeft + first.offsetWidth
        let y = first.offsetTop + first.offsetHeight / 2
        let d = `M${x} ${y}`
        rest.forEach((n, i) => {
          const to = n.offsetTop + n.offsetHeight / 2
          const mid = (x + n.offsetLeft) / 2
          d += `C${mid} ${y} ${mid} ${to} ${n.offsetLeft} ${to}`
          x = n.offsetLeft
          y = to
          if (i < rest.length - 1) d += `H${x += n.offsetWidth}`
        })
        return d
      })
      setPaths((old) => old.join() === next.join() ? old : next)
    }
    draw()
    const size = new ResizeObserver(draw)
    size.observe(el)
    el.querySelectorAll('[data-node]').forEach((n) => size.observe(n))
    return () => size.disconnect()
  }, [shape, wide, min]) // eslint-disable-line react-hooks/exhaustive-deps

  const moving = useNews(steps, !small)
  const together = columns.length === 1 && steps.length > 1

  return <div ref={box} className={cx('relative flex', wide ? 'gap-7' : 'flex-col gap-3', !wide && !together && 'ml-1 border-l-2 border-input pl-3')}>
    {wide && <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible fill-none stroke-input stroke-2">{paths.map((d, i) => <path key={i} d={d} />)}</svg>}
    {columns.map((cells, c) => {
      const many = cells.filter((x) => x.step !== null).length > 1
      // The list reads by number (the picture's order only serves its lines), and a box says where "at once" ends.
      const shown = wide ? cells : [...cells].sort((a, b) => (a.step ?? -1) - (b.step ?? -1))
      return <div key={c} className={cx('min-w-0', wide && 'flex flex-1 basis-0 flex-col justify-center', !wide && many && !together && 'rounded-xl border border-input p-2')}>
        {!wide && many && <p aria-hidden className="mb-1 text-xs text-muted-foreground">Egyszerre futhatnak</p>}
        <ul aria-label={many ? 'Egyszerre futhatnak' : `${c + 1}. kör`}
          className={together ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,160px),1fr))] gap-2' : 'flex flex-col gap-2'}>
          {shown.map((cell) => cell.step === null
            ? <li key={cell.key} aria-hidden data-node={cell.key} className={wide ? 'h-2' : 'hidden'} />
            : <li key={cell.key} data-node={cell.key} className="flex min-w-0">
              <StepNode i={cell.step} step={steps[cell.step]} waits={waits[cell.step]} wide={wide} small={small} onAgent={onAgent}
                light={moving.lit.indexOf(cell.step)} draw={moving.drawn.includes(cell.step)} onSeen={moving.seen} />
            </li>)}
        </ul>
      </div>
    })}
  </div>
}

const GAP = 28
/** Below this (a phone) it is always the list. */
const NARROW = 440

/** What started or finished while this picture was looked at (or right after the yes). Each step plays each once. */
function useNews(steps: readonly Node[], live: boolean): News & { seen: (kind: keyof News, i: number) => void } {
  const states = steps.map((s) => s.state ?? 'waiting')
  const key = states.join()
  const [at, setAt] = useState(() => {
    const first = news(null, states, live && takeApproval())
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

function StepNode({ i, step, waits, wide, small, onAgent, light, draw, onSeen }: {
  i: number; step: Node; waits: number[]; wide: boolean; small?: boolean; onAgent?: (id: string) => void
  /** Its place among the steps lighting up, or -1. */ light: number; draw: boolean; onSeen: (kind: keyof News, i: number) => void
}) {
  const state = step.state
  const check = step.check && CHECK[step.check.ok === true ? 'ok' : step.check.ok === false ? 'bad' : 'none']
  const open = onAgent && step.agent ? step.agent : null
  const body = <>
    <span className="flex w-full items-start gap-1.5">
      <span dir="auto" className="min-w-0 flex-1 font-medium">{i + 1}. {step.name}</span>
      {open && <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
    </span>
    {state && <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      {state === 'done'
        ? <span className="flex text-ok [&_svg]:size-3.5" onAnimationEnd={() => onSeen('drawn', i)}>{draw ? <DrawnCheck className="size-3.5" /> : <Check aria-hidden />}</span>
        : <span aria-hidden className={cx('size-2 shrink-0 rounded-full', STEP[state].dot)} />}
      {STEP[state].word}
    </span>}
    {small && step.program && <span className="text-xs text-muted-foreground">{step.program === 'claude' ? 'Claude Code' : 'Codex'}{step.account && <> · <bdi>{step.account}</bdi></>}</span>}
    {small && step.panel && <span className="text-xs">Már nyitott panel kapja</span>}
    {small && step.ownTree && <span className="text-xs">Külön munkamappát kap</span>}
    {small && step.inFolder && <span className="text-xs">Közvetlenül a mappádban dolgozik</span>}
    {check && step.check && <span className={cx('flex items-start gap-1.5 text-xs', check.colour)}>
      <check.Icon aria-hidden className="mt-px size-3.5 shrink-0" />
      <span className="min-w-0"><span className="sr-only">{check.word}: </span><span dir="auto">{step.check.text || check.word}</span></span>
    </span>}
    {/* A waiting step says for which, also where lines show it. */}
    {waits.length > 0 && <span className={cx('text-xs text-muted-foreground', state !== 'waiting' && (wide || !!state) && 'sr-only')}>{state && state !== 'waiting' ? 'Előtte' : 'Erre vár'}: {waits.map((w) => `${w + 1}.`).join(', ')} lépés</span>}
  </>
  const shared = {
    className: cx('flex min-h-11 w-full min-w-0 flex-col items-start gap-1 rounded-lg bg-background px-2.5 py-2 text-left ring-1',
      step.check?.ok === false || state === 'failed' ? 'ring-destructive' : state === 'working' ? 'ring-identity' : 'ring-input', light >= 0 && 'motion-safe:animate-light'),
    style: light >= 0 ? { animationDelay: `${Math.min(light, 8) * 180}ms`, animationFillMode: 'backwards' } : undefined,
    onAnimationEnd: (e: AnimationEvent) => { if (e.target === e.currentTarget) onSeen('lit', i) }
  }
  return open
    ? <button type="button" title="Megnyitás a Gépem képernyőn" onClick={() => onAgent!(open)} {...shared} className={cx(shared.className, 'hover:bg-secondary')}>{body}</button>
    : <div {...shared}>{body}</div>
}
