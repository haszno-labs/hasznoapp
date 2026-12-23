// BLUE's page: one goal, the team beside it, and the live tmux panels.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowUp, Check, Copy, ExternalLink, Maximize2, Monitor, Save, Square } from 'lucide-react'
import type { BlueAgent, BlueMessage, BlueRun, BlueShop, BlueState } from '../../types'
import { api } from '../api'
import { Button, IconButton, Modal, cx, errorText } from '../shell/ui'
import { TerminalView } from '../terminal/TerminalView'
import { BlueMark } from './BlueMark'
import { clock, EXAMPLES, missing, pageName, STATE_DOT, STATE_LABEL, whoName } from './model'

export function BluePage() {
  const [state, setState] = useState<BlueState | null>(null)
  const [error, setError] = useState('')
  const fail = (err: unknown): void => setError(errorText(err))

  useEffect(() => {
    const load = (): void => void api.blue.state().then(setState, fail)
    load()
    // The key is made in the main window: look again when the owner comes back.
    window.addEventListener('focus', load)
    const off = api.blue.onState(setState)
    return () => { window.removeEventListener('focus', load); off() }
  }, [])

  return <section aria-label="BLUE" className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
    {error && <div role="alert" className="flex items-center gap-3 border-b border-border bg-destructive/15 px-4 py-2 text-destructive">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{error}</span><Button onClick={() => setError('')}>Rendben</Button></div>}
    {state && (state.run && !state.starting ? <Team state={state} run={state.run} onError={fail} /> : <Start state={state} onError={fail} />)}
  </section>
}

const Face = ({ className }: { className?: string }): ReactNode =>
  <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-lg bg-[#3b82f6]/15 text-[#60a5fa] ring-1 ring-[#3b82f6]/40', className ?? 'size-8 [&_svg]:size-4.5')}><BlueMark /></span>

function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return <div className="flex items-center gap-2 rounded-md bg-background px-3 py-1.5 font-mono text-xs ring-1 ring-border">
    <span className="min-w-0 flex-1 truncate select-text" title={text}>{text}</span>
    <IconButton label={done ? 'Kimásolva' : 'Másolás'} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => undefined)}>{done ? <Check /> : <Copy />}</IconButton>
  </div>
}

/** Enter sends, Shift+Enter breaks the line. */
const onEnter = (send: () => void) => (e: KeyboardEvent<HTMLTextAreaElement>): void => {
  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
}

function Start({ state, onError }: { state: BlueState; onError: (err: unknown) => void }) {
  const [goal, setGoal] = useState('')
  const [shops, setShops] = useState<BlueShop[]>([])
  const [shop, setShop] = useState('')
  const [busy, setBusy] = useState(false)
  const need = missing(state)
  const working = busy || state.starting
  const connected = state.access !== 'none'
  useEffect(() => {
    if (!connected) return
    api.blue.shops().then((list) => { setShops(list); setShop((s) => s || list[0]?.slug || '') }, onError)
  }, [connected]) // eslint-disable-line react-hooks/exhaustive-deps
  const start = (): void => {
    if (need || working || !goal.trim()) return
    setBusy(true)
    api.blue.start(goal, shop || null).catch(onError).finally(() => setBusy(false))
  }
  const last = state.past[state.past.length - 1]

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="mx-auto flex max-w-[680px] flex-col gap-5 px-6 pt-[10vh] pb-10">
      <header className="flex items-center gap-4">
        <Face className="size-12 [&_svg]:size-7" />
        <div><h1 className="text-xl font-semibold">Mit csináljon a csapat?</h1>
          <p className="mt-0.5 text-muted-foreground">BLUE szétosztja a munkát, és oldalanként külön ügynököt indít. Te minden panelt látsz.</p></div>
      </header>
      {need && <div className="rounded-xl bg-card p-4 ring-1 ring-border">
        <h2 className="font-semibold">{need.title}</h2>
        <p className="mt-1 text-muted-foreground">{need.text}</p>
        {need.copy && <div className="mt-3"><CopyLine text={need.copy} /></div>}
        {need.connect && <Button primary className="mt-3" onClick={() => void api.blue.connect().catch(onError)}>{need.connect}</Button>}
      </div>}
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); start() }} className="rounded-xl bg-card ring-1 ring-input focus-within:ring-brand/60">
        <textarea autoFocus aria-label="Mit csináljon BLUE?" rows={4} maxLength={4000} value={goal} disabled={working} onChange={(e) => setGoal(e.target.value)} onKeyDown={onEnter(start)}
          placeholder="Írd le, mit szeretnél a weboldaladon." className="block w-full resize-none bg-transparent px-4 pt-3.5 text-sm outline-none placeholder:text-muted-foreground" />
        <div className="flex items-center gap-2 p-2.5">
          {shops.length > 1 && <select aria-label="Webshop" value={shop} onChange={(e) => setShop(e.target.value)} className="h-8 max-w-[260px] rounded-md bg-secondary px-2 outline-none">
            {shops.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}</select>}
          {shops.length === 1 && <span className="px-1.5 text-muted-foreground">{shops[0].name}</span>}
          <Button type="submit" disabled={!!need || working || !goal.trim()} className="ml-auto bg-brand! text-background! hover:bg-brand/90!">{working ? 'Indulás…' : 'Indítás'}</Button>
        </div>
      </form>
      <div className="flex flex-col items-start gap-1.5">
        {EXAMPLES.map((x) => <button key={x} type="button" onClick={() => setGoal(x)} className="rounded-lg px-3 py-1.5 text-left text-muted-foreground ring-1 ring-border hover:bg-accent/40 hover:text-foreground">{x}</button>)}
      </div>
      <p className="text-xs text-muted-foreground">Minden változás vázlatba kerül. Élesbe csak te teheted ki, a szerkesztőben.</p>
      {state.supported && <MachineSwitch state={state} onError={onError} />}
      {last && <div className="border-t border-border pt-4">
        <h2 className="font-medium">Legutóbb</h2>
        <p className="mt-1 text-muted-foreground [overflow-wrap:anywhere]">{last.goal}</p>
        {last.summary && <p className="mt-2 whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{last.summary}</p>}
      </div>}
    </div>
  </div>
}

function MachineSwitch({ state, onError }: { state: BlueState; onError: (err: unknown) => void }) {
  const set = (on: boolean, free: boolean): void => void api.blue.machine(on, free).catch(onError)
  const box = 'mt-0.5 size-4 shrink-0 accent-brand'
  return <div className="rounded-xl bg-card p-4 ring-1 ring-border">
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" role="switch" checked={state.machine} onChange={(e) => set(e.target.checked, false)} className={box} />
      <span><span className="font-medium">Egész gép</span>
        <span className="mt-1 block text-muted-foreground">BLUE látja a többi Claude- és Codex-paneledet meg az fcc-worker rajokat, és üzenhet nekik. Ők pedig a <code className="font-mono text-xs">blue</code> paranccsal adhatnak neki feladatot. A bekapcsolás a következő indításkor lép életbe, a kikapcsolás azonnal.</span></span>
    </label>
    {state.machine && <label className="mt-3 flex cursor-pointer items-start gap-3 border-t border-border pt-3">
      <input type="checkbox" role="switch" checked={state.machineFree} onChange={(e) => set(true, e.target.checked)} className={box} />
      <span><span className="font-medium">Kérdezés nélkül üzenhet</span>
        <span className="mt-1 block text-muted-foreground">Kikapcsolva minden üzenetet te hagysz jóvá. Bekapcsolva BLUE magától irányítja a többi ügynököt. Ők parancsokat is futtathatnak a gépeden, BLUE pedig idegen szöveget is olvas a weboldaladról, ezért csak akkor engedd, ha megbízol benne.</span></span>
    </label>}
  </div>
}

function Asks({ state, onError }: { state: BlueState; onError: (err: unknown) => void }) {
  return <>{state.asks.map((a) => <article key={a.id} aria-label="Jóváhagyásra vár" className="m-2 rounded-xl bg-[#3b82f6]/10 p-3 ring-1 ring-[#3b82f6]/40">
    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">BLUE üzenne neki: <span className="font-medium text-foreground">{a.to}</span></p>
    <p dir="auto" className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{a.text}</p>
    <div className="mt-2 flex justify-end gap-2"><Button onClick={() => void api.blue.answer(a.id, false).catch(onError)}>Elvetés</Button>
      <Button primary onClick={() => void api.blue.answer(a.id, true).catch(onError)}>Küldés</Button></div>
  </article>)}</>
}

function Team({ state, run, onError }: { state: BlueState; run: BlueRun; onError: (err: unknown) => void }) {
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

  useEffect(() => {
    let mounted = true
    if (blue?.pane) api.blue.terminal().then((t) => { if (mounted) setTerminalId(t.id) }, onError)
    return () => { mounted = false }
  }, [run.id, blue?.pane]) // eslint-disable-line react-hooks/exhaustive-deps
  // The view ends when the owner detaches from tmux in it (Ctrl-b d); the team goes on, so show it again.
  useEffect(() => {
    if (!terminalId || !alive) return
    let timer: number | undefined
    const off = api.terminals.onExit((id) => {
      if (id === terminalId) timer = window.setTimeout(() => void api.blue.terminal().then((t) => setTerminalId(t.id), onError), 1000)
    })
    return () => { off(); window.clearTimeout(timer) }
  }, [terminalId, alive]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = run.messages.length
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [count])

  const send = (): void => {
    if (!text.trim() || sending || !alive) return
    setSending(true)
    api.blue.say(text).then(() => setText(''), onError).finally(() => setSending(false))
  }

  return <div className="flex min-h-0 flex-1">
    <aside aria-label="BLUE csapata" className="flex w-[320px] shrink-0 flex-col border-r border-border bg-sidebar">
      <header className="flex items-center gap-3 border-b border-border p-3">
        <Face />
        <div className="min-w-0 flex-1"><h1 className="font-semibold">BLUE</h1>
          <p className="truncate text-xs text-muted-foreground">{run.state === 'finished' ? 'Elkészült, nézd át a vázlatot' : run.shop ?? 'A webshopodon dolgozik'}</p></div>
        <IconButton label="Szerkesztő megnyitása" onClick={() => void api.blue.openEditor().catch(onError)}><ExternalLink /></IconButton>
        <IconButton label="Egész gép beállítása" onClick={() => setSettings(true)}><Monitor /></IconButton>
        <IconButton label="Csapat leállítása" onClick={() => setAsking(true)}><Square /></IconButton>
      </header>
      <ul className="border-b border-border p-1.5">
        {shown.map((a) => <AgentRow key={a.id} agent={a} onShow={(zoom) => void api.blue.show(a.id, zoom).catch(onError)} />)}
        {closed > 0 && <li className="px-2.5 py-1 text-xs text-muted-foreground">{closed} ügynök már végzett</li>}
      </ul>
      <div ref={list} role="log" aria-label="Üzenetek" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {run.messages.map((m, i) => <Message key={`${m.at}-${i}`} run={run} m={m} />)}
      </div>
      <Asks state={state} onError={onError} />
      <form onSubmit={(e) => { e.preventDefault(); send() }} className="m-2 flex items-end gap-1.5 rounded-xl bg-background p-1.5 ring-1 ring-input focus-within:ring-brand/60">
        <textarea aria-label="Üzenet BLUE-nak" rows={2} maxLength={4000} value={text} disabled={!alive} onChange={(e) => setText(e.target.value)} onKeyDown={onEnter(send)}
          placeholder={alive ? 'Írj BLUE-nak' : 'BLUE leállt. Állítsd le a csapatot, és indítsd újra.'} className="min-w-0 flex-1 resize-none bg-transparent px-2 py-1 outline-none placeholder:text-muted-foreground" />
        <button type="submit" aria-label="Küldés" disabled={sending || !alive || !text.trim()} className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand text-background [&_svg]:size-4"><ArrowUp /></button>
      </form>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 bg-terminal">{terminalId && <TerminalView key={terminalId} terminalId={terminalId} active={false} title="BLUE csapatának paneljei" />}</div>
      <footer className="flex shrink-0 items-center gap-3 border-t border-border bg-card px-3 py-1.5 text-xs text-muted-foreground">
        <span className="shrink-0">Saját terminálban is megnyithatod:</span><div className="w-[290px]"><CopyLine text={state.attachCommand} /></div>
      </footer>
    </div>
    {settings && <Modal label="Egész gép beállítása" onClose={() => setSettings(false)} className="w-[min(520px,92vw)]"><div className="p-3"><MachineSwitch state={state} onError={onError} /></div></Modal>}
    {asking && <Modal label="Csapat leállítása" onClose={() => setAsking(false)} className="w-[min(420px,92vw)]"><div className="p-5">
      <h2 className="text-base font-semibold">Leállítod a csapatot?</h2>
      <p className="mt-2 text-muted-foreground">Minden panel bezárul. Az elmentett vázlatok megmaradnak.</p>
      <div className="mt-5 flex justify-end gap-2"><Button autoFocus onClick={() => setAsking(false)}>Mégse</Button>
        <Button danger onClick={() => { setAsking(false); void api.blue.stop().catch(onError) }}>Leállítás</Button></div>
    </div></Modal>}
  </div>
}

function AgentRow({ agent, onShow }: { agent: BlueAgent; onShow: (zoom: boolean) => void }) {
  const gone = agent.state === 'stopped'
  return <li className="group flex items-center rounded-lg hover:bg-accent/40">
    <button type="button" disabled={gone} onClick={() => onShow(false)} className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left">
      <span aria-hidden className={cx('size-2 shrink-0 rounded-full', STATE_DOT[agent.state])} />
      <span className="min-w-0 truncate font-medium">{agent.name}</span>
      {agent.page && <span className="min-w-0 truncate text-xs text-muted-foreground">{pageName(agent.page)}</span>}
      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{STATE_LABEL[agent.state]}</span>
    </button>
    {!gone && <IconButton label={`${agent.name} paneljének nagyítása`} onClick={() => onShow(true)}><Maximize2 /></IconButton>}
  </li>
}

function Message({ run, m }: { run: BlueRun; m: BlueMessage }) {
  if (m.kind === 'save') return <p className="flex items-center gap-2 text-xs text-muted-foreground"><Save aria-hidden className="size-3.5 shrink-0 text-brand" />
    <span className="min-w-0 truncate">{whoName(run, m.from)}: vázlat mentve{m.from === 'blue' && ` (${pageName(m.text)})`}</span><time className="ml-auto shrink-0">{clock(m.at)}</time></p>
  const mine = m.from === 'owner', forMe = m.to === 'owner'
  return <article className={cx('rounded-lg px-3 py-2', mine ? 'bg-brand/15' : forMe ? 'bg-accent/60' : 'ring-1 ring-border')}>
    <p className="flex gap-1.5 text-xs text-muted-foreground"><span className="font-medium text-foreground">{whoName(run, m.from)}</span>{!mine && !forMe && <span className="min-w-0 truncate">→ {whoName(run, m.to)}</span>}<time className="ml-auto shrink-0">{clock(m.at)}</time></p>
    <p dir="auto" className={cx('mt-1 whitespace-pre-wrap select-text [overflow-wrap:anywhere]', !mine && !forMe && 'line-clamp-4 text-muted-foreground')} title={!mine && !forMe ? m.text : undefined}>{m.text}</p>
  </article>
}
