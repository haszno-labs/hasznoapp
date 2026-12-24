import { createHash } from 'node:crypto'
import type { AdsStatusView } from './ads-logic'
import type { WeeklySummary } from './ads-weekly-store'
import type { AgentEvent, AgentScope } from './types'

export interface AgentPanelState {
  status: Extract<AgentEvent, { type: 'status' }>
  scope: AgentScope | null
  command: string
  notice: { text: string; error: boolean } | null
  conversation: number
  open: boolean
  /** The page's own dark mode is on. */
  dark: boolean
  /** Google Ads setup state (null = not detected yet). */
  ads: AdsStatusView | null
  /** Last weekly review summary (text only). */
  summary: WeeklySummary | null
  /** Transient: open the summary section (set when the notification was clicked). */
  summaryOpen?: boolean
  prefill?: string
}

interface AgentPanelBridge {
  send(text: string): void
  cancel(): void
  permission(id: string, allow: boolean): void
  copy(text: string): void
  openPairing(): void
  ads(name: string): void
  adsExecute(): void
  retry(): void
  close(): void
  onEvent(cb: (event: AgentEvent) => void): void
  onState(cb: (state: AgentPanelState) => void): void
}

export function escapeAgentHtml(text: string): string {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
  return text.replace(/[&<>"']/g, (char) => entities[char])
}

export function renderAgentMarkdown(text: string): string {
  return escapeAgentHtml(text).replace(/`([^`\r\n]+)`|\*\*([^*\r\n]+)\*\*|\r\n?|\n/g, (_match, code, bold) => {
    if (code !== undefined) return `<code>${code}</code>`
    if (bold !== undefined) return `<strong>${bold}</strong>`
    return '<br>'
  })
}

function renderPanel(bridge: AgentPanelBridge, markdown: typeof renderAgentMarkdown): void {
  const panel = document.querySelector<HTMLElement>('.panel')!
  const messages = document.querySelector<HTMLElement>('#messages')!
  const working = document.querySelector<HTMLElement>('#working')!
  const star = document.querySelector<HTMLElement>('#star')!
  const word = document.querySelector<HTMLElement>('#word')!
  const elapsed = document.querySelector<HTMLElement>('#elapsed')!
  const scope = document.querySelector<HTMLElement>('#scope')!
  const status = document.querySelector<HTMLElement>('#status')!
  const notice = document.querySelector<HTMLElement>('#notice')!
  const setup = document.querySelector<HTMLElement>('#setup')!
  const command = document.querySelector<HTMLElement>('#command')!
  const pair = document.querySelector<HTMLButtonElement>('#pair')!
  const upgrade = document.querySelector<HTMLButtonElement>('#upgrade')!
  const copy = document.querySelector<HTMLButtonElement>('#copy')!
  const retry = document.querySelector<HTMLButtonElement>('#retry')!
  const adsBox = document.querySelector<HTMLElement>('#ads')!
  const adsHint = document.querySelector<HTMLElement>('#adsHint')!
  const adsCommandRow = document.querySelector<HTMLElement>('#adsCommandRow')!
  const adsCommand = document.querySelector<HTMLElement>('#adsCommand')!
  const adsCopy = document.querySelector<HTMLButtonElement>('#adsCopy')!
  const adsButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#adsActions button'))
  const summaryBox = document.querySelector<HTMLDetailsElement>('#summary')!
  const summaryTitle = document.querySelector<HTMLElement>('#summaryTitle')!
  const summaryText = document.querySelector<HTMLElement>('#summaryText')!
  const execute = document.querySelector<HTMLButtonElement>('#execute')!
  const stop = document.querySelector<HTMLButtonElement>('#stop')!
  const input = document.querySelector<HTMLTextAreaElement>('#prompt')!
  const send = document.querySelector<HTMLButtonElement>('#send')!
  const form = document.querySelector<HTMLFormElement>('#composer')!
  const toolRows = new Map<string, HTMLElement>()
  const permissions = new Map<string, HTMLElement>()
  let answer: { node: HTMLElement; text: string; shown: number } | null = null
  let thought: { node: HTMLElement; text: string } | null = null
  let frame = 0
  let current: AgentPanelState | undefined

  function refreshSend(): void {
    send.disabled = current?.status.state !== 'ready' || !input.value.trim()
  }

  function add<K extends keyof HTMLElementTagNameMap>(
    parent: HTMLElement, tag: K, className: string, text = ''
  ): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag)
    node.className = className
    node.textContent = text
    parent.append(node)
    return node
  }

  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const atEnd = (): boolean => messages.scrollHeight - messages.scrollTop - messages.clientHeight < 48
  const toEnd = (): void => { messages.scrollTop = messages.scrollHeight }

  // The working line under the conversation, as in Claude Code: a star that opens and closes, a word, the seconds.
  const STARS = ['·', '✢', '✳', '✶', '✻', '✽', '✽', '✻', '✶', '✳', '✢', '·']
  const WORDS = ['Gondolkodom', 'Utánanézek', 'Számolgatok', 'Mérlegelek', 'Összerakom', 'Böngészem', 'Rendezgetem', 'Fontolgatom']
  let timer: ReturnType<typeof setInterval> | undefined
  let startedAt = 0
  let stopping = false

  function startWorking(): void {
    if (timer !== undefined) return
    startedAt = Date.now()
    stopping = false
    const first = Math.floor(Math.random() * WORDS.length)
    let tick = 0
    const draw = (): void => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000)
      star.textContent = calm.matches ? '✻' : STARS[tick++ % STARS.length]
      const label = stopping ? 'Leállítom' : permissions.size ? 'A jóváhagyásodra várok' : WORDS[(first + Math.floor(seconds / 12)) % WORDS.length]
      if (word.textContent !== label + '…') word.textContent = label + '…'
      elapsed.textContent = '(' + seconds + ' mp' + (stopping ? ')' : ' · Esc: leállítás)')
    }
    const follow = atEnd()
    draw()
    working.hidden = false
    if (follow) toEnd()
    timer = setInterval(draw, 120)
  }

  function stopWorking(): void {
    clearInterval(timer)
    timer = undefined
    working.hidden = true
  }

  // The adapter sends the text in lumps; it is typed out evenly, faster when more is waiting.
  function typeOut(): void {
    frame = 0
    if (!answer) return
    const follow = atEnd()
    // A screen reader waits for the whole text instead of reading every step.
    messages.ariaBusy = 'true'
    answer.shown = Math.min(answer.text.length, answer.shown + Math.max(2, Math.ceil((answer.text.length - answer.shown) / 12)))
    answer.node.innerHTML = markdown(answer.text.slice(0, answer.shown))
    if (follow) toEnd()
    if (answer.shown < answer.text.length) frame = requestAnimationFrame(typeOut)
    else messages.ariaBusy = 'false'
  }

  /** Ends the running text and thought, so what comes next starts a line of its own. */
  function endText(): void {
    cancelAnimationFrame(frame)
    frame = 0
    messages.ariaBusy = 'false'
    if (answer) answer.node.innerHTML = markdown(answer.text)
    answer = null
    thought = null
  }

  function closePermissions(): void {
    for (const card of permissions.values()) card.remove()
    permissions.clear()
  }

  function cancel(): void {
    stopping = true
    endText()
    closePermissions()
    bridge.cancel()
  }

  function drawTool(row: HTMLElement, event: Extract<AgentEvent, { type: 'tool' }>): void {
    const wasOpen = row.querySelector('details')?.open === true
    row.className = 'line tool ' + event.status
    row.replaceChildren()
    const head = add(row, 'div', 'call')
    add(head, 'strong', '', event.title.replace(/^haszno_/, '').replaceAll('_', ' '))
    if (event.input) add(head, 'span', 'args', '(' + event.input + ')')
    head.title = event.title
    const states = { pending: 'folyamatban', running: 'folyamatban', done: 'kész', failed: 'sikertelen' }
    add(head, 'span', 'sr', ' – ' + states[event.status])
    if (event.status !== 'done' && event.status !== 'failed') return
    const detail = event.detail?.trim()
    if (!detail) {
      add(row, 'div', 'result', event.status === 'done' ? 'Kész' : 'Nem sikerült')
      return
    }
    const result = add(row, 'details', 'result')
    result.open = wasOpen
    add(result, 'summary', '', detail.replace(/\s+/g, ' ').slice(0, 160))
    add(result, 'pre', '', detail)
  }

  bridge.onEvent((event) => {
    const follow = atEnd()
    switch (event.type) {
      case 'text': {
        if (event.role === 'user') {
          endText()
          add(messages, 'div', 'user', event.text)
          break
        }
        thought = null
        answer ??= { node: add(messages, 'div', 'line answer'), text: '', shown: 0 }
        answer.text += event.text
        if (calm.matches || document.hidden) {
          answer.shown = answer.text.length
          answer.node.innerHTML = markdown(answer.text)
        } else if (!frame) frame = requestAnimationFrame(typeOut)
        break
      }
      case 'thought': {
        if (!thought) {
          endText()
          const box = add(messages, 'details', 'thought')
          add(box, 'summary', '', '✻ Gondolatmenet')
          thought = { node: add(box, 'p', ''), text: '' }
        }
        thought.text += event.text
        thought.node.textContent = thought.text
        break
      }
      case 'tool': {
        let row = toolRows.get(event.id)
        if (!row) {
          endText()
          row = add(messages, 'div', '')
          toolRows.set(event.id, row)
        }
        drawTool(row, event)
        break
      }
      case 'permission': {
        endText()
        const card = add(messages, 'div', 'card ask')
        add(card, 'strong', '', event.title)
        if (event.detail) add(card, 'p', 'detail', event.detail)
        const actions = add(card, 'div', 'actions')
        permissions.set(event.id, card)
        for (const allow of [true, false]) {
          add(actions, 'button', allow ? '' : 'secondary', allow ? 'Engedélyezem' : 'Elutasítom').onclick = () => {
            card.remove()
            permissions.delete(event.id)
            input.focus()
            bridge.permission(event.id, allow)
          }
        }
        break
      }
      case 'turn-end': {
        endText()
        // A call without a result (a stopped turn) must not blink on.
        for (const row of toolRows.values()) {
          if (!row.matches('.pending,.running')) continue
          row.classList.remove('pending', 'running')
          row.querySelector('.sr')!.textContent = ''
          add(row, 'div', 'result', 'Megszakadt')
        }
        toolRows.clear()
        closePermissions()
        const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
        if (startedAt && event.stopReason !== 'error') add(messages, 'div', 'ended', event.stopReason === 'cancelled' ? '⎿ Leállítva' : '✻ ' + seconds + (event.stopReason === 'end_turn' ? ' mp alatt végeztem' : ' mp után megálltam'))
        break
      }
    }
    if (follow || (event.type === 'text' && event.role === 'user')) toEnd()
  })

  bridge.onState((state) => {
    const opening = state.open && !current?.open
    if (current && current.conversation !== state.conversation) {
      endText()
      messages.replaceChildren()
      toolRows.clear()
      closePermissions()
      stopWorking()
      startedAt = 0
      input.value = ''
    }
    current = state
    panel.classList.toggle('open', state.open)
    panel.classList.toggle('ready', state.status.state === 'ready')
    document.documentElement.classList.toggle('dark', state.dark)
    scope.hidden = state.scope === null
    scope.textContent = state.scope === 'write' ? 'Módosíthat' : 'Csak olvasás'
    notice.hidden = state.notice === null
    notice.classList.toggle('error', state.notice?.error === true)
    notice.textContent = state.notice?.text ?? ''

    const { state: phase, message } = state.status
    pair.hidden = phase !== 'not-paired'
    upgrade.hidden = phase !== 'ready' || state.scope !== 'read'
    command.hidden = !state.command
    command.textContent = state.command
    copy.hidden = !state.command
    retry.hidden = !['missing-adapter', 'needs-login', 'error'].includes(phase)
    stop.hidden = phase !== 'busy'
    if (phase === 'busy') startWorking()
    else stopWorking()
    if (phase !== 'busy' && phase !== 'starting') closePermissions()

    const setupText: Partial<Record<typeof phase, string>> = {
      'not-paired': 'A párosításkor az asztali alkalmazás saját Haszno-kulcsot kap.',
      'missing-adapter': 'Telepítsd az adaptert a terminálban. Az agent a saját Claude-előfizetésed keretét használja.',
      'needs-login': 'Jelentkezz be a Claude Code-ba a terminálban.',
      starting: 'Az agent indul…',
      error: 'Az agent nem érhető el.'
    }
    status.textContent = phase === 'missing-adapter' || phase === 'needs-login'
      ? [setupText[phase], message].filter(Boolean).join('\n')
      : message || setupText[phase] || ''
    status.hidden = !status.textContent
    setup.hidden = status.hidden && pair.hidden && retry.hidden && command.hidden
    if (state.prefill !== undefined) input.value = state.prefill
    if (opening || state.prefill !== undefined) {
      const focus = phase === 'not-paired' && state.prefill === undefined ? pair : input
      focus.focus()
    }
    const live = phase === 'ready' || phase === 'busy'
    const ads = state.ads
    adsBox.hidden = !live || !ads
    adsHint.textContent = ads?.text ?? ''
    adsCommandRow.hidden = !ads?.command
    adsCommand.textContent = ads?.command ?? ''
    document.querySelector<HTMLElement>('#adsActions')!.hidden = ads?.state !== 'ready'
    for (const button of adsButtons) button.disabled = phase !== 'ready'
    summaryBox.hidden = !state.summary
    if (state.summary) {
      const when = new Date(state.summary.at).toLocaleString('hu-HU', { dateStyle: 'medium', timeStyle: 'short' })
      summaryTitle.textContent = 'Heti Google Ads áttekintés — ' + when + (state.summary.count ? ' (' + state.summary.count + ' javaslat)' : '')
      summaryText.textContent = state.summary.text
      if (state.summaryOpen) summaryBox.open = true
    }
    execute.hidden = !state.summary || !state.summary.count
    execute.disabled = phase !== 'ready' || ads?.state !== 'ready' || state.scope !== 'write'
    execute.title = state.scope !== 'write' ? 'Csak írási jogú párosítással: párosítsd újra az appot írási joggal.' : ''
    refreshSend()
  })

  panel.querySelector<HTMLButtonElement>('#close')!.onclick = () => bridge.close()
  pair.onclick = () => bridge.openPairing()
  upgrade.onclick = () => bridge.openPairing()
  retry.onclick = () => bridge.retry()
  for (const button of adsButtons) button.onclick = () => bridge.ads(button.dataset.ads ?? '')
  adsCopy.onclick = () => { if (current?.ads?.command) bridge.copy(current.ads.command) }
  execute.onclick = () => bridge.adsExecute()
  stop.onclick = cancel
  copy.onclick = () => { if (current?.command) bridge.copy(current.command) }
  input.oninput = refreshSend
  // An example fills the box; the owner still sends it.
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-ask]'))) {
    button.onclick = () => { input.value = button.textContent ?? ''; refreshSend(); input.focus() }
  }
  input.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      form.requestSubmit()
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault()
    if (send.disabled) return
    bridge.send(input.value.trim())
    input.value = ''
    refreshSend()
  }
  document.onkeydown = (event) => {
    if (event.key !== 'Escape') return
    if (current?.status.state === 'busy' && !stopping) cancel()
    else bridge.close()
  }
}

const style = `
:root{color:#111827;background:transparent;font:14px/1.45 Inter,system-ui,sans-serif;--accent:#0f766e;--border:#dce7e5;--muted:#4b5563;
--bg:#fff;--soft:#edf5f4;--soft-hover:#dcece9;--soft-ink:#134e4a;--tint:#e6f4f1;--tint-ink:#115e59;--bubble:#f3f5f7;--code:#e8edee;--field:#fff;--focus:#0f766e;--bad:#991b1b;--ok:#15803d;--claude:#c15f3c;--shine:#f0b49b}
/* The web app's dark palette (web/src/index.css). */
:root.dark{color-scheme:dark;color:#f5f4ee;--accent:#0e815b;--border:#403e3a;--muted:#b0aea3;
--bg:#1f1e1d;--soft:#33322f;--soft-hover:#403e3a;--soft-ink:#f5f4ee;--tint:#19362d;--tint-ink:#4cc79e;--bubble:#2d2c2a;--code:#33322f;--field:#262624;--focus:#4cc79e;--bad:#f0a091;--ok:#4cc79e;--claude:#d97757;--shine:#f7d0bf}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;overflow:hidden}
.panel{height:100vh;display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--border);border-radius:14px 0 0 14px;overflow:hidden}
.panel.open{animation:slide-in .2s ease-out both}@keyframes slide-in{from{transform:translateX(100%)}to{transform:none}}
@media(prefers-reduced-motion:reduce){*,*::before{animation:none!important}}
header{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--border)}
.mark{width:24px;height:24px;flex:none}
h1{font-size:16px;margin:0 auto 0 0}.chip{padding:4px 10px;border-radius:20px;font-weight:600;background:var(--tint);color:var(--tint-ink);font-size:12px}
button{border:0;border-radius:8px;background:var(--accent);color:#fff;padding:7px 10px;font:inherit;font-weight:600;cursor:pointer}
button:disabled{opacity:.55;cursor:default}button.secondary{color:var(--soft-ink);background:var(--soft)}button.secondary:hover:enabled{background:var(--soft-hover)}.close{display:grid;place-items:center;width:32px;height:32px;padding:0;border-radius:50%;font-size:20px;line-height:1}
button:focus-visible,textarea:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.body{min-height:0;flex:1;display:flex;flex-direction:column;overflow:auto;padding:14px;gap:10px}
#messages{min-height:0;flex:1;overflow:auto;display:flex;flex-direction:column;gap:10px;overflow-wrap:anywhere}
#messages>*{flex-shrink:0}#messages:empty{flex:0}
#grant{background:var(--tint);border-color:transparent;color:var(--tint-ink)}#grant:has(#upgrade[hidden]){display:none}#grant button{width:100%;min-height:40px}
#empty{display:none;flex:1;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:16px 6px;text-align:center}
.panel.ready .body:has(#messages:empty) #empty{display:flex}
#empty .mark{width:44px;height:44px;margin-bottom:6px}#empty h2{margin:0;font-size:18px}#empty p{color:var(--muted)}
.asks{display:grid;gap:8px;width:100%;margin-top:12px}.asks button{min-height:44px;padding:10px 12px;border-radius:12px;text-align:left;font-weight:500}
.user{position:relative;padding:7px 10px 7px 26px;border-radius:8px;background:var(--bubble);white-space:pre-wrap}.user::before{content:'❯';position:absolute;left:10px;color:var(--muted)}
.line{position:relative;padding-left:18px}.line::before{content:'';position:absolute;left:2px;top:.5em;width:8px;height:8px;border-radius:50%;background:currentColor}
.tool::before{background:var(--muted)}.tool.done::before{background:var(--ok)}.tool.failed::before{background:var(--bad)}
.tool.pending::before,.tool.running::before{animation:blink 1s step-end infinite}@keyframes blink{50%{opacity:0}}
.call{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.args{color:var(--muted);font:12px ui-monospace,monospace}
.result{position:relative;margin-top:2px;padding-left:18px;font-size:13px;color:var(--muted)}.result::before{content:'⎿';position:absolute;left:2px}
.result summary{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;cursor:pointer;list-style:none}.result[open] summary{color:var(--soft-ink)}
.result pre{max-height:30vh;overflow:auto;margin:6px 0 0;padding:8px;border-radius:8px;background:var(--code);white-space:pre-wrap;font:12px/1.45 ui-monospace,monospace}
.thought{color:var(--muted);font-style:italic;font-size:13px}.thought summary{cursor:pointer;list-style:none}.thought p{margin:4px 0 0 6px;padding-left:12px;border-left:2px solid var(--border);white-space:pre-wrap}
.ended{color:var(--muted);font-size:13px}.ask{border-color:var(--claude)!important}
#working{display:flex;align-items:baseline;gap:7px;font-size:13px}#star{width:1em;text-align:center;font-size:16px;line-height:1;color:var(--claude)}
#word{font-weight:600;color:transparent;background:linear-gradient(90deg,var(--claude) 40%,var(--shine) 50%,var(--claude) 60%) 0 0/250% 100%;-webkit-background-clip:text;background-clip:text;animation:shine 2s linear infinite}
@keyframes shine{from{background-position:100% 0}to{background-position:0 0}}#elapsed{color:var(--muted);font-variant-numeric:tabular-nums}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.card,#setup{border:1px solid var(--border);border-radius:10px;padding:10px}
.detail{white-space:pre-wrap;font-size:13px;color:var(--muted);margin:4px 0 0}
.actions{display:flex;flex-wrap:wrap;gap:8px}.card .actions{margin-top:8px}
#ads,#summary{border:1px solid var(--border);border-radius:10px;padding:10px}#ads .actions,#summary .actions{margin-top:8px}#adsHint{font-size:13px;color:var(--muted)}#summary summary{cursor:pointer;font-weight:600}#summaryText{max-height:30vh;overflow:auto}
#adsCommandRow{display:flex;align-items:center;gap:6px;margin-top:6px}
#adsCommand{flex:1;min-width:0;padding:6px;overflow-wrap:anywhere}
#adsCopy{display:grid;place-items:center;flex:none;width:32px;height:32px;padding:0}
p{margin:0}#setup,#notice{overflow-wrap:anywhere}#status{white-space:pre-line}#notice{padding:8px 10px;border-radius:10px;background:var(--tint);color:var(--tint-ink)}#notice.error{background:transparent;border:1px solid currentColor;color:var(--bad)}
#setup:has(.actions button:not([hidden])) .actions{margin-top:8px}#command{display:block;margin-top:8px;padding:6px;white-space:pre-wrap}
code{border-radius:4px;background:var(--code);padding:1px 3px}
footer{padding:10px 14px 12px;display:grid;gap:8px}
form{display:flex;gap:8px;align-items:flex-end;padding:6px;border:1px solid var(--border);border-radius:16px;background:var(--field)}form:focus-within{border-color:var(--focus);box-shadow:0 0 0 3px var(--tint)}
textarea{flex:1;min-width:0;resize:none;max-height:30vh;border:0;padding:6px 8px;font:inherit;color:inherit;background:transparent}textarea:focus-visible{outline:0}textarea::placeholder{color:var(--muted)}
#send{min-height:36px;padding:0 14px;border-radius:12px}
small{font-size:12px;color:var(--muted);text-align:center}
`

const script = `(${renderPanel.toString()})(window.hasznoAgent, (text) => {
  const escapeAgentHtml = ${escapeAgentHtml.toString()};
  return (${renderAgentMarkdown.toString()})(text);
});`
const hash = (content: string): string => `'sha256-${createHash('sha256').update(content).digest('base64')}'`

export const AGENT_PANEL_HTML = `<!doctype html>
<html lang="hu"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${hash(script)}; style-src ${hash(style)}; base-uri 'none'; form-action 'none'">
<style>${style}</style></head>
<body><main class="panel" aria-label="BLUE, a Haszno ügynöke">
  <header><svg class="mark" aria-hidden="true" viewBox="106 104 301 301" fill="none"><defs><linearGradient id="blueRibbon" x1="150" y1="370" x2="340" y2="200" gradientUnits="userSpaceOnUse"><stop stop-color="#1d4ed8"/><stop offset=".5" stop-color="#2f7df6"/><stop offset="1" stop-color="#38d6f5"/></linearGradient><clipPath id="blueEdge"><path d="M134 100h260v310H134z"/></clipPath></defs><g id="blueMark"><path d="M134 114h36a35 35 0 0 1 35 35v43l-71 71z" fill="currentColor"/><path d="M344 290a70 70 0 0 1-140 0" stroke="currentColor" stroke-width="70"/><path d="M114 351 224.5 240.5A70 70 0 0 1 344 290" stroke="url(#blueRibbon)" stroke-width="70" clip-path="url(#blueEdge)"/></g></svg><h1>BLUE</h1><span id="scope" class="chip" hidden></span><button id="close" class="secondary close" aria-label="Bezárás">×</button></header>
  <div class="body">
    <p id="notice" role="status" hidden></p>
    <div id="setup" hidden><p id="status" role="status"></p><code id="command" hidden></code>
      <div class="actions">
        <button id="pair" hidden>Csatlakoztasd a Haszno-fiókod</button>
        <button id="copy" class="secondary" hidden>Parancs másolása</button>
        <button id="retry" class="secondary" hidden>Újrapróbálom</button>
      </div>
    </div>
    <section id="ads" hidden><p id="adsHint"></p>
      <div id="adsCommandRow" hidden>
        <code id="adsCommand"></code>
        <button id="adsCopy" type="button" class="secondary" aria-label="Parancs másolása" title="Másolás">
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3"/><rect x="9" y="3" width="6" height="4" rx="1"/></svg>
        </button>
      </div>
      <div id="adsActions" class="actions" hidden aria-label="Google Ads">
        <button class="secondary" data-ads="weekly">Heti áttekintés</button>
        <button class="secondary" data-ads="waste">Pazarló kampányok</button>
        <button class="secondary" data-ads="sync">Költés szinkron (előnézet)</button>
      </div>
    </section>
    <details id="summary" hidden><summary id="summaryTitle"></summary><p id="summaryText" class="detail"></p>
      <div class="actions"><button id="execute" hidden>Javaslatok végrehajtása</button></div>
    </details>
    <section id="grant" class="card"><p><strong>BLUE most csak olvas.</strong> Módosítási joggal vázlatot is menthet a boltodban, és itt minden módosítás előtt megkérdez.</p>
      <div class="actions"><button id="upgrade" hidden>Módosítási jog megadása</button></div>
    </section>
    <div id="messages" role="log" aria-label="Beszélgetés"></div>
    <section id="empty" aria-label="Példák">
      <svg class="mark" aria-hidden="true" viewBox="106 104 301 301" fill="none"><use href="#blueMark"/></svg>
      <h2>Miben segítsek?</h2>
      <p>Kérdezz a boltodról, vagy válassz egy példát.</p>
      <div class="asks">
        <button type="button" class="secondary" data-ask>Mely rendelések várnak még feladásra?</button>
        <button type="button" class="secondary" data-ask>Hogyan alakult a forgalmam az elmúlt 30 napban?</button>
        <button type="button" class="secondary" data-ask>Melyik terméken keresek a legkevesebbet?</button>
      </div>
    </section>
    <div id="working" hidden><span id="star" aria-hidden="true"></span><span id="word" role="status"></span><span id="elapsed"></span></div>
  </div>
  <footer>
    <button id="stop" class="secondary" hidden>Leállítás</button>
    <form id="composer"><textarea id="prompt" rows="2" aria-label="Üzenet" placeholder="Írj egy üzenetet…"></textarea><button id="send" disabled>Küldés</button></form>
    <small>A saját Claude-előfizetésedet használja.</small>
  </footer>
</main><script>${script}</script></body></html>`
