// The door for the owner's other agents: the `blue` command talks to the running app through a unix socket only this user can open.
import { accessSync, chmodSync, constants, copyFileSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { connect } from 'node:net'
import * as path from 'node:path'
import type { Brain } from '../../brain'
import type { AgentBrand, AgentLoginState } from '../../types'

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
  /** BLUE's last turn ended with an error, and it has been told nothing since. signin: Claude Code is signed out, limit: the plan is used up. Missing: nothing is wrong, or an older app. */
  trouble?: 'signin' | 'limit' | 'other'
 
  /** Opaque turn marker, not permission. Used to reject stale terminal continuations. */
  turnKey?: string
  edits?: { files: number; added: number; removed: number }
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
  context: { used: number; /** Of the window; missing: nothing tells it. */ max?: number } | null
  /** Who works in this run and what each has used. Missing: an app from before this, or it is still being read. */
  swarm?: CodeSwarm
  /** What is left of the Claude plan BLUE works with; missing where the app does not know it. */
  limits?: { label: string; left: number; resetsAt: string | null }[]
  /** Next messages BLUE offers (prompts.ts), while nothing else waits for the owner. Never after shop data: they are BLUE's words. */
  prompts?: string[]
  /** What BLUE thinks with. now: in the run there is; missing where nobody wrote it down. next: what the next one is started with. */
  brain?: { now?: Brain; next: Brain }
  /** It works on Haszno credits, not with the owner's own Claude. */
  credits?: true
}
/** A conversation that is over. first: its first message, as `messages` has it. */
export interface CodePast { projects?: string[]; id: string; at: string; state: 'finished' | 'stopped'; shop: string | null; first: string; count: number }
/** Tokens as Claude counts them (src/workspace/spent.ts): input is what was read anew, the rest of what went in came from the cache or went into it. */
export interface CodeUsed { input: number; output: number; cacheRead: number; cacheWrite: number; /** Calls of the model; missing: not told. */ calls?: number }
export interface CodeWorker {
  /** The same at every look. */ key: string
  name: string; project: string | null
  /** The key of the one it helps; null for BLUE. */ under: string | null
  /** Its place in `agents`, from 1. */ row?: number
  state: 'working' | 'waiting' | 'idle' | 'queued' | 'done' | 'stopped' | 'failed'
  /** The name of the tool it is in now. */ tool?: string
  /** How many times it has called one. */ tools?: number
  since?: string; ended?: string
  /** Of earlier work in the same run, in ms: comes to what since and ended tell. */ before?: number
  /** Its own, without its helpers. null: nothing tells it, which is not 0. */ used: CodeUsed | null
  context?: { used: number; max?: number }
}
export interface CodeSwarm {
  /** BLUE first, and each after the one it helps. */ workers: CodeWorker[]
  /** Of the whole run. */ total: CodeUsed | null
  /** Of it BLUE and its own team: what the app shows as the use of the run (spent.ts). */ team: CodeUsed | null
  /** How many of them have figures nobody knows. */ missing: number
  /** Some of what was used before the app was started again is not known: the sums are "at least". */ part?: true
  /** Too many for `workers`: how many were left out, and what they used. */ more?: { count: number; used: CodeUsed | null }
  /** Since the last message to BLUE. last: when the newest of its answers was written. */ turn: { since: string; last: string | null; used: CodeUsed | null; credits: number; unsaid: number; part?: true }
  /** Haszno credits of the run, as in RunSpent. */ credits: number; unsaid: number
}
export interface ControlHandlers {
  signin?(action: 'state' | 'quick' | 'cancel' | 'code' | AgentBrand, code?: string): Promise<AgentLoginState>
  /** Starts BLUE with this goal, or passes it on when BLUE is already at work. */
  ask(text: string, shop: string | null, picture?: Buffer, turnKey?: string): Promise<void>
  status(): ControlStatus
  screen(): Promise<CodeScreen>
  /** The conversations of this account that are over, the newest first; what the screen would not show of them is not here either. */
  past(): Promise<CodePast[]>
  /** One of them. null: there is no such one. */
  talk(id: string): Promise<CodeScreen['messages'] | null>
  /** "opus medium", from the next conversation on; the answer says it in words. */
  setBrain(text: string): Promise<string>
  stop(): Promise<void>
  /** What the phone may do here, in words. */
  phone(): string
  /** 'on' only asks: the yes comes from the owner's phone. Any program of this user can call it. */
  setPhone(to: 'on' | 'off'): Promise<string>
  /** The same for the terminals. */
  terminal(): string
  setTerminal(to: 'on' | 'off'): Promise<string>
  /** …and for „Automata mód”. */
  auto(): string
  setAuto(to: 'on' | 'off'): Promise<string>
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

const readBody = (req: IncomingMessage, limit = BODY_MAX): Promise<string> => new Promise((resolve, reject) => {
  const parts: Buffer[] = []
  let size = 0
  req.on('data', (d: Buffer) => {
    size += d.length
    if (size <= limit) parts.push(d)
  })
  req.on('end', () => size > limit ? reject(new Error('Túl hosszú üzenet.')) : resolve(Buffer.concat(parts).toString('utf8')))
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
      if (handlers.signin && (url.pathname === '/signin' || url.pathname.startsWith('/signin/'))) {
        const agent = url.searchParams.get('agent')
        try {
          if (url.pathname === '/signin') {
            if (req.method === 'GET') return send(200, JSON.stringify(await handlers.signin(url.searchParams.get('quick') === '1' ? 'quick' : 'state')))
            if (req.method === 'POST' && (agent === 'claude' || agent === 'console' || agent === 'codex')) return send(200, JSON.stringify(await handlers.signin(agent)))
          }
          if (req.method === 'POST' && url.pathname === '/signin/code') return send(200, JSON.stringify(await handlers.signin('code', await readBody(req, 4096))))
          if (req.method === 'POST' && url.pathname === '/signin/cancel') return send(200, JSON.stringify(await handlers.signin('cancel')))
        } catch { return send(400, 'Nem sikerült a belépés.') }
        return send(400, 'Hibás belépési kérés.')
      }
      if (req.method === 'GET' && url.pathname === '/past') {
        const id = url.searchParams.get('run')
        if (id === null) return send(200, JSON.stringify(await handlers.past()))
        const talk = await handlers.talk(id)
        return talk ? send(200, JSON.stringify(talk)) : send(404, 'Ez a beszélgetés már nincs meg.')
      }
      if (req.method === 'POST' && url.pathname === '/brain') return send(200, await handlers.setBrain((await readBody(req)).trim()))
      if (req.method === 'POST' && url.pathname === '/continue') {
        const { text, turnKey } = JSON.parse(await readBody(req))
        if (typeof text !== 'string' || !text.trim() || text.length > 4000 || typeof turnKey !== 'string' || !turnKey) throw new Error('Hibás folytatás.')
        await handlers.ask(text, null, undefined, turnKey)
        return send(200, 'BLUE megkapta.')
      }
      if (req.method === 'POST' && url.pathname === '/ask-picture') {
        const { text, picture } = JSON.parse(await readBody(req, 640000))
        if (typeof text !== 'string' || Buffer.byteLength(text) > BODY_MAX || typeof picture !== 'string' || !picture) throw new Error('Hibás kép.')
        await handlers.ask(text, null, Buffer.from(picture, 'base64'))
        return send(200, 'OK')
      }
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
      if (req.method === 'GET' && url.pathname === '/auto') return send(200, handlers.auto())
      if (req.method === 'GET' && url.pathname === '/login') return send(200, handlers.logins())
      const what = url.searchParams.get('what'), space = url.searchParams.get('space') ?? '', from = url.searchParams.get('from') ?? ''
      if (req.method === 'POST' && url.pathname === '/login' && /^\d{1,9}$/.test(space) && (what === 'login' || what === 'code' || what === 'done')) return send(200, await handlers.login(Number(space), what, /^[\w.-]{1,80}:\d{1,9}$/.test(from) ? `tmux:${from.replace(':', ':%')}` : null))
      const to = url.searchParams.get('to')
      if (req.method === 'POST' && url.pathname === '/phone' && (to === 'on' || to === 'off')) return send(200, await handlers.setPhone(to))
      if (req.method === 'POST' && url.pathname === '/terminal' && (to === 'on' || to === 'off')) return send(200, await handlers.setTerminal(to))
      if (req.method === 'POST' && url.pathname === '/auto' && (to === 'on' || to === 'off')) return send(200, await handlers.setAuto(to))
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

/** What tmux says where only a socket is left, or not even that, or a server without a session. */
export const NO_SERVER = /no server running on |error connecting to .*\((?:No such file or directory|Connection refused)\)|no current target/
export interface PanelPlace { server: string; pane: string }
export function placeOf(id: string | null): PanelPlace | null {
  const m = /^tmux:([\w.-]{1,80}):(%\d{1,9})$/.exec(id ?? '')
  return m && m[1] !== '.' && m[1] !== '..' ? { server: m[1]!, pane: m[2]! } : null
}

/** Where `blue` finds the program that shows BLUE Code, and the app itself when it does not run: a line each. */
export interface CodeProgram { /** Runs JavaScript with ELECTRON_RUN_AS_NODE. */ exec: string; script: string; /** null: not installed, so nothing to start later. */ launcher: string | null }
export function noteProgram(dir: string, p: CodeProgram | undefined): void {
  const rows = p && [p.exec, p.script, p.launcher ?? '']
  if (!rows || rows.some((r) => /[\r\n]/.test(r))) return rmSync(path.join(dir, 'app'), { force: true })
  writeFileSync(path.join(dir, 'app'), `${rows.join('\n')}\n`, { mode: 0o600 })
}

/** As in blue-cli.sh, including the private mount of an AppImage. Never run another program called blue on PATH. */
export function agentCommand(dir: string, id: string): string[] {
  const [run, js] = readFileSync(path.join(dir, 'app'), 'utf8').split('\n')
  if (!run || !js || !path.isAbsolute(run) || !placeOf(id)) throw new Error('BLUE Code is not available.')
  accessSync(run, constants.X_OK)
  const env = ['/usr/bin/env', '-u', 'NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE=1', `HASZNO_BLUE_SOCKET=${path.join(dir, 'control.sock')}`, run]
  if (!path.isAbsolute(js)) return [...env, '-e', 'process.argv.pop(); require(process.resourcesPath + "/" + process.argv[1])', '--', js, 'agent', id, '--no-sandbox']
  accessSync(js, constants.R_OK)
  return [...env, js, 'agent', id]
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
