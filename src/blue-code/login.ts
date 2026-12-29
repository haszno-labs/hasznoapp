import type { AgentBrand, AgentLoginState } from '../workspace/types'
import { badge } from './brand'
import { copyLink } from './clipboard'
import type { Key } from './editor'
import { cyan, dim, fit, oneLine, width, wrap } from './text'
import { boxRoom, inputBox } from './view'

const choices: { brand: AgentBrand; name: string }[] = [
  { brand: 'claude', name: 'Claude (előfizetés)' },
  { brand: 'console', name: 'Claude Console (API-számlázás)' },
  { brand: 'codex', name: 'Codex (ChatGPT)' }
]
type Call = (method: 'GET' | 'POST', where: string, body?: string) => Promise<string>
type View = { rows: string[]; at: { row: number; column: number } | null }

/** The code never goes through the editor that remembers messages. */
export function createLogin(call: Call, draw: () => void, note: (text: string) => void, fault: (text: string) => void) {
  let state: AgentLoginState | null = null, selected = 0, code = '', generation = 0
  let timer: NodeJS.Timeout | undefined, copied = ''
  const accepts = (): boolean => state?.phase === 'waiting' && (state.brand === 'claude' || state.brand === 'console')
  function close(): void {
    generation++
    clearTimeout(timer)
    state = null
    code = ''
    copied = ''
  }
  async function update(method: 'GET' | 'POST', path: string, body?: string): Promise<void> {
    clearTimeout(timer)
    const mine = ++generation
    try {
      const next = JSON.parse(await call(method, path, body)) as AgentLoginState
      if (mine !== generation) return
      if (path === '/signin') state = { ...next, phase: 'idle' }
      else if (next.phase === 'done' || next.phase === 'failed' || next.phase === 'idle') {
        close()
        if (next.phase === 'done') note('Sikeresen bejelentkeztél.')
        if (next.phase === 'failed') fault(oneLine(next.message || 'Nem sikerült bejelentkezni.'))
      } else {
        state = next
        if (!accepts()) code = ''
        timer = setTimeout(() => { void update('GET', '/signin?quick=1') }, 700)
      }
    } catch (err) {
      if (mine !== generation) return
      close()
      fault((err as { status?: number }).status === 404 ? 'Frissítsd a Haszno appot.' : 'A Haszno app nem válaszol.')
    }
    draw()
  }
  function open(name = ''): void {
    const brand = choices.find(c => c.brand === name.toLowerCase())?.brand
    if (name && !brand) { fault('Így: /login claude, /login console vagy /login codex'); return draw() }
    selected = 0
    state = brand ? { phase: 'opening', brand } : { phase: 'idle' }
    if (brand) void update('POST', '/signin?agent=' + brand)
    else void update('GET', '/signin')
    draw()
  }
  function press(key: Key): boolean {
    if (!state) return false
    const name = 'name' in key ? key.name : null
    if (name === 'esc' || name === 'break') {
      if (state.phase !== 'idle') void call('POST', '/signin/cancel').catch(() => fault('Nem sikerült megszakítani a belépést.'))
      close()
    } else if (state.phase === 'idle') {
      if (name === 'up' || name === 'down') selected = (selected + (name === 'up' ? -1 : 1) + choices.length) % choices.length
      if (name === 'enter') open(choices[selected]!.brand)
    } else if (name === 'tab' && state.url) {
      const link = state.url
      void copyLink(link).then(() => 'Kimásoltam a címet.', () => 'Nem sikerült a másolás.').then(message => {
        if (state?.url === link) { copied = message; draw() }
      })
    } else if (accepts()) {
      if (name === 'enter' && code) {
        state = { phase: 'checking', brand: state.brand }
        void update('POST', '/signin/code', code)
        code = ''
      } else if (name === 'back') code = code.slice(0, -1)
      else if (name === 'all' || name === 'word') code = ''
      else if (!('name' in key)) {
        const more = 'text' in key ? key.text : key.paste
        if (more.length + code.length <= 4096 && /^[!-~]+$/.test(more)) code += more
        else { code = ''; state.message = 'Egyetlen sort adj meg, legfeljebb 4096 karakterrel.' }
      }
    }
    draw()
    return true
  }
  function view(cols: number, room: number): View | null {
    if (!state) return null
    if (state.phase === 'idle') {
      const rows = choices.flatMap(({ brand, name }, i) => {
        const agent = state?.[brand === 'codex' ? 'codex' : 'claude']
        const status = !agent ? '…' : agent.signedIn ? 'bejelentkezve' : 'nincs bejelentkezve'
        const prefix = (i === selected ? cyan('▸') : ' ') + ' ' + badge(brand === 'codex' ? 'Codex' : 'Claude') + ' '
        const left = cols - width(prefix)
        if (room >= choices.length * 2 && left < name.length + status.length + 2) return [prefix + fit(name, left), dim(fit(status, cols))]
        return prefix + (left < status.length + 12 ? fit(name, left) : fit(name, left - status.length - 2) + dim('  ' + status))
      })
      if (room > rows.length) rows.push(dim(fit('↑↓ választás · Enter: belépés · Esc: vissza', cols)))
      return { rows: rows.slice(Math.max(0, selected - room + 1)).slice(0, room), at: null }
    }
    const rows = [cyan(fit(state.phase === 'opening' ? 'Megnyitom a böngészőt…' : state.phase === 'checking' ? 'Ellenőrzöm a belépést…' : 'Megnyitottam a böngészőben…', cols))]
    if (state.url) {
      const [address, query] = state.url.split('?')
      rows.push(...wrap(oneLine(address!) + (query ? '?…' : ''), cols), dim(fit(copied || 'Tab: a teljes cím másolása, ha nem nyílt meg', cols)))
    }
    if (state.message) rows.push(fit(oneLine(state.message), cols))
    const help = dim(fit('Esc: megszakítás', cols))
    if (!accepts()) return { rows: [...rows, help].slice(-room), at: null }
    const framed = room >= rows.length + 4, mask = '•'.repeat(Math.min(code.length, Math.max(0, boxRoom(cols, framed) - 1)))
    const field = inputBox([mask], true, cols, framed, code ? '' : 'Ha kaptál kódot, illeszd be, majd nyomj Entert.')
    const above = rows.slice(Math.max(0, rows.length + field.rows.length + 1 - room))
    return { rows: [...above, ...field.rows, help].slice(0, room), at: { row: above.length + Number(framed), column: field.x + mask.length } }
  }
  return { open, press, view }
}
