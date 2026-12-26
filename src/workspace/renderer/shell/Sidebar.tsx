// Adapted from Orca (MIT): components/sidebar.
import { useState, type ReactNode } from 'react'
import { ChevronRight, FolderPlus, House, LockKeyhole, Plus, Search, SquareTerminal, Trash2, X } from 'lucide-react'
import type { Activity, Project, TerminalInfo, Worktree } from '../../types'
import { KIND_LABEL, ageText, filterWorktrees, splitWorktrees } from './model'
import { IconButton, cx } from './ui'

export function Sidebar(props: {
  projects: readonly Project[]
  worktrees: Readonly<Record<string, Worktree[]>>
  terminals: readonly TerminalInfo[]
  selectedId: string | null
  onSelect: (w: Worktree) => void
  onAddProject: () => void
  onForgetProject: (p: Project) => void
  onCreate: (p: Project) => void
  onRemove: (w: Worktree) => void
  /** Shown below the projects. */
  children?: ReactNode
}) {
  const [query, setQuery] = useState('')
  return <aside aria-label="Projektek" className="flex w-[264px] shrink-0 flex-col border-r border-border bg-sidebar">
    <label className="m-2 flex h-8 items-center gap-2 rounded-md bg-accent/40 px-2.5 text-muted-foreground focus-within:ring-1 focus-within:ring-ring">
      <Search className="size-4 shrink-0" />
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Keresés" aria-label="Worktree keresése"
        className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" />
      {query && <button type="button" aria-label="Keresés törlése" onClick={() => setQuery('')}><X className="size-3.5" /></button>}
    </label>
    <div className="flex h-9 items-center pr-2 pl-3.5 text-muted-foreground">
      <h2 className="flex-1 font-medium">Projektek</h2>
      <IconButton label="Projekt hozzáadása" onClick={props.onAddProject}><FolderPlus /></IconButton>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      {props.projects.map((p) => <ProjectGroup key={p.id} {...props} project={p} list={props.worktrees[p.id]} query={query} />)}
      {!query && props.children}
    </div>
  </aside>
}

function ProjectGroup({ project, list, query, terminals, selectedId, onSelect, onForgetProject, onCreate, onRemove }: Parameters<typeof Sidebar>[0] & { project: Project; list: Worktree[] | undefined; query: string }) {
  const [open, setOpen] = useState(false)
  const busy = new Set(terminals.filter((t) => t.running).map((t) => t.worktreeId))
  const { shown, hidden } = query.trim() ? { shown: filterWorktrees(list ?? [], query), hidden: [] } : splitWorktrees(list ?? [], busy, selectedId)
  const row = (w: Worktree) => <WorktreeRow key={w.id} worktree={w} selected={w.id === selectedId} terminals={terminals.filter((t) => t.worktreeId === w.id)} onSelect={onSelect} onRemove={onRemove} />
  return <section className="group/project mb-3">
    <header className="flex h-8 items-center gap-2 pr-1 pl-1.5">
      <span aria-hidden className="grid size-5 place-items-center rounded bg-brand/20 text-2xs font-semibold text-brand uppercase">{project.name[0]}</span>
      <h3 className="min-w-0 flex-1 truncate font-medium" title={project.path}>{project.name}</h3>
      <span className="flex opacity-0 group-focus-within/project:opacity-100 group-hover/project:opacity-100">
        <IconButton label={`${project.name} levétele a listáról`} onClick={() => onForgetProject(project)}><X /></IconButton>
        <IconButton label={`Új worktree: ${project.name}`} onClick={() => onCreate(project)}><Plus /></IconButton>
      </span>
    </header>
    {!list && <p className="px-2 py-1.5 text-muted-foreground">Betöltés…</p>}
    {shown.map(row)}
    {list && query.trim() && shown.length === 0 && <p className="px-2 py-1.5 text-muted-foreground">Nincs találat.</p>}
    {hidden.length > 0 && <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-left text-muted-foreground hover:bg-accent/40 hover:text-foreground">
        <ChevronRight className={cx('size-3.5 transition-transform', open && 'rotate-90')} />{open ? 'Kevesebb worktree' : `További ${hidden.length} worktree`}
      </button>
      {open && hidden.map(row)}
    </>}
  </section>
}

const STATE: Record<Activity, string> = { working: 'dolgozik', waiting: 'rád vár', done: 'elkészült', idle: 'fut' }

function WorktreeRow({ worktree: w, selected, terminals, onSelect, onRemove }: { worktree: Worktree; selected: boolean; terminals: TerminalInfo[]; onSelect: (w: Worktree) => void; onRemove: (w: Worktree) => void }) {
  const call = (['waiting', 'done'] as const).find((a) => terminals.some((t) => t.running && t.activity === a))
  return <div className={cx('group/row relative mb-0.5 rounded-lg', selected ? 'bg-accent' : 'hover:bg-accent/40')}>
    <button type="button" aria-current={selected || undefined} onClick={() => onSelect(w)} title={w.path} className="block w-full rounded-lg px-2.5 py-2 text-left">
      <span className="flex items-center gap-1.5">
        <span className="min-w-0 truncate" dir="auto">{w.branch}</span>
        {w.isMain && <House aria-label="Fő worktree" className="size-3.5 shrink-0 text-muted-foreground" />}
        {w.locked && <LockKeyhole aria-label="Zárolva" className="size-3.5 shrink-0 text-muted-foreground" />}
        <span className={cx('ml-auto shrink-0 pl-2 text-2xs text-muted-foreground tabular-nums', !w.isMain && 'group-focus-within/row:invisible group-hover/row:invisible')}>{ageText(w.lastCommitAt)}</span>
      </span>
      {(terminals.length > 0 || !!w.changes) && <span className="mt-1.5 flex items-center gap-2 text-2xs text-muted-foreground">
        {terminals.map((t) => <span key={t.id} title={`${t.title} — ${t.running ? STATE[t.activity] : 'leállt'}`} className="relative">
          {t.kind === 'shell' ? <SquareTerminal className="size-3.5" aria-label={t.title} /> : <AgentMark kind={t.kind} />}
          {t.running && <span aria-hidden className={cx('absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full', t.activity === 'waiting' ? 'bg-claude' : t.activity === 'done' ? 'bg-brand' : t.activity === 'working' ? 'animate-pulse bg-ok' : 'bg-ok')} />}
        </span>)}
        {call && <span className={cx('font-medium', call === 'waiting' ? 'text-claude' : 'text-brand')}>{call === 'waiting' ? 'Rád vár' : 'Elkészült'}</span>}
        {!!w.changes && <span className="ml-auto">{w.changes} módosítás</span>}
      </span>}
    </button>
    {!w.isMain && <IconButton label={`${w.branch} törlése`} onClick={() => onRemove(w)}
      className="absolute top-1 right-1 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"><Trash2 /></IconButton>}
  </div>
}

/** Plain letter marks instead of the vendors' logos. inText: before the name itself in a sentence, so only decoration there, and not copied with it. */
export function AgentMark({ kind, large, inText }: { kind: 'claude' | 'codex'; large?: boolean; inText?: boolean }) {
  return <span {...(inText ? { 'aria-hidden': true } : { role: 'img', 'aria-label': KIND_LABEL[kind] })} className={cx('place-items-center rounded font-semibold', inText ? 'mr-1 inline-grid align-[2.5px] leading-none select-none' : 'grid', large ? 'size-6 text-xs' : 'size-4 text-[9px]',
    kind === 'claude' ? 'bg-claude/20 text-claude' : 'bg-foreground/15 text-foreground')}>{kind === 'claude' ? 'CC' : 'CX'}</span>
}
