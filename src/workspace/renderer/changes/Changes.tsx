import { useCallback, useEffect, useState } from 'react'
import type { ChangeSet, FileDiff } from '../../types'
import { api } from '../api'
import { errorText } from '../shell/ui'
import { ChangesPanel } from './ChangesPanel'
import { DiffView } from './DiffView'

/** version: a new number asks for fresh data. */
export function Changes({ worktreeId, version, selected, onSelect, onDiscard, onChanged, onError }: {
  worktreeId: string; version: number; selected: string | null
  onSelect: (rel: string) => void; onDiscard: (rel: string) => void; onChanged: () => void; onError: (err: unknown) => void
}) {
  const [changes, setChanges] = useState<ChangeSet | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let stale = false
    api.changes.get(worktreeId).then((c) => { if (!stale) setChanges(c) }, (err) => { if (!stale) onError(err) })
    return () => { stale = true }
  }, [worktreeId, version, onError])
  const act = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true)
    try { await work() } catch (err) { onError(err) } finally { setBusy(false); onChanged() }
  }, [onChanged, onError])
  // The main process denies window.open and opens web addresses in the system browser.
  const visit = (url: string): void => void window.open(url)
  return <ChangesPanel changes={changes} selected={selected} busy={busy} onSelect={onSelect} onRefresh={onChanged} onDiscard={onDiscard} onOpenUrl={visit}
    onCommit={(message) => void act(() => api.changes.commit(worktreeId, message))}
    onOpenPr={(title) => void act(async () => visit(await api.changes.openPr(worktreeId, title)))} />
}

export function DiffPane({ worktreeId, rel, version }: { worktreeId: string; rel: string; version: number }) {
  const [state, setState] = useState<{ rel: string; diff?: FileDiff; error?: string } | null>(null)
  useEffect(() => {
    let stale = false
    api.changes.diff(worktreeId, rel).then((diff) => { if (!stale) setState({ rel, diff }) }, (err) => { if (!stale) setState({ rel, error: errorText(err) }) })
    return () => { stale = true }
  }, [worktreeId, rel, version])
  const now = state?.rel === rel ? state : null
  return <div className="flex min-h-0 flex-1 flex-col bg-background">
    <p className="truncate border-b border-border px-4 py-2 text-2xs text-muted-foreground">{rel} — változások</p>
    {now?.error && <p role="alert" className="p-4 text-destructive">{now.error}</p>}
    {now?.diff && <DiffView key={rel} diff={now.diff} />}
  </div>
}
