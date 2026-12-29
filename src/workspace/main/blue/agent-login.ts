import { execFile, execFileSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { delimiter, dirname } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { AgentBrand, AgentLoginState } from '../../types'
import { signedIn } from './other-account'
import { killAdapter, spawnAdapter } from '../../../features/agent/acp'

const hosts = new Set(['claude.ai', 'claude.com', 'platform.claude.com', 'console.anthropic.com', 'auth.openai.com'])
const failed = (message: string): AgentLoginState => ({ phase: 'failed', message })
type Env = Record<string, string>
type Program = 'claude' | 'codex'
type Job = { child?: ChildProcessWithoutNullStreams; timer: NodeJS.Timeout; abort: AbortController }

// Only the browser link may leave the process. The CLI can echo input and credentials.
function browserLink(line: string): string | undefined {
  for (const raw of stripVTControlCharacters(line).match(/https:\/\/[^\s<>"']+/g) ?? []) {
    try {
      const url = new URL(raw)
      if (!hosts.has(url.host) || url.username || url.password || url.hash || /[\x00-\x1f\x7f\\]/.test(raw)) continue
      // Claude's own link says code=true: it asks for a code, it does not hold one.
      if ([...url.searchParams].some(([key, value]) => /^(code|.*token|client_secret)$/i.test(key) && value !== 'true')) continue
      return url.href
    } catch { /* Incomplete link. */ }
  }
}

/** Ends the sign-in program and its launchers. A browser it opened is in the same process group and must stay: that is the owner's. */
function endLogin(child: ChildProcessWithoutNullStreams): void {
  if (process.platform === 'win32') return killAdapter(child)
  if (!child.pid) return
  try {
    for (const line of execFileSync('ps', ['-A', '-o', 'pid=,pgid=,args='], { encoding: 'utf8', timeout: 3000, maxBuffer: 32 * 1024 * 1024 }).split('\n')) {
      const [, pid, group, args = ''] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? []
      if (Number(group) !== child.pid || Number(pid) === child.pid || !/(?:^|\s)login(?:\s|$)/.test(args) || /https?:/.test(args)) continue
      try { process.kill(Number(pid), 'SIGKILL') } catch { /* It has just ended. */ }
    }
  } catch { /* Without a list at least the program itself ends. */ }
  child.kill('SIGKILL')
}

const withPath = (file: string, env: Env): Env => ({ ...env, PATH: dirname(file) + delimiter + (env.PATH ?? '') })

function check(program: Program, file: string, env: Env, signal?: AbortSignal): Promise<boolean> {
  if (program === 'claude') return signedIn(file, env, signal)
  return new Promise(resolve => {
    execFile(file, ['login', 'status'], { env: withPath(file, env), signal, timeout: 15_000, windowsHide: true }, err => resolve(!err))
  })
}

export function agentLogin(find: (program: Program) => Promise<string | null>, limit = 10 * 60_000) {
  let state: AgentLoginState = { phase: 'idle' }
  let active: Job | undefined
  let disposed = false
  let attempt: string | undefined
  const stale = (): AgentLoginState => failed('Ez a belépés már nem aktív.')

  function poll(id?: string): AgentLoginState {
    if (id === undefined) return { phase: state.phase, brand: state.brand }
    return id === attempt ? state : stale()
  }

  function finish(next: AgentLoginState): AgentLoginState {
    const job = active
    active = undefined
    if (job) {
      clearTimeout(job.timer)
      job.abort.abort()
      if (job.child) endLogin(job.child)
    }
    return state = next
  }

  async function start(brand: AgentBrand, env: Env, success?: () => void): Promise<AgentLoginState> {
    if (disposed || !['claude', 'console', 'codex'].includes(brand)) return failed('Nem indítható el a belépés.')
    if (active) return failed('Már folyamatban van egy belépés.')
    const id = attempt = randomUUID()
    const program = brand === 'codex' ? 'codex' : 'claude'
    state = { phase: 'opening', brand }
    const job: Job = { abort: new AbortController(), timer: setTimeout(() => finish(failed('Lejárt a tíz perc. Próbáld újra.')), limit) }
    active = job
    const fail = (): void => { if (active === job) finish(failed('Nem sikerült belépni. Próbáld újra.')) }
    try {
      const file = await find(program)
      if (active !== job) return stale()
      if (!file) return finish(failed(program === 'claude' ? 'Nem találom a Claude Code-ot.' : 'Nem találom a Codexet.'))
      const args = brand === 'codex' ? ['login'] : ['auth', 'login', brand === 'console' ? '--console' : '--claudeai']
      const child = job.child = spawnAdapter(file, args, withPath(file, env))
      child.once('error', fail)
      child.stdin.on('error', fail)
      for (const stream of [child.stdout, child.stderr]) {
        let tail = ''
        stream.setEncoding('utf8').on('data', (chunk: string) => {
          if (active !== job || state.phase !== 'opening') return
          const lines = (tail + chunk).split(/[\r\n]|(?<=\S)[ \t]+/)
          tail = lines.pop()!.slice(-16384)
          for (const line of lines) {
            const url = browserLink(line)
            if (url) { state = { phase: 'waiting', brand, url }; break }
          }
        })
      }
      // Not 'close': a browser that took over its output would hold that back until it is shut.
      child.once('exit', async code => {
        if (active !== job) return
        job.child = undefined
        if (code !== 0) return fail()
        state = { phase: 'checking', brand }
        const ok = await check(program, file, env, job.abort.signal).catch(() => false)
        if (active !== job) return
        if (!ok) return fail()
        finish({ phase: 'done', brand })
        success?.()
      })
    } catch { fail() }
    if (active === job) return { ...state, attempt: id }
    return state
  }

  function paste(id: string, code: string): AgentLoginState {
    if (!id || id !== attempt || !active) return stale()
    if (!active?.child || state.phase !== 'waiting' || state.brand === 'codex') return state
    if (typeof code !== 'string' || !/^[!-~]{1,4096}$/.test(code)) return { ...state, message: 'A kódot egy sorban másold be.' }
    state = { phase: 'checking', brand: state.brand }
    active.child.stdin.end(code + '\n')
    return state
  }

  async function status(program: Program, env: Env): Promise<boolean | null> {
    const file = await find(program)
    return file ? check(program, file, env) : null
  }
  return {
    start, paste, status, state: poll,
    cancel(id: string) {
      if (!id || id !== attempt || !active) return stale()
      attempt = undefined
      return finish({ phase: 'idle' })
    },
    dispose() { disposed = true; finish({ phase: 'idle' }) }
  }
}
