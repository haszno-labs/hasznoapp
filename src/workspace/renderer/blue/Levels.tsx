// "Mit tehet BLUE magától": ready states of the switches below them. Every switch is shown in words before anything is set;
// a level that lets BLUE do more takes a second yes, in a window of its own.
import { useRef, useState } from 'react'
import { ArrowUp, Check, Eye, MessageCircleQuestion, Minus, Plane, Settings2, Zap } from 'lucide-react'
import { ALWAYS_ASKED, CUSTOM_ABOUT, CUSTOM_WORD, LEVEL_ABOUT, LEVEL_WORD, levelOf, LEVELS, raises, rowsOf, STAYS, type BlueLevel, type LevelRow } from '../../levels'
import type { BlueState } from '../../types'
import { api } from '../api'
import { Modal, cx } from '../shell/ui'
import { Tile } from './marks'
import { Btn, type OnError } from './parts'
import { Group } from './SettingRow'

const ICON: Record<BlueLevel, typeof Eye> = { look: Eye, ask: MessageCircleQuestion, free: Zap, pilot: Plane }

function Rows({ rows }: { rows: readonly LevelRow[] }) {
  return <ul className="flex flex-col gap-2">{rows.map((r) => <li key={r.key} className="flex gap-2">
    {r.more ? <ArrowUp aria-hidden className="mt-0.5 size-4 shrink-0 text-busy" /> : r.on ? <Check aria-hidden className="mt-0.5 size-4 shrink-0" /> : <Minus aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
    <span className="min-w-0"><span className="font-medium">{r.name}: {r.on ? 'be' : 'ki'}</span>{r.changes && <span className={cx('text-xs', r.more ? 'text-busy' : 'text-muted-foreground')}> · {r.more ? 'változik, többet enged' : 'változik'}</span>}
      <span className="block text-muted-foreground">{r.text}</span></span>
  </li>)}</ul>
}

export function Levels({ state, onError }: { state: BlueState; onError: OnError }) {
  const now = levelOf(state)
  /** The level that is shown, not yet set. */
  const [seen, setSeen] = useState<BlueLevel | null>(null)
  /** The app waits for the second yes to this one. */
  const [sure, setSure] = useState<{ id: string; level: BlueLevel } | null>(null)
  const [busy, setBusy] = useState(false)
  /** The line that tells the level: it takes the keyboard when the buttons are gone. */
  const heading = useRef<HTMLDivElement>(null)
  const Icon = now ? ICON[now] : Settings2
  const go = (call: Promise<unknown>): void => {
    setBusy(true)
    call.then(() => { setSeen(null); heading.current?.focus() }, onError).finally(() => { setBusy(false); setSure(null) })
  }
  const set = (level: BlueLevel): void => {
    setBusy(true)
    api.blue.level(level).then((ask) => {
      if (ask) setSure({ id: ask.id, level })
      else { setSeen(null); heading.current?.focus() }
    }, onError).finally(() => setBusy(false))
  }
  return <><Group note={!seen || seen === now ? ALWAYS_ASKED : undefined}>
    <div className="px-4 pt-3 pb-4"><div ref={heading} tabIndex={-1} className="flex items-center gap-3 outline-none!">
      <Tile className="self-start"><Icon /></Tile>
      <div role="status" className="min-w-0 flex-1"><p className="text-read font-medium">{now ? LEVEL_WORD[now] : CUSTOM_WORD}</p><p className="mt-0.5 text-muted-foreground">{now ? LEVEL_ABOUT[now] : CUSTOM_ABOUT}</p></div>
    </div>
    <div role="group" aria-label="Szintek" className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-secondary p-1">{LEVELS.map((l) => <button key={l} type="button" aria-pressed={l === now} aria-expanded={l === now ? undefined : l === seen}
      disabled={busy} onClick={() => setSeen(l === now || l === seen ? null : l)}
      className={cx('flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-center text-sm', l === now ? 'bg-background font-semibold ring-1 ring-border' : 'text-muted-foreground hover:text-foreground', l === seen && l !== now && 'text-foreground ring-1 ring-input')}>
      {LEVEL_WORD[l]}</button>)}</div></div>
    {seen && seen !== now && <div role="region" aria-label={`${LEVEL_WORD[seen]}: mi változik`} className="px-4 py-4 motion-safe:animate-rise">
      <h4 className="text-read font-medium">{LEVEL_WORD[seen]}</h4>
      <p className="mt-1 mb-3 text-muted-foreground">{LEVEL_ABOUT[seen]} Így állnának a kapcsolóid:</p>
      <Rows rows={rowsOf(state, seen)} />
      <p className="mt-3 text-muted-foreground">{STAYS}</p>
      <p className="mt-2 text-muted-foreground">{ALWAYS_ASKED}</p>
      {!raises(state, seen) && <p className="mt-2 text-muted-foreground">Azonnal életbe lép: ami már nem megengedett, azt BLUE abbahagyja.</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2"><Btn onClick={() => setSeen(null)}>Mégse</Btn>
        <Btn primary disabled={busy} onClick={() => set(seen)}>{raises(state, seen) ? 'Tovább' : 'Beállítom'}</Btn></div>
    </div>}
  </Group>
    {sure && <More title={`„${LEVEL_WORD[sure.level]}”: többet engedsz BLUE-nak?`} rows={rowsOf(state, sure.level).filter((r) => r.more)} busy={busy} onNo={() => setSure(null)} onYes={() => go(api.blue.levelYes(sure.id))} />}
  </>
}

/** The second yes. „Mégse” has the focus: a stray Enter gives nothing. */
export function More({ title, rows, busy, onNo, onYes }: { title: string; rows: readonly LevelRow[]; busy: boolean; onNo: () => void; onYes: () => void }) {
  return <Modal label={title} onClose={onNo} className="w-[min(460px,92vw)]"><div className="p-5">
    <h2 className="text-base font-semibold">{title}</h2>
    <p className="mt-2 mb-3 text-muted-foreground">Ha igent mondasz, mostantól ez is megy:</p>
    <Rows rows={rows} />
    {rows.some((r) => r.key === 'machineFree' || r.key === 'machineAuto') && <p className="mt-3 text-muted-foreground">Az ügynökök a te jogaiddal futtatnak parancsokat a gépeden, BLUE pedig idegen szöveget is olvas a weboldaladról. Csak akkor engedd, ha megbízol benne.</p>}
    <p className="mt-3 text-muted-foreground">{ALWAYS_ASKED}</p>
    <div className="mt-5 flex flex-wrap justify-end gap-2"><Btn autoFocus onClick={onNo}>Mégse</Btn><Btn danger disabled={busy} onClick={onYes}>Igen, engedem</Btn></div>
  </div></Modal>
}
