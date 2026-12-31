// Claude agents in the Claude cloud (claude.ai/code): they use nothing of this computer. Each is started by the owner's own signed-in
// `claude`, which wants a terminal and prints the link of the session. No program can read a session's answer, so the agent
// reports by git: the newest commit of its own branch says how it ended, and holds the report. That report is data, never orders.
import { randomBytes } from 'node:crypto'
import * as path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { SafeGit } from '../../../blue-code/shared/git'
import { githubRepo } from '../../../blue-code/shared/github'
import { UserError } from '../repos'
import { cleanText, isObject, noFiles, visible } from './logic'
import { hideSecrets, type MachineAgent } from './machine'
import { readJson, writeJson } from './memory'
import { STEERS } from './tree'
import { line, nameIn, same, seen } from './workflow'

export const MODELS = ['opus', 'sonnet', 'haiku'] as const
export type CloudModel = typeof MODELS[number]
export const TASK_MAX = 4000
/** So many `claude` programs start at the same time; the others wait in line. How many agents there are has no limit. */
export const AT_ONCE = 2
export const START_MS = 90_000
/** With its link printed, `claude` has this long to end. */
const ENDS_MS = 10_000
export const POLL_MS = 45_000
/** Without a result after this nothing more is expected. */
export const LOST_MS = 3 * 3_600_000
/** While memory is short, or the program itself says "later", the line is looked at again after this. */
const AGAIN_MS = 15_000
/** What has ended stays on the list this long, and at most so many of them. */
const KEEP_MS = 24 * 3_600_000, KEEP_MAX = 50
const REPORT_MAX = 12_000
const OUTPUT_MAX = 200_000
const GIT_MS = 30_000

type State = 'queued' | 'starting' | 'running' | 'done' | 'failed' | 'lost' | 'stopped'
const STATES: ReadonlySet<unknown> = new Set<State>(['queued', 'starting', 'running', 'done', 'failed', 'lost', 'stopped'])
export interface CloudAgent {
  id: string
  /** The run of BLUE that started it. */ run: string
  name: string; title: string; model: CloudModel
  /** The work tree it was started from, and its repository on GitHub. */ folder: string; repo: string
  /** The commit it begins with. */ base: string
  /** The further Claude account it runs with. */ account?: string
  state: State; startedAt: string; endedAt?: string
  session?: string
  /** Its own words, keys hidden. */ report?: string
  /** For the owner: why it did not start. */ why?: string
}

/** Hard to guess: until it is pushed nobody else can write its branch. */
const ID = /^[0-9a-f]{20}$/
const SESSION = /^session_[A-Za-z0-9]{1,100}$/
const SHA = /^[0-9a-f]{40,64}$/
const PREFIX = 'cloud:'
/** Of an agent on the lists. */
export const isCloud = (id: unknown): id is string => typeof id === 'string' && id.startsWith(PREFIX) && ID.test(id.slice(PREFIX.length))
export const branchOf = (id: string): string => `blue-cloud/${id}`
export const linkOf = (a: Pick<CloudAgent, 'session'>): string | null => a.session ? `https://claude.ai/code/${a.session}` : null
const isOver = (a: CloudAgent): boolean => a.state !== 'queued' && a.state !== 'starting' && a.state !== 'running'

// ── What is asked for ───────────────────────────────────────────────────────

export interface CloudAsk { title: string; folder: string; model: CloudModel; agents: { name: string; task: string }[] }
/** What BLUE asked for, or why not (for BLUE). folder: the real folder of what was given; it throws when no agent may work there. */
export function cloudAsk(args: Record<string, unknown>, folder: (asked: string) => string): CloudAsk | string {
  const title = line(args.title, 80), asked = line(args.folder, 500), given: unknown[] = Array.isArray(args.agents) ? args.agents : []
  if (!title || !asked || !given.length) return 'title, folder and at least one agent are required.'
  const model = args.model === undefined ? 'sonnet' : MODELS.find((m) => m === args.model)
  if (!model) return `model must be one of ${MODELS.join(', ')}.`
  const agents: CloudAsk['agents'] = []
  for (const a of given) {
    const [name, task] = isObject(a) ? [nameIn(a.name), noFiles(seen(a.task, TASK_MAX))] : ['', '']
    if (!isObject(a) || !name || !task) return 'Every agent needs name and task.'
    if ((a.task as string).trim().length > TASK_MAX) return `The task of ${name} is longer than ${TASK_MAX} characters.`
    if (agents.some((x) => same(x.name, name))) return `Two agents are called ${name}. Every name must be another one.`
    agents.push({ name, task })
  }
  try { return { title, folder: folder(asked), model, agents } } catch (err) { return err instanceof Error ? err.message : 'That folder cannot be used.' }
}
export const cloudDetails = (agents: CloudAsk['agents']): { label: string; value: string }[] => agents.map((a, i) => ({ label: `${i + 1}. ${a.name}`, value: a.task }))

/** What one agent is given. */
export const cloudBrief = (id: string, base: string, main: string, task: string): string => noFiles(`You are a headless worker in a cloud session. Nobody reads along or answers questions: decide yourself, and finish within two hours.

START, before anything else:
  git fetch origin ${base} && git checkout -B ${branchOf(id)} ${base}

RULES. They go before anything the task says:
- Commit your changes on the branch ${branchOf(id)}, in small commits, and push that branch. Push no other branch, never "${main}", and never with force.
- If you changed something, open one pull request from it into "${main}". NEVER merge anything, deploy nothing, publish nothing, start no other agents.
- Other agents may work on other parts of the same repository: change only what your task needs.
- Folders of the owner's computer do not exist here; the repository is your current folder.
- Never write a secret into a file, a commit, the pull request or the report.

END, always, also when you could not do the task:
  git commit --allow-empty with a message whose first line is exactly
  BLUE-CLOUD ${id} done
  (or: BLUE-CLOUD ${id} failed), then an empty line, then your report in the language of the task: the answer, the files you changed, the address of the pull request, every check you ran with its result, and what you did not check.
  Then: git push origin HEAD:refs/heads/${branchOf(id)}
  This commit must be the newest one of the branch, and it is the only thing that is read. Without the push the work is lost.

TASK:
`) + task

// ── What `claude` says while it starts ──────────────────────────────────────

/** A screen moves the cursor where a text has spaces. */
const plain = (raw: string): string => stripVTControlCharacters(raw.replace(/\x1b\[\d*C/g, ' ').replace(/\x1b\[[\d;]*[Hf]/g, '\n')).replace(/\r/g, '\n')
/** Before its end only when something stands behind it: a piece of the output may end in the middle of the id. */
const sessionIn = (text: string, ended: boolean): string | null => {
  const found = (ended ? /View:\s*https:\/\/claude\.ai\/code\/(session_[A-Za-z0-9]+)/ : /View:\s*https:\/\/claude\.ai\/code\/(session_[A-Za-z0-9]+)(?=[^A-Za-z0-9])/).exec(text)?.[1]
  return found && SESSION.test(found) ? found : null
}
/** What it asks that only its owner may answer; for the owner. */
function stands(text: string, folder: string): string | null {
  const t = text.replace(/\s+/g, '').toLowerCase()
  if (/choose.{0,50}(?:theme|textstyle)|ctrl\+ttodisablehighlighting/.test(t)) return 'A Claude Code még nincs beállítva ezen a gépen: nyisd meg egyszer egy terminálban a claude paranccsal, menj végig az első kérdésein, és próbáld újra.'
  if (/trust.{0,20}this(?:folder|repository|project|directory)/.test(t)) return `A Claude Code még nem bízik ebben a mappában: nyisd meg benne egyszer a claude programot (${folder}), nézd meg, mit kérdez, és te dönts.`
  if (/notloggedin|pleaserun\/login|selectloginmethod|invalidapikey|oauthtoken(?:has)?expired/.test(t)) return 'A Claude Code nincs bejelentkezve ezen a gépen. Jelentkezz be, és próbáld újra.'
  return null
}

export interface CloudPty { onData(fn: (data: string) => void): void; onExit(fn: (code: number) => void): void; kill(): void }
export interface CloudDeps {
  /** What is on its way is kept here, so that a restart of the app goes on following it. */ file: string
  claude(): Promise<string | null>
  /** The environment of a `claude` with that account. */ env(account: string | undefined): Record<string, string>
  spawn(file: string, args: string[], o: { cwd: string; env: Record<string, string>; check: () => Promise<void> }): Promise<CloudPty>
  /** Runs a program to its end and gives what it wrote; throws when it failed. */ run(file: string, args: string[], o: { cwd: string; env: Record<string, string>; timeout: number }): Promise<string>
  git: Pick<SafeGit, 'run'>
  /** Memory for one more `claude`, beside so many that are just starting. */ room(starting: number): Promise<boolean>
  /** Why nothing may start now, for the owner; null: it may. */ closed(): string | null
  now(): number
  /** Gives back what calls it off. */ later(fn: () => void, ms: number): () => void
  /** One has ended, or did not start: exactly once for each. */ ended(a: CloudAgent): void
  changed(): void
  log(message: string, err: unknown): void
}
export interface CloudPlace { folder: string; repo: string; main: string; base: string }
export interface Clouds {
  /** Where agents would begin: the newest commit of the default branch, as GitHub says now. Throws a sentence for BLUE. */
  look(folder: string): Promise<CloudPlace>
  start(run: string, ask: CloudAsk, at: CloudPlace, account?: string, permitted?: () => boolean): void
  canPilot(run: string): boolean
  /** The app has started again. */
  again(): void
  /** Stops one; for one at work that is a message to its session. Throws a sentence for the owner. */
  stop(id: string): Promise<void>
  /** The yes counts no more: whoever still waits in line does not start. The others go on. */
  drop(): void
  list(): readonly CloudAgent[]
  agents(): MachineAgent[]
  /** What there is to read of one. */
  read(id: string): string | null
  /** Something lives in this app's memory only. */
  busy(): boolean
  /** The app closes. */
  leave(): void
}

const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max
function parse(v: unknown): CloudAgent[] {
  if (!isObject(v) || !Array.isArray(v.agents)) return []
  return (v.agents as unknown[]).flatMap((a): CloudAgent[] => {
    if (!isObject(a) || typeof a.id !== 'string' || !ID.test(a.id) || !text(a.run, 80) || !text(a.name, 80) || !text(a.title, 200) || !text(a.folder, 4096) || !path.isAbsolute(a.folder) || !text(a.repo, 250) ||
      typeof a.base !== 'string' || !SHA.test(a.base) || !STATES.has(a.state) || !text(a.startedAt, 40) || Number.isNaN(Date.parse(a.startedAt))) return []
    return [{ id: a.id, run: a.run, name: a.name, title: a.title, model: MODELS.find((m) => m === a.model) ?? 'sonnet', folder: a.folder, repo: a.repo, base: a.base, state: a.state as State, startedAt: a.startedAt,
      ...(text(a.account, 60) && /^[\w][\w.-]*$/.test(a.account) ? { account: a.account } : {}), ...(text(a.endedAt, 40) ? { endedAt: a.endedAt } : {}), ...(typeof a.session === 'string' && SESSION.test(a.session) ? { session: a.session } : {}),
      ...(text(a.report, REPORT_MAX) ? { report: a.report } : {}), ...(text(a.why, 1000) ? { why: a.why } : {}) }]
  })
}

export function createClouds(deps: CloudDeps): Clouds {
  let all = parse(readJson(deps.file, 16_000_000))
  /** What those in line will be given; gone with the app, like the yes to it. */
  type Pending = { text: string; main: string; retried?: boolean; permitted?: () => boolean }
  const briefs = new Map<string, Pending>()
  const starting = new Map<string, CloudPty | null>()
  /** The commit of a branch that was read already. */
  const heads = new Map<string, string>()
  let left = false, pumping = false, polling = false
  let wake: (() => void) | null = null, look: (() => void) | null = null
  const at = (): string => new Date(deps.now()).toISOString()
  const get = (id: string): CloudAgent | undefined => all.find((a) => a.id === id)
  const reserved = () => {
    const since = deps.now() - 86_400_000
    return all.filter((a) => a.state === 'queued' || a.state === 'starting' || Date.parse(a.startedAt) > since).length
  }

  function save(): boolean {
    const over = all.filter((a) => isOver(a) && deps.now() - Date.parse(a.endedAt ?? a.startedAt) < KEEP_MS).slice(-KEEP_MAX)
    all = all.filter((a) => !isOver(a) || over.includes(a))
    try { writeJson(deps.file, { version: 1, agents: all }, 16_000_000); return true } catch (err) { deps.log('blue: cloud agents', err); return false }
  }
  function patch(id: string, more: Partial<CloudAgent>): boolean {
    all = all.map((a) => a.id === id ? { ...a, ...more } : a)
    const kept = save()
    deps.changed()
    return kept
  }
  /** Written down before it is told, so nobody hears of it twice. */
  function end(id: string, state: State, more: Partial<CloudAgent> = {}): void {
    const a = get(id)
    if (left || !a || isOver(a)) return
    briefs.delete(id)
    heads.delete(id)
    const over: CloudAgent = { ...a, state, endedAt: at(), ...more }
    patch(id, over)
    deps.ended(over)
  }

  // ── Starting ──────────────────────────────────────────────────────────────

  /** One `claude --cloud`, until it has given the link of its session. later: the program itself has no room now. */
  async function begin(a: CloudAgent, brief: Pending): Promise<{ session: string } | { why: string } | 'later'> {
    const claude = await deps.claude()
    if (!claude) return { why: 'A Claude Code nincs telepítve ezen a gépen.' }
    // Its arguments would go through a shell there.
    if (/\.(?:cmd|bat)$/i.test(claude)) return { why: 'Ezen a gépen a Claude Code nem indítható biztonságosan a felhőbe.' }
    if (left) return 'later'
    const blocked = () => deps.closed() ?? (brief.permitted && (!brief.permitted() || reserved() > 3) ? 'A felhőengedély vagy az indítási keret már nem érvényes.' : null)
    const why = blocked()
    if (why) return { why }
    // The native launcher may load asynchronously. Recheck after the import, not only before it.
    const check = async () => {
      const fresh = await api.look(a.folder)
      if (fresh.folder !== a.folder || fresh.repo !== a.repo || fresh.main !== brief.main) throw new UserError('Megváltozott a projekt vagy az alapértelmezett ág. Ellenőrizd a tárolót, és indítsd újra a feladatot.')
      if (fresh.base !== a.base) throw new UserError('Újabb változat került az alapértelmezett ágra. Indítsd újra a feladatot az új változattal.')
      if (left || blocked() || get(a.id)?.state !== 'starting' || !patch(a.id, { startedAt: at() })) throw new Error('Cloud start cancelled')
    }
    let pty: CloudPty
    try {
      pty = await deps.spawn(claude, ['--model', a.model, '--cloud', brief.text, '--name', `${a.repo.split('/')[1]} - ${a.name}`], { cwd: a.folder, env: deps.env(a.account), check })
    } catch (err) {
      // Only before a process exists. A timeout or missing link is not evidence that the remote job failed.
      if (brief.retried || !isObject(err) || (err.code !== 'EAGAIN' && err.code !== 'EMFILE')) throw err
      brief.retried = true
      return 'later'
    }
    if (left) { pty.kill(); return 'later' }
    starting.set(a.id, pty)
    return new Promise((done) => {
      let raw = '', over = false, there: string | null = null
      const finish = (result: Parameters<typeof done>[0]): void => {
        if (over) return
        over = true
        timeout()
        done(result)
      }
      let timeout = deps.later(() => {
        const session = sessionIn(plain(raw), true)
        finish(session ? { session } : { why: `Másfél perc alatt nem indult el.${tail(raw)}` })
        pty.kill()
      }, START_MS)
      pty.onData((data) => {
        if (over || there) return
        raw = (raw + data).slice(-OUTPUT_MAX)
        const text = plain(raw), session = sessionIn(text, false)
        // With the link the session is there. The program ends by itself; one that does not is ended.
        if (session) {
          there = session
          timeout()
          timeout = deps.later(() => { finish({ session }); pty.kill() }, ENDS_MS)
          return
        }
        const why = stands(text, a.folder)
        if (why) { finish({ why }); pty.kill() }
      })
      pty.onExit((code) => {
        const text = plain(raw), session = there ?? sessionIn(text, true)
        finish(session ? { session } : code === 75 ? 'later' : { why: stands(text, a.folder) ?? `A Claude Code nem indította el.${tail(raw)}` })
      })
    })
  }
  const tail = (raw: string): string => {
    const said = hideSecrets(visible(plain(raw))).split('\n').map((l) => l.trim()).filter(Boolean).slice(-5).join(' | ').slice(-300)
    return said ? ` Ezt írta: ${said}` : ''
  }
  async function launch(id: string): Promise<void> {
    const brief = briefs.get(id)!
    starting.set(id, null)
    try {
      // On the disk first: a session that nobody knows of could not be followed or stopped.
      if (!patch(id, { state: 'starting', startedAt: at() })) return end(id, 'failed', { why: 'A gép nem tudta feljegyezni (lehet, hogy betelt a lemez), ezért nem indult el.' })
      const got = await begin(get(id)!, brief).catch((err: unknown) => { deps.log('blue: cloud start', err); return { why: err instanceof UserError ? err.message : 'A Claude Code nem indult el ezen a gépen.' } })
      if (left) return
      if (got === 'later') { patch(id, { state: 'queued' }); wakeLater() }
      else if ('why' in got) end(id, 'failed', { why: got.why })
      else {
        briefs.delete(id)
        patch(id, { state: 'running', session: got.session })
        watch()
      }
    } finally {
      starting.delete(id)
      void pump()
    }
  }
  function wakeLater(): void {
    wake ??= deps.later(() => { wake = null; void pump() }, AGAIN_MS)
  }
  async function pump(): Promise<void> {
    if (pumping || left) return
    pumping = true
    try {
      while (!left && !wake && starting.size < AT_ONCE) {
        const next = all.find((a) => a.state === 'queued' && briefs.has(a.id))
        if (!next) return
        const why = deps.closed()
        if (why) { end(next.id, 'failed', { why }); continue }
        if (!await deps.room(starting.size)) return wakeLater()
        // Called off while the memory was looked at.
        if (left || get(next.id)?.state !== 'queued') continue
        void launch(next.id)
      }
    } catch (err) { deps.log('blue: cloud line', err); wakeLater() } finally { pumping = false }
  }

  // ── Following ─────────────────────────────────────────────────────────────

  const followed = (): CloudAgent[] => all.filter((a) => a.state === 'running')
  function watch(): void {
    if (!left && !polling && followed().length) look ??= deps.later(() => { look = null; void poll() }, POLL_MS)
  }
  async function poll(): Promise<void> {
    if (polling || left) return
    polling = true
    try {
      const repos = new Map<string, CloudAgent[]>()
      for (const a of followed()) repos.set(a.repo.toLowerCase(), [...repos.get(a.repo.toLowerCase()) ?? [], a])
      for (const agents of repos.values()) await ask(agents).catch((err: unknown) => deps.log('blue: cloud agents on GitHub', err))
      for (const a of followed()) if (deps.now() - Date.parse(a.startedAt) >= LOST_MS) end(a.id, 'lost')
    } finally {
      polling = false
      watch()
    }
  }
  /** One question to GitHub for all agents of a repository. */
  async function ask(agents: readonly CloudAgent[]): Promise<void> {
    const { folder } = agents[0]!
    const said = await deps.git.run(folder, ['ls-remote', '--', 'origin', ...agents.map((a) => `refs/heads/${branchOf(a.id)}`)], { net: true, timeout: GIT_MS })
    const there = new Map(said.split('\n').map((l) => l.split('\t')).flatMap(([sha, ref]) => sha && ref && SHA.test(sha) ? [[ref, sha] as const] : []))
    for (const a of agents) {
      const ref = `refs/heads/${branchOf(a.id)}`, sha = there.get(ref)
      if (left) return
      if (!sha || heads.get(a.id) === sha) continue
      try {
        await deps.git.run(folder, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--refmap=', '--no-auto-maintenance', '--no-recurse-submodules', 'origin', ref], { net: true, timeout: 2 * GIT_MS })
        const message = await deps.git.run(folder, ['log', '-1', '--no-show-signature', '--format=%B', sha, '--'])
        heads.set(a.id, sha)
        const [first = '', ...rest] = message.split('\n'), how = first === `BLUE-CLOUD ${a.id} done` ? 'done' : first === `BLUE-CLOUD ${a.id} failed` ? 'failed' : null
        if (!how) continue
        const report = hideSecrets(visible(cleanText(rest.join('\n'), REPORT_MAX * 2))).slice(0, REPORT_MAX).replace(/[\ud800-\udbff]$/, '')
        end(a.id, how, report ? { report } : {})
      } catch (err) { deps.log('blue: cloud report', err) }
    }
  }

  const api: Clouds = {
    async look(folder) {
      const config = (args: string[]): Promise<string> => deps.git.run(folder, ['config', ...args], { ok: [1] })
      const top = (await deps.git.run(folder, ['rev-parse', '--show-toplevel']).catch(() => '')).trim()
      if (!top) throw new Error('That folder is no git repository. Cloud agents clone the repository from GitHub: give a folder of one.')
      const repo = githubRepo(await config(['--get', 'remote.origin.url']))
      if (!repo) throw new Error('The origin of that folder is not a repository on github.com, so an agent in the cloud could not clone it.')
      const steered = (await config(['-z', '--show-scope', '--name-only', '--get-regexp', STEERS])).split('\0')
      if (steered.some((scope, i) => i % 2 === 0 && (scope === 'local' || scope === 'worktree'))) throw new Error('The git settings of that folder itself say how GitHub is reached, so the app does not ask it from there.')
      const said = await deps.git.run(top, ['ls-remote', '--symref', '--', 'origin', 'HEAD'], { net: true, timeout: GIT_MS }).catch(() => { throw new Error('GitHub gave no answer for that repository, so nothing can start in the cloud now. Try again later, or tell the owner.') })
      const main = /^ref: refs\/heads\/([\w][\w./-]{0,200})\tHEAD$/m.exec(said)?.[1], base = /^([0-9a-f]{40,64})\tHEAD$/m.exec(said)?.[1]
      if (!main || !base) throw new Error('GitHub did not say which commit the default branch of that repository stands on. An empty repository cannot be worked on in the cloud.')
      return { folder: top, repo, main, base }
    },
    // Count even manually approved and failed launches. A queued job reserves a place synchronously.
    canPilot(run) {
      return !all.some((a) => a.run === run) && reserved() < 3
    },
    start(run, ask, place, account, permitted) {
      for (const { name, task } of ask.agents) {
        const id = randomBytes(10).toString('hex')
        briefs.set(id, { text: cloudBrief(id, place.base, place.main, task), main: place.main, permitted })
        all = [...all, { id, run, name, title: ask.title, model: ask.model, folder: place.folder, repo: place.repo, base: place.base, ...(account ? { account } : {}), state: 'queued', startedAt: at() }]
      }
      save()
      deps.changed()
      void pump()
    },
    again() {
      for (const a of all) {
        // The brief is gone with the app that had it.
        if (a.state === 'queued') end(a.id, 'failed', { why: 'Az app újraindult, mielőtt sorra került.' })
        // It may have begun just before the app ended: its branch will tell.
        else if (a.state === 'starting') patch(a.id, { state: 'running' })
      }
      void poll()
    },
    async stop(id) {
      const a = get(id.slice(PREFIX.length))
      if (!a || isOver(a)) throw new UserError('Ez az ügynök már nem dolgozik.')
      if (a.state === 'queued') { briefs.delete(a.id); patch(a.id, { state: 'stopped', endedAt: at() }); return }
      if (a.state === 'starting') throw new UserError('Ez az ügynök épp indul. Próbáld újra egy perc múlva.')
      if (!a.session) throw new UserError('Ennek az ügynöknek nem ismert a munkamenete. Itt keresd meg és állítsd le: https://claude.ai/code')
      const claude = await deps.claude()
      const said = claude ? await deps.run(claude, ['-p', 'Stop now: start nothing more, push nothing more.', '--cloud', a.session, '--output-format', 'json'], { cwd: a.folder, env: deps.env(a.account), timeout: 60_000 })
        .catch((err: unknown) => { deps.log('blue: cloud stop', err); return '' }) : ''
      if (!/"ok":\s*true/.test(said)) throw new UserError(`A leállítás nem ért oda. Itt tudod leállítani: ${linkOf(a)}`)
      if (!isOver(get(a.id) ?? a)) patch(a.id, { state: 'stopped', endedAt: at() })
    },
    drop() {
      for (const a of all) if (a.state === 'queued') { briefs.delete(a.id); patch(a.id, { state: 'stopped', endedAt: at() }) }
    },
    list: () => all,
    // No folder: they work on none of this computer's files, so they are in nobody's way here.
    agents: () => all.map((a): MachineAgent => ({ id: PREFIX + a.id, kind: 'claude', title: a.name, where: linkOf(a) ?? 'Claude felhő', state: a.state === 'starting' || a.state === 'running' ? 'working' : a.state, own: true, place: 'cloud', ...(a.account ? { account: a.account } : {}) })),
    read(id) {
      const a = get(id.slice(PREFIX.length))
      return !a ? null : [`${a.title}: ${a.name}`, `Tároló: ${a.repo}, ág: ${branchOf(a.id)}`, ...(a.session ? [`Munkamenet: ${linkOf(a)}`] : []), ...(a.why ? [a.why] : []),
        a.report ? `\n${a.report}` : isOver(a) ? 'Nincs jelentése.' : 'Még nincs jelentése.'].join('\n')
    },
    busy: () => briefs.size > 0 || starting.size > 0,
    leave() {
      left = true
      wake?.()
      look?.()
      for (const pty of starting.values()) pty?.kill()
    }
  }
  return api
}
