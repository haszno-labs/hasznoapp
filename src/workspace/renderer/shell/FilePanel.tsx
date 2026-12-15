// Adapted from Orca (MIT): components/right-sidebar/file-explorer.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, File, FileCode, FileImage, FileText, Folder, FolderOpen, ListFilter, RefreshCw } from 'lucide-react'
import type { DirEntry, FileContent, Worktree } from '../../types'
import { api } from '../api'
import { IconButton, cx, errorText } from './ui'

const icon = (name: string) => /\.(md|txt|log)$/i.test(name) ? FileText : /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(name) ? FileImage
  : /\.([cm]?[jt]sx?|json|ya?ml|css|html?|py|sh|sql|toml)$/i.test(name) ? FileCode : File

export function FilePanel({ worktree, openRel, onOpen }: { worktree: Worktree; openRel: string | null; onOpen: (rel: string) => void }) {
  const [dirs, setDirs] = useState<Record<string, DirEntry[]>>({})
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<string[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async (rel: string) => {
    try {
      const list = await api.files.list(worktree.id, rel)
      setDirs((d) => ({ ...d, [rel]: list }))
      setError('')
    } catch (err) { setError(errorText(err)) }
  }, [worktree.id])
  useEffect(() => { void load('') }, [load])
  useEffect(() => {
    if (!query.trim()) return setFound(null)
    let stale = false
    const timer = setTimeout(() => {
      api.files.find(worktree.id, query).then((r) => { if (!stale) setFound(r) }, (err) => { if (!stale) setError(errorText(err)) })
    }, 150)
    return () => { stale = true; clearTimeout(timer) }
  }, [query, worktree.id])

  const toggle = (rel: string): void => {
    const next = new Set(open)
    if (!next.delete(rel)) { next.add(rel); void load(rel) }
    setOpen(next)
  }
  const line = (key: string, depth: number, selected: boolean, ignored: boolean, onClick: () => void, children: React.ReactNode, expanded?: boolean) =>
    <button key={key} type="button" title={key} aria-expanded={expanded} aria-current={selected || undefined} onClick={onClick} style={{ paddingLeft: 8 + depth * 14 }}
      className={cx('flex h-[26px] w-full items-center gap-1.5 rounded-md pr-2 text-left hover:bg-accent/50 [&_svg]:size-4 [&_svg]:shrink-0', selected && 'bg-accent', ignored && 'text-muted-foreground/70 italic')}>{children}</button>
  const tree = (rel: string, depth: number): React.ReactNode => dirs[rel]?.map((e) => {
    const isOpen = open.has(e.rel)
    const Icon = e.dir ? (isOpen ? FolderOpen : Folder) : icon(e.name)
    return <div key={e.rel}>
      {line(e.rel, depth, e.rel === openRel, e.ignored, () => e.dir ? toggle(e.rel) : onOpen(e.rel), <>
        {e.dir ? <ChevronRight className={cx('!size-3.5 text-muted-foreground transition-transform', isOpen && 'rotate-90')} /> : <span className="w-3.5 shrink-0" />}
        <Icon className="text-muted-foreground" /><span className="truncate">{e.name}</span></>, e.dir ? isOpen : undefined)}
      {e.dir && isOpen && tree(e.rel, depth + 1)}
    </div>
  })
  return <aside aria-label="Fájlok" className="flex w-[264px] shrink-0 flex-col border-l border-border bg-card">
    <header className="flex h-10 items-center border-b border-border pr-2 pl-3.5">
      <h2 className="min-w-0 flex-1 truncate font-medium" title={worktree.branch}>Fájlok</h2>
      <IconButton label="Fájlok frissítése" onClick={() => { for (const rel of ['', ...open]) void load(rel) }}><RefreshCw /></IconButton>
    </header>
    <label className="m-2 flex h-8 shrink-0 items-center gap-2 rounded-md bg-accent/30 px-2.5 text-muted-foreground focus-within:ring-1 focus-within:ring-ring">
      <ListFilter className="size-4 shrink-0" />
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Fájl keresése" aria-label="Fájl keresése" className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" />
    </label>
    {error && <p role="alert" className="px-3.5 pb-2 text-destructive">{error}</p>}
    <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
      {found ? found.length === 0 ? <p className="px-2 py-3 text-muted-foreground">Nincs ilyen nevű fájl.</p> : found.map((rel) => {
        const name = rel.slice(rel.lastIndexOf('/') + 1)
        const Icon = icon(name)
        return line(rel, 0, rel === openRel, false, () => onOpen(rel), <><Icon className="text-muted-foreground" /><span className="shrink-0">{name}</span>
          <span className="min-w-0 truncate text-2xs text-muted-foreground">{rel.slice(0, -name.length - 1)}</span></>)
      }) : tree('', 0)}
    </div>
  </aside>
}

/** Read-only view of a file in the middle of the window. */
export function FileView({ worktreeId, rel }: { worktreeId: string; rel: string }) {
  const [state, setState] = useState<{ file?: FileContent; error?: string }>({})
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let stale = false
    setState({})
    box.current?.scrollTo(0, 0)
    api.files.read(worktreeId, rel).then((file) => { if (!stale) setState({ file }) }, (err) => { if (!stale) setState({ error: errorText(err) }) })
    return () => { stale = true }
  }, [worktreeId, rel])
  const { file, error } = state
  return <div className="flex min-h-0 flex-1 flex-col bg-background">
    <p className="truncate border-b border-border px-4 py-2 text-2xs text-muted-foreground">{rel}{file?.truncated && ' — csak a fájl eleje látszik'}</p>
    <div ref={box} tabIndex={0} aria-label={rel} className="min-h-0 flex-1 overflow-auto">
      {error ? <p role="alert" className="p-4 text-destructive">{error}</p>
        : file && (file.text === null ? <p className="p-4 text-muted-foreground">Ez nem szöveges fájl, ezért nincs előnézete.</p>
          : <pre className="p-4 font-mono text-xs leading-5 select-text">{file.text}</pre>)}
    </div>
  </div>
}
