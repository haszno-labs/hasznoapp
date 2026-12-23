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
  const toolLabels = { pending: 'Várakozik', running: 'Folyamatban', done: 'Kész', failed: 'Sikertelen' }
  const toolCards = new Map<string, HTMLElement>()
  const permissions = new Map<string, HTMLButtonElement[]>()
  let agentBubble: { node: HTMLElement; text: string } | null = null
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

  function closePermissions(): void {
    for (const buttons of permissions.values()) for (const button of buttons) button.disabled = true
    permissions.clear()
  }

  bridge.onEvent((event) => {
    const stickToEnd = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 48
    switch (event.type) {
      case 'text': {
        if (event.role === 'user') {
          agentBubble = null
          add(messages, 'div', 'bubble user', event.text)
        } else {
          agentBubble ??= { node: add(messages, 'div', 'bubble agent'), text: '' }
          agentBubble.text += event.text
          agentBubble.node.innerHTML = markdown(agentBubble.text)
        }
        break
      }
      case 'tool': {
        let card = toolCards.get(event.id)
        if (!card) {
          agentBubble = null
          card = add(messages, 'div', 'tool card')
          toolCards.set(event.id, card)
        }
        card.replaceChildren()
        add(card, 'strong', '', event.title)
        add(card, 'span', 'chip', toolLabels[event.status])
        if (event.detail) add(card, 'p', 'detail', event.detail)
        break
      }
      case 'permission': {
        agentBubble = null
        const card = add(messages, 'div', 'card')
        add(card, 'strong', '', event.title)
        if (event.detail) add(card, 'p', 'detail', event.detail)
        const actions = add(card, 'div', 'actions')
        const buttons = [add(actions, 'button', '', 'Engedélyezem'), add(actions, 'button', 'secondary', 'Elutasítom')]
        permissions.set(event.id, buttons)
        buttons.forEach((button, index) => {
          button.onclick = () => {
            buttons.forEach((choice) => { choice.disabled = true })
            permissions.delete(event.id)
            bridge.permission(event.id, index === 0)
          }
        })
        break
      }
      case 'turn-end':
        agentBubble = null
        toolCards.clear()
        closePermissions()
        break
    }
    if (stickToEnd || (event.type === 'text' && event.role === 'user')) messages.scrollTop = messages.scrollHeight
  })

  bridge.onState((state) => {
    const opening = state.open && !current?.open
    if (current && current.conversation !== state.conversation) {
      messages.replaceChildren()
      toolCards.clear()
      closePermissions()
      agentBubble = null
      input.value = ''
    }
    current = state
    panel.classList.toggle('open', state.open)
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
  stop.onclick = () => bridge.cancel()
  copy.onclick = () => { if (current?.command) bridge.copy(current.command) }
  input.oninput = refreshSend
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
  document.onkeydown = (event) => { if (event.key === 'Escape') bridge.close() }
}

const style = `
:root{color:#111827;background:transparent;font:14px/1.45 Inter,system-ui,sans-serif;--accent:#0f766e;--border:#dce7e5;--muted:#4b5563;
--bg:#fff;--soft:#edf5f4;--soft-hover:#dcece9;--soft-ink:#134e4a;--tint:#e6f4f1;--tint-ink:#115e59;--bubble:#f3f5f7;--code:#e8edee;--field:#fff;--focus:#0f766e;--bad:#991b1b}
/* The web app's dark palette (web/src/index.css). */
:root.dark{color-scheme:dark;color:#f5f4ee;--accent:#0e815b;--border:#403e3a;--muted:#b0aea3;
--bg:#1f1e1d;--soft:#33322f;--soft-hover:#403e3a;--soft-ink:#f5f4ee;--tint:#19362d;--tint-ink:#4cc79e;--bubble:#2d2c2a;--code:#33322f;--field:#262624;--focus:#4cc79e;--bad:#f0a091}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;overflow:hidden}
.panel{height:100vh;display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--border);border-radius:14px 0 0 14px;overflow:hidden}
.panel.open{animation:slide-in .2s ease-out both}@keyframes slide-in{from{transform:translateX(100%)}to{transform:none}}
@media(prefers-reduced-motion:reduce){.panel.open{animation:none}}
header{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--border)}
.mark{width:24px;height:24px;flex:none}
h1{font-size:16px;margin:0 auto 0 0}.chip{padding:3px 8px;border-radius:20px;background:var(--tint);color:var(--tint-ink);font-size:12px}
button{border:0;border-radius:8px;background:var(--accent);color:#fff;padding:7px 10px;font:inherit;font-weight:600;cursor:pointer}
button:disabled{opacity:.55;cursor:default}button.secondary{color:var(--soft-ink);background:var(--soft)}button.secondary:hover:enabled{background:var(--soft-hover)}.close{font-size:20px;line-height:1}
button:focus-visible,textarea:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.body{min-height:0;flex:1;display:flex;flex-direction:column;overflow:auto;padding:14px;gap:10px}
#messages{min-height:0;flex:1;overflow:auto;display:flex;flex-direction:column;gap:10px;overflow-wrap:anywhere}
#messages>*{flex-shrink:0}.bubble{max-width:92%;padding:8px 11px;border-radius:14px}.user{align-self:flex-end;background:var(--tint);white-space:pre-wrap}
.agent{align-self:flex-start;background:var(--bubble)}.card,#setup{border:1px solid var(--border);border-radius:10px;padding:10px}
.card .chip{margin-left:8px}.detail{white-space:pre-wrap;font-size:13px;color:var(--muted);margin:4px 0 0}
.actions{display:flex;flex-wrap:wrap;gap:8px}.card .actions{margin-top:8px}
#ads,#summary{border:1px solid var(--border);border-radius:10px;padding:10px}#ads .actions,#summary .actions{margin-top:8px}#adsHint{font-size:13px;color:var(--muted)}#summary summary{cursor:pointer;font-weight:600}#summaryText{max-height:30vh;overflow:auto}
#adsCommandRow{display:flex;align-items:center;gap:6px;margin-top:6px}
#adsCommand{flex:1;min-width:0;padding:6px;overflow-wrap:anywhere}
#adsCopy{display:grid;place-items:center;flex:none;width:32px;height:32px;padding:0}
p{margin:0}#setup,#notice{overflow-wrap:anywhere}#status{white-space:pre-line}#notice{color:var(--tint-ink)}#notice.error{color:var(--bad)}
#setup:has(.actions button:not([hidden])) .actions{margin-top:8px}#command{display:block;margin-top:8px;padding:6px;white-space:pre-wrap}
code{border-radius:4px;background:var(--code);padding:1px 3px}
footer{border-top:1px solid var(--border);padding:10px 14px;display:grid;gap:8px}
form{display:flex;gap:8px;align-items:flex-end}textarea{flex:1;min-width:0;resize:vertical;max-height:30vh;border:1px solid var(--border);border-radius:8px;padding:8px;font:inherit;color:inherit;background:var(--field)}textarea::placeholder{color:var(--muted)}
small{font-size:12px;color:var(--muted)}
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
  <header><svg class="mark" aria-hidden="true" viewBox="106 104 301 301" fill="none"><defs><linearGradient id="blueRibbon" x1="150" y1="370" x2="340" y2="200" gradientUnits="userSpaceOnUse"><stop stop-color="#1d4ed8"/><stop offset=".5" stop-color="#2f7df6"/><stop offset="1" stop-color="#38d6f5"/></linearGradient><clipPath id="blueEdge"><path d="M134 100h260v310H134z"/></clipPath></defs><path d="M134 114h36a35 35 0 0 1 35 35v43l-71 71z" fill="currentColor"/><path d="M344 290a70 70 0 0 1-140 0" stroke="currentColor" stroke-width="70"/><path d="M114 351 224.5 240.5A70 70 0 0 1 344 290" stroke="url(#blueRibbon)" stroke-width="70" clip-path="url(#blueEdge)"/></svg><h1>BLUE</h1><span id="scope" class="chip" hidden></span><button id="close" class="secondary close" aria-label="Bezárás">×</button></header>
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
    <div id="messages" role="log" aria-label="Beszélgetés"></div>
  </div>
  <footer>
    <button id="stop" class="secondary" hidden>Leállítás</button>
    <form id="composer"><textarea id="prompt" rows="2" aria-label="Üzenet" placeholder="Írj egy üzenetet…"></textarea><button id="send" disabled>Küldés</button></form>
    <button id="upgrade" class="secondary" title="BLUE módosíthat is a boltodban. Itt minden módosítás előtt megkérdez." hidden>Módosítási jog megadása</button>
    <small>A saját Claude-előfizetésedet használja.</small>
  </footer>
</main><script>${script}</script></body></html>`
