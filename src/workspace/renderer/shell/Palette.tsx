// Adapted from Orca (MIT): components/worktree-jump.
import { useMemo, useState } from 'react'
import { CornerDownLeft, GitBranch, Plus, Search, SquareTerminal, Zap } from 'lucide-react'
import type { Project, Worktree } from '../../types'
import { paletteItems, type PaletteItem } from './model'
import { Modal, cx } from './ui'

export function Palette({ projects, worktrees, actions, currentProject, busy, onRun, onClose }: {
  projects: readonly Project[]
  worktrees: readonly Worktree[]
  actions: readonly { id: string; title: string; hint?: string }[]
  currentProject: Project | null
  busy: ReadonlySet<string>
  onRun: (item: PaletteItem) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const items = useMemo(() => paletteItems({ query, projects, worktrees, actions, currentProject }), [query, projects, worktrees, actions, currentProject])
  const index = Math.min(at, items.length - 1)
  const move = (next: number): void => {
    if (!items.length) return
    const to = (next + items.length) % items.length
    setAt(to)
    document.getElementById(`palette-${to}`)?.scrollIntoView({ block: 'nearest' })
  }
  return <Modal label="Ugrás és parancsok" onClose={onClose} className="w-[min(600px,92vw)] rounded-2xl!">
    <label className="flex h-13 items-center gap-3 border-b border-border px-4">
      <Search className="size-4 shrink-0 text-muted-foreground" />
      <input autoFocus value={query} placeholder="Worktree, parancs vagy egy új ág neve…" role="combobox" aria-expanded aria-controls="palette-list" aria-label="Keresés"
        aria-activedescendant={items.length ? `palette-${index}` : undefined}
        onChange={(e) => { setQuery(e.target.value); setAt(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); move(index + 1) }
          if (e.key === 'ArrowUp') { e.preventDefault(); move(index - 1) }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && items[index]) { e.preventDefault(); onRun(items[index]!) }
        }}
        className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground" />
    </label>
    <div id="palette-list" role="listbox" aria-label="Találatok" className="max-h-[50vh] overflow-y-auto p-1.5">
      {items.length === 0 && <p className="px-3 py-6 text-center text-muted-foreground">Nincs találat.</p>}
      {items.map((item, i) => <div key={item.id} id={`palette-${i}`} role="option" aria-selected={i === index}
        onMouseMove={() => { if (i !== index) setAt(i) }} onClick={() => onRun(item)}
        className={cx('flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5', i === index && 'bg-secondary', item.type === 'create' && 'mt-1 border border-dashed border-input')}>
        {item.type === 'worktree' && <>
          {busy.has(item.worktree.id) ? <SquareTerminal aria-label="Terminál fut benne" className="size-4 shrink-0" /> : <GitBranch aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{item.worktree.branch.split('/').pop()}</span>
            {item.worktree.branch.includes('/') && <span className="block truncate text-xs text-muted-foreground">{item.worktree.branch}</span>}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{item.project.name}</span>
        </>}
        {item.type === 'action' && <><Zap aria-hidden className="size-4 shrink-0 text-muted-foreground" /><span className="flex-1 text-sm">{item.title}</span>
          {item.hint && <kbd className="rounded bg-background/60 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">{item.hint}</kbd>}</>}
        {item.type === 'create' && <><Plus aria-hidden className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate text-sm font-medium">Új worktree: „{item.name}”</span>
          <span className="shrink-0 text-xs text-muted-foreground">{item.project.name}</span></>}
      </div>)}
    </div>
    <footer className="flex items-center gap-1.5 border-t border-border px-4 py-2 text-2xs text-muted-foreground"><CornerDownLeft className="size-3" /> megnyitás <span className="ml-3">↑ ↓</span> választás <span className="ml-3">Esc</span> bezárás</footer>
  </Modal>
}
