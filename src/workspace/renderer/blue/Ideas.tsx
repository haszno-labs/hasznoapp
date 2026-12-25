// Ideas on one topic: who is thinking now, then the ordered list.
import type { BlueIdeas } from '../../types'
import { cx } from '../shell/ui'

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

export function Ideas({ ideas }: { ideas: BlueIdeas }) {
  const done = ideas.thinkers.filter((x) => x.state === 'done').length
  const thinkers = <ul className="px-1">{ideas.thinkers.map((x) => <Row key={x.name} {...x} />)}<Row name="Válogatás" state={ideas.choosing} /></ul>
  return <section aria-label="Ötletek" className="rounded-xl bg-card p-3 ring-1 ring-border [overflow-wrap:anywhere]">
    <h2 dir="auto" className="px-1 font-semibold">Ötletek: {ideas.topic}</h2>
    <p role="status" className="mb-2 px-1 text-xs text-muted-foreground">{ideas.state === 'running' ? `${done}/${ideas.thinkers.length} nézőpont kész` : ideas.list.length ? `${ideas.list.length} ötlet, a legjobb elöl` : 'Az ötletgyűjtés nem fejeződött be.'}</p>
    {ideas.list.length ? <>
      <ol className="flex list-decimal flex-col gap-3 pr-1 pl-8 select-text">{ideas.list.map((x) => <li key={x.title} dir="auto"><p className="font-medium">{x.title}</p>{x.why && <p className="text-muted-foreground">{x.why}</p>}</li>)}</ol>
      <details className="mt-2 text-muted-foreground"><summary className="flex min-h-11 w-fit cursor-pointer items-center px-1 hover:text-foreground">Ki min gondolkodott</summary>{thinkers}</details>
    </> : thinkers}
  </section>
}
