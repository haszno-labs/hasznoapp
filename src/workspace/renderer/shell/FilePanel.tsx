// Adapted from Orca (MIT): components/right-sidebar/file-explorer.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, File, FileCode, FileImage, FileText, Folder, FolderOpen, ListFilter, RefreshCw } from 'lucide-react'
import type { DirEntry, FileContent, FileContentMatch, Worktree } from '../../types'
import { api } from '../api'
import { IconButton, Segmented, cx, errorText } from './ui'

const icon = (name: string) => /\.(md|txt|log)$/i.test(name) ? FileText : /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(name) ? FileImage
  : /\.([cm]?[jt]sx?|json|ya?ml|css|html?|py|sh|sql|toml)$/i.test(name) ? FileCode : File

export function FilePanel({ worktree, openRel, onOpen }: { worktree: Worktree; openRel: string | null; onOpen: (rel: string, line?: number) => void }) {
  const [dirs, setDirs] = useState<Record<string, DirEntry[]>>({})
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'names' | 'contents'>('names')
  const [results, setResults] = useState<{ matches?: (string | FileContentMatch)[]; error?: string } | null>(null)
  const [revision, refresh] = useState(0)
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
    if (!query.trim()) return
    let stale = false
    const timer = setTimeout(() => {
      const request = mode === 'names' ? api.files.find(worktree.id, query) : api.files.searchContents(worktree.id, query)
      request.then((matches) => { if (!stale) setResults({ matches }) }, (err) => { if (!stale) setResults({ error: errorText(err) }) })
    }, 150)
    return () => { stale = true; clearTimeout(timer) }
  }, [query, mode, revision, worktree.id])

  const toggle = (rel: string): void => {
    const next = new Set(open)
    if (!next.delete(rel)) { next.add(rel); void load(rel) }
    setOpen(next)
  }
  const line = (key: string, depth: number, selected: boolean, ignored: boolean, onClick: () => void, children: React.ReactNode, expanded?: boolean) =>
    <button key={key} type="button" title={key} aria-expanded={expanded} aria-current={selected || undefined} onClick={onClick} style={{ paddingLeft: 8 + depth * 14 }}
      className={cx('flex h-7 w-full items-center gap-1.5 rounded-lg pr-2 text-left hover:bg-secondary [&_svg]:size-4 [&_svg]:shrink-0', selected && 'bg-accent', ignored && 'text-muted-foreground/70 italic')}>{children}</button>
  const tree = (rel: string, depth: number): React.ReactNode => (Object.hasOwn(dirs, rel) ? dirs[rel] : undefined)?.map((e) => {
    const isOpen = open.has(e.rel)
    const Icon = e.dir ? (isOpen ? FolderOpen : Folder) : icon(e.name)
    return <div key={e.rel}>
      {line(e.rel, depth, e.rel === openRel, e.ignored, () => e.dir ? toggle(e.rel) : onOpen(e.rel), <>
        {e.dir ? <ChevronRight className={cx('!size-3.5 text-muted-foreground motion-safe:transition-transform', isOpen && 'rotate-90')} /> : <span className="w-3.5 shrink-0" />}
        <Icon className="text-muted-foreground" /><span className="truncate">{e.name}</span></>, e.dir ? isOpen : undefined)}
      {e.dir && isOpen && tree(e.rel, depth + 1)}
    </div>
  })
  const searchLabel = mode === 'names' ? 'Fájl keresése' : 'Szöveg keresése a fájlokban'
  return <aside id="workspace-file-panel" aria-label="Fájlok" className="flex w-[264px] shrink-0 flex-col border-l border-border bg-card">
    <header className="flex h-10 items-center border-b border-border pr-2 pl-3.5">
      <h2 className="min-w-0 flex-1 truncate text-sm font-medium" title={worktree.branch}>Fájlok</h2>
      <IconButton label="Fájlok frissítése" onClick={() => {
        for (const rel of ['', ...open]) void load(rel)
        if (query.trim()) { setResults(null); refresh((n) => n + 1) }
      }}><RefreshCw /></IconButton>
    </header>
    <div className="mx-2 mt-2 shrink-0">
      <Segmented label="Keresés módja" value={mode} options={ [['names', 'Név'], ['contents', 'Tartalom']] }
        onChange={(next) => { if (next !== mode) { setResults(null); setMode(next) } }} />
    </div>
    <label className="m-2 flex h-9 shrink-0 items-center gap-2 rounded-full bg-secondary px-3 text-muted-foreground focus-within:ring-1 focus-within:ring-ring">
      <ListFilter className="size-4 shrink-0" />
      <input value={query} maxLength={256} onChange={(e) => { setResults(null); setQuery(e.target.value) }} placeholder={searchLabel} aria-label={searchLabel} className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" />
    </label>
    {error && <p role="alert" className="px-3.5 pb-2 text-destructive">{error}</p>}
    <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
      {!query.trim() ? tree('', 0) : results?.error ? <p role="alert" className="px-2 py-3 text-destructive">{results.error}</p>
        : !results?.matches ? <p role="status" className="px-2 py-3 text-muted-foreground">Keresés…</p>
        : results.matches.length === 0 ? <p role="status" className="px-2 py-3 text-muted-foreground">Nincs találat.</p>
        : results.matches.map((match) => {
        const rel = typeof match === 'string' ? match : match.rel
        const name = rel.slice(rel.lastIndexOf('/') + 1)
        const Icon = icon(name)
        if (typeof match !== 'string') return <button key={`${rel}:${match.line}`} type="button" onClick={() => onOpen(rel, match.line)}
          title={`${rel}:${match.line}`} className="block w-full rounded-lg px-2 py-1 text-left hover:bg-secondary">
          <span className="block truncate font-medium">{rel}:{match.line}</span>
          <span className="block truncate font-mono text-2xs text-muted-foreground">{match.preview}</span>
        </button>
        return line(rel, 0, rel === openRel, false, () => onOpen(rel), <><Icon className="text-muted-foreground" /><span className="shrink-0">{name}</span>
          <span className="min-w-0 truncate text-2xs text-muted-foreground">{rel.slice(0, -name.length - 1)}</span></>)
      })}
    </div>
  </aside>
}

/** Read-only view of a file in the middle of the window. */
export function FileView({ worktreeId, rel, line }: { worktreeId: string; rel: string; line?: number }) {
  const [state, setState] = useState<{ file?: FileContent; error?: string }>({})
  const box = useRef<HTMLDivElement>(null)
  const match = useRef<HTMLElement>(null)
  useEffect(() => {
    let stale = false
    setState({})
    box.current?.scrollTo(0, 0)
    api.files.read(worktreeId, rel).then((file) => { if (!stale) setState({ file }) }, (err) => { if (!stale) setState({ error: errorText(err) }) })
    return () => { stale = true }
  }, [worktreeId, rel])
  const { file, error } = state
  const lines = line && file?.text != null ? file.text.split('\n') : undefined
  useEffect(() => { match.current?.scrollIntoView({ block: 'center' }) }, [file, line])
  return <div className="flex min-h-0 flex-1 flex-col bg-background">
    <p className="truncate border-b border-border px-4 py-2 text-2xs text-muted-foreground">{rel}{file?.truncated && ' — csak a fájl eleje látszik'}</p>
    <div ref={box} tabIndex={0} aria-label={rel} className="min-h-0 flex-1 overflow-auto">
      {error ? <p role="alert" className="p-4 text-destructive">{error}</p>
        : file && (file.text === null ? <p className="p-4 text-muted-foreground">Ez nem szöveges fájl, ezért nincs előnézete.</p>
          : <pre className="p-4 font-mono text-xs leading-5 select-text">{lines && line && line <= lines.length
            ? <>{lines.slice(0, line - 1).join('\n')}{line > 1 && '\n'}<mark ref={match} className="bg-accent text-foreground">{lines[line - 1] || ' '}</mark>{line < lines.length && '\n'}{lines.slice(line).join('\n')}</>
            : file.text}</pre>)}
    </div>
  </div>
}
