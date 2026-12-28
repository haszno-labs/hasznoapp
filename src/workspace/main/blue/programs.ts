// How the owner's own tools stand, for BLUE: gx (the queue of checks and of merges), cue (the profile and account Claude Code
// runs with) and authmux (the owner's further Claude accounts). Everything here only reads.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import * as path from 'node:path'
import { cleanText, isObject, oneLine, visible } from './logic'
import { hideSecrets } from './machine'

/** cue and gx start node, on a busy computer that alone takes seconds. */
const TIMEOUT_MS = 25_000
const FACTS_FRESH_MS = 60_000
const ROWS_MAX = 10
/** One profile or several joined with +; it goes into a command line, so nothing else. */
const PROFILE = /^[a-z0-9][\w.-]*(\+[a-z0-9][\w.-]*)*$/i
const ACCOUNT = /^[a-z0-9][\w-]*$/i

export interface Setup { profile?: string; account?: string }
/** What Claude Code is started with. off: the MCP servers the owner has switched off in cue for the folder. */
export interface Launch extends Setup { off?: string[] }
/** sameLoginAs: another name for the same Claude login, so its plan is the same one too. */
export interface Account { name: string; sameLoginAs?: string }
export interface Programs {
  /** The profile Claude Code gets in a folder, or null: no cue, or none chosen there. Throws when cue does not answer. */
  profileOf(folder: string): Promise<string | null>
  /** The folder's own profile and switched-off MCP servers, with what was chosen instead. */
  launchOf(folder: string, setup: Setup): Promise<Launch>
  profiles(): Promise<string[]>
  accounts(): string[]
  /** The same with what authmux knows of them. Kept for a minute: authmux starts node. */
  accountFacts(): Promise<Account[]>
  /** The queues of gx, and with a folder its profile and its queue of merges. */
  state(folder?: string): Promise<Record<string, unknown>>
  /** Throws, with words for BLUE, when there is no such profile or account. */
  validate(setup: Setup): Promise<void>
}
export interface ProgramsDeps { gx: string | null; cue: string | null; authmux?: string | null; env: Record<string, string> }

const homeOf = (env: Record<string, string>): string => env.HOME || homedir()
/** Where authmux keeps the owner's further Claude accounts. */
export const accountsDir = (env: Record<string, string>): string => path.join(homeOf(env), '.claude-accounts')

const quoted = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`
/** What starts Claude Code in a panel. Through cue the profile is always named, and so is what stays off, at least one MCP
 *  server that does not exist: without these cue opens its own menus first, and nobody is at the computer to answer them.
 *  The plain word, not a path: the owner's shell may have a wrapper of its own in front of it. cue hands on what it does not know;
 *  the settings are one word with their name, so that it does not take the path for the words of a task. */
export function claudeWords(launch: Launch, cue: boolean, env: Record<string, string>, settings: string | null = null): string[] {
  const { profile, account } = launch
  const off = (launch.off ?? []).filter((id) => ACCOUNT.test(id))
  if ((profile && !PROFILE.test(profile)) || (account && !ACCOUNT.test(account))) throw new Error('There is no such profile or account.')
  return [
    ...(account ? [`CLAUDE_CONFIG_DIR=${quoted(path.join(accountsDir(env), account))}`] : []),
    ...(cue && profile ? ['cue', 'launch', 'claude', '--cue-profile', profile, ...(off.length ? off : ['none']).flatMap((id) => ['--disable-mcp', id])] : ['claude']),
    ...(settings ? [`--settings=${quoted(settings)}`] : [])
  ]
}

/** The profile and the account in the settings folder Claude Code runs with. */
export function setupOf(configDir: string): Setup {
  const runtime = /\/cue\/runtime\/([^/@]+)(?:@([^/]+))?\/claude\/?$/.exec(configDir)
  // authmux runs each session from a copy of the account's folder: .claude-accounts-sessions/<account>/<session>
  const own = /\/\.claude-accounts(?:\/([^/]+)|-sessions\/([^/]+)\/[^/]+)\/?$/.exec(configDir)
  const [profile, account] = [runtime?.[1], runtime?.[2] ?? own?.[1] ?? own?.[2]]
  return { ...(profile && PROFILE.test(profile) ? { profile } : {}), ...(account && ACCOUNT.test(account) ? { account } : {}) }
}
/** The same of a running process. Only this one variable is taken out of its environment. Linux only. */
export function setupOfProcess(pid: number): Setup {
  try {
    const line = readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').find((l) => l.startsWith('CLAUDE_CONFIG_DIR='))
    return line ? setupOf(line.slice('CLAUDE_CONFIG_DIR='.length)) : {}
  } catch { return {} }
}

const row = (v: unknown): Record<string, unknown> => {
  const r = isObject(v) ? v : {}
  const words = r.command ?? r.label ?? r.title ?? r.branch
  return {
    ...(typeof words === 'string' ? { what: hideSecrets(oneLine(visible(cleanText(words, 4000)))).slice(0, 160) } : {}),
    ...(typeof r.branch === 'string' && r.branch !== words ? { branch: oneLine(visible(cleanText(r.branch, 100))) } : {}),
    ...(typeof r.seconds === 'number' ? { seconds: r.seconds } : {})
  }
}
const rows = (v: unknown): Record<string, unknown>[] => Array.isArray(v) ? v.slice(0, ROWS_MAX).map(row) : []
const count = (v: unknown): number => Array.isArray(v) ? v.length : 0
const gb = (v: unknown): number | null => typeof v === 'number' ? Math.round(v / 1024 ** 3 * 10) / 10 : null
const queue = (v: Record<string, unknown>): Record<string, unknown> => ({ running: rows(v.running), waiting: rows(v.waiting), waitingInAll: count(v.waiting), ...(count(v.held) ? { heldForMemory: count(v.held) } : {}) })

/** `gx queue --json`, as much of it as says something to the owner. */
export function queueFacts(json: unknown): Record<string, unknown> | null {
  if (!isObject(json)) return null
  const server = isObject(json.checkServer) ? json.checkServer : null
  return {
    memoryFreeGb: gb(json.hostAvailableBytes), memoryGb: gb(json.hostTotalBytes), ...queue(json),
    ...(server ? { checkServer: { name: oneLine(visible(cleanText(server.name, 60))), ...(typeof server.places === 'number' ? { places: server.places } : {}), ...queue(server) } } : {})
  }
}

/** The same Programs while the found programs are the same, so that what it has just asked authmux is not asked again. */
export function keepPrograms(env: ProgramsDeps['env']): (found: Omit<ProgramsDeps, 'env'>) => Programs {
  let kept: { found: string; programs: Programs } | null = null
  return ({ gx, cue, authmux }) => {
    const found = JSON.stringify([gx, cue, authmux])
    if (kept?.found !== found) kept = { found, programs: createPrograms({ gx, cue, authmux, env }) }
    return kept.programs
  }
}

export function createPrograms(deps: ProgramsDeps): Programs {
  const { env } = deps
  /** null: not installed, failed, too slow, or no JSON. The rest is still worth showing. */
  const json = (file: string | null, args: string[], cwd = homeOf(env)): Promise<unknown> => file === null ? Promise.resolve(null) : new Promise((resolve) => {
    const child = execFile(file, args, { env, cwd, timeout: TIMEOUT_MS, maxBuffer: 4_000_000, windowsHide: true }, (err, out) => {
      try { resolve(err ? null : JSON.parse(out)) } catch { resolve(null) }
    })
    child.stdin?.on('error', () => undefined)
    child.stdin?.end()
  })
  async function profileOf(folder: string): Promise<string | null> {
    if (!deps.cue) return null
    const found = await json(deps.cue, ['current', '--json'], folder)
    if (found === null) throw new Error('cue did not say which profile this folder has. Try again.')
    return isObject(found) && typeof found.profile === 'string' && PROFILE.test(found.profile) ? found.profile : null
  }
  /** cue keeps the choice by the folder that holds the profile, so the nearest one upwards counts. */
  function switchedOff(folder: string): string[] {
    try {
      const all: unknown = JSON.parse(readFileSync(path.join(env.XDG_CONFIG_HOME || path.join(homeOf(env), '.config'), 'cue', 'mcp-overrides.json'), 'utf8'))
      for (let dir = folder; isObject(all); dir = path.dirname(dir)) {
        const kept = all[dir]
        if (isObject(kept) && Array.isArray(kept.disabled)) return kept.disabled.filter((id): id is string => typeof id === 'string')
        if (dir === path.dirname(dir)) break
      }
    } catch { /* nothing is switched off */ }
    return []
  }
  async function profiles(): Promise<string[]> {
    const all = await json(deps.cue, ['list', '--json'])
    return Array.isArray(all) ? all.flatMap((p) => isObject(p) && typeof p.name === 'string' && PROFILE.test(p.name) ? [p.name] : []) : []
  }
  /** Only those that are signed in. */
  function accounts(): string[] {
    const dir = accountsDir(env)
    try { return readdirSync(dir).filter((n) => ACCOUNT.test(n) && existsSync(path.join(dir, n, '.credentials.json'))).sort() } catch { return [] }
  }
  let listed: { at: number; answer: Promise<unknown> } | null = null
  /** Without authmux only the names. */
  async function accountFacts(): Promise<Account[]> {
    const names = accounts()
    if (!names.length || !deps.authmux) return names.map((name) => ({ name }))
    if (!listed || Date.now() - listed.at >= FACTS_FRESH_MS) listed = { at: Date.now(), answer: json(deps.authmux, ['parallel', '--list', '--json']) }
    const all = await listed.answer
    const data = isObject(all) && isObject(all.data) && Array.isArray(all.data.profiles) ? all.data.profiles.filter(isObject) : []
    return names.map((name) => {
      const known = data.find((p) => p.name === name)
      const same = known?.credentialsDuplicateOf ?? known?.claudeAccountDuplicateOf
      return { name, ...(typeof same === 'string' && ACCOUNT.test(same) ? { sameLoginAs: same } : {}) }
    })
  }
  return {
    profileOf, profiles, accounts, accountFacts,
    async launchOf(folder, { profile, account }) {
      return { profile: profile ?? await profileOf(folder) ?? undefined, account, off: switchedOff(folder) }
    },
    async state(folder) {
      const [checks, merges, profile, claudeAccounts] = await Promise.all([
        json(deps.gx, ['queue', '--json']),
        folder ? json(deps.gx, ['land', '--queue', '--json'], folder) : null,
        folder ? profileOf(folder).catch(() => null) : null,
        accountFacts()
      ])
      return {
        gx: deps.gx ? queueFacts(checks) ?? 'gx did not answer.' : 'gx is not installed.',
        ...(folder && deps.gx ? { merges: Array.isArray(merges) ? rows(merges) : 'gx did not answer.' } : {}),
        ...(folder ? { profile } : {}),
        accounts: claudeAccounts
      }
    },
    async validate({ profile, account }) {
      if (account && !accounts().includes(account)) throw new Error(`There is no such signed-in Claude account. The accounts: ${accounts().join(', ') || 'none'}.`)
      if (!profile) return
      if (!deps.cue) throw new Error('cue is not installed, so no profile can be chosen.')
      const known = await profiles()
      if (!PROFILE.test(profile) || profile.split('+').some((p) => !known.includes(p))) throw new Error('There is no such cue profile. See the profiles with rig_machine.')
    }
  }
}
