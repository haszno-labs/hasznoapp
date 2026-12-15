// Adapted from Orca (MIT): components/{activity-bar,tab-bar,status-bar} and the workspace layout.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Columns2, FileText, Files, FolderPlus, GitBranch, Layers, PanelLeft, PanelRight, Plus, Rows2, Search, SquareTerminal, X } from 'lucide-react'
import type { Project, TerminalInfo, TerminalKind, Worktree } from '../../types'
import { api } from '../api'
import { ArtifactsPage } from '../artifacts/ArtifactsPage'
import { TerminalSplit } from '../terminal/TerminalSplit'
import { TerminalView } from '../terminal/TerminalView'
import { UsageStatus } from '../usage/UsageStatus'
import { FilePanel, FileView } from './FilePanel'
import { Palette } from './Palette'
import { AgentMark, Sidebar } from './Sidebar'
import { KIND_LABEL, emptyTabs, tabReducer, type PaletteItem, type Tab } from './model'
import { Button, IconButton, Modal, cx, errorText } from './ui'

const KINDS: TerminalKind[] = ['claude', 'codex', 'shell']
type Dialog = { type: 'create'; project: Project; name: string } | { type: 'remove'; worktree: Worktree; changes: number | null } | null

export function Shell() {
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [worktrees, setWorktrees] = useState<Record<string, Worktree[]>>({})
  const [terminals, setTerminals] = useState<TerminalInfo[]>([])
  const [tabs, dispatch] = useReducer(tabReducer, emptyTabs)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [page, setPage] = useState<'work' | 'artifacts'>('work')
  const [left, setLeft] = useState(true)
  const [right, setRight] = useState(true)
  const [files, setFiles] = useState<Record<string, { rel: string; active: boolean }>>({})
  const [palette, setPalette] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const focused = useRef<string | null>(null)

  const all = useMemo(() => Object.values(worktrees).flat(), [worktrees])
  const worktree = all.find((w) => w.id === selectedId) ?? null
  const project = projects?.find((p) => p.id === worktree?.projectId) ?? projects?.[0] ?? null
  const running = new Set(terminals.filter((t) => t.running).map((t) => t.worktreeId))
  const fail = useCallback((err: unknown) => setError(errorText(err)), [])

  const loadWorktrees = useCallback(async (p: Project): Promise<Worktree[]> => {
    const list = await api.worktrees.list(p.id)
    // Keep the change counts already known; they are asked for one by one.
    setWorktrees((all) => ({ ...all, [p.id]: list.map((w) => ({ ...w, changes: all[p.id]?.find((x) => x.id === w.id)?.changes ?? null })) }))
    return list
  }, [])
  const loadChanges = useCallback((w: Pick<Worktree, 'id' | 'projectId'>) => {
    api.worktrees.changes(w.id).then((changes) => setWorktrees((all) => ({ ...all, [w.projectId]: (all[w.projectId] ?? []).map((x) => x.id === w.id ? { ...x, changes } : x) })), () => undefined)
  }, [])

  useEffect(() => {
    void (async () => {
      const [list, live] = await Promise.all([api.projects.list(), api.terminals.list()])
      setProjects(list)
      setTerminals(live)
      dispatch({ type: 'restore', terminals: live })
      const loaded = await Promise.all(list.map((p) => loadWorktrees(p).catch((err) => { fail(new Error(`${p.name}: ${errorText(err)}`)); setWorktrees((all) => ({ ...all, [p.id]: [] })); return [] })))
      setSelectedId((id) => id ?? live[0]?.worktreeId ?? loaded.flat()[0]?.id ?? null)
    })().catch(fail)
    return api.terminals.onExit((id) => setTerminals((list) => list.map((t) => t.id === id ? { ...t, running: false } : t)))
  }, [loadWorktrees, fail])

  const current = worktree && { id: worktree.id, projectId: worktree.projectId }
  const currentId = current?.id
  useEffect(() => { if (current) loadChanges(current) }, [currentId, loadChanges]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Agents create and remove worktrees while the window is in the background.
    const refresh = (): void => { for (const p of projects ?? []) loadWorktrees(p).catch(() => undefined); if (current) loadChanges(current) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  })

  const select = (w: Worktree): void => { setSelectedId(w.id); setPage('work') }
  const openTerminal = async (kind: TerminalKind, split?: 'row' | 'column'): Promise<void> => {
    if (!worktree) return
    try {
      const t = await api.terminals.create({ worktreeId: worktree.id, kind, cols: 100, rows: 30 })
      setTerminals((list) => [...list, t])
      focused.current = t.id
      const tabId = tabs.active[worktree.id]
      if (split && tabId) dispatch({ type: 'split', tabId, terminal: t, direction: split })
      else dispatch({ type: 'open', terminal: t })
      hideFile(worktree.id)
      setPage('work')
    } catch (err) { fail(err) }
  }
  const closeTerminal = async (id: string): Promise<void> => {
    try {
      await api.terminals.close(id)
      setTerminals((list) => list.filter((t) => t.id !== id))
      dispatch({ type: 'closed', terminalId: id })
    } catch (err) { fail(err) }
  }
  const hideFile = (id: string): void => setFiles((f) => f[id] ? { ...f, [id]: { ...f[id], active: false } } : f)
  const addProject = async (): Promise<void> => {
    try {
      const p = await api.projects.add()
      if (!p) return
      setProjects(await api.projects.list())
      const first = (await loadWorktrees(p))[0]
      if (first) select(first)
    } catch (err) { fail(err) }
  }
  const forgetProject = async (p: Project): Promise<void> => {
    if (terminals.some((t) => t.running && worktrees[p.id]?.some((w) => w.id === t.worktreeId))) return setError('Ebben a projektben fut egy terminál. Előbb zárd be.')
    try {
      await api.projects.remove(p.id)
      setProjects((list) => (list ?? []).filter((x) => x.id !== p.id))
      setWorktrees(({ [p.id]: _gone, ...rest }) => rest)
    } catch (err) { fail(err) }
  }
  const create = async (p: Project, name: string): Promise<void> => {
    setBusy(true)
    try {
      const w = await api.worktrees.create(p.id, name)
      await loadWorktrees(p)
      setDialog(null)
      select(w)
    } catch (err) { fail(err) } finally { setBusy(false) }
  }
  const askRemove = (w: Worktree): void => {
    setDialog({ type: 'remove', worktree: w, changes: null })
    api.worktrees.changes(w.id).then((changes) => setDialog((d) => d?.type === 'remove' && d.worktree.id === w.id ? { ...d, changes } : d), (err) => { setDialog(null); fail(err) })
  }
  const remove = async (w: Worktree, force: boolean): Promise<void> => {
    setBusy(true)
    try {
      await api.worktrees.remove(w.id, force)
      setDialog(null)
      for (const t of terminals.filter((t) => t.worktreeId === w.id)) await closeTerminal(t.id)
      const p = projects?.find((x) => x.id === w.projectId)
      const list = p ? await loadWorktrees(p) : []
      if (selectedId === w.id) setSelectedId(list[0]?.id ?? null)
    } catch (err) { setDialog(null); fail(err) } finally { setBusy(false) }
  }

  const actions = [
    ...(worktree ? KINDS.map((k) => ({ id: `open-${k}`, title: `Új ${KIND_LABEL[k]}` })) : []),
    { id: 'artifacts', title: 'Artifactok megnyitása' }, { id: 'sidebar', title: 'Bal oldalsáv be/ki', hint: 'Ctrl+Shift+B' },
    { id: 'files', title: 'Fájlok be/ki' }, { id: 'add', title: 'Projekt hozzáadása' }
  ]
  const run = (item: PaletteItem): void => {
    setPalette(false)
    if (item.type === 'worktree') return select(item.worktree)
    if (item.type === 'create') return setDialog({ type: 'create', project: item.project, name: item.name })
    const id = item.id.slice(2)
    if (id.startsWith('open-')) void openTerminal(id.slice(5) as TerminalKind)
    if (id === 'artifacts') setPage('artifacts')
    if (id === 'sidebar') setLeft(!left)
    if (id === 'files') setRight(!right)
    if (id === 'add') void addProject()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.code === 'KeyK' && !e.shiftKey && !dialog) { e.preventDefault(); setPalette((p) => !p) }
      if (e.code === 'KeyB' && e.shiftKey) { e.preventDefault(); setLeft((l) => !l) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [dialog])

  const file = worktree ? files[worktree.id] : undefined
  const here = worktree ? tabs.tabs[worktree.id] ?? [] : []
  const activeTab = here.find((t) => t.id === tabs.active[worktree?.id ?? '']) ?? null
  const info = (id: string): TerminalInfo | undefined => terminals.find((t) => t.id === id)
  const showFile = !!file && (file.active || here.length === 0)
  const modal = palette || dialog !== null

  return <div className="flex h-full flex-col">
    <div className="flex min-h-0 flex-1">
      <nav aria-label="Nézetek" className="flex w-11 shrink-0 flex-col items-center gap-1.5 border-r border-border py-2">
        <IconButton label="Munkaterület" active={page === 'work'} onClick={() => setPage('work')} className="size-8"><Layers /></IconButton>
        <IconButton label="Artifactok" active={page === 'artifacts'} disabled={!project} onClick={() => setPage('artifacts')} className="size-8"><Files /></IconButton>
        <IconButton label="Ugrás (Ctrl+K)" onClick={() => setPalette(true)} className="size-8"><Search /></IconButton>
        <IconButton label="Bal oldalsáv (Ctrl+Shift+B)" aria-pressed={left} onClick={() => setLeft(!left)} className="mt-auto size-8"><PanelLeft /></IconButton>
      </nav>
      {left && <Sidebar projects={projects ?? []} worktrees={worktrees} terminals={terminals} selectedId={selectedId} onSelect={select}
        onAddProject={() => void addProject()} onForgetProject={(p) => void forgetProject(p)} onCreate={(p) => setDialog({ type: 'create', project: p, name: '' })} onRemove={askRemove} />}
      {page === 'artifacts' && project && <ArtifactsPage projectId={project.id} />}
      <main className={cx('flex min-w-0 flex-1 flex-col bg-background', page !== 'work' && 'hidden')}>
        {projects?.length === 0 ? <Empty title="Adj hozzá egy projektet" text="Válassz egy mappát, amelyben git van. Minden feladat külön worktree-ben, vagyis külön munkapéldányban futhat, így az ügynökök nem zavarják egymást.">
          <Button primary onClick={() => void addProject()}><FolderPlus />Projekt hozzáadása</Button></Empty>
          : worktree && <>
            <div className="flex h-10 shrink-0 items-stretch border-b border-border bg-card">
              <div role="tablist" aria-label="Fülek" className="flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none]">
                {here.map((t) => <TabHead key={t.id} tab={t} info={info(t.terminals[0])} active={!showFile && t.id === activeTab?.id}
                  onSelect={() => { hideFile(worktree.id); dispatch({ type: 'select', worktreeId: worktree.id, tabId: t.id }) }} onClose={() => { for (const id of t.terminals) void closeTerminal(id) }} />)}
                {file && <Head active={showFile} icon={<FileText className="size-4" />} title={file.rel.slice(file.rel.lastIndexOf('/') + 1)}
                  onSelect={() => setFiles({ ...files, [worktree.id]: { ...file, active: true } })} onClose={() => setFiles(({ [worktree.id]: _gone, ...rest }) => rest)} />}
              </div>
              <NewMenu onPick={(k) => void openTerminal(k)} />
              <div className="ml-auto flex items-center gap-0.5 pr-2">
                {activeTab?.terminals.length === 1 && !showFile && <>
                  <IconButton label="Osztás jobbra" onClick={() => void openTerminal('shell', 'row')}><Columns2 /></IconButton>
                  <IconButton label="Osztás lefelé" onClick={() => void openTerminal('shell', 'column')}><Rows2 /></IconButton></>}
                <IconButton label="Fájlok" aria-pressed={right} onClick={() => setRight(!right)}><PanelRight /></IconButton>
              </div>
            </div>
            {showFile && file && <FileView worktreeId={worktree.id} rel={file.rel} />}
            {here.length === 0 && !file && <Empty title={worktree.branch} text="Indíts itt egy ügynököt vagy egy sima terminált.">
              {KINDS.map((k) => <Button key={k} primary={k === 'claude'} onClick={() => void openTerminal(k)}>{k === 'shell' ? <SquareTerminal /> : null}{KIND_LABEL[k]}</Button>)}</Empty>}
          </>}
        {/* Every open terminal stays mounted, so switching back is instant and full-screen programs keep their picture. */}
        <div className={cx('relative min-h-0 flex-1 bg-terminal', (showFile || !activeTab) && 'hidden')}>
          {Object.entries(tabs.tabs).flatMap(([wt, list]) => list.map((t) => {
            const visible = wt === worktree?.id && t.id === activeTab?.id
            const pane = (id: string) => <div className="group/pane relative size-full">
              <TerminalView terminalId={id} title={info(id)?.title ?? 'Terminál'} active={visible && page === 'work' && !showFile && !modal && (focused.current && t.terminals.includes(focused.current as string) ? focused.current === id : id === t.terminals[0])} onFocus={() => { focused.current = id }} />
              {t.terminals.length === 2 && <IconButton label={`${info(id)?.title ?? 'Terminál'} bezárása`} onClick={() => void closeTerminal(id)} className="absolute top-1 right-3 bg-terminal opacity-0 group-hover/pane:opacity-100 focus:opacity-100"><X /></IconButton>}
            </div>
            return <div key={t.id} role="tabpanel" className={cx('absolute inset-0', !visible && 'hidden')}>
              <TerminalSplit direction={t.direction} first={pane(t.terminals[0])} second={t.terminals[1] ? pane(t.terminals[1]) : null} /></div>
          }))}
        </div>
      </main>
      {right && page === 'work' && worktree && <FilePanel key={worktree.id} worktree={worktree} openRel={showFile ? file?.rel ?? null : null} onOpen={(rel) => setFiles({ ...files, [worktree.id]: { rel, active: true } })} />}
    </div>
    <footer className="flex h-7 shrink-0 items-center gap-3 border-t border-border px-2 text-xs text-muted-foreground">
      <UsageStatus />
      <span className="ml-auto flex items-center gap-1.5 truncate">{worktree && <><GitBranch className="size-3.5 shrink-0" /><span className="max-w-72 truncate">{worktree.branch}</span>{!!worktree.changes && <span>· {worktree.changes} módosítás</span>}</>}</span>
      <span className="flex shrink-0 items-center gap-1.5 pr-1" title="Futó terminálok"><SquareTerminal className="size-3.5" />{terminals.filter((t) => t.running).length} fut</span>
    </footer>
    {error && <div role="alert" className="fixed right-4 bottom-11 z-40 flex max-w-md items-start gap-3 rounded-lg bg-popover p-3.5 shadow-floating">
      <span className="flex-1 select-text">{error}</span><button type="button" aria-label="Üzenet bezárása" onClick={() => setError('')}><X className="size-4 text-muted-foreground" /></button></div>}
    {palette && <Palette projects={projects ?? []} worktrees={all} actions={actions} currentProject={project} busy={running} onRun={run} onClose={() => setPalette(false)} />}
    {dialog?.type === 'create' && <Modal label="Új worktree" onClose={() => { if (!busy) setDialog(null) }} className="w-[min(440px,92vw)]">
      <form className="p-5" onSubmit={(e) => { e.preventDefault(); if (dialog.name.trim() && !busy) void create(dialog.project, dialog.name) }}>
        <h2 className="text-base font-semibold">Új worktree · {dialog.project.name}</h2>
        <p className="mt-1 mb-4 text-muted-foreground">Új ág az alapágból, külön mappában.</p>
        <input autoFocus value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} placeholder="például: uj-fooldal" aria-label="Az ág neve" className="h-9 w-full rounded-md bg-background px-3 ring-1 ring-input outline-none focus:ring-ring" />
        <div className="mt-5 flex justify-end gap-2"><Button disabled={busy} onClick={() => setDialog(null)}>Mégse</Button><Button type="submit" primary disabled={busy || !dialog.name.trim()}>{busy ? 'Létrehozás…' : 'Létrehozás'}</Button></div>
      </form></Modal>}
    {dialog?.type === 'remove' && <Modal label="Worktree törlése" onClose={() => { if (!busy) setDialog(null) }} className="w-[min(460px,92vw)]">
      <div className="p-5">
        <h2 className="text-base font-semibold break-words">Törlöd ezt: {dialog.worktree.branch}?</h2>
        <p className="mt-2 text-muted-foreground">A mappája törlődik a gépről, az ág és a commitok megmaradnak.</p>
        {!!dialog.changes && <p role="alert" className="mt-3 rounded-md bg-destructive/15 p-3 text-destructive">{dialog.changes} nem commitolt módosítás van benne. Ezek végleg elvesznek.</p>}
        <div className="mt-5 flex justify-end gap-2"><Button autoFocus disabled={busy} onClick={() => setDialog(null)}>Mégse</Button>
          <Button danger disabled={busy || dialog.changes === null} onClick={() => void remove(dialog.worktree, !!dialog.changes)}>{dialog.changes === null ? 'Ellenőrzés…' : busy ? 'Törlés…' : dialog.changes ? 'Törlés a módosításokkal' : 'Törlés'}</Button></div>
      </div></Modal>}
  </div>
}

function Empty({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return <div className="m-auto max-w-md p-6 text-center"><h1 className="mb-1.5 text-lg font-semibold break-words">{title}</h1><p className="mb-5 text-muted-foreground">{text}</p><div className="flex flex-wrap justify-center gap-2">{children}</div></div>
}

function Head({ active, icon, title, stopped, onSelect, onClose }: { active: boolean; icon: React.ReactNode; title: string; stopped?: boolean; onSelect: () => void; onClose: () => void }) {
  return <div className={cx('group/tab relative flex w-44 shrink-0 items-center border-r border-border', active ? 'bg-accent/60 text-foreground' : 'text-muted-foreground hover:bg-accent/30')}>
    <button type="button" role="tab" aria-selected={active} onClick={onSelect} onAuxClick={(e) => { if (e.button === 1) onClose() }} className="flex h-full min-w-0 flex-1 items-center gap-2 pl-3 text-left">
      {icon}<span className={cx('truncate', stopped && 'line-through opacity-60')}>{title}</span></button>
    <button type="button" aria-label={`${title} bezárása`} onClick={onClose} className={cx('mr-1.5 grid size-6 place-items-center rounded hover:bg-accent focus:opacity-100', !active && 'opacity-0 group-hover/tab:opacity-100')}><X className="size-3.5" /></button>
    {active && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground" />}
  </div>
}
function TabHead({ tab, info, ...rest }: { tab: Tab; info: TerminalInfo | undefined; active: boolean; onSelect: () => void; onClose: () => void }) {
  return <Head {...rest} stopped={info?.running === false} title={`${info?.title ?? 'Terminál'}${tab.terminals.length === 2 ? ' +1' : ''}`}
    icon={!info || info.kind === 'shell' ? <SquareTerminal className="size-4 shrink-0" /> : <AgentMark kind={info.kind} />} />
}

function NewMenu({ onPick }: { onPick: (k: TerminalKind) => void }) {
  return <>
    <IconButton label="Új fül" popoverTarget="new-tab" className="my-auto ml-1.5 [anchor-name:--new-tab]"><Plus /></IconButton>
    <div id="new-tab" popover="auto" className="inset-auto top-[anchor(bottom)] left-[anchor(left)] mt-1 w-44 rounded-lg bg-popover p-1 text-foreground shadow-floating [position-anchor:--new-tab]">
      {KINDS.map((k) => <button key={k} type="button" onClick={(e) => { (e.currentTarget.parentElement as HTMLElement).hidePopover(); onPick(k) }}
        className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left hover:bg-accent">{k === 'shell' ? <SquareTerminal className="size-4" /> : <AgentMark kind={k} />}{KIND_LABEL[k]}</button>)}
    </div>
  </>
}
