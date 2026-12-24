// A running team: the conversation in the middle, the team beside it, the tmux panels one click away.
import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ExternalLink, Monitor, Settings as Gear, Smartphone, Square, SquareTerminal, X } from 'lucide-react'
import type { BlueRun, BlueState } from '../../types'
import { api } from '../api'
import { Modal, cx } from '../shell/ui'
import { TerminalView } from '../terminal/TerminalView'
import { AgentCard } from './Agents'
import { Asks } from './Asks'
import { Message } from './Conversation'
import { Waiting } from './Inbox'
import { PHONE_LINK } from './model'
import { Btn, CopyLine, Face, IconBtn, onEnter, type OnError } from './parts'
import { ResultCard } from './Result'
import { Settings } from './Settings'

const PANELS_KEY = 'blue.panels'
const savedPanels = (): boolean => { try { return localStorage.getItem(PANELS_KEY) === '1' } catch { return false } }

export function Team({ state, run, onError }: { state: BlueState; run: BlueRun; onError: OnError }) {
  const [panels, setPanels] = useState(savedPanels)
  const [terminalId, setTerminalId] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [asking, setAsking] = useState(false)
  const [settings, setSettings] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const blue = run.agents.find((a) => a.id === 'blue')
  const shown = run.agents.filter((a) => a.state !== 'stopped' || a.id === 'blue')
  const closed = run.agents.length - shown.length
  const alive = !!blue && blue.state !== 'stopped'
  const finished = run.state === 'finished'

  const openPanels = (open: boolean): void => {
    setPanels(open)
    // Remembering is a convenience: without storage the panels just start closed.
    try { localStorage.setItem(PANELS_KEY, open ? '1' : '0') } catch { /* private mode or a full disk */ }
  }
  const show = (id: string, zoom: boolean): void => { openPanels(true); void api.blue.show(id, zoom).catch(onError) }

  useEffect(() => {
    let mounted = true
    if (panels && blue?.pane) api.blue.terminal().then((t) => { if (mounted) setTerminalId(t.id) }, onError)
    return () => { mounted = false }
  }, [panels, run.id, blue?.pane]) // eslint-disable-line react-hooks/exhaustive-deps
  // The view ends when the owner detaches from tmux in it (Ctrl-b d); the team goes on, so show it again.
  useEffect(() => {
    if (!panels || !terminalId || !alive) return
    let timer: number | undefined
    const off = api.terminals.onExit((id) => {
      if (id === terminalId) timer = window.setTimeout(() => void api.blue.terminal().then((t) => setTerminalId(t.id), onError), 1000)
    })
    return () => { off(); window.clearTimeout(timer) }
  }, [panels, terminalId, alive]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = run.messages.length
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [count, run.state, panels, state.asks[0]?.id])

  const send = (): void => {
    if (!text.trim() || sending || !alive) return
    setSending(true)
    api.blue.say(text).then(() => setText(''), onError).finally(() => setSending(false))
  }

  const status = !alive ? 'BLUE leállt'
    : state.asks.length ? 'A válaszodra vár'
      : run.survey ? finished ? 'Átnézte a webshopod' : 'Átnézi a webshopod, semmin nem változtat'
        : finished ? 'Elkészült, nézd át' : run.shop ?? 'A boltodban dolgozik'
  // The result card shows the summary; the same words as a message would only repeat it.
  const messages = finished && run.summary ? run.messages.filter((m) => !(m.from === 'blue' && m.to === 'owner' && m.text === run.summary)) : run.messages
  const goalShown = messages.some((m) => m.from === 'owner' && m.text === run.goal)
  const phoneDown = state.phone.on && state.phone.link !== 'connected'
  const chip = 'flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs ring-1 hover:bg-accent/60 [&_svg]:size-4'

  return <div className="flex min-h-0 flex-1 flex-col">
    <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-card py-1.5 pr-2 pl-3">
      <Face className="size-9 max-sm:hidden! [&_svg]:size-5" />
      <div className="min-w-[110px] flex-1"><h1 className="font-semibold">BLUE</h1>
        <p role="status" className={cx('truncate text-xs', state.asks.length ? 'text-identity-fg' : !alive ? 'text-destructive' : 'text-muted-foreground')}>{status}</p></div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
        {state.machine && <button type="button" aria-label="Egész gép beállítása" title={state.machineFree ? 'Egész gép, kérdezés nélkül üzenhet' : 'Egész gép'} onClick={() => setSettings(true)}
          className={cx(chip, state.machineFree ? 'text-busy ring-busy/50' : 'text-muted-foreground ring-border max-sm:hidden')}><Monitor aria-hidden /><span className="max-[1099px]:hidden">{state.machineFree ? 'Egész gép, kérdezés nélkül' : 'Egész gép'}</span></button>}
        {state.phone.on && <button type="button" aria-label="Telefonos elérés beállítása" title={state.phone.note ?? PHONE_LINK[state.phone.link]} onClick={() => setSettings(true)}
          className={cx(chip, phoneDown ? 'text-busy ring-busy/50' : 'text-muted-foreground ring-border max-sm:hidden')}><Smartphone aria-hidden /><span className="max-[1099px]:hidden">{phoneDown ? 'Telefon: nincs kapcsolat' : 'Telefon'}</span></button>}
        <button type="button" aria-label="Terminálpanelek" title="Terminálpanelek" aria-pressed={panels} onClick={() => openPanels(!panels)}
          className={cx(chip, panels ? 'bg-accent text-foreground ring-transparent' : 'text-muted-foreground ring-border')}><SquareTerminal aria-hidden /><span className="max-sm:hidden">Panelek</span></button>
        <IconBtn label="Szerkesztő megnyitása" onClick={() => void api.blue.openEditor().catch(onError)}><ExternalLink /></IconBtn>
        <IconBtn label="Beállítások" onClick={() => setSettings(true)}><Gear /></IconBtn>
        <IconBtn label="Csapat leállítása" onClick={() => setAsking(true)}><Square /></IconBtn>
      </div>
    </header>

    <div className={cx('flex min-h-0 flex-1 flex-col', panels && 'min-[900px]:flex-row')}>
      <div className={cx('flex min-h-0 min-w-0 flex-1 flex-col', !panels && 'min-[1024px]:flex-row')}>
        <aside aria-label="BLUE csapata" className={cx('flex max-h-[30%] shrink-0 flex-wrap content-start gap-2 overflow-y-auto border-b border-border p-2',
          panels && 'max-sm:hidden', !panels && 'min-[1024px]:max-h-none min-[1024px]:w-64 min-[1024px]:border-r min-[1024px]:border-b-0 min-[1024px]:p-3')}>
          <ul className={cx('flex w-full flex-wrap gap-2', !panels && 'min-[1024px]:flex-col')}>
            {shown.map((a) => <AgentCard key={a.id} agent={a} onShow={(zoom) => show(a.id, zoom)} />)}
          </ul>
          {closed > 0 && <p className="w-full px-1 text-xs text-muted-foreground">{closed} ügynök már végzett</p>}
          <Waiting on={state.machine} onError={onError} compact />
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div ref={list} role="log" aria-label="Üzenetek" tabIndex={0} className="min-h-36 flex-1 overflow-y-auto">
            <div className="mx-auto flex max-w-[780px] flex-col gap-3 px-4 py-4">
              {!goalShown && <p className="border-b border-border pb-3 text-muted-foreground [overflow-wrap:anywhere]"><span className="font-medium text-foreground">A feladat: </span>{run.goal}</p>}
              {messages.map((m, i) => <Message key={`${m.at}-${i}`} run={run} m={m} />)}
              {!finished && blue?.state === 'working' && <p className="flex items-center gap-2 text-xs text-muted-foreground"><span aria-hidden className="size-2 rounded-full bg-identity motion-safe:animate-pulse" />BLUE dolgozik…</p>}
              {finished && <ResultCard run={run} onError={onError} />}
            </div>
          </div>
          <div className="mx-auto flex min-h-0 w-full max-w-[780px] flex-col gap-2 px-4 pt-1 pb-3">
            <Asks asks={state.asks} onError={onError} />
            {!alive && <p role="alert" className="rounded-lg bg-destructive/15 px-3 py-2 text-destructive">BLUE leállt. Állítsd le a csapatot, és indítsd újra.</p>}
            <form onSubmit={(e) => { e.preventDefault(); send() }} className="flex shrink-0 items-end gap-2 rounded-2xl bg-card p-1.5 ring-1 ring-input focus-within:ring-2 focus-within:ring-identity">
              <textarea aria-label="Üzenet BLUE-nak" rows={2} maxLength={4000} value={text} disabled={!alive} onChange={(e) => setText(e.target.value)} onKeyDown={onEnter(send)}
                placeholder={alive ? 'Írj BLUE-nak' : 'BLUE leállt.'} className="min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2 text-sm max-sm:h-11 outline-none! placeholder:text-muted-foreground" />
              <button type="submit" aria-label="Küldés" disabled={sending || !alive || !text.trim()} className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand text-background [&_svg]:size-5"><ArrowUp /></button>
            </form>
          </div>
        </div>
      </div>

      {panels && <section aria-label="Terminálpanelek" className="flex h-[40%] max-sm:h-[30%] min-h-0 min-w-0 shrink-0 flex-col border-t border-border min-[900px]:h-auto min-[900px]:w-[55%] min-[900px]:border-t-0 min-[900px]:border-l">
        <div className="flex shrink-0 items-center gap-2 bg-card pl-3 text-xs text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">A csapat paneljei</span>
          <IconBtn label="Panelek elrejtése" onClick={() => openPanels(false)}><X /></IconBtn>
        </div>
        <div className="min-h-0 flex-1 bg-terminal">{terminalId && <TerminalView key={terminalId} terminalId={terminalId} active={false} title="BLUE csapatának paneljei" />}</div>
        <footer className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border bg-card px-3 py-1.5 text-xs text-muted-foreground">
          <span>Saját terminálban is megnyithatod:</span><div className="min-w-[220px] flex-1"><CopyLine text={state.attachCommand} /></div>
        </footer>
      </section>}
    </div>

    {settings && <Settings state={state} shop={run.shop} onClose={() => setSettings(false)} onError={onError} />}
    {asking && <Modal label="Csapat leállítása" onClose={() => setAsking(false)} className="w-[min(420px,92vw)]"><div className="p-5">
      <h2 className="text-base font-semibold">Leállítod a csapatot?</h2>
      <p className="mt-2 text-muted-foreground">Minden panel bezárul. Az elmentett vázlatok megmaradnak.</p>
      <div className="mt-5 flex justify-end gap-2"><Btn autoFocus onClick={() => setAsking(false)}>Mégse</Btn>
        <Btn danger onClick={() => { setAsking(false); void api.blue.stop().catch(onError) }}>Leállítás</Btn></div>
    </div></Modal>}
  </div>
}
