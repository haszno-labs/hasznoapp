// Pure state of the workspace shell. Behaviour adapted from Orca (MIT): components/{sidebar,worktree-jump,tab-bar}.
import type { Project, TerminalInfo, TerminalKind, Worktree } from '../../types'
import { fold } from '../../../blue-code/shared/fold'

export { fold }

export const RECENT_WORKTREES = 5

/** "most", "5 p", "3 ó", "11 n", "4 hó", "2 é" */
export function ageText(iso: string | null, now = Date.now()): string {
  if (!iso) return ''
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000))
  if (!Number.isFinite(min)) return ''
  if (min < 1) return 'most'
  if (min < 60) return `${min} p`
  if (min < 1440) return `${Math.floor(min / 60)} ó`
  const days = Math.floor(min / 1440)
  if (days < 60) return `${days} n`
  return days < 730 ? `${Math.floor(days / 30)} hó` : `${Math.floor(days / 365)} é`
}

/** Main, selected, those with a terminal and the newest few; the rest behind „További N worktree”. Input order is kept. */
export function splitWorktrees(all: readonly Worktree[], busy: ReadonlySet<string>, selectedId: string | null): { shown: Worktree[]; hidden: Worktree[] } {
  const newest = new Set([...all].filter((w) => !w.isMain)
    .sort((a, b) => Date.parse(b.lastCommitAt ?? '') - Date.parse(a.lastCommitAt ?? '') || 0).slice(0, RECENT_WORKTREES).map((w) => w.id))
  const keep = (w: Worktree): boolean => w.isMain || w.id === selectedId || busy.has(w.id) || newest.has(w.id)
  return { shown: all.filter(keep), hidden: all.filter((w) => !keep(w)) }
}

export function filterWorktrees(all: readonly Worktree[], query: string): Worktree[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return words.length ? all.filter((w) => words.every((q) => fold(w.branch).includes(q))) : [...all]
}

export type PaletteItem =
  | { type: 'worktree'; id: string; worktree: Worktree; project: Project }
  | { type: 'action'; id: string; title: string; hint?: string }
  | { type: 'create'; id: 'create'; name: string; project: Project }

/** Worktrees first (prefix matches of the last path part on top), then actions, then „létrehozása”. */
export function paletteItems(input: {
  query: string
  projects: readonly Project[]
  worktrees: readonly Worktree[]
  actions: readonly { id: string; title: string; hint?: string }[]
  currentProject: Project | null
}): PaletteItem[] {
  const q = fold(input.query.trim())
  const rank = (w: Worktree): number => {
    const branch = fold(w.branch)
    return (branch.split('/').pop() ?? '').startsWith(q) ? 0 : branch.startsWith(q) ? 1 : 2
  }
  const trees = filterWorktrees(input.worktrees, input.query)
    .map((worktree, i) => ({ worktree, i })).sort((a, b) => (q ? rank(a.worktree) - rank(b.worktree) : 0) || a.i - b.i)
    .slice(0, q ? 30 : 8)
    .flatMap(({ worktree }): PaletteItem[] => {
      const project = input.projects.find((p) => p.id === worktree.projectId)
      return project ? [{ type: 'worktree', id: `w:${worktree.id}`, worktree, project }] : []
    })
  const actions = input.actions.filter((a) => fold(a.title).includes(q)).map((a): PaletteItem => ({ type: 'action', ...a, id: `a:${a.id}` }))
  const name = input.query.trim()
  const exists = input.worktrees.some((w) => w.projectId === input.currentProject?.id && fold(w.branch) === q)
  const create: PaletteItem[] = name && input.currentProject && !exists ? [{ type: 'create', id: 'create', name, project: input.currentProject }] : []
  return [...trees, ...actions, ...create]
}

/** Tabs of one worktree; a tab holds one terminal or two in a split. */
export interface Tab { id: string; terminals: [string] | [string, string]; direction: 'row' | 'column' }
export interface TabState { tabs: Record<string, Tab[]>; active: Record<string, string> }
export type TabAction =
  | { type: 'restore'; terminals: readonly TerminalInfo[] }
  | { type: 'open'; terminal: TerminalInfo }
  | { type: 'split'; tabId: string; terminal: TerminalInfo; direction: 'row' | 'column' }
  | { type: 'select'; worktreeId: string; tabId: string }
  | { type: 'closed'; terminalId: string }

export const emptyTabs: TabState = { tabs: {}, active: {} }

export function tabReducer(state: TabState, a: TabAction): TabState {
  const add = (s: TabState, t: TerminalInfo): TabState => ({
    tabs: { ...s.tabs, [t.worktreeId]: [...(s.tabs[t.worktreeId] ?? []), { id: t.id, terminals: [t.id], direction: 'row' }] },
    active: { ...s.active, [t.worktreeId]: t.id }
  })
  switch (a.type) {
    case 'restore': return a.terminals.reduce(add, emptyTabs)
    case 'open': {
      const { id, worktreeId } = a.terminal, there = state.tabs[worktreeId]?.find((t) => t.terminals.some((x) => x === id))
      return there ? { ...state, active: { ...state.active, [worktreeId]: there.id } } : add(state, a.terminal)
    }
    case 'select': return { ...state, active: { ...state.active, [a.worktreeId]: a.tabId } }
    case 'split': {
      const list = state.tabs[a.terminal.worktreeId] ?? []
      if (!list.some((t) => t.id === a.tabId && t.terminals.length === 1)) return add(state, a.terminal)
      return {
        ...state,
        tabs: { ...state.tabs, [a.terminal.worktreeId]: list.map((t) => t.id === a.tabId ? { ...t, terminals: [t.terminals[0], a.terminal.id], direction: a.direction } : t) }
      }
    }
    case 'closed': {
      const next: TabState = { tabs: { ...state.tabs }, active: { ...state.active } }
      for (const [wt, list] of Object.entries(state.tabs)) {
        const at = list.findIndex((t) => t.terminals.some((id) => id === a.terminalId))
        if (at < 0) continue
        const rest = list[at]!.terminals.filter((id) => id !== a.terminalId)
        const left = rest.length ? list.map((t, i): Tab => i === at ? { ...t, terminals: [rest[0]!] } : t) : list.filter((_, i) => i !== at)
        next.tabs[wt] = left
        if (!left.some((t) => t.id === next.active[wt])) {
          const neighbour = left[Math.min(at, left.length - 1)]
          if (neighbour) next.active[wt] = neighbour.id
          else delete next.active[wt]
        }
      }
      return next
    }
  }
}

export const KIND_LABEL: Record<TerminalKind, string> = { shell: 'Terminál', claude: 'Claude Code', codex: 'Codex' }
