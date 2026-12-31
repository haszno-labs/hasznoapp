// Adapted from Orca (MIT): components/{activity-bar,tab-bar,status-bar} and the workspace layout.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Columns2, FileDiff, FileText, Files, FolderPlus, GitBranch, GitCompare, GripHorizontal, Layers, MonitorSmartphone, PanelLeft, PictureInPicture2, Plus, Rows2, Search, SquareArrowDownLeft, SquareTerminal, Trophy, X } from 'lucide-react'
import type { Project, Race, TerminalInfo, TerminalKind, Worktree } from '../../types'
import { api } from '../api'
import { ArtifactsPage } from '../artifacts/ArtifactsPage'
import { BlueMark } from '../blue/BlueMark'
import { BluePage } from '../blue/BluePage'
import { Btn } from '../blue/parts'
import { Changes, DiffPane } from '../changes/Changes'
import { Preview } from '../preview/Preview'
import { RaceDialog } from '../race/RaceDialog'
import { Races } from '../race/Races'
import { TerminalSplit } from '../terminal/TerminalSplit'
import { TerminalView } from '../terminal/TerminalView'
import { CreditStatus } from '../usage/CreditStatus'
import { UsageStatus } from '../usage/UsageStatus'
import { FilePanel, FileView } from './FilePanel'
import { useFrame } from './useFrame'
import { HasznoProjects, useHasznoProjects } from './HasznoProjects'
import { Palette } from './Palette'
import { AgentMark, Sidebar } from './Sidebar'
import { KIND_LABEL, emptyTabs, tabReducer, type PaletteItem, type Tab } from './model'
import { IconButton, Modal, cx, errorText } from './ui'

const KINDS: TerminalKind[] = ['claude', 'codex', 'shell']
type Dialog = { type: 'create'; project: Project; name: string } | { type: 'remove'; worktree: Worktree; changes: number | null }
  | { type: 'race'; project: Project } | { type: 'confirm'; title: string; text: string; label: string; run: () => Promise<void> } | null
type Panel = 'files' | 'changes' | 'preview'
const OUT = 'Megnyitás külön ablakban'
const IN = 'Vissza a Haszno ablakába'

export function Shell() {
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [worktrees, setWorktrees] = useState<Record<string, Worktree[]>>({})
  const [terminals, setTerminals] = useState<TerminalInfo[]>([])
  const [tabs, dispatch] = useReducer(tabReducer, emptyTabs)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [page, setPage] = useState<'work' | 'artifacts' | 'races' | 'blue'>(location.hash === '#blue' ? 'blue' : 'work')
  /** Projects and terminals may load: that starts git and the saved terminals' programs, so BLUE's page, when the window opens on it, is shown before. */
  const [rest, setRest] = useState(page !== 'blue')
  const [left, setLeft] = useState(true)
  const [right, setRight] = useState<Panel | null>('files')
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const [races, setRaces] = useState<Race[]>([])
  const [raceId, setRaceId] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [files, setFiles] = useState<Record<string, { rel: string; active: boolean; diff?: boolean; line?: number }>>({})
  const [palette, setPalette] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const focused = useRef<string | null>(null)
  const frame = useFrame((err) => setError(errorText(err)))
  const inside = frame.where === 'inside'

  const all = useMemo(() => Object.values(worktrees).flat(), [worktrees])
  const worktree = all.find((w) => w.id === selectedId) ?? null
  const project = projects?.find((p) => p.id === worktree?.projectId) ?? projects?.[0] ?? null
  const running = new Set(terminals.filter((t) => t.running).map((t) => t.worktreeId))
  const bump = useCallback(() => setVersion((v) => v + 1), [])
  const toggle = (panel: Panel): void => setRight((r) => r === panel ? null : panel)
  const toggleFiles = useCallback(() => {
    if (!worktree) return
    setPage('work')
    setRight((r) => page === 'work' && r === 'files' ? null : 'files')
  }, [page, worktree])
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

  const blueShown = useCallback(() => setRest(true), [])
  useEffect(() => { if (page !== 'blue') setRest(true) }, [page])
  useEffect(() => {
    if (!rest) return
    void (async () => {
      const [list, every] = await Promise.all([api.projects.list(), api.terminals.list()])
      const live = every.filter((t) => t.worktreeId !== 'blue') // BLUE's page shows its own
      setProjects(list)
      setTerminals(live)
      dispatch({ type: 'restore', terminals: live })
      const loaded = await Promise.all(list.map((p) => loadWorktrees(p).catch((err) => { fail(new Error(`${p.name}: ${errorText(err)}`)); setWorktrees((all) => ({ ...all, [p.id]: [] })); return [] })))
      setSelectedId((id) => id ?? live[0]?.worktreeId ?? loaded.flat()[0]?.id ?? null)
    })().catch(fail)
  }, [rest, loadWorktrees, fail])
  useEffect(() => {
    const offs = [
      api.onPage(setPage),
      api.terminals.onExit((id) => setTerminals((list) => list.map((t) => t.id === id ? { ...t, running: false, agent: false, activity: 'idle' } : t))),
      api.terminals.onActivity((id, activity, agent) => {
        setTerminals((list) => list.map((t) => t.id === id ? { ...t, activity, agent } : t))
        if (activity !== 'working') bump()
      })
    ]
    return () => { for (const off of offs) off() }
  }, [bump])
  const projectId = project?.id
  useEffect(() => {
    setRaces([])
    if (!projectId) return
    let stale = false
    api.races.list(projectId).then((list) => { if (!stale) setRaces(list) }, fail)
    return () => { stale = true }
  }, [projectId, fail])

  const current = worktree && { id: worktree.id, projectId: worktree.projectId }
  const currentId = current?.id
  useEffect(() => { if (current) loadChanges(current) }, [currentId, version, loadChanges]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Agents create and remove worktrees while the window is in the background.
    const refresh = (): void => { for (const p of projects ?? []) loadWorktrees(p).catch(() => undefined); bump() }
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
  // Claude Code asks its own questions there (sign-in, trust in the folder); the person answers them.
  const openClaude = async (projectIds: string[]): Promise<void> => {
    try {
      // The saved terminals come back first.
      const here = await api.terminals.list()
      const mine = (await api.projects.list()).filter((p) => projectIds.includes(p.id))
      let first: string | null = null
      for (const p of mine) {
        // A folder that is gone does not hold up the others.
        const w = (await loadWorktrees(p).catch((err) => { fail(new Error(`${p.name}: ${errorText(err)}`)); return [] })).find((x) => x.isMain)
        if (!w) continue
        // Its Claude may stand open already, with the same question.
        const t = here.find((x) => x.worktreeId === w.id && x.kind === 'claude' && x.agent) ?? await api.terminals.create({ worktreeId: w.id, kind: 'claude', cols: 100, rows: 30 })
        setTerminals((list) => [...list.filter((x) => x.id !== t.id), t])
        dispatch({ type: 'open', terminal: t })
        hideFile(w.id)
        if (first) continue
        first = w.id
        focused.current = t.id
        setSelectedId(w.id)
        setPage('work')
      }
    } catch (err) { fail(err) }
  }
  const claudeRef = useRef(openClaude)
  claudeRef.current = openClaude
  const onClaude = useCallback((ids: string[]) => void claudeRef.current(ids), [])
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
  // The projects that came from Haszno, without touching what is open.
  const showAdded = async (): Promise<void> => {
    const list = await api.projects.list()
    const fresh = list.filter((p) => !projects?.some((x) => x.id === p.id))
    if (!fresh.length) return
    setProjects(list)
    const loaded = await Promise.all(fresh.map((p) => loadWorktrees(p).catch((err) => { fail(new Error(`${p.name}: ${errorText(err)}`)); setWorktrees((every) => ({ ...every, [p.id]: [] })); return [] })))
    setSelectedId((id) => id ?? loaded.flat()[0]?.id ?? null)
  }
  const haszno = useHasznoProjects(projects?.length ?? null, showAdded, fail)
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

  const startRace = async (p: Project, goal: string, kinds: ('claude' | 'codex')[]): Promise<void> => {
    setBusy(true)
    try {
      const race = await api.races.start(p.id, goal, kinds)
      setRaceId(race.id)
      setPage('races')
      setDialog(null)
    } catch (err) { fail(err) } finally {
      // Also after an error: the worktrees made so far are there.
      const [list, live] = await Promise.all([api.races.list(p.id), api.terminals.list(), loadWorktrees(p)]).catch(() => [null, null])
      if (list) setRaces(list)
      for (const t of live ?? []) if (!terminals.some((x) => x.id === t.id)) { setTerminals((all) => all.some((x) => x.id === t.id) ? all : [...all, t]); dispatch({ type: 'open', terminal: t }) }
      setBusy(false)
    }
  }
  const updateRaces = async (p: string, work: () => Promise<void>): Promise<void> => {
    try { await work(); setRaces(await api.races.list(p)) } catch (err) { fail(err) }
  }
  const askRemoveLosers = async (race: Race): Promise<void> => {
    try {
      const losers = race.entries.map((e) => all.find((w) => w.id === e.worktreeId)).filter((w) => w !== undefined).filter((w) => w.id !== race.winnerId)
      const counts = await Promise.all(losers.map((w) => api.worktrees.changes(w.id)))
      const lost = counts.reduce((a, b) => a + b, 0)
      setDialog({
        type: 'confirm', title: `Törlöd a többi ${losers.length} másolatot?`, label: 'Törlés',
        text: `${losers.map((w) => w.branch).join(', ')}. A bennük futó ügynökök leállnak.${lost ? ` ${lost} nem commitolt módosítás végleg elvész.` : ''} Az ágak és a commitok megmaradnak.`,
        run: async () => {
          for (const [i, w] of losers.entries()) {
            for (const t of terminals.filter((t) => t.worktreeId === w.id)) await closeTerminal(t.id)
            // Work that appeared after the question is not deleted without a new question.
            const now = await api.worktrees.changes(w.id)
            if (now > (counts[i] ?? 0)) throw new Error(`Közben új módosítás került ide: ${w.branch}. Nézd meg, mielőtt törlöd.`)
            await api.worktrees.remove(w.id, now > 0)
          }
        }
      })
    } catch (err) { fail(err) }
  }
  const confirm = async (run: () => Promise<void>): Promise<void> => {
    setBusy(true)
    try { await run() } catch (err) { fail(err) } finally {
      setBusy(false)
      setDialog(null)
      for (const p of projects ?? []) await loadWorktrees(p).catch(() => undefined)
      bump()
    }
  }

  const actions = [
    ...(worktree ? KINDS.map((k) => ({ id: `open-${k}`, title: `Új ${KIND_LABEL[k]}` })) : []),
    { id: 'blue', title: 'BLUE csapata: weboldal szerkesztése több ügynökkel' }, { id: 'artifacts', title: 'Artifactok megnyitása' }, { id: 'sidebar', title: 'Bal oldalsáv be/ki', hint: 'Ctrl+Shift+B' },
    ...(worktree ? [{ id: 'files', title: 'Fájlok be/ki', hint: 'Ctrl+L' }] : []),
    { id: 'changes', title: 'Változások be/ki' }, { id: 'preview', title: 'Előnézet be/ki' },
    ...(project ? [{ id: 'race', title: 'Verseny indítása több ügynökkel' }] : []), { id: 'add', title: 'Projekt hozzáadása' }
  ]
  const run = (item: PaletteItem): void => {
    setPalette(false)
    if (item.type === 'worktree') return select(item.worktree)
    if (item.type === 'create') return setDialog({ type: 'create', project: item.project, name: item.name })
    const id = item.id.slice(2)
    if (id.startsWith('open-')) void openTerminal(id.slice(5) as TerminalKind)
    if (id === 'blue') setPage('blue')
    if (id === 'artifacts') setPage('artifacts')
    if (id === 'sidebar') setLeft(!left)
    if (id === 'files') toggleFiles()
    if (id === 'changes' || id === 'preview') { setPage('work'); toggle(id) }
    if (id === 'race' && project) setDialog({ type: 'race', project })
    if (id === 'add') void addProject()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.code === 'KeyK' && !e.shiftKey && !dialog) { e.preventDefault(); setPalette((p) => !p) }
      if (e.code === 'KeyB' && e.shiftKey) { e.preventDefault(); setLeft((l) => !l) }
      if (e.code === 'KeyL' && !e.shiftKey && !dialog && !palette && worktree) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) toggleFiles()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [dialog, palette, toggleFiles, worktree])

  const file = worktree ? files[worktree.id] : undefined
  const here = worktree ? tabs.tabs[worktree.id] ?? [] : []
  const activeTab = here.find((t) => t.id === tabs.active[worktree?.id ?? '']) ?? null
  const info = (id: string): TerminalInfo | undefined => terminals.find((t) => t.id === id)
  const showFile = !!file && (file.active || here.length === 0)
  const modal = palette || dialog !== null
  const shown = page === 'work' && !showFile ? activeTab?.terminals.find((id) => info(id)?.activity === 'done') : undefined
  useEffect(() => {
    if (!shown) return
    const seen = (): void => { if (document.hasFocus()) api.terminals.seen(shown) }
    // Long enough to notice what has finished.
    const timer = setTimeout(seen, 1500)
    window.addEventListener('focus', seen)
    return () => { clearTimeout(timer); window.removeEventListener('focus', seen) }
  }, [shown])
  // Never into a plain shell, where the text would run as a command, and not while the agent waits for a yes or no.
  const agents = terminals.filter((t) => t.worktreeId === worktree?.id && t.agent && t.activity !== 'waiting')
  const agent = agents.find((t) => activeTab?.terminals.some((id) => id === t.id)) ?? agents[0]
  const tellAgent = (text: string): void => {
    if (!agent || !worktree) return
    // A paste without Enter: the owner reads it and sends it.
    api.terminals.write(agent.id, `\x1b[200~${text}\x1b[201~`)
    const tab = here.find((t) => t.terminals.some((id) => id === agent.id))
    focused.current = agent.id
    hideFile(worktree.id)
    if (tab) dispatch({ type: 'select', worktreeId: worktree.id, tabId: tab.id })
  }

  return <div className="flex h-full flex-col">
    <header className="shrink-0 border-b-[0.5px] border-border bg-sidebar">
      {/* Inside the main window there is no title bar: the strip is what the workspace is pulled out by. A drag region there would move the main window. */}
      <div {...(inside ? frame.handle : {})} title={inside ? 'Húzd ki a Haszno ablakából, és külön ablakban nyílik' : undefined}
        className={cx('flex items-center gap-2 px-2', inside ? 'h-11 cursor-grab touch-none active:cursor-grabbing' : '[-webkit-app-region:drag]')}
        // The window's own area can lag behind the page or be of another width; wider than the page it would make all of it scroll sideways.
        style={inside ? undefined : { marginLeft: 'env(titlebar-area-x, 78px)', width: 'env(titlebar-area-width, calc(100% - 78px))', maxWidth: 'calc(100% - env(titlebar-area-x, 78px))', height: 'env(titlebar-area-height, 36px)' }}>
        {inside && <GripHorizontal aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">Haszno munkaterület</span>
        <button type="button" onClick={inside ? frame.detach : frame.attach} aria-label={inside ? OUT : IN} title={inside ? OUT : IN}
          className={cx('flex h-7 min-w-7 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground [-webkit-app-region:no-drag] hover:bg-accent/60 hover:text-foreground pointer-coarse:h-11 pointer-coarse:min-w-11', inside && 'h-11 min-w-11')}>
          {inside ? <PictureInPicture2 aria-hidden className="size-4" /> : <SquareArrowDownLeft aria-hidden className="size-4" />}
          <span className="max-sm:hidden">{inside ? OUT : IN}</span>
        </button>
        <IconButton label="Jobb oldali fájlpanel (Ctrl+L)" className={cx('[-webkit-app-region:no-drag] disabled:opacity-40 pointer-coarse:size-11', inside && 'size-11!')}
          disabled={!worktree} aria-pressed={page === 'work' && right === 'files'} aria-keyshortcuts="Control+L Meta+L"
          aria-controls={page === 'work' && right === 'files' && worktree ? 'workspace-file-panel' : undefined}
          active={page === 'work' && right === 'files'} onClick={toggleFiles}>
          {/* Right variant of Orca's SidebarToggleIcon, MIT, Copyright (c) 2026 Lovecast Inc. See NOTICE. */}
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="1.5" y="3.5" width="13" height="9" rx="2.2" stroke="currentColor" strokeWidth="1.4" />
            <path d="M12.3 3.5H10V12.5H12.3A2.2 2.2 0 0 0 14.5 10.3V5.7A2.2 2.2 0 0 0 12.3 3.5Z" fill="currentColor" />
          </svg>
        </IconButton>
      </div>
    </header>
    <p role="status" className={frame.out ? 'pointer-events-none fixed top-12 left-1/2 z-50 w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-2xl bg-popover px-4 py-3 text-sm font-medium shadow-floating motion-safe:animate-rise' : 'sr-only'}>{frame.out && 'Engedd el, és külön ablakban nyílik'}</p>
    <div className="flex min-h-0 flex-1">
      <nav aria-label="Nézetek" className={cx('flex w-11 shrink-0 flex-col items-center gap-1 bg-sidebar py-2', page !== 'blue' && 'border-r-[0.5px] border-border')}>
        <IconButton label="BLUE csapata" active={page === 'blue'} onClick={() => setPage('blue')} className={cx('size-11! rounded-xl!', page === 'blue' && 'bg-group! shadow-sm')}><BlueMark /></IconButton>
        <IconButton label="Munkaterület" active={page === 'work'} onClick={() => setPage('work')} className={cx('size-11! rounded-xl!', page === 'work' && 'chosen')}><Layers /></IconButton>
        <IconButton label="Artifactok" active={page === 'artifacts'} disabled={!project} onClick={() => setPage('artifacts')} className={cx('size-11! rounded-xl!', page === 'artifacts' && 'chosen')}><Files /></IconButton>
        <IconButton label="Versenyek" active={page === 'races'} disabled={!project} onClick={() => setPage('races')} className={cx('size-11! rounded-xl!', page === 'races' && 'chosen')}><Trophy /></IconButton>
        <IconButton label="Ugrás (Ctrl+K)" onClick={() => setPalette(true)} className="size-11! rounded-xl!"><Search /></IconButton>
        <IconButton label="Bal oldalsáv (Ctrl+Shift+B)" aria-pressed={left} onClick={() => setLeft(!left)} className="mt-auto size-11! rounded-xl!"><PanelLeft /></IconButton>
      </nav>
      {/* A small window has no room for the list next to the preview, and a very small one none beside any right panel. */}
      {left && page !== 'blue' && <div className={cx('contents', right === 'preview' && page === 'work' && 'max-[1100px]:hidden', right && page === 'work' && !!worktree && 'max-[800px]:hidden')}><Sidebar projects={projects ?? []} worktrees={worktrees} terminals={terminals} selectedId={selectedId} onSelect={select}
        onAddProject={() => void addProject()} onForgetProject={(p) => void forgetProject(p)} onCreate={(p) => setDialog({ type: 'create', project: p, name: '' })} onRemove={askRemove}>
        {!!projects?.length && <HasznoProjects {...haszno} />}</Sidebar></div>}
      {page === 'blue' && <BluePage onShown={blueShown} onClaude={onClaude} />}
      {page === 'artifacts' && project && <ArtifactsPage projectId={project.id} />}
      {page === 'races' && project && <Races races={races} activeId={raceId} worktrees={all} terminals={terminals} version={version} onPick={setRaceId}
        onNew={() => setDialog({ type: 'race', project })} onOpen={select} onCompare={(w) => { select(w); setRight('changes') }}
        onChoose={(race, id) => void updateRaces(race.projectId, () => api.races.choose(race.id, id))}
        onRemoveLosers={(race) => void askRemoveLosers(race)} onForget={(race) => void updateRaces(race.projectId, () => api.races.forget(race.id))} />}
      <main className={cx('flex min-w-0 flex-1 flex-col bg-background', page !== 'work' && 'hidden')}>
        {projects?.length === 0 ? <Empty title="Adj hozzá egy projektet" text="Válassz egy mappát, amelyben git van. Minden feladat külön worktree-ben, vagyis külön munkapéldányban futhat, így az ügynökök nem zavarják egymást.">
          <Btn primary onClick={() => void addProject()}><FolderPlus />Projekt hozzáadása</Btn>
          <HasznoProjects {...haszno} empty /></Empty>
          : worktree && <>
            <div className="flex h-10 shrink-0 items-stretch border-b border-border bg-card">
              <div role="tablist" aria-label="Fülek" className="flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none]">
                {here.map((t) => <TabHead key={t.id} tab={t} info={info(t.terminals[0])} active={!showFile && t.id === activeTab?.id}
                  onSelect={() => { hideFile(worktree.id); dispatch({ type: 'select', worktreeId: worktree.id, tabId: t.id }) }} onClose={() => { for (const id of t.terminals) void closeTerminal(id) }} />)}
                {file && <Head active={showFile} icon={file.diff ? <FileDiff className="size-4" /> : <FileText className="size-4" />} title={file.rel.slice(file.rel.lastIndexOf('/') + 1)}
                  onSelect={() => setFiles({ ...files, [worktree.id]: { ...file, active: true } })} onClose={() => setFiles(({ [worktree.id]: _gone, ...rest }) => rest)} />}
              </div>
              <NewMenu onPick={(k) => void openTerminal(k)} />
              <div className="ml-auto flex items-center gap-0.5 pr-2">
                {activeTab?.terminals.length === 1 && !showFile && <>
                  <IconButton label="Osztás jobbra" onClick={() => void openTerminal('shell', 'row')}><Columns2 /></IconButton>
                  <IconButton label="Osztás lefelé" onClick={() => void openTerminal('shell', 'column')}><Rows2 /></IconButton></>}
                <IconButton label="Előnézet" aria-pressed={right === 'preview'} onClick={() => toggle('preview')}><MonitorSmartphone /></IconButton>
                <IconButton label="Változások" aria-pressed={right === 'changes'} onClick={() => toggle('changes')}><GitCompare /></IconButton>
              </div>
            </div>
            {showFile && file && (file.diff ? <DiffPane worktreeId={worktree.id} rel={file.rel} version={version} /> : <FileView worktreeId={worktree.id} rel={file.rel} line={file.line} />)}
            {here.length === 0 && !file && <Empty title={worktree.branch} text="Indíts itt egy ügynököt vagy egy sima terminált.">
              {KINDS.map((k) => <Btn key={k} primary={k === 'claude'} onClick={() => void openTerminal(k)}>{k === 'shell' ? <SquareTerminal /> : null}{KIND_LABEL[k]}</Btn>)}</Empty>}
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
      {right === 'files' && page === 'work' && worktree && <FilePanel key={worktree.id} worktree={worktree} openRel={showFile && !file?.diff ? file?.rel ?? null : null} onOpen={(rel, line) => setFiles({ ...files, [worktree.id]: { rel, line, active: true } })} />}
      {right === 'changes' && page === 'work' && worktree && <Changes key={worktree.id} worktreeId={worktree.id} version={version} selected={showFile && file?.diff ? file.rel : null}
        onSelect={(rel) => setFiles({ ...files, [worktree.id]: { rel, active: true, diff: true } })} onChanged={bump} onError={fail}
        onDiscard={(rel) => setDialog({ type: 'confirm', title: 'Eldobod a módosításokat?', text: `${rel}: a nem commitolt módosítások elvesznek. Az új fájl a kukába kerül.`, label: 'Eldobás', run: () => api.changes.discard(worktree.id, rel) })} />}
      {right === 'preview' && page === 'work' && worktree && <Preview key={worktree.id} terminals={terminals.filter((t) => t.worktreeId === worktree.id)} url={previews[worktree.id] ?? null} hidden={modal} agent={!!agent}
        onUrl={(url) => setPreviews({ ...previews, [worktree.id]: url })} onSend={tellAgent} onClose={() => setRight(null)} onError={fail} />}
    </div>
    {/* With little room the number of changes goes first and the branch is cut: the usage, the credits and the terminals stay whole. */}
    <footer className="flex h-7 shrink-0 items-center gap-1.5 border-t border-border px-2 text-xs text-muted-foreground">
      <UsageStatus version={version} />
      <CreditStatus version={version} />
      <span className="ml-auto flex min-w-0 items-center gap-1.5 pl-3">{worktree && <><GitBranch aria-hidden className="size-3.5 shrink-0" /><span className="max-w-72 min-w-0 truncate" title={worktree.branch}>{worktree.branch}</span>{!!worktree.changes && <span className="shrink-0 max-[1000px]:hidden">· {worktree.changes} módosítás</span>}</>}</span>
      <span className="flex shrink-0 items-center gap-1.5 pr-1 pl-2 tabular-nums" title="Futó terminálok"><SquareTerminal aria-hidden className="size-3.5" />{terminals.filter((t) => t.running).length} fut</span>
    </footer>
    {error && <div role="alert" className="fixed bottom-11 left-14 z-40 flex max-w-md items-start gap-3 rounded-2xl bg-popover p-4 shadow-floating motion-safe:animate-rise">
      <span className="flex-1 select-text">{error}</span><button type="button" aria-label="Üzenet bezárása" onClick={() => setError('')}><X className="size-4 text-muted-foreground" /></button></div>}
    {palette && <Palette projects={projects ?? []} worktrees={all} actions={actions} currentProject={project} busy={running} onRun={run} onClose={() => setPalette(false)} />}
    {dialog?.type === 'create' && <Modal label="Új worktree" onClose={() => { if (!busy) setDialog(null) }} className="w-[min(440px,92vw)]">
      <form className="p-5" onSubmit={(e) => { e.preventDefault(); if (dialog.name.trim() && !busy) void create(dialog.project, dialog.name) }}>
        <h2 className="text-base font-semibold">Új worktree · {dialog.project.name}</h2>
        <p className="mt-1 mb-4 text-muted-foreground">Új ág az alapágból, külön mappában.</p>
        <input autoFocus value={dialog.name} onChange={(e) => setDialog({ ...dialog, name: e.target.value })} placeholder="például: uj-fooldal" aria-label="Az ág neve" className="h-11 w-full rounded-xl bg-background px-3.5 text-sm ring-1 ring-input outline-none focus:ring-2 focus:ring-identity" />
        <div className="mt-5 flex justify-end gap-2"><Btn disabled={busy} onClick={() => setDialog(null)}>Mégse</Btn><Btn type="submit" primary disabled={busy || !dialog.name.trim()}>{busy ? 'Létrehozás…' : 'Létrehozás'}</Btn></div>
      </form></Modal>}
    {dialog?.type === 'remove' && <Modal label="Worktree törlése" onClose={() => { if (!busy) setDialog(null) }} className="w-[min(460px,92vw)]">
      <div className="p-5">
        <h2 className="text-base font-semibold break-words">Törlöd ezt: {dialog.worktree.branch}?</h2>
        <p className="mt-2 text-muted-foreground">A mappája törlődik a gépről, az ág és a commitok megmaradnak.</p>
        {!!dialog.changes && <p role="alert" className="mt-3 rounded-xl bg-pill-bad p-3 text-destructive">{dialog.changes} nem commitolt módosítás van benne. Ezek végleg elvesznek.</p>}
        <div className="mt-5 flex justify-end gap-2"><Btn autoFocus disabled={busy} onClick={() => setDialog(null)}>Mégse</Btn>
          <Btn danger disabled={busy || dialog.changes === null} onClick={() => void remove(dialog.worktree, !!dialog.changes)}>{dialog.changes === null ? 'Ellenőrzés…' : busy ? 'Törlés…' : dialog.changes ? 'Törlés a módosításokkal' : 'Törlés'}</Btn></div>
      </div></Modal>}
    {dialog?.type === 'race' && <RaceDialog projectName={dialog.project.name} busy={busy} onStart={(goal, kinds) => void startRace(dialog.project, goal, kinds)} onClose={() => { if (!busy) setDialog(null) }} />}
    {dialog?.type === 'confirm' && <Modal label={dialog.title} onClose={() => { if (!busy) setDialog(null) }} className="w-[min(460px,92vw)]">
      <div className="p-5"><h2 className="text-base font-semibold">{dialog.title}</h2><p className="mt-2 text-muted-foreground [overflow-wrap:anywhere]">{dialog.text}</p>
        <div className="mt-5 flex justify-end gap-2"><Btn autoFocus disabled={busy} onClick={() => setDialog(null)}>Mégse</Btn><Btn danger disabled={busy} onClick={() => void confirm(dialog.run)}>{dialog.label}</Btn></div></div></Modal>}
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
