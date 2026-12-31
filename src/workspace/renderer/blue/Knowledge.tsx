// "Tudástár": what BLUE remembers, what it may do unasked and what it does at a time. All of it is the owner's to remove.
import { useRef, useState } from 'react'
import { FolderOpen, Heart, MessageSquare, Pencil, Play, Scale, Square, Trash2 } from 'lucide-react'
import type { BlueMemory, BlueRule, BlueScheduleInput, BlueShop, BlueState } from '../../types'
import { api } from '../api'
import { cx } from '../shell/ui'
import { COLUMN } from './Conversation'
import { Pill, Rows, Tile } from './marks'
import { MEMORY_KIND, MESSAGE_FREE, ruleText, sortMemories } from './notes'
import { day } from './model'
import { Btn, Flags, IconBtn, Part, TopBar, type OnError } from './parts'
import { ROW_TOOLS } from './SettingRow'
import { Schedules } from './Schedules'

const KIND_ICON: Record<BlueMemory['kind'], typeof Heart> = { preference: Heart, project: FolderOpen, decision: Scale }
const RULE_ICON: Record<BlueRule['action'], typeof Play> = { start: Play, message: MessageSquare, interrupt: Square }

export function Knowledge({ state, shops, plan, onSettings, onError }: { state: BlueState; shops: BlueShop[]; /** The new schedule it opens with. */ plan: BlueScheduleInput | null; onSettings: () => void; onError: OnError }) {
  return <>
    <TopBar><Flags state={state} onSettings={onSettings} /></TopBar>
    <div tabIndex={0} role="region" aria-label="Tudástár" className="relative min-h-0 flex-1 overflow-y-auto">
      <div className={cx(COLUMN, 'flex flex-col gap-10 pb-12 [overflow-wrap:anywhere]')}>
        <h1 className="-mb-4 text-2xl font-semibold tracking-tight">Tudástár</h1>
        <Memories list={state.memories} onError={onError} />
        <Rules list={state.rules} onError={onError} />
        <Schedules list={state.schedules} runs={[...(state.run ? [state.run] : []), ...state.past]} own={state.recipes} plan={plan} shops={shops} onError={onError} />
      </div>
    </div>
  </>
}

function Memories({ list, onError }: { list: BlueMemory[]; onError: OnError }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const waiting = list.filter((m) => m.state === 'proposed').length
  return <Part id="memories" headingRef={heading} title="Amit BLUE megjegyzett" note="Ezek csak jegyzetek: BLUE emlékezhet belőlük, de egyik sem ad neki engedélyt semmire.">
    <p role="status" className="sr-only">{waiting ? `${waiting} jegyzet vár a jóváhagyásodra` : ''}</p>
    {list.length ? <Rows className="mt-3"><ul className="divide-y divide-border">{sortMemories(list).map((m) => <Memory key={m.id} memory={m} onGone={() => heading.current?.focus()} onError={onError} />)}</ul></Rows>
      : <p className="mt-3 text-muted-foreground">Még nincs jegyzet. Ha BLUE megjegyezne valamit, itt kérdez rá.</p>}
  </Part>
}

function Memory({ memory, onGone, onError }: { memory: BlueMemory; onGone: () => void; onError: OnError }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  const proposed = memory.state === 'proposed'
  const run = (call: Promise<void>, then?: () => void): void => { setBusy(true); call.then(then, onError).finally(() => setBusy(false)) }
  const close = (): void => { setDraft(null); setSure(false); row.current?.focus() }
  const remove = (): void => run(api.blue.memoryRemove(memory.id), onGone)

  const Icon = KIND_ICON[memory.kind]
  const asks = draft !== null || sure || proposed
  return <li ref={row} tabIndex={-1} className="group px-4 py-3 outline-none!">
    <div className="flex items-start gap-3">
      <Tile tone={proposed ? 'wait' : 'quiet'}><Icon /></Tile>
      <div className="min-w-0 flex-1">
        {draft === null ? <p dir="auto" className="text-read leading-6 whitespace-pre-wrap select-text">{memory.text}</p>
          : <textarea autoFocus aria-label="A jegyzet szövege" rows={3} maxLength={300} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') close() }}
            className="block w-full resize-y rounded-xl bg-background px-3 py-2 text-read leading-6 ring-1 ring-input" />}
        <p className="mt-0.5 text-muted-foreground">{MEMORY_KIND[memory.kind]}{(memory.repo ?? memory.project) && <> · <span dir="auto">{memory.repo ?? memory.project}</span></>}{memory.file && <> · <span dir="auto">{memory.file}</span></>} · {day(memory.at)}{memory.stale && ' · lehet, hogy elavult'}</p>
      </div>
      {proposed ? <Pill tone="wait" className="mt-0.5">Jóváhagyásra vár</Pill>
        : !asks && <div className={ROW_TOOLS}><IconBtn label="Jegyzet szerkesztése" onClick={() => setDraft(memory.text)}><Pencil /></IconBtn><IconBtn label="Jegyzet törlése" onClick={() => setSure(true)}><Trash2 /></IconBtn></div>}
    </div>
    {asks && <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
      {draft !== null ? <><Btn onClick={close}>Mégse</Btn><Btn primary disabled={busy || !draft.trim()} onClick={() => run(api.blue.memoryEdit(memory.id, draft), close)}>Mentés</Btn></>
        : sure ? <><span className="min-w-0 flex-1 pl-12 text-muted-foreground">Biztosan törlöd?</span><Btn autoFocus onClick={close}>Mégse</Btn><Btn danger disabled={busy} onClick={remove}>Igen, törlöm</Btn></>
          : <><Btn disabled={busy} onClick={remove}>Törlés</Btn><Btn primary disabled={busy} onClick={() => run(api.blue.memoryAccept(memory.id))}>Megjegyezheti</Btn></>}
    </div>}
  </li>
}

function Rules({ list, onError }: { list: BlueRule[]; onError: OnError }) {
  const heading = useRef<HTMLHeadingElement>(null)
  return <Part id="rules" headingRef={heading} title="Kérdés nélkül" note="Amit BLUE jóváhagyás nélkül megtehet. Csak a te igeneddel kerülhet ide, és magától lejár. Ha BLUE a munka közben mások szövegét is olvasta, így is kérdez.">
    {list.length ? <Rows className="mt-3"><ul className="divide-y divide-border">{list.map((r) => {
      const Icon = RULE_ICON[r.action]
      return <li key={r.id} className="group flex items-start gap-3 px-4 py-3">
        <Tile><Icon /></Tile>
        <div className="min-w-0 flex-1">
          <p className="text-read font-medium">{ruleText(r)}</p>
          <p dir="auto" className="mt-0.5 font-mono text-xs text-muted-foreground select-text">{r.folder}</p>
          {r.action === 'message' && <p className="mt-1 text-busy">{MESSAGE_FREE}</p>}
          <p className="mt-0.5 text-muted-foreground">Eddig {r.used} alkalommal használta · lejár: {day(r.until)}</p>
        </div>
        <div className="flex shrink-0 items-center"><IconBtn label={`Törlés: ${ruleText(r)}, ${r.folder}`} onClick={() => void api.blue.ruleRemove(r.id).then(() => heading.current?.focus(), onError)}><Trash2 /></IconBtn></div>
      </li>
    })}</ul></Rows>
      : <p className="mt-3 text-muted-foreground">Nincs ilyen: BLUE mindenre rákérdez, amire kell.</p>}
  </Part>
}
