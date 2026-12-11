import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

export interface RpcError {
  code: number
  message: string
}

export function adapterEnv(token = ''): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([name, value]) =>
    !/token|key|secret/i.test(name) && !(token && value?.includes(token))))
}

const windows = process.platform === 'win32'
const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'
const systemCommand = (name: string) => join(systemRoot, 'System32', name)

/** Fixed, app-chosen arguments only: anything beyond plain words would need cmd.exe escaping, so refuse it. */
function cmdArgs(args: readonly string[]): string {
  if (!args.every((arg) => /^[\w.-]+$/.test(arg))) throw new Error('Unsafe argument for a .cmd launcher.')
  return args.map((arg) => ` ${arg}`).join('')
}

export function spawnAdapter(command: string, args: readonly string[], env: NodeJS.ProcessEnv, cwd?: string): ChildProcessWithoutNullStreams {
  const options = { cwd, env, shell: false, detached: true, windowsHide: true }
  if (windows && /\.cmd$/i.test(command)) {
    // Adapted from stablyai/orca (MIT). /s removes the outer quotes and preserves the quoted script path.
    // Expand the path from an environment variable so percent signs in it are treated as data.
    return spawn(systemCommand('cmd.exe'), ['/d', '/v:off', '/s', '/c', `""%HASZNO_ACP_ENTRY%"${cmdArgs(args)}"`], {
      ...options,
      env: { ...env, HASZNO_ACP_ENTRY: command },
      windowsVerbatimArguments: true,
    })
  }
  return spawn(command, args, options)
}

export function killAdapter(child: ChildProcessWithoutNullStreams): void {
  if (!child.pid) return
  if (windows) {
    const killer = spawn(systemCommand('taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], {
      env: { SystemRoot: systemRoot }, stdio: 'ignore', windowsHide: true,
    })
    killer.once('error', () => child.kill())
    killer.once('exit', (code) => { if (code !== 0) child.kill() })
    return
  }
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') child.kill('SIGKILL')
  }
}

type CloseReason = { code: number | null; signal?: NodeJS.Signals | null; error?: NodeJS.ErrnoException; stderr?: string }
type Pending = { resolve: (value: unknown) => void; reject: (error: RpcError) => void; timer: NodeJS.Timeout }
const stopped = { code: -32099, message: 'A Claude Code adapter leállt.' }

// Ported from the Haszno CLI bridge. Readline handles split UTF-8 and multiple messages per chunk.
export class AcpConnection {
  private nextId = 1
  private pending = new Map<number, Pending>()
  private closed = false

  constructor(
    private child: ChildProcessWithoutNullStreams,
    private onNotification: (method: string, params: unknown) => void,
    private onRequest: (method: string, params: unknown) => Promise<unknown>,
    onClose: (reason: CloseReason) => void,
  ) {
    let stderr = Buffer.alloc(0)
    let truncated = false
    child.stderr.on('data', (chunk: Buffer) => {
      const max = 16_384
      truncated ||= stderr.length + chunk.length > max
      stderr = Buffer.concat([stderr, chunk.subarray(-max)]).subarray(-max)
    })
    const finish = (reason: CloseReason) => {
      if (this.closed) return
      this.closePending()
      const tail = stderr.toString('utf8')
      const start = truncated ? tail.indexOf('\n') : -1
      onClose({ ...reason, stderr: truncated && start === -1 ? '' : tail.slice(start + 1) })
    }
    child.stdin.on('error', () => {}) // A child exiting during a write can produce EPIPE.
    child.once('error', (error: NodeJS.ErrnoException) => finish({ code: null, error }))
    // Kill lingering group members before close waits for any inherited output pipes.
    child.once('exit', () => { if (!windows && !this.closed) killAdapter(child) })
    child.once('close', (code, signal) => finish({ code, signal }))
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => this.handleLine(line))
  }

  request<T = unknown>(method: string, params: unknown, timeoutMs = 30_000): Promise<T> {
    if (this.closed) return Promise.reject(stopped)
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject({ code: -32098, message: `Az adapter nem válaszolt (${method}).` } satisfies RpcError)
      }, timeoutMs)
      this.pending.set(id, { resolve: resolve as Pending['resolve'], reject, timer })
      this.write({ id, method, params })
    })
  }

  notify(method: string, params: unknown): void {
    this.write({ method, params })
  }

  close(): void {
    if (this.closed) return
    this.closePending()
    killAdapter(this.child)
    this.child.stdin.destroy()
    this.child.stdout.destroy()
    this.child.stderr.destroy()
  }

  private closePending(): void {
    this.closed = true
    for (const { timer, reject } of this.pending.values()) {
      clearTimeout(timer)
      reject(stopped)
    }
    this.pending.clear()
  }

  private write(message: object): void {
    if (!this.closed && this.child.stdin.writable) this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }

  private handleLine(line: string): void {
    if (this.closed) return
    let msg: { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown; result?: unknown; error?: RpcError }
    try { msg = JSON.parse(line) } catch { return }
    if (!msg || msg.jsonrpc !== '2.0') return

    const { id, method, params } = msg
    if (typeof method === 'string') {
      if (id === undefined) this.onNotification(method, params)
      else if (typeof id === 'number' || typeof id === 'string' || id === null) {
        void this.onRequest(method, params).then(
          (result: unknown) => this.write({ id, result: result ?? null }),
          (error: Partial<RpcError> | null) => this.write({ id, error: {
            code: typeof error?.code === 'number' ? error.code : -32603,
            message: typeof error?.message === 'string' ? error.message : 'Internal error',
          } }),
        )
      }
      return
    }
    if (typeof id !== 'number' || !('result' in msg || 'error' in msg)) return
    const pending = this.pending.get(id)
    if (!pending) return
    this.pending.delete(id)
    clearTimeout(pending.timer)
    if (msg.error) pending.reject(msg.error)
    else pending.resolve(msg.result)
  }
}
