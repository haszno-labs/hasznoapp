import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button, IconButton, Modal } from '../shell/ui'

export function RaceDialog({
  projectName,
  busy,
  onStart,
  onClose,
}: {
  projectName: string
  busy: boolean
  onStart(goal: string, kinds: ('claude' | 'codex')[]): void
  onClose(): void
}) {
  const [goal, setGoal] = useState('')
  const [claude, setClaude] = useState(2)
  const [codex, setCodex] = useState(1)
  const total = claude + codex
  const tooFew = total < 2
  const disabled = !goal.trim() || busy || tooFew

  const kinds: ('claude' | 'codex')[] = []
  for (let i = 0; i < claude; i += 1) kinds.push('claude')
  for (let i = 0; i < codex; i += 1) kinds.push('codex')

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (disabled) return
    onStart(goal, kinds)
  }

  return (
    <Modal label="Verseny indítása" onClose={busy ? () => {} : onClose} className="w-[min(520px,92vw)]">
      <form onSubmit={submit} className="space-y-4 p-5">
        <div>
          <p className="text-xs text-muted-foreground">Projekt: {projectName}</p>
          <h2 className="mt-1 text-lg font-medium">Egy cél, több megoldás</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Minden ügynök külön másolatban dolgozik. A végén kiválasztod a legjobbat.
          </p>
        </div>
        <textarea
          autoFocus
          aria-label="Cél"
          placeholder="például: Legyen feltűnőbb a kosár gomb a termékoldalon"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          className="mt-2 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-1 ring-ring/30 focus:ring-ring focus:outline-none"
          rows={3}
        />
        <div className="space-y-3">
          <Stepper kind="claude" value={claude} plusDisabled={claude >= 4 || total >= 4} onChange={(n) => setClaude(n)} />
          <Stepper kind="codex" value={codex} plusDisabled={codex >= 4 || total >= 4} onChange={(n) => setCodex(n)} />
        </div>
        {tooFew && <p className="text-[11px] text-destructive">Legalább két ügynök kell.</p>}
        <div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={onClose}>
            Mégse
          </Button>
          <Button primary type="submit" disabled={disabled}>
            {busy ? 'Indítás…' : 'Indítás'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function Stepper({
  kind,
  value,
  plusDisabled,
  onChange,
}: {
  kind: 'claude' | 'codex'
  value: number
  plusDisabled: boolean
  onChange(n: number): void
}) {
  const label = kind === 'claude' ? 'Claude Code' : 'Codex'
  return (
    <div className="flex items-center gap-1">
      <span className="flex-1 font-medium">{label}</span>
      <IconButton label={`Kevesebb ${label}`} onClick={() => onChange(value - 1)} disabled={value <= 0} className="disabled:opacity-40"><Minus /></IconButton>
      <output aria-label={`${label} száma`} className="w-6 text-center tabular-nums">{value}</output>
      <IconButton label={`Több ${label}`} onClick={() => onChange(value + 1)} disabled={plusDisabled} className="disabled:opacity-40"><Plus /></IconButton>
    </div>
  )
}
