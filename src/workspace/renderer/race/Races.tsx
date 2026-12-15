import { useEffect, useState } from 'react'
import { Trophy } from 'lucide-react'
import type { ChangeSet, Race, TerminalInfo, Worktree } from '../../types'
import { api } from '../api'
import { Button, cx } from '../shell/ui'
import { RacePage, type RaceEntryView } from './RacePage'

export function Races({ races, activeId, worktrees, terminals, version, onPick, onNew, onOpen, onCompare, onChoose, onRemoveLosers, onForget }: {
  races: readonly Race[]; activeId: string | null; worktrees: readonly Worktree[]; terminals: readonly TerminalInfo[]; version: number
  onPick: (id: string) => void; onNew: () => void; onOpen: (w: Worktree) => void; onCompare: (w: Worktree) => void
  onChoose: (race: Race, worktreeId: string | null) => void; onRemoveLosers: (race: Race) => void; onForget: (race: Race) => void
}) {
  const race = races.find((r) => r.id === activeId) ?? races[races.length - 1]
  const [changes, setChanges] = useState<Record<string, ChangeSet>>({})
  const ids = race?.entries.map((e) => e.worktreeId).filter((id) => worktrees.some((w) => w.id === id)).join('\n') ?? ''
  useEffect(() => {
    let stale = false
    for (const id of ids.split('\n').filter(Boolean)) api.changes.get(id).then((c) => { if (!stale) setChanges((all) => ({ ...all, [id]: c })) }, () => undefined)
    return () => { stale = true }
  }, [ids, version])

  if (!race) return <section aria-label="Versenyek" className="flex min-w-0 flex-1 bg-background"><div className="m-auto max-w-md p-6 text-center">
    <h1 className="mb-1.5 text-lg font-semibold">Egy cél, több megoldás</h1>
    <p className="mb-5 text-muted-foreground">Több ügynök oldja meg ugyanazt, mindegyik külön másolatban. A végén kiválasztod a legjobbat.</p>
    <Button primary onClick={onNew}><Trophy />Verseny indítása</Button></div></section>

  const find = (id: string): Worktree | undefined => worktrees.find((w) => w.id === id)
  const entries = race.entries.map((e): RaceEntryView => {
    const t = terminals.filter((x) => x.worktreeId === e.worktreeId && x.agent)
    const activity = (['waiting', 'working', 'done', 'idle'] as const).find((a) => t.some((x) => x.activity === a)) ?? null
    return { ...e, exists: !!find(e.worktreeId), activity, changes: changes[e.worktreeId] ?? null }
  })
  const go = (id: string, then: (w: Worktree) => void): void => { const w = find(id); if (w) then(w) }
  return <div className="flex min-w-0 flex-1 flex-col">
    <div className="flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-card px-2">
      {races.map((r) => <button key={r.id} type="button" aria-current={r.id === race.id || undefined} title={r.goal} onClick={() => onPick(r.id)}
        className={cx('h-7 max-w-52 shrink-0 truncate rounded-md px-2.5 hover:bg-accent/50', r.id === race.id ? 'bg-accent' : 'text-muted-foreground')}>{r.goal}</button>)}
      <span className="ml-auto shrink-0 pl-2"><Button onClick={onNew}><Trophy />Új verseny</Button></span>
    </div>
    <RacePage race={race} entries={entries} onOpen={(id) => go(id, onOpen)} onCompare={(id) => go(id, onCompare)}
      onChoose={(id) => onChoose(race, id)} onRemoveLosers={() => onRemoveLosers(race)} onForget={() => onForget(race)} />
  </div>
}
