import { createHash } from 'node:crypto'
import type { AdsStatusView } from './ads-logic'
import type { WeeklySummary } from './ads-weekly-store'
import type { ReposView } from './repos'
import type { AgentEvent, AgentFile, AgentScope } from './types'

export interface AgentPanelState {
  status: Extract<AgentEvent, { type: 'status' }>
  scope: AgentScope | null
  command: string
  notice: { text: string; error: boolean } | null
  /** Haszno wants this computer connected anew though its key still works. */
  reconnect: boolean
  conversation: number
  open: boolean
  /** The page's own dark mode is on. */
  dark: boolean
  /** Google Ads setup state (null = not detected yet). */
  ads: AdsStatusView | null
  /** Last weekly review summary (text only). */
  summary: WeeklySummary | null
  /** GitHub repositories: linked, still to link, attached to the conversation. */
  repos: ReposView | null
  /** Earlier conversations of this account, the newest first, and the one that is open. */
  chats: { id: string; title: string; at: number }[]
  chat: string | null
  /** Changes when somebody else may be at the app: what was typed is dropped. */
  person: number
  /** Transient: open the summary section (set when the notification was clicked). */
  summaryOpen?: boolean
  prefill?: string
}

interface AgentPanelBridge {
  send(text: string, files: AgentFile[]): void
  chatNew(): void
  chatOpen(id: string): void
  chatDelete(id: string): void
  cancel(): void
  permission(id: string, allow: boolean): void
  copy(text: string): void
  openPairing(): void
  ads(name: string): void
  adsExecute(): void
  repos(): void
  repoAttach(id: number): void
  repoLink(fullName: string, accept: boolean): void
  repoRiskClose(): void
  repoPage(): void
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
  const repoBar = document.querySelector<HTMLElement>('#repoBar')!
  const repoOpen = document.querySelector<HTMLButtonElement>('#repoOpen')!
  const repoOpenText = document.querySelector<HTMLElement>('#repoOpenText')!
  const repoChips = document.querySelector<HTMLElement>('#repoChips')!
  const repoSheet = document.querySelector<HTMLElement>('#repoSheet')!
  const repoFind = document.querySelector<HTMLInputElement>('#repoFind')!
  const repoList = document.querySelector<HTMLElement>('#repoList')!
  const repoSay = document.querySelector<HTMLElement>('#repoSay')!
  const chatNew = document.querySelector<HTMLButtonElement>('#chatNew')!
  const chatList = document.querySelector<HTMLButtonElement>('#chatList')!
  const chatSheet = document.querySelector<HTMLElement>('#chatSheet')!
  const chatRows = document.querySelector<HTMLElement>('#chatRows')!
  const recent = document.querySelector<HTMLElement>('#recent')!
  const fileAdd = document.querySelector<HTMLButtonElement>('#fileAdd')!
  const filePick = document.querySelector<HTMLInputElement>('#filePick')!
  const fileChips = document.querySelector<HTMLElement>('#fileChips')!
  const fileSay = document.querySelector<HTMLElement>('#fileSay')!
  let files: AgentFile[] = []
  /** Files still being read: the message waits for them. */
  let reading = 0
  const toolRows = new Map<string, HTMLElement>()
  const permissions = new Map<string, HTMLElement>()
  let answer: { node: HTMLElement; text: string; shown: number } | null = null
  let thought: { node: HTMLElement; text: string } | null = null
  let frame = 0
  let current: AgentPanelState | undefined

  function refreshSend(): void {
    send.disabled = current?.status.state !== 'ready' || reading > 0 || (!input.value.trim() && !files.length)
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

  let drawnChats = ''
  function showChats(open: boolean): void {
    chatSheet.hidden = !open
    chatList.setAttribute('aria-expanded', String(open))
    drawnChats = ''
    if (open) {
      drawChats()
      ;(chatRows.querySelector<HTMLElement>('button') ?? chatSheet).focus()
    } else chatList.focus()
  }

  function drawChats(): void {
    if (!current) return
    const { chats, chat, status: { state: phase } } = current
    const now = JSON.stringify([chats, chat, phase === 'ready', chatSheet.hidden])
    if (now === drawnChats) return
    drawnChats = now
    const free = phase === 'ready'
    const day = (at: number): string => {
      const date = new Date(at)
      return date.toDateString() === new Date().toDateString()
        ? date.toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' })
    }
    const row = (parent: HTMLElement, { id, title, at }: { id: string; title: string; at: number }): HTMLElement => {
      const line = add(parent, 'div', 'chat-row')
      const button = add(line, 'button', 'chat-open')
      button.type = 'button'
      button.title = title
      button.disabled = !free
      if (id === chat) button.setAttribute('aria-current', 'true')
      add(button, 'span', '', title)
      add(button, 'em', '', id === chat ? 'Most nyitva' : day(at))
      button.onclick = () => {
        if (!chatSheet.hidden) showChats(false)
        if (id !== chat) bridge.chatOpen(id)
        input.focus()
      }
      return line
    }
    recent.replaceChildren()
    const last = chats.filter(({ id }) => id !== chat).slice(0, 3)
    if (last.length) add(recent, 'h3', '', 'Legutóbbi beszélgetések')
    for (const one of last) row(recent, one)
    if (chatSheet.hidden) return
    chatRows.replaceChildren()
    if (!chats.length) add(chatRows, 'p', 'detail', 'Itt lesznek a korábbi beszélgetéseid.')
    for (const one of chats) {
      const line = row(chatRows, one)
      const drop = add(line, 'button', 'secondary close', '×')
      drop.disabled = !free
      drop.setAttribute('aria-label', 'Törlés: ' + one.title)
      drop.onclick = () => {
        line.replaceChildren()
        add(line, 'span', 'chat-ask', 'Végleg törlöd?')
        const no = add(line, 'button', 'secondary', 'Mégse')
        no.onclick = () => { drawnChats = ''; drawChats(); chatSheet.focus() }
        add(line, 'button', '', 'Törlöm').onclick = () => { bridge.chatDelete(one.id); chatSheet.focus() }
        no.focus()
      }
    }
  }

  const TEXT_FILE = /\.(?:txt|csv|tsv|md|json|xml|html?|css|m?[jt]sx?|liquid|php|py|sql|ya?ml|log)$/i
  /** A picture is redrawn, at most 2000 pixels wide or high, which also drops where it was taken. */
  async function readFile(file: File): Promise<{ file: AgentFile; picture?: HTMLCanvasElement } | string> {
    if (!file.type.startsWith('image/')) {
      if (!file.type.startsWith('text/') && !TEXT_FILE.test(file.name)) return file.name + ': képet és szöveges fájlt tudok fogadni.'
      const text = file.size > 800_000 ? null : await file.text()
      return text === null || text.length > 200_000 ? file.name + ': túl nagy, legfeljebb 200 ezer karakter lehet.' : { file: { name: file.name, text } }
    }
    const bitmap = await createImageBitmap(file)
    const picture = document.createElement('canvas')
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
    picture.width = Math.max(1, Math.round(bitmap.width * scale))
    picture.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = picture.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, picture.width, picture.height)
    context.drawImage(bitmap, 0, 0, picture.width, picture.height)
    bitmap.close()
    return { file: { name: file.name || 'Kép', mime: 'image/jpeg', data: picture.toDataURL('image/jpeg', 0.88).split(',')[1] }, picture }
  }

  function clearFiles(): void {
    files = []
    fileChips.replaceChildren()
    fileSay.textContent = ''
    person = current?.person
  }

  let person: number | undefined
  async function addFiles(list: File[]): Promise<void> {
    fileSay.textContent = ''
    for (const one of list) {
      const mine = person
      reading++
      refreshSend()
      const result = await readFile(one).catch(() => (one.name || 'Kép') + ': ezt a fájlt nem tudom megnyitni.')
      reading--
      refreshSend()
      if (mine !== person) return
      if (typeof result === 'string') {
        fileSay.textContent = result
        continue
      }
      if (files.length >= 5) {
        fileSay.textContent = 'Egy üzenethez legfeljebb 5 fájlt csatolhatsz.'
        break
      }
      const { file, picture } = result
      files.push(file)
      const chip = add(fileChips, 'button', 'repo-chip')
      chip.type = 'button'
      chip.title = file.name
      chip.setAttribute('aria-label', file.name + ' levétele')
      if (picture) chip.append(picture)
      add(chip, 'span', '', file.name)
      add(chip, 'i', '', '×')
      chip.onclick = () => {
        files = files.filter((other) => other !== file)
        chip.remove()
        refreshSend()
        input.focus()
      }
    }
    refreshSend()
    input.focus()
  }

  function showRepos(open: boolean): void {
    repoSheet.hidden = !open
    repoOpen.setAttribute('aria-expanded', String(open))
    if (open) {
      repoFind.value = ''
      drawRepos()
      bridge.repos()
      panel.querySelector<HTMLElement>(repoFind.hidden ? '#repoClose' : '#repoFind')!.focus()
    } else repoOpen.focus()
  }

  let drawnRepos = ''
  let pressed: string | undefined
  function drawRepos(): void {
    const repos = current?.repos
    if (!repos) return
    const wanted = repoFind.value.trim().toLowerCase()
    // The state arrives often; the list is only rebuilt when something in it changed.
    const now = JSON.stringify([repos, wanted, repoSheet.hidden])
    if (now === drawnRepos) return
    drawnRepos = now

    const attached = repos.linked.filter((repo) => repos.attached.includes(repo.id))
    repoChips.replaceChildren()
    for (const repo of attached) {
      const chip = add(repoChips, 'button', 'repo-chip')
      chip.title = repo.fullName
      chip.setAttribute('aria-label', repo.fullName + ' levétele a beszélgetésről')
      add(chip, 'span', '', repo.fullName.split('/')[1])
      add(chip, 'i', '', '×')
      chip.onclick = () => { bridge.repoAttach(repo.id); input.focus() }
    }
    repoOpenText.textContent = attached.length ? 'Másik repó' : 'Repó csatolása'
    if (repoSheet.hidden) return

    // The row that was pressed keeps the focus when the list is rebuilt, and the list its place.
    const inside = repoList.contains(document.activeElement)
    if (inside) pressed = (document.activeElement as HTMLElement).dataset.key ?? pressed
    // A row being linked cannot hold the focus: it gets it back afterwards.
    const waiting = document.activeElement === repoSheet
    const place = repoList.scrollTop
    repoFind.hidden = !!repos.risk || repos.linked.length + repos.available.length < 6
    repoSay.classList.toggle('bad', !!repos.message)
    repoSay.textContent = repos.message || (repos.linking ? 'Kapcsolom: ' + repos.linking + '…' : repos.phase === 'loading' ? 'A repóid betöltése…' : '')
    repoList.replaceChildren()

    if (repos.risk) {
      const { fullName, risks } = repos.risk
      const card = add(repoList, 'div', 'card ask')
      add(card, 'strong', '', fullName)
      add(card, 'p', 'detail', 'A repó GitHub-műveletei BLUE ágain is elindulhatnak. Nézd meg, mielőtt kapcsolnád:')
      const items = add(card, 'ul', 'detail')
      for (const risk of risks) add(items, 'li', '', risk)
      const actions = add(card, 'div', 'actions')
      add(actions, 'button', '', 'Értem, kapcsolom').onclick = () => bridge.repoLink(fullName, true)
      const no = add(actions, 'button', 'secondary', 'Mégse')
      no.onclick = () => bridge.repoRiskClose()
      // Never on the accepting one: a second Enter must not accept what was not read yet.
      if (inside || waiting) no.focus()
      return
    }
    if (repos.phase === 'no-github') {
      const card = add(repoList, 'div', 'card')
      add(card, 'strong', '', 'Csatlakoztasd a GitHubot')
      add(card, 'p', 'detail', 'Utána itt választhatod ki, melyik repóban dolgozzon BLUE.')
      add(add(card, 'div', 'actions'), 'button', '', 'GitHub csatlakoztatása').onclick = () => bridge.repoPage()
    }
    if (repos.phase === 'error') add(add(repoList, 'div', 'actions'), 'button', 'secondary', 'Újrapróbálom').onclick = () => bridge.repos()

    const group = (title: string, rows: { key: string; fullName: string; label: string; on?: boolean; press(): void }[]): boolean => {
      const shown = rows.filter((row) => row.fullName.toLowerCase().includes(wanted))
      if (!shown.length) return false
      add(repoList, 'h3', '', title)
      for (const { key, fullName, label, on, press } of shown.slice(0, 50)) {
        const row = add(repoList, 'button', 'repo-row')
        row.dataset.key = key
        row.title = fullName
        if (on === undefined) row.disabled = repos.linking !== null
        else row.setAttribute('aria-pressed', String(on))
        const [owner, name] = fullName.split('/')
        const text = add(row, 'span', 'repo-name')
        add(text, 'b', '', name)
        add(text, 'span', '', owner)
        add(row, 'em', '', label)
        row.onclick = press
      }
      if (shown.length > 50) add(repoList, 'p', 'detail', 'Még ' + (shown.length - 50) + ' repó van. Keress a nevére.')
      return true
    }
    const some = [
      group('Kapcsolt repók', repos.linked.map((repo) => {
        const on = repos.attached.includes(repo.id)
        return { key: repo.fullName, fullName: repo.fullName, on, label: on ? '✓ Csatolva' : 'Csatolom', press: () => bridge.repoAttach(repo.id) }
      })),
      group('Többi repó a GitHubodon', repos.available.map(({ fullName }) => ({
        key: fullName, fullName, label: repos.linking === fullName ? 'Kapcsolom…' : 'Kapcsolom', press: () => bridge.repoLink(fullName, false)
      })))
    ]
    if (repos.phase === 'ready' && !some.includes(true)) {
      add(repoList, 'p', 'detail', wanted ? 'Nincs ilyen nevű repó.' : 'Nincs olyan GitHub-repód, amelyet BLUE módosíthat.')
    }
    repoList.scrollTop = place
    if (!inside && !waiting) return
    const row = Array.from(repoList.querySelectorAll<HTMLButtonElement>('[data-key]')).find((node) => node.dataset.key === pressed)
    ;(row && !row.disabled ? row : repoSheet).focus()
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
          // A replayed message brings its files after its text.
          const last = messages.lastElementChild
          const bubble = !event.text && last instanceof HTMLElement && last.matches('.user') ? last : add(messages, 'div', 'user', event.text)
          for (const name of event.files ?? []) add(bubble, 'span', 'sent-file', name)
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
        if (event.detail && event.detail.length > 2000) add(card, 'p', '', 'Hosszú kérés: görgesd végig, mielőtt engedélyezed.')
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
    }
    current = state
    if (person !== state.person) {
      if (person !== undefined) input.value = ''
      clearFiles()
    }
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
    upgrade.hidden = !(phase === 'ready' && state.scope === 'read') && !(state.reconnect && ['ready', 'error'].includes(phase))
    upgrade.textContent = state.reconnect ? 'Összekötés újra' : 'Módosítási jog megadása'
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
    chatNew.hidden = chatList.hidden = !live
    chatNew.disabled = phase !== 'ready' || !messages.childElementCount
    if (!live && phase !== 'starting' || opening) chatSheet.hidden = true
    chatList.setAttribute('aria-expanded', String(!chatSheet.hidden))
    drawChats()
    repoBar.hidden = !live || !state.repos
    if (repoBar.hidden || opening) repoSheet.hidden = true
    repoOpen.setAttribute('aria-expanded', String(!repoSheet.hidden))
    drawRepos()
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
  chatNew.onclick = () => { bridge.chatNew(); input.focus() }
  chatList.onclick = () => showChats(chatSheet.hidden)
  panel.querySelector<HTMLButtonElement>('#chatClose')!.onclick = () => showChats(false)
  fileAdd.onclick = () => filePick.click()
  filePick.onchange = () => {
    void addFiles(Array.from(filePick.files ?? []))
    filePick.value = ''
  }
  input.onpaste = (event) => {
    const pasted = Array.from(event.clipboardData?.files ?? [])
    // A copied table brings its picture too: the text is what was meant.
    if (!pasted.length || event.clipboardData?.getData('text/plain')) return
    event.preventDefault()
    void addFiles(pasted)
  }
  document.ondragover = (event) => {
    event.preventDefault()
    panel.classList.toggle('drop', event.dataTransfer?.types.includes('Files') === true)
  }
  document.ondragleave = (event) => { if (!event.relatedTarget) panel.classList.remove('drop') }
  document.ondrop = (event) => {
    event.preventDefault()
    panel.classList.remove('drop')
    const dropped = Array.from(event.dataTransfer?.files ?? [])
    if (dropped.length) void addFiles(dropped)
  }
  repoOpen.onclick = () => showRepos(repoSheet.hidden)
  panel.querySelector<HTMLButtonElement>('#repoClose')!.onclick = () => showRepos(false)
  panel.querySelector<HTMLButtonElement>('#repoManage')!.onclick = () => bridge.repoPage()
  repoFind.oninput = drawRepos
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
    bridge.send(input.value.trim() || 'Nézd meg, amit csatoltam.', files)
    input.value = ''
    clearFiles()
    refreshSend()
  }
  document.onkeydown = (event) => {
    if (event.key !== 'Escape') return
    if (!chatSheet.hidden) return showChats(false)
    if (!repoSheet.hidden) return showRepos(false)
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
.panel{position:relative;height:100vh;display:flex;flex-direction:column;background:var(--bg);border:1px solid var(--border);border-radius:14px 0 0 14px;overflow:hidden}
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
.ask .detail{max-height:40vh;overflow:auto}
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
#repoBar{display:flex;flex-wrap:wrap;align-items:center;gap:6px}#repoChips{display:contents}
#repoOpen,.repo-chip{min-width:0;display:inline-flex;align-items:center;gap:6px;max-width:100%;min-height:32px;padding:4px 11px;border-radius:16px;font-size:13px}#repoOpen svg{flex:none}
.repo-chip{background:var(--tint);color:var(--tint-ink)}.repo-chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.repo-chip i{font-style:normal;font-size:16px;line-height:1}
#repoSheet:focus{outline:0}#repoSheet{display:flex;flex-direction:column;gap:8px;max-height:56vh;padding:12px;border:1px solid var(--border);border-radius:16px;background:var(--field);box-shadow:0 14px 34px -18px rgba(12,36,22,.45);animation:sheet-in .18s ease-out both}@keyframes sheet-in{from{opacity:0;transform:translateY(10px)}}
.sheet-head{display:flex;align-items:center;gap:8px}.sheet-head h2{margin:0 auto 0 0;font-size:15px}#repoManage{min-height:32px;padding:4px 10px;font-size:13px}
#repoFind{width:100%;min-height:38px;padding:6px 12px;border:1px solid var(--border);border-radius:12px;font:inherit;color:inherit;background:var(--bg)}#repoFind:focus-visible{outline:2px solid var(--focus);outline-offset:1px}
#repoSay{font-size:13px;color:var(--muted)}#repoSay:empty{display:none}#repoSay.bad{color:var(--bad)}
#repoList{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;min-height:0;overflow:auto;align-content:start;padding:2px}#repoList h3{margin:8px 0 2px;font-size:12px;font-weight:600;color:var(--muted)}#repoList h3:first-child{margin-top:0}#repoList ul{margin:6px 0 0;padding-left:18px}
.repo-row{display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 10px;border-radius:12px;background:transparent;color:inherit;text-align:left;font-weight:400}.repo-row:hover:enabled{background:var(--soft)}.repo-row[aria-pressed=true]{background:var(--tint);color:var(--tint-ink)}
.repo-name{display:grid;flex:1;min-width:0;line-height:1.25}.repo-name>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.repo-name span{font-size:12px;color:var(--muted)}.repo-row em{flex:none;font-style:normal;font-size:13px;font-weight:600;color:var(--tint-ink)}
.icon{display:grid;place-items:center;flex:none;width:32px;height:32px;padding:0;border-radius:50%}
#chatSheet{position:absolute;z-index:2;top:58px;left:10px;right:10px;display:flex;flex-direction:column;gap:8px;max-height:70vh;padding:12px;border:1px solid var(--border);border-radius:16px;background:var(--field);box-shadow:0 18px 40px -18px rgba(12,36,22,.5);animation:drop-in .18s ease-out both}#chatSheet:focus{outline:0}@keyframes drop-in{from{opacity:0;transform:translateY(-8px)}}
#chatRows{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;min-height:0;overflow:auto;padding:4px}
.chat-row{display:flex;align-items:center;gap:6px;min-width:0}.chat-open{display:flex;flex:1;align-items:center;gap:10px;min-width:0;min-height:44px;padding:6px 10px;border-radius:12px;background:transparent;color:inherit;text-align:left;font-weight:500}.chat-open:hover:enabled{background:var(--soft)}.chat-open[aria-current]{background:var(--tint);color:var(--tint-ink)}
.chat-open span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chat-open em{flex:none;font-style:normal;font-size:12px;font-weight:400;color:var(--muted)}.chat-ask{flex:1;padding-left:10px;font-weight:600}
#recent{width:100%;margin-top:14px}#recent:empty{display:none}#recent h3{margin:0 0 4px 10px;font-size:12px;font-weight:600;color:var(--muted);text-align:left}
#fileAdd{align-self:flex-end;width:36px;height:36px;background:transparent}#fileChips{display:flex;flex-wrap:wrap;gap:6px}#fileChips:empty,#fileSay:empty{display:none}#fileChips canvas{width:24px;height:24px;margin-left:-5px;border-radius:6px;object-fit:cover}#fileSay{font-size:13px;color:var(--bad)}
.sent-file{display:table;margin-top:5px;padding:2px 9px;border-radius:10px;background:var(--soft);color:var(--soft-ink);font-size:12px}.panel.drop footer form{border-color:var(--focus);box-shadow:0 0 0 3px var(--tint)}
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
  <header><svg class="mark" aria-hidden="true" viewBox="106 104 301 301" fill="none"><defs><linearGradient id="blueRibbon" x1="150" y1="370" x2="340" y2="200" gradientUnits="userSpaceOnUse"><stop stop-color="#1d4ed8"/><stop offset=".5" stop-color="#2f7df6"/><stop offset="1" stop-color="#38d6f5"/></linearGradient><clipPath id="blueEdge"><path d="M134 100h260v310H134z"/></clipPath></defs><g id="blueMark"><path d="M134 114h36a35 35 0 0 1 35 35v43l-71 71z" fill="currentColor"/><path d="M344 290a70 70 0 0 1-140 0" stroke="currentColor" stroke-width="70"/><path d="M114 351 224.5 240.5A70 70 0 0 1 344 290" stroke="url(#blueRibbon)" stroke-width="70" clip-path="url(#blueEdge)"/></g></svg><h1>BLUE</h1><span id="scope" class="chip" hidden></span><button id="chatNew" class="secondary icon" aria-label="Új beszélgetés" title="Új beszélgetés" hidden><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg></button><button id="chatList" class="secondary icon" aria-label="Korábbi beszélgetések" title="Korábbi beszélgetések" aria-expanded="false" aria-controls="chatSheet" hidden><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg></button><button id="close" class="secondary close" aria-label="Bezárás">×</button></header>
  <section id="chatSheet" tabindex="-1" aria-label="Korábbi beszélgetések" hidden>
    <div class="sheet-head"><h2>Beszélgetések</h2><button id="chatClose" class="secondary close" aria-label="Beszélgetések bezárása">×</button></div>
    <div id="chatRows"></div>
  </section>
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
      <div id="recent"></div>
    </section>
    <div id="working" hidden><span id="star" aria-hidden="true"></span><span id="word" role="status"></span><span id="elapsed"></span></div>
  </div>
  <footer>
    <button id="stop" class="secondary" hidden>Leállítás</button>
    <section id="repoSheet" tabindex="-1" aria-label="GitHub-repók" hidden>
      <div class="sheet-head"><h2>GitHub-repók</h2><button id="repoManage" class="secondary">Kezelés</button><button id="repoClose" class="secondary close" aria-label="Repók bezárása">×</button></div>
      <input id="repoFind" type="search" placeholder="Repó keresése…" aria-label="Repó keresése" autocomplete="off" spellcheck="false">
      <p id="repoSay" role="status"></p>
      <div id="repoList"></div>
    </section>
    <div id="repoBar" hidden><span id="repoChips"></span><button id="repoOpen" class="secondary" aria-expanded="false" aria-controls="repoSheet"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 7.5v9M18 10.5c0 4-6 3-11 6.5"/></svg><span id="repoOpenText">Repó csatolása</span></button></div>
    <div id="fileChips"></div><p id="fileSay" role="status"></p>
    <form id="composer"><input id="filePick" type="file" multiple hidden accept="image/*,text/*,.csv,.tsv,.md,.json,.xml,.html,.css,.js,.ts,.tsx,.jsx,.liquid,.php,.py,.sql,.yml,.yaml,.log"><button id="fileAdd" type="button" class="secondary icon" aria-label="Kép vagy fájl csatolása" title="Kép vagy fájl csatolása"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21 11-8.6 8.6a6 6 0 0 1-8.5-8.5l8.6-8.6a4 4 0 0 1 5.7 5.7l-8.6 8.6a2 2 0 0 1-2.8-2.9l7.9-7.8"/></svg></button><textarea id="prompt" rows="2" aria-label="Üzenet" placeholder="Írj egy üzenetet…"></textarea><button id="send" disabled>Küldés</button></form>
    <small>A saját Claude-előfizetésedet használja.</small>
  </footer>
</main><script>${script}</script></body></html>`
