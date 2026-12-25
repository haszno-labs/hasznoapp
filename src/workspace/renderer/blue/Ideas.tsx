// Ideas on one topic: who is thinking now, then the ordered list.
import { useState } from 'react'
import type { BlueIdeas } from '../../types'
import { cx } from '../shell/ui'
import { Btn } from './parts'

/** So many are open at first: the whole list would push BLUE's answer off the screen. */
const FIRST = 5

const LOOK: Record<BlueIdeas['choosing'], { text: string; dot: string }> = {
  waiting: { text: 'Vár', dot: 'bg-input' },
  working: { text: 'Gondolkodik', dot: 'bg-identity motion-safe:animate-pulse' },
  done: { text: 'Kész', dot: 'bg-brand' },
  failed: { text: 'Nem sikerült', dot: 'bg-destructive' }
}

function Row({ name, state }: { name: string; state: BlueIdeas['choosing'] }) {
  return <li className="flex min-w-0 items-center gap-3 py-1.5">
    <span aria-hidden className={cx('size-2.5 shrink-0 rounded-[3px]', LOOK[state].dot)} />
    <span dir="auto" className="min-w-0 flex-1 truncate">{name}</span>
    <span className="shrink-0 text-xs text-muted-foreground">{LOOK[state].text}</span>
  </li>
}

/** use: puts one idea into the message box; an earlier conversation has none. */
export function Ideas({ ideas, use }: { ideas: BlueIdeas; use?: (title: string) => void }) {
  const [all, setAll] = useState(false)
  const [copied, setCopied] = useState(false)
  const copy = (): void => void navigator.clipboard.writeText(ideas.list.map((x, i) => `${i + 1}. ${x.title}${x.why && `\n${x.why}`}`).join('\n\n')).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => undefined)
  const done = ideas.thinkers.filter((x) => x.state === 'done').length
  const thinkers = <ul className="px-1">{ideas.thinkers.map((x) => <Row key={x.name} {...x} />)}<Row name="Válogatás" state={ideas.choosing} /></ul>
  return <section aria-label="Ötletek" className="rounded-xl bg-card p-3 ring-1 ring-border [overflow-wrap:anywhere]">
    <h2 dir="auto" className="px-1 font-semibold">Ötletek: {ideas.topic}</h2>
    <p role="status" className="mb-2 px-1 text-xs text-muted-foreground">{ideas.state === 'running' ? `${done}/${ideas.thinkers.length} nézőpont kész` : ideas.list.length ? `${ideas.list.length} ötlet, a legjobb elöl` : 'Az ötletgyűjtés nem fejeződött be.'}</p>
    {ideas.list.length ? <>
      <ol className="flex list-decimal flex-col gap-3 pr-1 pl-8 select-text">{(all ? ideas.list : ideas.list.slice(0, FIRST)).map((x) => <li key={x.title} dir="auto"><p className="font-medium">{x.title}</p>{x.why && <p className="text-muted-foreground">{x.why}</p>}
        {use && <button type="button" aria-label={`Ezt kérem: ${x.title}`} onClick={() => use(x.title)} className="-ml-2 min-h-11 px-2 text-xs font-medium text-brand hover:underline">Ezt kérem</button>}</li>)}</ol>
      <div className="mt-2 flex flex-wrap gap-1">
        {ideas.list.length > FIRST && <Btn quiet aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Kevesebb' : `Mind a ${ideas.list.length} ötlet`}</Btn>}
        <Btn quiet onClick={copy}>{copied ? 'Kimásolva' : 'Lista másolása'}</Btn>
      </div>
      <details className="mt-2 text-muted-foreground"><summary className="flex min-h-11 w-fit cursor-pointer items-center px-1 hover:text-foreground">Ki min gondolkodott</summary>{thinkers}</details>
    </> : thinkers}
  </section>
}
