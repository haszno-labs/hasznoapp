import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { delimiter, dirname } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { AgentBrand, AgentLoginState } from '../../types'
import { signedIn } from './other-account'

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

function check(program: Program, file: string, env: Env, signal?: AbortSignal): Promise<boolean> {
  if (program === 'claude') return signedIn(file, env, signal)
  return new Promise(resolve => {
    execFile(file, ['login', 'status'], { env, signal, timeout: 15_000, windowsHide: true }, err => resolve(!err))
  })
}

export function agentLogin(find: (program: Program) => Promise<string | null>, limit = 10 * 60_000) {
  let state: AgentLoginState = { phase: 'idle' }
  let active: Job | undefined
  let disposed = false

  function finish(next: AgentLoginState): AgentLoginState {
    const job = active
    active = undefined
    if (job) {
      clearTimeout(job.timer)
      job.abort.abort()
      job.child?.kill('SIGKILL')
    }
    return state = next
  }

  async function start(brand: AgentBrand, env: Env, success?: () => void): Promise<AgentLoginState> {
    if (disposed || !['claude', 'console', 'codex'].includes(brand)) return failed('Nem indítható el a belépés.')
    if (active) return failed('Már folyamatban van egy belépés.')
    const program = brand === 'codex' ? 'codex' : 'claude'
    state = { phase: 'opening', brand }
    const job: Job = { abort: new AbortController(), timer: setTimeout(() => finish(failed('Lejárt a tíz perc. Próbáld újra.')), limit) }
    active = job
    const fail = (): void => { if (active === job) finish(failed('Nem sikerült belépni. Próbáld újra.')) }
    try {
      const file = await find(program)
      if (active !== job) return state
      if (!file) return finish(failed(program === 'claude' ? 'Nem találom a Claude Code-ot.' : 'Nem találom a Codexet.'))
      const args = brand === 'codex' ? ['login'] : ['auth', 'login', brand === 'console' ? '--console' : '--claudeai']
      const child = job.child = spawn(file, args, { env: { ...env, PATH: dirname(file) + delimiter + (env.PATH ?? '') }, windowsHide: true })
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
      child.once('close', async code => {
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
    return state
  }

  function paste(code: string): AgentLoginState {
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
    start, paste, status, state: () => state,
    cancel: () => finish({ phase: 'idle' }),
    dispose() { disposed = true; finish({ phase: 'idle' }) }
  }
}
