// `blue test`: a test, type check or build on the owner's own Hasznoserver, or without one here, one at a time for the whole account.
// Started by assets/blue-cli.sh, also while the app is closed, and by /teszt in BLUE Code.
import { execFile, spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir, totalmem, uptime } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'

export function cleanEnvironment(): void {
  // Set only to run this file; the programs started from here must not get it.
  delete process.env.ELECTRON_RUN_AS_NODE
  // Put aside by blue-cli.sh, because Electron does not start with all of them: a build may need its --max-old-space-size.
  if (process.env.HASZNO_NODE_OPTIONS) process.env.NODE_OPTIONS = process.env.HASZNO_NODE_OPTIONS
  delete process.env.HASZNO_NODE_OPTIONS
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
    // One package of several: the lock file stands at the top of the repository.
    for (let dir = process.cwd(); ; dir = dirname(dir)) {
      const has = (file: string): boolean => existsSync(join(dir, file))
      if (has('pnpm-lock.yaml')) return 'pnpm test'
      if (has('yarn.lock')) return 'yarn test'
      if (has('bun.lock') || has('bun.lockb')) return 'bun run test'
      if (has('package-lock.json') || has('.git') || dir === dirname(dir)) return 'npm test'
    }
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

const alive = (id: number): boolean => { try { process.kill(id, 0); return true } catch { return false } }

/** Whether the holder of the lock is still at it, or the command it started, whose number stands in the file. */
function atWork(file: string): boolean {
  let command: number
  try {
    // From before the last start of the computer: its numbers belong to other programs now.
    if (statSync(file).mtimeMs < Date.now() - uptime() * 1000) return false
    command = Number(readFileSync(file, 'utf8'))
  } catch { return false }
  // A killed runner leaves its command behind.
  if (command > 1 && alive(-command)) return true
  const pid = Number(basename(file).split('-')[0])
  // This runner may have got the number of the dead one.
  if (pid === process.pid || !alive(pid)) return false
  const ps = spawnSync('ps', ['-ww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' })
  return typeof ps.stdout !== 'string' || ps.stdout.includes('test-run.js')
}

// Publish a nonempty directory in one step. A late waiter can only remove the dead owner's file.
async function lock(stopped: () => boolean): Promise<{ started: (group: number) => void; release: () => void }> {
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
        return {
          started: (group) => { try { writeFileSync(join(held, owner), String(group)) } catch { /* a full disk: the test goes on */ } },
          release: () => {
            rmSync(join(held, owner), { force: true })
            try { rmdirSync(held) } catch { /* already taken */ }
          }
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
      if (!atWork(join(held, file))) { rmSync(join(held, file), { force: true }); continue }
      if (!waiting) console.error('Egy másik teszt fut ezen a gépen, várok rá…')
      waiting = true
      await sleep(500)
    }
    return { started: () => {}, release: () => {} }
  } finally { rmSync(mine, { recursive: true, force: true }) }
}

/** How long a stopped command may take to end by itself. */
const GRACE_MS = 5000

const execute = promisify(execFile)
const docker = async (signal: AbortSignal | undefined, ...args: string[]): Promise<string> =>
  (await execute('docker', args, { signal, timeout: args[0] === 'run' ? 180000 : 10000 })).stdout.trim()

async function database(name: string, nested: boolean, signal: AbortSignal): Promise<string> {
  const password = randomUUID(), own = 'haszno.blue-test=' + homedir()
  // Only one test runs at a time: a database that is still there was left by a runner that was killed. Within a test it is the outer one's.
  const left = nested ? '' : await docker(signal, 'ps', '-aq', '--filter', 'label=' + own)
  if (left) await docker(signal, 'rm', '-f', ...left.split(/\s+/))
  await docker(signal, 'run', '-d', '--rm', '--name', name, '--label', own, '--tmpfs', '/var/lib/postgresql/data',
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
  const scope = ['--user', '--scope', '--quiet', '-p', 'MemoryMax=' + limit, '-p', 'MemorySwapMax=1G']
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
  const disabled = () => fail(`Nem futott le: ${why}, ezen a gépen pedig ki van kapcsolva a futtatás (blue test local).`)
  if (why && existsSync(off)) return disabled()
  let there = command
  if (server) {
    const git = (...args: string[]) => spawnSync('git', args, { encoding: 'utf8' })
    // Check both the index and the working tree, even if the two changes cancel out.
    const changed = git('status', '--porcelain', '--untracked-files=no'), prefix = git('rev-parse', '--show-prefix')
    if (changed.status !== 0 || prefix.status !== 0) return fail('A git itt nem tudta megmondani, mi van commitolva, ezért nem küldtem el a szervernek.')
    if (changed.stdout.trim()) return fail('A követett fájlok módosításait előbb commitold, a szerver az utolsó commitot futtatja.', 2)
    // The server starts at the top of the repository. Without the folder nothing of the command may run; a plain chain
    // stays one, by which the server knows a small check.
    if (prefix.stdout.trim() && git('cat-file', '-e', 'HEAD:./').status !== 0) return fail('Ez a mappa nincs benne az utolsó commitban, ezért a szerveren sincs meg.')
    const below = prefix.stdout.replace(/\/?\n$/, '').replace(/^-/, './-'), chain = !/[;&|\n]/.test(command.replace(/&&| 2>&1/g, ''))
    if (below) there = `cd ${/^[\w./-]+$/.test(below) ? below : `'${below.replaceAll("'", `'\\''`)}'`} ${chain ? '&&' : '|| exit 96;'} ${command}`
  }

  const abort = new AbortController()
  const { signal } = abort
  let pid: number | undefined, held: Awaited<ReturnType<typeof lock>> | undefined, container: string | undefined
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
  /** To the command and everything it started; false: nothing of it is left. */
  const tell = (signal: NodeJS.Signals | 0): boolean => {
    if (!pid) return false
    try { process.kill(nested ? pid : -pid, signal); return true } catch { return false }
  }
  let late: NodeJS.Timeout | undefined
  // It gets time to clean up after itself.
  const stop = (): void => {
    abort.abort()
    if (tell('SIGTERM')) late ??= setTimeout(() => tell('SIGKILL'), GRACE_MS)
  }
  for (const signal of signals) process.on(signal, stop)
  try {
    const env: NodeJS.ProcessEnv = { ...process.env }
    let call: string[]
    if (why) {
      console.error(`Ezen a gépen fut: ${why}.`)
      if (!nested) held = await lock(() => signal.aborted)
      if (signal.aborted) return killed()
      if (existsSync(off)) return disabled()
      env.HASZNO_BLUE_TEST = '1'
      if (db) {
        try {
          await docker(signal, 'info')
          if (signal.aborted) return killed()
          container = 'blue-test-' + randomUUID()
          env.DATABASE_URL = env.TEST_DATABASE_ADMIN_URL = await database(container, nested, signal)
        } catch { return signal.aborted ? killed() : fail('Az ideiglenes PostgreSQL-adatbázis nem indult el, ellenőrizd a Dockert.') }
      }
      call = nested ? ['sh', '-c', command] : localCommand(command)
    } else {
      console.error('A saját Hasznoservereden fut.')
      call = [server!, 'check', ...(db ? ['--db'] : []), there]
    }
    if (signal.aborted) return killed()
    // Without an input: a test runner that sees a keyboard would wait for changes, and never end.
    const result = await new Promise<number | null>((done) => {
      const child = spawn(call[0]!, call.slice(1), { detached: !nested, stdio: ['ignore', 'inherit', 'inherit'], env })
      pid = child.pid
      if (pid) held?.started(pid)
      child.once('error', () => done(null))
      child.once('exit', (code) => done(code))
    })
    // A shell may report a signal as 128 + its number.
    const cut = signal.aborted || result === null || (why && [129, 130, 137, 143].includes(result))
    // The shell may be over before what it started, also when it ended by itself: none of that runs on beside the next
    // test. Said only once: many programs take a second signal as "at once".
    if (cut || (why && !nested)) {
      if (!signal.aborted) tell('SIGTERM')
      if (!nested) for (let i = 0; i < GRACE_MS / 100 && tell(0); i++) await sleep(100)
      tell('SIGKILL')
    }
    pid = undefined
    return cut ? killed() : result
  } finally {
    clearTimeout(late)
    if (container) await docker(undefined, 'rm', '-f', container).catch(() => console.error('Ellenőrizd a Dockerben, hogy az ideiglenes adatbázis törlődött-e.'))
    held?.release()
    for (const signal of signals) process.off(signal, stop)
  }
}

export function start(args: string[]): void {
  cleanEnvironment()
  // The terminal was closed: what is left to clean up still has to happen.
  for (const out of [process.stdout, process.stderr]) out.on('error', () => {})
  run(args).then((code) => { process.exitCode = code }, () => { process.exitCode = fail('A tesztet nem sikerült elindítani.') })
}

if (require.main === module) start(process.argv.slice(2))
