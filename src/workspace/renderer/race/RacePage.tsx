import type { Activity, ChangeSet, Race } from '../../types'
import { AgentMark } from '../shell/Sidebar'
import { Button, cx } from '../shell/ui'

export interface RaceEntryView {
  worktreeId: string
  branch: string
  kind: 'claude' | 'codex'
  exists: boolean
  activity: Activity | null
  changes: ChangeSet | null
}

export function RacePage({
  race,
  entries,
  onOpen,
  onCompare,
  onChoose,
  onRemoveLosers,
  onForget,
}: {
  race: Race
  entries: RaceEntryView[]
  onOpen(worktreeId: string): void
  onCompare(worktreeId: string): void
  onChoose(worktreeId: string | null): void
  onRemoveLosers(): void
  onForget(): void
}) {
  const winnerId = race.winnerId
  const hasLosers = winnerId !== null && entries.some((e) => e.exists && e.worktreeId !== winnerId)

  return (
    <section aria-label="Verseny" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background p-5">
      <h1 className="max-w-3xl text-lg font-semibold whitespace-pre-wrap [overflow-wrap:anywhere]">{race.goal}</h1>
      <div className="mt-4 grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))' }}>
        {entries.map((entry) => (
          <Card
            key={entry.worktreeId}
            entry={entry}
            isWinner={entry.worktreeId === winnerId}
            onOpen={onOpen}
            onCompare={onCompare}
            onChoose={onChoose}
          />
        ))}
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        {hasLosers && <Button onClick={onRemoveLosers}>A többi másolat törlése</Button>}
        <Button onClick={onForget}>Verseny bezárása</Button>
      </div>
    </section>
  )
}

function Card({
  entry,
  isWinner,
  onOpen,
  onCompare,
  onChoose,
}: {
  entry: RaceEntryView
  isWinner: boolean
  onOpen(worktreeId: string): void
  onCompare(worktreeId: string): void
  onChoose(worktreeId: string | null): void
}) {
  return (
    <article className={cx('rounded-xl bg-card p-4 ring-1 ring-border', isWinner && 'ring-2 ring-brand')}>
      <div className="flex items-center gap-2">
        <AgentMark kind={entry.kind} />
        <span dir="auto" title={entry.branch} className="min-w-0 truncate font-medium">{entry.branch}</span>
      </div>
      <p className={cx('mt-2', entry.activity === 'waiting' && 'font-medium text-claude', entry.activity === 'done' && 'text-brand')}>{isWinner && 'Kiválasztva · '}{statusText(entry)}</p>
      <p className="mt-1 text-[11px] text-muted-foreground">{changesText(entry.changes)}</p>
      {entry.exists && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => onOpen(entry.worktreeId)}>Megnyitás</Button>
          <Button onClick={() => onCompare(entry.worktreeId)}>Változások</Button>
          {isWinner ? (
            <Button onClick={() => onChoose(null)}>Mégsem ez</Button>
          ) : (
            <Button primary onClick={() => onChoose(entry.worktreeId)}>Ezt választom</Button>
          )}
        </div>
      )}
    </article>
  )
}

function statusText(entry: RaceEntryView): string {
  if (!entry.exists) return 'Törölve'
  switch (entry.activity) {
    case 'working':
      return 'Dolgozik…'
    case 'waiting':
      return 'Rád vár'
    case 'done':
      return 'Elkészült'
    default:
      return 'Áll'
  }
}

function changesText(changes: ChangeSet | null): string {
  if (!changes || changes.files.length === 0) return 'Még nincs változás'
  const added = changes.files.reduce((s, f) => s + (f.added ?? 0), 0)
  const removed = changes.files.reduce((s, f) => s + (f.removed ?? 0), 0)
  return `${changes.files.length} fájl · +${added} −${removed}`
}
