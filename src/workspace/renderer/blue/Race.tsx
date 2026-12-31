// "Két ügynök, egy feladat": the card before the start, and the comparison from which the owner chooses.
import { useEffect, useState, type ReactNode } from 'react'
import type { BlueRace, BlueRaceCard, BlueRaceSide, BlueRaceView } from '../../types'
import { api } from '../api'
import { Modal, cx } from '../shell/ui'
import { PlusMinus } from './marks'
import { Btn, type OnError } from './parts'
import { usePoll } from './poll'

const PROGRAM = { claude: 'Claude Code', codex: 'Codex' }
const STATE: Record<BlueRaceSide['state'], string> = { starting: 'Indul…', working: 'Dolgozik…', waiting: 'Rád vár, a paneljében válaszolhatsz neki', stuck: 'Úgy tűnik, elakadt', done: 'Elkészült', failed: 'Nem sikerült', deleted: 'Törölve' }
const CHANGED = 'blue-race'
const number = (n: number): string => n.toLocaleString('hu-HU')
const time = (ms: number): string => ms < 60_000 ? `${Math.round(ms / 1000)} mp` : `${Math.round(ms / 60_000)} perc`
const label = (s: BlueRaceSide): string => `${s.id.toUpperCase()} · ${PROGRAM[s.kind]}`

/** The start stands elsewhere on the page than the list. */
function useStarted(again: () => Promise<void>): void {
  useEffect(() => {
    const look = (): void => { void again() }
    window.addEventListener(CHANGED, look)
    return () => window.removeEventListener(CHANGED, look)
  }, [again])
}

export function RaceStart({ project, task, credits, onStarted, onError }: { project: string; task: string; credits: boolean; onStarted: (task: string) => void; onError: OnError }) {
  const [card, setCard] = useState<BlueRaceCard | null>(null)
  const [busy, setBusy] = useState(false)
  const ask = (): void => { setBusy(true); api.blue.racePlan({ project, task }).then(setCard, onError).finally(() => setBusy(false)) }
  const start = (): void => {
    if (!card || busy) return
    setBusy(true)
    api.blue.raceStart(card.id).then(() => { onStarted(task); window.dispatchEvent(new Event(CHANGED)) }, onError).finally(() => { setBusy(false); setCard(null) })
  }
  return <>
    <Btn quiet className="mt-1" disabled={busy || !project || !task.trim()} onClick={ask}>Két ügynök oldja meg, és én választok</Btn>
    {card && <Modal label="Két ügynök indítása" onClose={() => { if (!busy) setCard(null) }} className="w-[min(32rem,calc(100vw-2rem))]">
      <div className="flex flex-col gap-3 p-5">
        <h2 className="text-read font-medium">Két ügynök, egy feladat</h2>
        <p>{card.text}{credits ? ' A Claude itt a saját Claude-fiókoddal dolgozik, nem Haszno-kreditből.' : ''}</p>
        <p className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{card.project} · {card.kinds.map((k) => PROGRAM[k]).join(' és ')}</p>
        <p dir="auto" className="max-h-48 overflow-y-auto rounded-2xl bg-secondary px-4 py-3 text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]">{card.task}</p>
        <div className="flex flex-wrap justify-end gap-2"><Btn quiet disabled={busy} onClick={() => setCard(null)}>Mégse</Btn><Btn primary disabled={busy} onClick={start}>{busy ? 'Indul…' : 'Mindkettő indítása'}</Btn></div>
      </div>
    </Modal>}
  </>
}

export function Races({ onChanged, onError }: { onChanged: () => void; onError: OnError }) {
  const [view, setView] = useState<BlueRaceView | null>(null)
  const [said, setSaid] = useState('')
  const [asking, setAsking] = useState<{ race: string; side: 'a' | 'b'; seen: string; names: string[] } | null>(null)
  const again = usePoll(() => api.blue.raceView().then(setView, () => undefined), 5000)
  useStarted(again)
  const act = (job: Promise<unknown>): void => { job.then(() => { void again(); onChanged() }, onError) }
  const remove = (race: string, side: 'a' | 'b', seen?: string): void => act(api.blue.raceRemove(race, side, seen).then((r) => {
    setAsking(r.seen ? { race, side, seen: r.seen, names: r.names ?? [] } : null)
    setSaid(r.seen ? '' : r.text)
  }))
  if (!view?.races.length) return null
  return <section aria-label="Két ügynök, egy feladat" className="mt-7">
    <h2 className="text-xs font-medium text-muted-foreground">Két ügynök, egy feladat</h2>
    <p role="status" className={said ? 'mt-2 [overflow-wrap:anywhere]' : 'sr-only'}>{said}</p>
    {view.races.map((r) => <RaceCard key={r.id} race={r} onChoose={(s) => act(api.blue.raceChoose(r.id, s))} onRemove={(s) => remove(r.id, s)} onForget={() => act(api.blue.raceForget(r.id))} />)}
    {asking && <Modal label="A másik törlése" onClose={() => setAsking(null)} className="w-[min(32rem,calc(100vw-2rem))]">
      <div className="flex flex-col gap-3 p-5">
        <h2 className="text-read font-medium">Törlöd a másikat?</h2>
        <p>Ezek végleg elvesznek:</p>
        <ul className="max-h-64 list-disc overflow-y-auto pl-5 text-[13px] [overflow-wrap:anywhere]">{asking.names.map((n, i) => <li key={i} dir="auto">{n}</li>)}</ul>
        <div className="flex flex-wrap justify-end gap-2"><Btn quiet onClick={() => setAsking(null)}>Mégse</Btn><Btn danger onClick={() => remove(asking.race, asking.side, asking.seen)}>Végleges törlés</Btn></div>
      </div>
    </Modal>}
  </section>
}

function RaceCard({ race: r, onChoose, onRemove, onForget }: { race: BlueRace; onChoose: (s: 'a' | 'b') => void; onRemove: (s: 'a' | 'b') => void; onForget: () => void }) {
  const ended = r.sides.every((s) => ['done', 'failed', 'deleted'].includes(s.state))
  const none = ended && r.winner === null && !r.sides.some((s) => s.offered)
  return <article className="mt-2 rounded-2xl bg-card p-4 ring-1 ring-border">
    <h3 dir="auto" className="text-read font-medium [overflow-wrap:anywhere]">{r.name}</h3>
    <p className="mt-0.5 text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{r.repo} · közös kiindulópont: <span className="font-mono">{r.base}</span></p>
    {none && <p className="mt-2">Egyik ügynöknek sincs kész munkája, ezért nincs miből választani.</p>}
    <div className="mt-3 grid gap-3 @lg:grid-cols-2">{r.sides.map((s) => <Side key={s.id} side={s} chosen={r.winner === s.id} onChoose={() => onChoose(s.id)} onRemove={(r.winner !== null ? r.winner !== s.id : none) && s.branch && s.state !== 'deleted' ? () => onRemove(s.id) : null} />)}</div>
    {r.advice && <p dir="auto" className="mt-3 rounded-2xl bg-secondary px-4 py-3 text-[13px] [overflow-wrap:anywhere]"><strong className="font-medium">BLUE ezt ajánlja: {r.advice.side.toUpperCase()}.</strong> {r.advice.reason} A döntés a tiéd.</p>}
    {r.winner && <p className="mt-3 text-[13px] text-muted-foreground">A kiválasztott ág megmaradt, de nem került be a projektbe: azt te döntöd el, mikor.</p>}
    {ended && <Btn quiet className="mt-2" onClick={onForget}>Levétel a listáról</Btn>}
  </article>
}

function Side({ side: s, chosen, onChoose, onRemove }: { side: BlueRaceSide; chosen: boolean; onChoose: () => void; onRemove: (() => void) | null }) {
  const facts: [string, ReactNode][] = [
    ['Ág', s.branch],
    ['Változás', s.files === null ? 'még nem látszik' : <span className="flex flex-wrap gap-x-2">{s.files} fájl<PlusMinus added={s.added ?? 0} removed={s.removed ?? 0} /></span>],
    ['Git', s.check?.text ?? 'még nincs ellenőrizve'],
    ['Teszt', s.test ? `${s.test.ok ? 'átment' : 'hibás'} (${s.test.command})${s.test.stale ? ', de azóta módosított a fájlokon' : ''}` : 'nincs teszteredmény'],
    ['Idő', s.ms === null ? 'nem ismert' : time(s.ms)],
    ['Token', s.tokens ? `${number(s.tokens.input)} be, ${number(s.tokens.output)} ki, ${number(s.tokens.cache)} gyorsítótár` : 'nem ismert']
  ]
  return <section aria-label={label(s)} className={cx('flex min-w-0 flex-col gap-2 rounded-2xl bg-secondary p-4', chosen && 'ring-2 ring-brand')}>
    <h4 className="font-medium">{label(s)}{chosen && ' · Ezt választottad'}</h4>
    <p className="text-[13px]">{STATE[s.state]}{s.text && `. ${s.text}`}</p>
    <dl className="m-0 text-[13px]">{facts.map(([k, v]) => v && <div key={k} className="flex gap-3 py-1"><dt className="w-16 shrink-0 text-muted-foreground">{k}</dt><dd dir="auto" className="m-0 min-w-0 flex-1 tabular-nums [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>
    <div className="mt-auto flex flex-wrap gap-2">
      {s.offered && !chosen && <Btn primary onClick={onChoose}>Ezt választom</Btn>}
      {onRemove && <Btn quiet onClick={onRemove}>Törlés…</Btn>}
    </div>
  </section>
}
