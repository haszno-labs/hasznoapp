// What an agent did between two messages, as on the phone: one quiet line that opens to the steps, the files a turn has edited, its to-do
// list and its question. All of it is strangers' data and stands here as plain text.
import { memo, useCallback, useEffect, useMemo, useReducer, useState, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Check, ChevronRight, Circle, CircleCheck, CircleDot, CodeXml, Copy } from 'lucide-react'
import { IconButton, cx } from '../shell/ui'
import { Markdown } from './Markdown'
import { PlusMinus, Rows, Turning } from './marks'
import { COMMANDS, alike, askedOf, isRefused, isTold, nameOfTool, planOf, reasonOf, sortOf, spaced, stepTitle, stillWrong, type Todos, type TodoState, type Tool } from './agent-talk'
import { filesOf, signedOf, summaryOf, type TurnEdits, type TurnFile } from './turnFiles'
import { lasted } from './workflowModel'

// ── What is open ────────────────────────────────────────────────────────────

/** Changes the page, and the clicked line stays under the pointer. */
function inPlace(el: HTMLElement, change: () => void): void {
  const top = el.getBoundingClientRect().top
  flushSync(change)
  const moved = el.getBoundingClientRect().top - top, scroller = el.closest('[data-talk]')
  if (scroller && moved) scroller.scrollTop += moved
}

/** What is open, by id. Kept outside the conversation: a step stays open when it ends, when more come after it, and while the terminal is shown. */
export interface Opened { has: (id: string) => boolean; toggle: (at: MouseEvent<HTMLElement>, ids: string[], open: boolean) => void }
export function useOpened(): Opened {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set())
  const toggle = useCallback<Opened['toggle']>((e, which, open) =>
    inPlace(e.currentTarget, () => setIds((now) => new Set(open ? [...now, ...which] : [...now].filter((id) => !which.includes(id))))), [])
  return useMemo(() => ({ has: (id) => ids.has(id), toggle }), [ids, toggle])
}

const Chevron = ({ open }: { open: boolean }): ReactNode => <ChevronRight aria-hidden className={cx('size-4 shrink-0 motion-safe:transition-transform', open && 'rotate-90')} />

// ── Words as in a terminal ──────────────────────────────────────────────────

/** About so many letters stand in a row of the column. */
const LETTERS = 90
/** Rows: a text with more is folded, and shows this many of its beginning and of its end. */
const [MOST, SHOWN] = [18, 6]
const heightOf = (line: string): number => Math.max(1, Math.ceil(line.length / LETTERS))
const clip = (line: string): string => line.length > SHOWN * LETTERS ? `${line.slice(0, SHOWN * LETTERS)}…` : line
/** How many lines from the front fit. One always does: it is cut when it is long. */
function fitting(lines: string[]): number {
  let height = 0
  const n = lines.findIndex((line) => (height += heightOf(line)) > SHOWN)
  return n < 0 ? lines.length : Math.max(1, n)
}

const asText = (lines: string[]): ReactNode => lines.join('\n')
/** A long text as its first and last lines, with "… még 40 sor" between them. For inside a <pre>. */
function Folded({ text, show = asText }: { text: string; show?: (lines: string[]) => ReactNode }) {
  const [whole, setWhole] = useState(false)
  const lines = text.split('\n')
  if (lines.reduce((n, line) => n + heightOf(line), 0) <= MOST) return show(lines)
  const head = fitting(lines), tail = head < lines.length ? Math.min(lines.length - head, fitting(lines.slice(head).reverse())) : 0
  const hidden = lines.length - head - tail
  return <>
    {show(whole ? lines : lines.slice(0, head).map(clip))}
    {/* The same button before and after, so the focus stays on it. */}
    <button type="button" aria-expanded={whole} className="block min-h-9 w-full px-3 text-left font-sans text-xs font-medium text-muted-foreground hover:text-foreground"
      onClick={(e) => inPlace(whole ? e.currentTarget : e.currentTarget.closest('pre') ?? e.currentTarget, () => setWhole(!whole))}>
      {whole ? 'Kevesebb' : hidden > 0 ? `… még ${hidden} sor` : 'Teljes szöveg'}</button>
    {!whole && tail > 0 && show(lines.slice(-tail).map(clip))}
  </>
}

function CopyWords({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState(false)
  return <IconButton label={done ? 'Kimásolva' : label} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => undefined)}>{done ? <Check /> : <Copy />}</IconButton>
}

/** copy: what its button is called; it copies all of the text. */
function Mono({ text, copy, before, show, quiet }: { text: string; copy?: string; before?: ReactNode; show?: (lines: string[]) => ReactNode; quiet?: boolean }) {
  return <pre dir="ltr" className={cx('m-0 flow-root py-2.5 font-mono text-xs leading-5 whitespace-pre-wrap select-text [overflow-wrap:anywhere]', quiet && 'text-muted-foreground', !show && 'px-3 [&>button]:-mx-3')}>
    {copy && <span className="float-right -mt-1 -mr-1.5 ml-2 font-sans"><CopyWords label={copy} text={text} /></span>}
    {before}<Folded text={text} show={show} /></pre>
}

/** Around one or more of them. */
const BOX = 'divide-y divide-border overflow-hidden rounded-xl bg-background ring-1 ring-border'

const TINT: Record<string, string> = { '+': 'bg-pill-ok text-pill-ok-fg', '-': 'bg-pill-bad text-destructive' }
/** The lines of an edit, green and red by their sign; a long one goes on under its own beginning. */
const changes = (lines: string[]): ReactNode => lines.map((line, i) => /^[+ -]/.test(line)
  ? <span key={i} className={cx('block min-h-5 pr-3 pl-[calc(0.75rem+2ch)] -indent-[2ch]', TINT[line[0]!] ?? 'text-muted-foreground')}>{line[0]} {line.slice(1)}</span>
  // Without a sign: the name of a file in a patch, and what was hidden or left out.
  : <span key={i} className="block min-h-5 px-3 text-muted-foreground">{line}</span>)
/** "path: web/src": what a tool was given, one to a line. */
const fields = (lines: string[]): ReactNode => lines.map((line, i) => {
  const [, key, value] = /^([A-Za-z_][\w-]{0,40}): (.*)$/.exec(line) ?? []
  return <span key={i} className="block min-h-5 px-3">{key ? <><span className="text-muted-foreground">{spaced(key)}: </span>{value}</> : line}</span>
})

// ── One step ────────────────────────────────────────────────────────────────

const LABEL = 'px-3 pt-2.5 text-xs font-medium text-muted-foreground'
/** What a helper was asked, and its answer. What Claude Code adds for the agent itself is left out. */
function Helper({ input, output, state }: Tool) {
  const answer = (output ?? '').replace(/\n?agentId: [\w-]+ \([^]*$/, '').replace(/<usage>[^]*$/, '').trim()
  return <>
    {input && <div><p className={LABEL}>Feladat</p><pre dir="auto" className="m-0 px-3 pt-1 pb-2.5 font-sans text-sm leading-6 whitespace-pre-wrap select-text [overflow-wrap:anywhere] [&>button]:-mx-3"><Folded text={input} /></pre></div>}
    {/^Async agent launched/.test(output ?? '') ? <p className="px-3 py-2.5 text-sm text-muted-foreground">A háttérben dolgozik tovább.</p>
      : answer && <div className="pb-3"><p className={LABEL}>{state === 'failed' ? 'Nem sikerült' : 'Eredmény'}</p><div className="px-3 pt-1 [&>div]:text-sm [&>div]:leading-6"><Markdown text={answer} answer /></div></div>}
  </>
}

/** What went in and what came out, in one box: a command stands over its output as in a terminal. */
function insideOf(tool: Tool): ReactNode {
  const { title, input, output } = tool
  // The words of the oldest steps do not come: such a line says all there is.
  if (!input && !output) return null
  const sort = sortOf(tool.tool), plan = planOf(tool), asked = askedOf({ ...tool, state: 'working' })
  if (sort === 'help') return <div className={BOX}><Helper {...tool} /></div>
  if (plan) return <div className="rounded-xl px-3.5 py-3 ring-1 ring-border"><Checklist {...plan} /></div>
  const result = output && <Mono text={output} copy="Kimenet másolása" quiet />
  const box = (first: ReactNode): ReactNode => (first || result) && <div className={BOX}>{first}{result}</div>
  if (asked) return box(<div className="px-3 py-2.5"><Options asked={asked} /></div>)
  if (COMMANDS.includes(tool.tool)) {
    // Without the command itself the title is it, or tells it in words.
    const command = input || (isTold(tool) ? '' : title)
    return box(command && <Mono text={command} copy="Parancs másolása" before={<span aria-hidden className="text-muted-foreground select-none">$ </span>} />)
  }
  if (sort === 'edit') return box(input && <Mono text={signedOf(tool)} show={changes} />)
  // Which lines of the file is of no use to the owner.
  return box(input && sort !== 'read' && <Mono text={input} show={fields} />)
}

/** Ticks by itself, so nothing around it is drawn again every second, and it is not read out. */
function Elapsed({ since }: { since: string }) {
  const [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => { const timer = window.setInterval(tick, 1000); return () => window.clearInterval(timer) }, [])
  return <span aria-hidden className="shrink-0 text-xs tabular-nums">{lasted(since, new Date().toISOString())}</span>
}

const LINE = 'relative flex min-h-9 max-w-full items-center gap-2 rounded-lg text-left text-sm leading-5 text-muted-foreground'
const PRESS = cx(LINE, '-mx-2 px-2 hover:bg-secondary/60 hover:text-foreground')

/** One call: what it was, on what, for how long, and how it ended. now: it works, or waits for the owner; dot: in a list of steps its state stands in front. */
export function Step({ tool, opened, dot, now }: { tool: Tool; opened: Opened; dot?: boolean; now?: 'works' | 'waits' }) {
  const failed = tool.state === 'failed', refused = isRefused(tool), colour = refused ? 'text-busy' : 'text-destructive'
  const reason = failed && !refused ? reasonOf(tool.output) : ''
  const title = stepTitle(tool), plan = planOf(tool), inside = insideOf(tool), open = !!inside && opened.has(tool.id)
  const words = <>
    {now === 'works' ? <Turning className="size-4" /> : now ? <span aria-hidden className="mx-0.75 size-2.5 shrink-0 rounded-full bg-identity" />
      : dot && <span aria-hidden className={cx('size-1.5 shrink-0 rounded-full', refused ? 'bg-busy' : failed ? 'bg-destructive' : 'bg-muted-foreground/60')} />}
    <span className="min-w-0">
      <span className="flex min-w-0 items-baseline gap-2">
        <span className={cx('max-w-60 shrink-0 truncate', failed && colour)}>{nameOfTool(tool.tool)}</span>
        {plan && <Count {...plan} />}
        {title && <span dir="auto" title={title} className={cx('min-w-0 truncate', !isTold(tool) && 'font-mono text-xs')}>{title}</span>}
        <PlusMinus added={tool.added} removed={tool.removed} />
        {now && <span className="sr-only">{now === 'works' ? 'Most dolgozik' : 'Rád vár'}</span>}
        {now === 'works' && tool.at && !Number.isNaN(Date.parse(tool.at)) && <Elapsed since={tool.at} />}
      </span>
      {failed && <span dir="auto" className={cx('block truncate pb-1 text-xs', colour)}>{refused ? 'Elutasítva' : reason ? `Nem sikerült: ${reason}` : 'Nem sikerült'}</span>}
    </span>
  </>
  if (!inside) return <p className={LINE}>{words}</p>
  return <div className="min-w-0">
    <button type="button" aria-expanded={open} onClick={(e) => opened.toggle(e, [tool.id], !open)} className={PRESS}>{words}<Chevron open={open} /></button>
    {open && <div className="pt-1 pb-3 motion-safe:animate-rise">{inside}</div>}
  </div>
}

/** The calls between two messages: one quiet line, which opens to the single steps. What went wrong for good is seen without opening. */
export const Steps = memo(function Steps({ tools: all, opened }: { tools: Tool[]; opened: Opened }) {
  // Each to-do list holds the one before it.
  const lists = all.filter((t) => planOf(t)), tools = all.filter((t) => !lists.includes(t) || t === lists[lists.length - 1])
  if (tools.length === 1) return <Step tool={tools[0]!} opened={opened} />
  // By any of its steps: earlier ones may come in at its front.
  const groups = all.map((t) => `tools:${t.id}`), wrongs = stillWrong(tools), wrong = wrongs[wrongs.length - 1]
  const open = groups.some(opened.has) || tools.some((t) => t !== wrong && opened.has(t.id))
  const failed = tools.filter((t) => t.state === 'failed' && !isRefused(t)).length, sum = (of: 'added' | 'removed'): number => tools.reduce((n, t) => n + (t[of] ?? 0), 0)
  const seen = open ? tools : wrong ? [wrong] : []
  return <div className="min-w-0">
    <button type="button" aria-expanded={open} onClick={(e) => opened.toggle(e, open ? [...groups, ...tools.map((t) => t.id)] : groups.slice(0, 1), !open)} className={PRESS}>
      <span className="min-w-0">{summaryOf(tools)} <PlusMinus added={sum('added')} removed={sum('removed')} />{failed > 0 && <span className="whitespace-nowrap"> · <span className={wrong ? 'text-destructive' : undefined}>{failed} hibás</span></span>}</span>
      <Chevron open={open} />
    </button>
    {seen.length > 0 && <ul className="ml-1 border-l border-border pl-4">{seen.map((t) => <li key={t.id}><Step dot tool={t} opened={opened} /></li>)}</ul>}
  </div>
// The row is put together anew at every change of the conversation, its calls are not.
}, (a, b) => a.opened === b.opened && alike(a.tools, b.tools))

// ── The files of a turn ─────────────────────────────────────────────────────

/** Rows that are shown at first. A single one more has the place of the button that would unfold it. */
const FEW = 4
const FILE = 'flex min-h-11 w-full items-center gap-3 px-4 text-left text-sm'

function File({ file, id, opened }: { file: TurnFile; id: string; opened: Opened }) {
  const open = opened.has(id), which = file.edits ? `${file.edits} szerkesztés` : file.folder
  const words = <>
    <CodeXml aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    <span className="flex min-w-0 flex-1 items-baseline gap-2"><span dir="auto" className="truncate">{file.name}</span>
      {file.others && <span className="shrink-0">és még {file.others} fájl</span>}{which && <span dir="auto" className="min-w-0 truncate text-xs text-muted-foreground">{which}</span>}</span>
    <PlusMinus {...file.lines} />
  </>
  // The words of the oldest steps do not come.
  if (!file.texts.length) return <p className={FILE}>{words}<span aria-hidden className="size-4 shrink-0" /></p>
  return <>
    <button type="button" aria-expanded={open} onClick={(e) => opened.toggle(e, [id], !open)} className={cx(FILE, 'hover:bg-secondary/60')}>{words}<span className="text-muted-foreground"><Chevron open={open} /></span></button>
    {open && <div className="px-3 pb-3 motion-safe:animate-rise"><div className={BOX}>
      {file.texts.map((text, i) => <Mono key={i} text={text} show={changes} />)}
      {file.short && <p className="px-3 py-2 text-xs text-muted-foreground">Itt csak egy része látszik.</p>}
    </div></div>}
  </>
}

/** What a turn has changed, under its last answer: a row for each file, which opens to its lines. id: of the answer. */
export function Edited({ turn, id, opened }: { turn: TurnEdits; id: string; opened: Opened }) {
  const { files, n } = useMemo(() => filesOf(turn), [turn])
  const helped = turn.helped && 'A segítő ügynökök is szerkeszthettek fájlokat, azok itt nem látszanak.'
  if (!files.length) {
    const said = [turn.early && 'Egy közben érkezett üzenet előtt is voltak szerkesztések, azok itt nem látszanak.', helped].filter(Boolean).join(' ')
    return said ? <p aria-live="off" className="mt-3 text-xs text-muted-foreground">{said}</p> : null
  }
  const all = `files:${id}`, folds = files.length > FEW + 1, whole = !folds || opened.has(all)
  const notes = [turn.cut && 'A kör elejének szerkesztései nincsenek benne.', turn.early && 'Egy közben érkezett üzenet előtti szerkesztések nincsenek benne.', helped].filter(Boolean)
  const title = n === null ? 'Szerkesztett fájlok' : `${n} fájl szerkesztve`
  return <section aria-live="off" aria-label={title} className="mt-4"><Rows>
    <p className="px-4 py-3 text-sm font-medium">{title}</p>
    <ul className="py-1">{(whole ? files : files.slice(0, FEW)).map((file) => <li key={file.key}><File file={file} id={`${all}:${file.key}`} opened={opened} /></li>)}
      {folds && <li><button type="button" aria-expanded={whole} onClick={(e) => opened.toggle(e, [all], !whole)} className={cx(FILE, 'pl-11! text-muted-foreground hover:bg-secondary/60 hover:text-foreground')}>{whole ? 'Kevesebb' : `Még ${files.length - FEW}`}</button></li>}</ul>
    {notes.length > 0 && <div className="px-4 py-2 text-xs text-muted-foreground">{notes.map((note) => <p key={note as string}>{note}</p>)}</div>}
  </Rows></section>
}

// ── The to-do list ──────────────────────────────────────────────────────────

/** 3/7. Nothing when the end of the list is missing: the number would be wrong. */
function Count({ todos, cut }: Todos) {
  if (cut) return null
  const done = todos.filter(({ state }) => state === 'done').length
  return <span className="shrink-0 text-muted-foreground tabular-nums"><span aria-hidden>{done}/{todos.length}</span><span className="sr-only">{done} kész, összesen {todos.length}</span></span>
}

const TODO: Record<TodoState, { word: string; icon: ReactNode; text: string }> = {
  done: { word: 'Kész', icon: <CircleCheck className="text-pill-ok-fg" />, text: 'text-muted-foreground line-through decoration-muted-foreground/50' },
  now: { word: 'Folyamatban', icon: <CircleDot className="text-identity-fg" />, text: 'font-medium' },
  todo: { word: 'Hátravan', icon: <Circle className="text-muted-foreground" />, text: '' }
}
function Checklist({ todos, cut }: Todos) {
  return <ul className="flex flex-col gap-1.5 text-sm leading-6">
    {todos.map(({ text, state }, i) => <li key={i} className="flex gap-2.5"><span aria-hidden className="mt-0.75 shrink-0 [&_svg]:size-4.5">{TODO[state].icon}</span>
      <span dir="auto" className="min-w-0 select-text [overflow-wrap:anywhere]"><span className="sr-only">{TODO[state].word}: </span><span className={TODO[state].text}>{text}</span></span></li>)}
    {cut && <li className="pl-7 text-muted-foreground"><span aria-hidden>…</span><span className="sr-only">A lista folytatódik.</span></li>}
  </ul>
}

/** So many lines are shown of a longer list. */
const NEAR = 5
/** What is to be done, under what works now: where it is and what comes next. Opened, the whole list. */
export function TodosNow({ plan, opened }: { plan: Todos; opened: Opened }) {
  const { todos } = plan, long = todos.length > NEAR + 1, open = !long || opened.has('plan')
  const from = Math.max(0, Math.min(todos.findIndex(({ state }) => state !== 'done') - 1, todos.length - NEAR))
  const title = <><span className="font-medium">Teendők</span><Count {...plan} /></>, line = 'flex min-h-11 w-full items-center gap-2 text-left text-sm'
  return <section aria-live="off" aria-label="Teendők" className="rounded-2xl bg-card px-4 pb-4 ring-1 ring-border">
    {long ? <button type="button" aria-expanded={open} onClick={(e) => opened.toggle(e, ['plan'], !open)} className={cx(line, 'rounded-lg')}>{title}<span className="ml-auto text-muted-foreground"><Chevron open={open} /></span></button> : <p className={line}>{title}</p>}
    <Checklist todos={open ? todos : todos.slice(from, from + NEAR)} cut={open && plan.cut} />
  </section>
}

// ── A question ──────────────────────────────────────────────────────────────

/** Plain rows, not buttons: only the terminal can press them. */
function Options({ asked, big }: { asked: NonNullable<ReturnType<typeof askedOf>>; big?: boolean }) {
  return <div className="flex flex-col gap-4 select-text [overflow-wrap:anywhere]">{asked.map(({ text, options }, i) => <div key={i}>
    <p dir="auto" className={big ? 'text-base font-medium' : 'text-sm font-medium'}>{text}</p>
    {options.length > 0 && <ol className="mt-2 flex flex-col gap-2 text-sm">{options.map(({ label, note }, j) => <li key={j} className="flex gap-3">
      <span aria-hidden className="w-4 shrink-0 text-right text-muted-foreground tabular-nums">{j + 1}.</span>
      <span className="min-w-0"><span dir="auto" className="block">{label}</span>{note && <span dir="auto" className="block text-xs text-muted-foreground">{note}</span>}</span></li>)}</ol>}
  </div>)}</div>
}

/** A question that stands on the agent's screen. Where it can be answered is said beside the button under the conversation. */
export function Question({ asked }: { asked: NonNullable<ReturnType<typeof askedOf>> }) {
  return <section aria-label="Kérdés neked" className="rounded-2xl bg-card p-4 ring-1 ring-border"><p className="mb-1 text-xs font-semibold text-identity-fg">Kérdés neked</p><Options asked={asked} big /></section>
}
