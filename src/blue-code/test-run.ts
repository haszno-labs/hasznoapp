import { execFile, spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { homedir, totalmem } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'

export function cleanEnvironment(): void {
  // Set only to run this file; the programs started from here must not get it.
  delete process.env.ELECTRON_RUN_AS_NODE
  // An AppImage starts this through its AppRun, which puts its own mount into the paths.
  const mount = process.env.APPDIR
  if (mount && process.execPath.startsWith(`${mount}/`)) {
    for (const name of ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']) {
      const rest = (process.env[name] ?? '').split(':').filter((d) => d && d !== mount && !d.startsWith(`${mount}/`)).join(':')
      if (rest) process.env[name] = rest
      else delete process.env[name]
    }
    for (const name of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']) delete process.env[name]
  }
}

export function serverConfigured(): boolean {
  if (process.env.HASZNOSERVER_SSH?.trim()) return true
  const config = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  try { return !!readFileSync(join(config, 'hasznoserver', 'host'), 'utf8').trim() } catch { return false }
}

function projectTest(): string | undefined {
  try {
    const script: unknown = JSON.parse(readFileSync('package.json', 'utf8'))?.scripts?.test
    if (typeof script !== 'string' || !script.trim() || /no test specified/i.test(script)) return
    if (existsSync('pnpm-lock.yaml')) return 'pnpm test'
    if (existsSync('yarn.lock')) return 'yarn test'
    if (existsSync('bun.lock') || existsSync('bun.lockb')) return 'bun run test'
    return 'npm test'
  } catch { return }
}

function destination(): { why: string; server?: never } | { server: string; why?: never } {
  const paths = [...(process.env.PATH ?? '').split(':').filter(Boolean), join(homedir(), '.local', 'bin')]
  const bin = paths.find((dir) => {
    try { accessSync(join(dir, 'hasznoserver'), constants.X_OK); return true } catch { return false }
  })
  if (!bin) return { why: 'nincs hasznoserver parancs' }
  if (!serverConfigured()) return { why: 'nincs beállítva szerver' }
  const server = resolve(bin, 'hasznoserver')
  const { status } = spawnSync(server, ['status', '--json'], { timeout: 10000, stdio: 'ignore' })
  return status === 0 ? { server } : { why: status === 2 ? 'nincs beállítva szerver' : 'a szerver nem válaszol' }
}

const fail = (message: string, code = 96): number => { console.error(message); return code }
const killed = (): number => fail('A parancs megszakadt, nincs eredmény.')

// Publish a nonempty directory in one step. A late waiter can only remove the dead owner's file.
async function lock(stopped: () => boolean): Promise<() => void> {
  const base = join(homedir(), '.cache', 'haszno')
  mkdirSync(base, { recursive: true, mode: 0o700 })
  const held = join(base, 'blue-test'), mine = mkdtempSync(held + '-')
  const owner = process.pid + '-' + randomUUID()
  writeFileSync(join(mine, owner), '')
  let waiting = false
  try {
    while (!stopped()) {
      try {
        renameSync(mine, held)
        return () => {
          rmSync(join(held, owner), { force: true })
          try { rmdirSync(held) } catch { /* already taken */ }
        }
      } catch (e) {
        if (!['EEXIST', 'ENOTEMPTY'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
      }
      let file: string | undefined
      try { [file] = readdirSync(held) } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw e
      }
      if (!file) continue
      const pid = Number(file.split('-')[0])
      // A stale PID may have been given to this runner after a restart.
      if (pid === process.pid) { rmSync(join(held, file), { force: true }); continue }
      try { process.kill(pid, 0) } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ESRCH') { rmSync(join(held, file), { force: true }); continue }
        throw e
      }
      if (!waiting) console.error('Egy másik teszt fut ezen a gépen, várok rá…')
      waiting = true
      await sleep(250)
    }
    return () => {}
  } finally { rmSync(mine, { recursive: true, force: true }) }
}

const execute = promisify(execFile)
const docker = async (signal: AbortSignal | undefined, ...args: string[]): Promise<string> =>
  (await execute('docker', args, { signal, timeout: args[0] === 'run' ? 180000 : 10000 })).stdout.trim()

async function database(name: string, signal: AbortSignal): Promise<string> {
  const password = randomUUID()
  await docker(signal, 'run', '-d', '--rm', '--name', name, '--tmpfs', '/var/lib/postgresql/data',
    '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD=' + password, 'postgres:16')
  const port = /^127\.0\.0\.1:(\d+)$/.exec(await docker(signal, 'port', name, '5432/tcp'))?.[1]
  // The temporary server during init only listens on a Unix socket.
  if (port) for (let i = 0; i < 80 && !signal.aborted; i++) {
    try {
      await docker(signal, 'exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres')
      return `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`
    } catch { await sleep(250) }
  }
  throw new Error('postgres')
}

function localCommand(command: string): string[] {
  const shell = ['nice', '-n', '10', 'sh', '-c', command]
  if (process.platform !== 'linux') return shell
  const limit = Math.min(6 * 1024 ** 3, Math.floor(totalmem() * 0.75))
  const scope = ['--user', '--scope', '--quiet', '-p', 'MemoryMax=' + limit]
  return spawnSync('systemd-run', [...scope, 'true'], { timeout: 5000, stdio: 'ignore' }).status === 0
    ? ['systemd-run', ...scope, ...shell] : shell
}

async function run(args: string[]): Promise<number> {
  const config = process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  const dir = dirname(process.env.HASZNO_BLUE_SOCKET || join(config, 'Haszno', 'blue', 'control.sock'))
  const off = join(dir, 'test-local-off')
  const usage = () => fail('Adj meg egy parancsot, például: blue test "npm test".', 2)
  if (args[0] === 'local') {
    if (args.length > 2 || (args.length === 2 && !['on', 'off'].includes(args[1]!))) return usage()
    if (args[1] === 'off') { mkdirSync(dir, { recursive: true }); writeFileSync(off, '') }
    if (args[1] === 'on') rmSync(off, { force: true })
    console.log(existsSync(off) ? 'Helyi futtatás kikapcsolva (off).' : 'Helyi futtatás bekapcsolva (on).')
    return 0
  }
  const db = args[0] === '--db'
  if (db) args.shift()
  const command = args[0] ?? projectTest()
  if (args.length > 1 || !command?.trim()) return usage()
  const nested = process.env.HASZNO_BLUE_TEST === '1'
  const { why, server } = nested ? { why: 'a külső teszt részeként', server: undefined } : destination()
  const disabled = () => fail(`A helyi futtatás ki van kapcsolva, ${why}.`)
  if (why && existsSync(off)) return disabled()
  if (server) {
    // Check both the index and the working tree, even if the two changes cancel out.
    const git = spawnSync('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' })
    if (git.stdout?.trim()) return fail('A követett fájlok módosításait előbb commitold, a szerver az utolsó commitot futtatja.', 2)
  }

  const abort = new AbortController()
  const { signal } = abort
  let pid: number | undefined, release: (() => void) | undefined, container: string | undefined
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
  const stop = (): void => {
    abort.abort()
    if (pid) try { process.kill(nested ? pid : -pid, 'SIGKILL') } catch { /* already over */ }
  }
  for (const signal of signals) process.on(signal, stop)
  try {
    const env: NodeJS.ProcessEnv = { ...process.env }
    let call: string[]
    if (why) {
      console.error(`Ezen a gépen fut, ${why}.`)
      if (!nested) release = await lock(() => signal.aborted)
      if (signal.aborted) return killed()
      if (existsSync(off)) return disabled()
      env.HASZNO_BLUE_TEST = '1'
      if (db) {
        try {
          await docker(signal, 'info')
          if (signal.aborted) return killed()
          container = 'blue-test-' + randomUUID()
          env.DATABASE_URL = env.TEST_DATABASE_ADMIN_URL = await database(container, signal)
        } catch { return signal.aborted ? killed() : fail('Az ideiglenes PostgreSQL-adatbázis nem indult el, ellenőrizd a Dockert.') }
      }
      call = nested ? ['sh', '-c', command] : localCommand(command)
    } else {
      console.error('A saját Hasznoservereden fut.')
      call = [server!, 'check', ...(db ? ['--db'] : []), command]
    }
    if (signal.aborted) return killed()
    const result = await new Promise<number | null>((done) => {
      const child = spawn(call[0]!, call.slice(1), { detached: !nested, stdio: 'inherit', env })
      pid = child.pid
      child.once('error', () => done(null))
      child.once('exit', (code) => done(code))
    })
    // A shell may report a signal as 128 + its number.
    if (signal.aborted || result === null || (why && [129, 130, 137, 143].includes(result))) {
      if (!nested) stop()
      return killed()
    }
    pid = undefined
    return result
  } finally {
    if (container) await docker(undefined, 'rm', '-f', container).catch(() => console.error('Ellenőrizd a Dockerben, hogy az ideiglenes adatbázis törlődött-e.'))
    release?.()
    for (const signal of signals) process.off(signal, stop)
  }
}

export function start(args: string[]): void {
  cleanEnvironment()
  run(args).then((code) => { process.exitCode = code }, () => { process.exitCode = fail('A tesztet nem sikerült elindítani.') })
}

if (require.main === module) start(process.argv.slice(2))
