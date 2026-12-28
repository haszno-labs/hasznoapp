// Ideas on one topic: who is thinking now, then the ordered list.
import { useState } from 'react'
import type { BlueIdeas } from '../../types'
import { Fold, Pill, Turning } from './marks'
import { Btn, DrawnCheck } from './parts'

/** So many are open at first: the whole list would push BLUE's answer off the screen. */
const FIRST = 5

const WORD: Record<BlueIdeas['choosing'], string> = { waiting: 'Vár', working: 'Gondolkodik', done: 'Kész', failed: 'Nem sikerült' }

function Row({ name, state }: { name: string; state: BlueIdeas['choosing'] }) {
  return <li className="flex min-h-10 min-w-0 items-center gap-3 text-sm">
    <span dir="auto" className="min-w-0 flex-1 truncate">{name}</span>
    {state === 'failed' ? <Pill tone="bad">{WORD[state]}</Pill> : <><span className="shrink-0 text-xs text-muted-foreground">{WORD[state]}</span>{state === 'working' ? <Turning /> : state === 'done' && <DrawnCheck className="size-4.5 text-muted-foreground" />}</>}
  </li>
}

/** use: puts one idea into the message box; an earlier conversation has none. */
export function Ideas({ ideas, use }: { ideas: BlueIdeas; use?: (title: string) => void }) {
  const [all, setAll] = useState(false)
  const [copied, setCopied] = useState(false)
  const copy = (): void => void navigator.clipboard.writeText(ideas.list.map((x, i) => `${i + 1}. ${x.title}${x.why && `\n${x.why}`}`).join('\n\n')).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => undefined)
  const done = ideas.thinkers.filter((x) => x.state === 'done').length
  const thinkers = <ul>{ideas.thinkers.map((x) => <Row key={x.name} {...x} />)}<Row name="Válogatás" state={ideas.choosing} /></ul>
  return <section aria-label="Ötletek" className="rounded-[22px] bg-card px-4 pt-3.5 pb-1.5 ring-1 ring-border [overflow-wrap:anywhere]">
    <h2 dir="auto" className="text-read font-semibold">Ötletek: {ideas.topic}</h2>
    <p role="status" className="text-xs text-muted-foreground">{ideas.state === 'running' ? `${done}/${ideas.thinkers.length} nézőpont kész` : ideas.list.length ? `${ideas.list.length} ötlet, a legjobb elöl` : 'Az ötletgyűjtés nem fejeződött be.'}</p>
    {ideas.list.length ? <>
      <ol className="mt-2 divide-y divide-border select-text">{(all ? ideas.list : ideas.list.slice(0, FIRST)).map((x, i) => <li key={x.title} className="flex gap-3 py-3">
        <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
        <div dir="auto" className="min-w-0 flex-1"><p className="text-read leading-6 font-medium">{x.title}</p>{x.why && <p className="text-sm leading-[1.5] text-muted-foreground">{x.why}</p>}</div>
        {use && <Btn quiet aria-label={`Ezt kérem: ${x.title}`} onClick={() => use(x.title)} className="-my-1.5 -mr-2 shrink-0 text-identity-fg!">Ezt kérem</Btn>}</li>)}</ol>
      <div className="border-t border-border"><div className="-ml-3 flex flex-wrap gap-1">
        {ideas.list.length > FIRST && <Btn quiet aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Kevesebb' : `Mind a ${ideas.list.length} ötlet`}</Btn>}
        <Btn quiet onClick={copy}>{copied ? 'Kimásolva' : 'Lista másolása'}</Btn>
      </div></div>
      <Fold label="Ki min gondolkodott">{thinkers}</Fold>
    </> : <div className="mt-2 border-t border-border py-1">{thinkers}</div>}
  </section>
}
