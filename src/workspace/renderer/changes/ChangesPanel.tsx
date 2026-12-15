// Presentational changes list with commit/PR footer: everything comes through props, no API imports.
import { useState, type FormEvent, type ReactNode } from 'react'
import { RefreshCw, Undo2 } from 'lucide-react'
import type { ChangeSet, ChangeStatus } from '../../types'
import { Button, IconButton, cx } from '../shell/ui'

const statusLabel: Record<ChangeStatus, { letter: string; title: string }> = {
  added: { letter: 'Ú', title: 'Új' },
  modified: { letter: 'M', title: 'Módosult' },
  deleted: { letter: 'T', title: 'Törölve' },
  renamed: { letter: 'Á', title: 'Átnevezve' },
}

export function ChangesPanel({
  changes, selected, busy, onSelect, onRefresh, onDiscard, onCommit, onOpenPr, onOpenUrl,
}: {
  changes: ChangeSet | null; selected: string | null; busy: boolean;
  onSelect: (rel: string) => void; onRefresh: () => void; onDiscard: (rel: string) => void;
  onCommit: (message: string) => void; onOpenPr: (title: string) => void; onOpenUrl: (url: string) => void
}) {
  const [commitMessage, setCommitMessage] = useState('')
  const [prTitle, setPrTitle] = useState('')

  const onCommitSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    if (!commitMessage.trim() || busy) return
    onCommit(commitMessage)
    setCommitMessage('')
  }
  const onPrSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    if (!prTitle.trim() || busy) return
    onOpenPr(prTitle)
    setPrTitle('')
  }

  const header = (
    <header className="flex h-10 items-center border-b border-border pr-2 pl-3.5">
      <h2 className="min-w-0 flex-1 truncate font-medium">Változások</h2>
      <IconButton label="Változások frissítése" onClick={onRefresh}><RefreshCw /></IconButton>
    </header>
  )

  if (changes === null) {
    return (
      <aside aria-label="Változások" className="flex w-[264px] shrink-0 flex-col border-l border-border bg-card">
        {header}
        <p className="px-3.5 pb-2 text-muted-foreground">Betöltés…</p>
      </aside>
    )
  }

  const added = changes.files.reduce((sum, file) => sum + (file.added ?? 0), 0)
  const removed = changes.files.reduce((sum, file) => sum + (file.removed ?? 0), 0)
  const summary = [`${changes.files.length} fájl`, ...(added > 0 ? [`+${added}`] : []), ...(removed > 0 ? [`−${removed}`] : [])].join(' · ')

  const rows: ReactNode[] = changes.files.map((file) => {
    const st = statusLabel[file.status]
    const name = file.rel.slice(file.rel.lastIndexOf('/') + 1)
    const folder = file.rel.slice(0, -name.length - 1)
    const fAdded = file.added ?? 0
    const fRemoved = file.removed ?? 0
    return (
      <div key={file.rel} className="relative group">
        <button type="button" title={file.rel} aria-current={selected === file.rel ? 'true' : undefined}
          onClick={() => onSelect(file.rel)}
          className={cx('flex h-[26px] w-full items-center gap-1.5 rounded-md px-2 text-left hover:bg-accent/50 [&_svg]:size-4 [&_svg]:shrink-0', selected === file.rel && 'bg-accent')}
        >
          <span className="w-4 shrink-0 text-2xs font-medium" title={st.title}>{st.letter}</span>
          <span className="max-w-[70%] shrink-0 truncate">{name}</span>
          <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">{folder}</span>
          {fAdded > 0 && <span className="text-2xs text-ok tabular-nums">+{fAdded}</span>}
          {fRemoved > 0 && <span className="text-2xs text-destructive tabular-nums">−{fRemoved}</span>}
          {file.uncommitted && <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-muted-foreground" title="Nincs commitolva" aria-label="Nincs commitolva" />}
        </button>
        {file.uncommitted && (
          <IconButton label={`${file.rel} módosításainak eldobása`} onClick={(e) => { e.stopPropagation(); onDiscard(file.rel) }}
            className="absolute inset-y-0 right-0 h-[26px] bg-card pointer-events-none opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
            <Undo2 />
          </IconButton>
        )}
      </div>
    )
  })

  const { prUrl } = changes
  const footerContent: ReactNode = changes.uncommitted > 0
    ? (
      <form onSubmit={onCommitSubmit} className="flex flex-col gap-2">
        <input value={commitMessage} onChange={(e) => setCommitMessage(e.target.value)} aria-label="Commit üzenete" placeholder="Mi változott?" className="h-8 w-full rounded-md bg-background px-2.5 ring-1 ring-input outline-none placeholder:text-muted-foreground focus:ring-ring" />
        <Button primary disabled={!commitMessage.trim() || busy} type="submit">Mentés commitba</Button>
      </form>
    )
    : changes.commits > 0 && prUrl === null
    ? (
      <form onSubmit={onPrSubmit} className="flex flex-col gap-2">
        <input value={prTitle} onChange={(e) => setPrTitle(e.target.value)} aria-label="PR címe" placeholder="A pull request címe" className="h-8 w-full rounded-md bg-background px-2.5 ring-1 ring-input outline-none placeholder:text-muted-foreground focus:ring-ring" />
        <Button primary disabled={!prTitle.trim() || busy} type="submit">PR nyitása</Button>
      </form>
    )
    : prUrl
    ? <Button className="w-full" onClick={() => onOpenUrl(prUrl)}>PR megnyitása</Button>
    : null

  return (
    <aside aria-label="Változások" className="flex w-[264px] shrink-0 flex-col border-l border-border bg-card">
      {header}
      <p className="px-3.5 py-2 text-muted-foreground">{changes.files.length ? summary : 'Még nincs változás ezen az ágon.'}</p>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">{rows}</div>
      {footerContent && <footer className="shrink-0 border-t border-border p-3">{footerContent}</footer>}
    </aside>
  )
}
