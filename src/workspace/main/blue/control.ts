// The door for the owner's other agents: the `blue` command talks to the running app through a unix socket only this user can open.
import { chmodSync, copyFileSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { connect } from 'node:net'
import * as path from 'node:path'

export interface ControlStatus {
  /** waiting: BLUE needs the owner. stopped: its panel is gone. */
  state: 'none' | 'running' | 'waiting' | 'finished' | 'stopped'
  shop: string | null
  summary: string | null
  agents: { name: string; page: string | null; state: string }[]
  /** BLUE's last message to the owner; may be a question. */
  lastToOwner: string | null
  /** Of the plan under way. */
  steps?: { name: string; state: string }[]
}
/** What BLUE Code shows (src/blue-code): the conversation of the run, what was done in it, and the agents of the computer. */
export interface CodeScreen {
  run: string | null
  state: ControlStatus['state']
  shop: string | null
  /** me: typed by the owner in the app or on the phone. passed: came through this socket from whichever program, or its words are not for here. */
  messages: { at: string; from: 'me' | 'passed' | 'blue' | 'app'; text: string }[]
  steps: { at: string; from: string; tool: string; state: 'working' | 'done' | 'refused' | 'failed'; input?: string; output?: string }[]
  /** id: tmux:<server>:%<panel>, or null for one of BLUE's own team. */
  agents: { id: string | null; name: string; project: string | null; state: 'working' | 'waiting' | 'idle' }[]
  /** What waits for the owner's yes, in a line each. It cannot be given here. */
  asks: string[]
  context: { used: number } | null
}
export interface ControlHandlers {
  /** Starts BLUE with this goal, or passes it on when BLUE is already at work. */
  ask(text: string, shop: string | null): Promise<void>
  status(): ControlStatus
  screen(): Promise<CodeScreen>
  stop(): Promise<void>
  /** What the phone may do here, in words. */
  phone(): string
  /** 'on' only asks: the yes comes from the owner's phone. Any program of this user can call it. */
  setPhone(to: 'on' | 'off'): Promise<string>
  /** The same for the terminals. */
  terminal(): string
  setTerminal(to: 'on' | 'off'): Promise<string>
  /** Which browser spaces wait for the owner's sign-in (login.ts), in words. */
  logins(): string
  /** An agent says that its space waits for the owner, or that it does not any more. */
  login(space: number, what: 'login' | 'code' | 'done', /** The tmux panel it was given in, as the id of an agent. */ from: string | null): Promise<string>
}

const BODY_MAX = 64_000
const STATE: Record<string, string> = { working: 'dolgozik', waiting: 'a tulajdonosra vár', done: 'kész', blocked: 'elakadt', idle: 'várakozik', stopped: 'leállt', failed: 'nem sikerült' }

/** assets/blue-cli.sh waits as long as this begins with "BLUE dolgozik". */
export function statusText(s: ControlStatus): string {
  if (s.state === 'none') return 'BLUE most nem dolgozik.'
  return [
    `${{ running: 'BLUE dolgozik', waiting: 'BLUE a tulajdonosra vár', finished: 'BLUE elkészült', stopped: 'BLUE leállt' }[s.state]}${s.shop ? ` (${s.shop})` : ''}.`,
    ...s.agents.filter((a) => a.state !== 'stopped').map((a) => `- ${a.name}${a.page ? ` (${a.page})` : ''}: ${STATE[a.state] ?? a.state}`),
    ...(s.steps ?? []).map((x) => `- terv, ${x.name}: ${x.state === 'waiting' ? 'sorra vár' : STATE[x.state] ?? x.state}`),
    ...(s.state === 'finished' && s.summary ? ['', s.summary] : s.lastToOwner ? ['', `BLUE üzenete: ${s.lastToOwner}`] : [])
  ].join('\n')
}

const readBody = (req: IncomingMessage): Promise<string> => new Promise((resolve, reject) => {
  const parts: Buffer[] = []
  let size = 0
  req.on('data', (d: Buffer) => {
    size += d.length
    if (size <= BODY_MAX) parts.push(d)
  })
  req.on('end', () => size > BODY_MAX ? reject(new Error('Túl hosszú üzenet.')) : resolve(Buffer.concat(parts).toString('utf8')))
  req.on('error', reject)
})
const answers = (file: string): Promise<boolean> => new Promise((resolve) => {
  const c = connect(file)
  c.once('connect', () => { c.destroy(); resolve(true) })
  c.once('error', () => resolve(false))
})

/** Plain text in and out, so the command needs nothing but curl. */
export async function openControl(dir: string, handlers: ControlHandlers, log: (message: string, err?: unknown) => void): Promise<{ close(): void }> {
  const file = path.join(dir, 'control.sock')
  if (Buffer.byteLength(file) > 100) throw new Error(`The socket path is too long: ${file}`)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  if (await answers(file)) throw new Error('Another running app holds the control socket.')
  rmSync(file, { force: true }) // left behind by a crash

  const server = createServer((req, res) => {
    const send = (code: number, text: string): void => {
      if (!res.headersSent) res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' })
      res.end(`${text}\n`)
    }
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://blue')
      if (req.headers.origin !== undefined) return send(403, 'Nem engedélyezett.')
      if (req.method === 'GET' && url.pathname === '/status') return send(200, statusText(handlers.status()))
      if (req.method === 'GET' && url.pathname === '/screen') return send(200, JSON.stringify(await handlers.screen()))
      if (req.method === 'POST' && url.pathname === '/ask') {
        await handlers.ask(await readBody(req), url.searchParams.get('shop') || null)
        return send(200, 'BLUE megkapta.')
      }
      if (req.method === 'POST' && url.pathname === '/stop') {
        await handlers.stop()
        return send(200, 'BLUE csapata leállt. Az elmentett vázlatok megmaradtak.')
      }
      if (req.method === 'GET' && url.pathname === '/phone') return send(200, handlers.phone())
      if (req.method === 'GET' && url.pathname === '/terminal') return send(200, handlers.terminal())
      if (req.method === 'GET' && url.pathname === '/login') return send(200, handlers.logins())
      const what = url.searchParams.get('what'), space = url.searchParams.get('space') ?? '', from = url.searchParams.get('from') ?? ''
      if (req.method === 'POST' && url.pathname === '/login' && /^\d{1,9}$/.test(space) && (what === 'login' || what === 'code' || what === 'done')) return send(200, await handlers.login(Number(space), what, /^[\w.-]{1,80}:\d{1,9}$/.test(from) ? `tmux:${from.replace(':', ':%')}` : null))
      const to = url.searchParams.get('to')
      if (req.method === 'POST' && url.pathname === '/phone' && (to === 'on' || to === 'off')) return send(200, await handlers.setPhone(to))
      if (req.method === 'POST' && url.pathname === '/terminal' && (to === 'on' || to === 'off')) return send(200, await handlers.setTerminal(to))
      send(404, 'Ismeretlen kérés.')
    })().catch((err: unknown) => {
      log('blue: control', err)
      send(400, err instanceof Error ? err.message : 'Ismeretlen hiba.')
    })
  })
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(file, resolve) })
  server.on('error', (err) => log('blue: control', err))
  chmodSync(file, 0o600)
  return { close: () => { server.close(); server.closeAllConnections() } }
}

const isOurs = (file: string): boolean => { try { return readFileSync(file, 'utf8').includes('# haszno-blue:') } catch { return false } }

/** Where `blue` finds the program that shows BLUE Code, and the app itself when it does not run: a line each. */
export interface CodeProgram { /** Runs JavaScript with ELECTRON_RUN_AS_NODE. */ exec: string; script: string; /** null: not installed, so nothing to start later. */ launcher: string | null }
export function noteProgram(dir: string, p: CodeProgram | undefined): void {
  const rows = p && [p.exec, p.script, p.launcher ?? '']
  if (!rows || rows.some((r) => /[\r\n]/.test(r))) return rmSync(path.join(dir, 'app'), { force: true })
  writeFileSync(path.join(dir, 'app'), `${rows.join('\n')}\n`, { mode: 0o600 })
}

/** Puts the `blue` command into the user's own program folder; another program of that name stays untouched, and the answer is false. */
export function installCommand(script: string, home: string): boolean {
  const dir = path.join(home, '.local', 'bin')
  const file = path.join(dir, 'blue')
  // lstat: a dangling link is somebody else's too, and a copy would write through it.
  if (lstatSync(file, { throwIfNoEntry: false }) && (lstatSync(file).isSymbolicLink() || !isOurs(file))) return false
  mkdirSync(dir, { recursive: true })
  copyFileSync(script, file)
  chmodSync(file, 0o755)
  return true
}
export function removeCommand(home: string): void {
  const file = path.join(home, '.local', 'bin', 'blue')
  if (isOurs(file)) rmSync(file, { force: true })
}
