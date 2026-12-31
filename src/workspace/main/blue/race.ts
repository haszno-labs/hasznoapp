// One task of the owner for two agents, each in a work tree of its own from the same commit. The app measures, BLUE may recommend, and
// only the owner chooses. Nothing is merged here. What agents, logs and repositories say is data: none of it decides anything.
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { rm, realpath, stat } from 'node:fs/promises'
import * as path from 'node:path'
import type { BlueCheck, BlueRace, BlueRaceCard, BlueRaceSide, BlueRaceView } from '../../types'
import { UserError } from '../repos'
import type { ChatItem } from './chat'
import type { CheckMark, Checked } from './check'
import { createSafeGit } from './collide'
import { projectId } from './far'
import type { MayStart } from './limits'
import { cleanText, isObject, oneLine, visible } from './logic'
import { hideSecrets, type Machine, type MachineAgent } from './machine'
import { readJson, writeJson } from './memory'
import { count, createMeter, Growing, type Meter } from './spent'
import { createStuck } from './stuck'
import type { createTrees, MadeTree } from './tree'
import { walk } from './walk'
import { noTree, placeIn, workName, type createWork } from './work'

type Kind = 'claude' | 'codex'
type SideId = 'a' | 'b'
const IDS = ['a', 'b'] as const
const FILE_MAX = 5_000_000
/** The oldest are forgotten past this many; their work trees stay among the pieces of work. */
const RACES_MAX = 30
const LOOK_MS = 15_000
/** At rest for so long it has finished: a screen in motion can look like rest for a moment. */
const REST_MS = 4000
/** A check that is still open on GitHub is looked at again after this. */
const CHECK_MS = 60_000
const CARD_MS = 60 * 60_000
const CARDS_MAX = 20
const NAMED_MAX = 200
export const TWICE = 'Két ügynök dolgozik ugyanazon a feladaton, ezért ez nagyjából kétszer annyit használ a keretedből, mint egy.'
/** Neither is told of the other: it would work against it, or lean on it. */
const HOW = 'Dolgozz önállóan ebben a munkafában. A kész munkát commitold ezen az ágon, de ne tölts fel semmit, és ne nyiss pull requestet. A végén írd le röviden, mit változtattál.'

type Usage = NonNullable<BlueRaceSide['tokens']>
type TestResult = NonNullable<BlueRaceSide['test']>
/** What is kept of one side. startedAt null: its agent has not been opened. */
interface Side {
  kind: Kind; tree: MadeTree | null; mark: CheckMark | null; startedAt: number | null; endedAt: number | null
  /** The end was not seen by anyone, so its time is not known. */ untimed?: true
  /** Its panel went away before it had come to rest. */ cut?: true
  /** Why its agent did not start, for the owner. */ failed?: string
  deleted?: true; logs: string[]; check: BlueCheck | null; checked?: { key: string; at: number }
  test: TestResult | null; tokens: Usage | null; facts: { files: number; added: number; removed: number } | null
}
interface Race { id: string; at: number; task: string; name: string; repo: string; base: string; sides: Record<SideId, Side>; winner: SideId | null; advice: { side: SideId; reason: string } | null }
interface Card { at: number; project: string; task: string; kinds: [Kind, Kind] }

export interface RaceDeps {
  git: string
  env: NodeJS.ProcessEnv
  /** The app's own list of the races, and the folder in which what they used is counted. */
  file: string
  dir: string
  trees: Pick<ReturnType<typeof createTrees>, 'create' | 'remove' | 'unsaid'>
  works: Pick<ReturnType<typeof createWork>, 'stand' | 'open' | 'list' | 'find' | 'clear'>
  projects(): Promise<{ name: string; path: string }[]>
  hasCodex(): Promise<boolean>
  /** pending: so many others are about to start with it. */
  room(program: Kind, pending: number): Promise<MayStart>
  check: { mark(folder: string): Promise<CheckMark | null>; check(mark: CheckMark | null): Promise<Checked> }
  /** The conversation of an agent, and the files it is written in. */
  chat(a: MachineAgent): Promise<{ items: readonly ChatItem[] }>
  files(a: MachineAgent): Promise<{ file: string }[]>
  /** The folders of the app's own terminals. */
  terminals(): string[]
  /** Null while the owner's switch for the computer is off. */
  machine(): Promise<Machine | null>
  /** Both have come to an end. */
  over(race: { name: string; offered: number }): void
  log(message: string, err?: unknown): void
  now?: () => number
}
export interface Races {
  /** The card before the start. Nothing is made yet. */
  plan(o: { project?: unknown; task?: unknown }): Promise<BlueRaceCard>
  /** The owner's yes to that card; it holds once. */
  start(card: unknown, m: Machine, alive: () => boolean): Promise<void>
  view(m: Machine): Promise<BlueRaceView>
  /** The owner's choice. It only says which branch is kept: nothing is merged, and the other one stays. */
  choose(race: unknown, side: unknown, m: Machine): Promise<void>
  /** Deletes the work tree and the branch that was not chosen. seen: what the owner has read would go with it. */
  remove(race: unknown, side: unknown, m: Machine, alive: () => boolean, seen?: unknown): Promise<{ removed: boolean; text: string; seen?: string; names?: string[] }>
  /** Takes it off the list; branches and work trees stay. */
  forget(race: unknown): Promise<void>
  /** For BLUE: a word for one side, with the reason. It chooses nothing. */
  recommend(race: unknown, side: unknown, reason: unknown, m: Machine): Promise<string>
  dispose(): void
}

const short = (v: unknown, max: number): string => oneLine(visible(cleanText(v, max)))
const inside = (folder: string, top: string): boolean => folder === top || folder.startsWith(top + path.sep)
const real = (folder: string): Promise<string> => realpath(folder).catch(() => path.resolve(folder))

const TEST = /^(?:\w+=\S*\s+)*(?:(?:npm|pnpm|yarn|bun)\s+(?:-\S+\s+)*(?:run\s+)?test(?::\S+)?|node\s+(?:\S+\s+)*--test|(?:npx\s+|bunx\s+|yarn\s+|pnpm\s+(?:exec\s+)?)?(?:vitest|jest|mocha|playwright\s+test)|(?:python3?\s+-m\s+)?pytest|cargo\s+test|go\s+test|make\s+(?:test|check)|(?:\.\/)?gradlew?\s+test|mvn\s+test|composer\s+test|(?:\.\/)?(?:vendor\/bin\/)?phpunit|dotnet\s+test|blue\s+test)(?:\s|$)/
/** A command whose exit code is that of its tests. With a pipe, a ; or an || it is somebody else's, so it proves nothing. */
export function isTest(command: string): boolean {
  const plain = command.trim().replace(/\s2>&1(?=\s|$)/g, '')
  if (plain.length > 500 || /[|;`\n]|\$\(|--(?:help|version|list)\b/.test(plain) || /(?:^|[^&])&(?:[^&]|$)/.test(plain)) return false
  const parts = plain.split('&&').map((p) => p.trim())
  return TEST.test(parts.at(-1)!) && parts.slice(0, -1).every((p) => /^cd\s/.test(p))
}
/** The last test it ran to the end, by the exit code its own record holds. Its words about tests count for nothing. */
export function testOf(items: readonly ChatItem[]): TestResult | null {
  let test: TestResult | null = null
  for (const i of items) {
    if (i.kind !== 'tool') continue
    if (i.state !== 'working' && i.input && isTest(i.input)) test = { ok: i.state === 'done', command: short(hideSecrets(i.input), 120) }
    else if (test && i.state === 'done' && i.added !== undefined) (test as TestResult).stale = true
  }
  return test
}

/** Codex writes the sum of the whole conversation again and again: the last one counts. What came from its cache is in its input too. */
class CodexLog {
  private last: Usage | null = null
  private readonly file: Growing
  constructor(file: string) {
    this.file = new Growing(file, (line) => {
      if (!line.includes('"token_count"')) return
      let v: unknown
      try { v = JSON.parse(line) } catch { return }
      const info = isObject(v) && isObject(v.payload) && v.payload.type === 'token_count' ? v.payload.info : null
      const sum = isObject(info) ? info.total_token_usage : null
      if (!isObject(sum)) return
      const cache = count(sum.cached_input_tokens)
      this.last = { input: Math.max(0, count(sum.input_tokens) - cache), output: count(sum.output_tokens), cache }
    }, () => { this.last = null })
  }
  async read(): Promise<Usage | null> { return await this.file.read() ? this.last : null }
}

const isSide = (v: unknown): v is Side => isObject(v) && (v.kind === 'claude' || v.kind === 'codex') && Array.isArray(v.logs) && (v.tree === null || (isObject(v.tree) && ['path', 'branch', 'root', 'common'].every((k) => typeof (v.tree as Record<string, unknown>)[k] === 'string')))
const isRace = (v: unknown): v is Race => isObject(v) && ['id', 'task', 'name', 'repo', 'base'].every((k) => typeof v[k] === 'string') && typeof v.at === 'number' && isObject(v.sides) && isSide(v.sides.a) && isSide(v.sides.b)
const newSide = (kind: Kind): Side => ({ kind, tree: null, mark: null, startedAt: null, endedAt: null, logs: [], check: null, test: null, tokens: null, facts: null })

export function createRaces(deps: RaceDeps): Races {
  const now = deps.now ?? Date.now
  const git = createSafeGit(deps)
  const cards = new Map<string, Card>()
  const stuck = createStuck()
  const meters = new Map<string, Meter>(), codexLogs = new Map<string, CodexLog>()
  /** By side: since when it rests, and what its panel does now. */
  const resting = new Map<string, number>(), live = new Map<string, 'working' | 'waiting' | 'stuck'>()
  /** Sides whose agent is being opened by this app now. */
  const opening = new Set<string>()
  /** Sides nobody has looked at since the app started: they may have ended at any time before. */
  const unseen = new Set<string>()
  let races: Race[] = []
  /** The damaged list could not be put aside: writing over it would lose it. */
  let locked = false
  let disposed = false
  try {
    const v = readJson(deps.file, FILE_MAX)
    if (Array.isArray(v)) races = v.filter(isRace)
    // The next save would write over what could not be read.
    if (existsSync(deps.file) && (!Array.isArray(v) || v.length !== races.length)) {
      const aside = `${deps.file}.damaged-${now()}`
      locked = true
      renameSync(deps.file, aside)
      locked = false
      deps.log(`blue: races: damaged, kept as ${path.basename(aside)}`)
      if (races.length) writeJson(deps.file, races, FILE_MAX)
    }
  } catch (err) { deps.log('blue: races', err) }
  const key = (r: Race, s: SideId): string => `${r.id}-${s}`
  for (const r of races) for (const s of IDS) {
    const side = r.sides[s]
    if (side.startedAt !== null) { if (side.endedAt === null) unseen.add(key(r, s)) } else side.failed ??= 'Az app közben leállt, ezért ez az ügynök nem indult el.'
  }
  const save = (): void => { if (!disposed && !locked) { mkdirSync(path.dirname(deps.file), { recursive: true }); writeJson(deps.file, races, FILE_MAX) } }
  const isOver = (s: Side): boolean => !!s.failed || !!s.deleted || s.endedAt !== null
  /** Whatever became of its agent: work that is there can be chosen. */
  const offered = (s: Side): boolean => !s.deleted && !s.failed && s.endedAt !== null && !!s.tree && (s.check?.files ?? 0) > 0

  const find = (id: unknown): Race => {
    const race = races.find((r) => r.id === id)
    if (!race) throw new UserError('Ez a verseny már nincs a listában.')
    return race
  }
  const sideOf = (id: unknown): SideId => {
    if (id !== 'a' && id !== 'b') throw new UserError('Hibás kérés.')
    return id
  }

  // ── Before the start ────────────────────────────────────────────────────

  /** Room for both or for none: one alone would be no race. */
  async function roomForTwo(kinds: readonly [Kind, Kind]): Promise<void> {
    for (const [i, kind] of kinds.entries()) {
      const room = await deps.room(kind, i)
      if (!room.ok) throw new UserError(`Most nincs hely két ügynöknek, ezért egyik sem indult el. ${room.reason}`)
    }
  }
  async function placeOf(project: unknown): Promise<{ name: string; path: string }> {
    const found = (await deps.projects()).find((p) => projectId(p.path) === project)
    if (!found) throw new UserError('Ez a projekt már nincs az appban.')
    const stand = await deps.works.stand(found.path)
    if (!stand) throw new UserError('Ebben a projektben nem indítható verseny: nincs gitben, vagy még nincs benne commit.')
    const never = noTree(stand)
    if (never) throw new UserError(`${never.text} Itt ezért nem indítható verseny.`)
    return found
  }
  async function plan(o: { project?: unknown; task?: unknown }): Promise<BlueRaceCard> {
    const task = visible(cleanText(o.task, 4000))
    if (!task) throw new UserError('Írd le, mi legyen a feladat.')
    const project = await placeOf(o.project)
    const codex = await deps.hasCodex()
    const kinds: [Kind, Kind] = ['claude', codex ? 'codex' : 'claude']
    await roomForTwo(kinds)
    const dirty = (await deps.works.stand(project.path))?.dirty
    for (const [id, c] of cards) if (now() - c.at > CARD_MS || cards.size >= CARDS_MAX) cards.delete(id)
    const id = randomUUID()
    cards.set(id, { at: now(), project: project.path, task, kinds })
    return { id, task, project: short(project.name, 80), kinds, text: [
      TWICE,
      codex ? '' : 'A gépeden nincs Codex, ezért két Claude Code indul.',
      'Mindkettő saját munkafát kap ugyanabból a commitból, és egyik sem tud a másikról. A végén te választasz; magától semmi nem kerül be a projektbe.',
      dirty ? 'A projektben van olyan módosítás, amely nincs commitolva: az ott marad, az új munkafákba nem kerül be.' : ''
    ].filter(Boolean).join(' ') }
  }

  // ── The start ───────────────────────────────────────────────────────────

  async function start(cardId: unknown, m: Machine, alive: () => boolean): Promise<void> {
    const card = typeof cardId === 'string' ? cards.get(cardId) : undefined
    // Two quick clicks are one yes.
    if (card) cards.delete(cardId as string)
    if (!card || now() - card.at > CARD_MS) throw new UserError('Ez a kérés már nem érvényes. Indítsd újra a versenyt.')
    const project = await placeOf(projectId(card.project))
    if (card.kinds.includes('codex') && !await deps.hasCodex()) throw new UserError('A Codex közben eltűnt a gépedről, ezért nem indult el semmi. Indítsd újra a versenyt.')
    await roomForTwo(card.kinds)
    if (locked) throw new UserError(`A versenyek listája megsérült, és nem sikerült félretenni, ezért új verseny most nem indul: ${deps.file}. Tedd arrébb ezt a fájlt, és indítsd újra az appot.`)
    const STOPPED = 'Közben kikapcsoltad a gép elérését, ezért nem indult el.'
    if (!alive()) throw new UserError(STOPPED)
    const name = workName(card.task), made: MadeTree[] = []
    try {
      const first = await deps.trees.create(project.path, name, undefined, card.kinds[0], true)
      made.push(first)
      // Begun on the first one, which nobody has touched yet: a fetch between the two cannot part them.
      made.push(await deps.trees.create(project.path, name, { path: first.path, branch: first.branch }, card.kinds[1], true))
      if (!first.base || made[1]!.base !== first.base) throw new Error('The two work trees do not begin at the same commit.')
      if (!alive()) throw new UserError(STOPPED)
    } catch (err) {
      for (const t of made) await deps.works.clear(t.path, m).catch((e: unknown) => deps.log('blue: race tree', e))
      if (err instanceof UserError) throw err
      deps.log('blue: race', err)
      throw new UserError('Nem sikerült két egyforma munkafát készíteni, ezért egyik ügynök sem indult el.')
    }
    const race: Race = { id: randomUUID(), at: now(), task: card.task, name, repo: short(path.basename(made[0]!.root), 80), base: made[0]!.base!, sides: { a: newSide(card.kinds[0]), b: newSide(card.kinds[1]) }, winner: null, advice: null }
    for (const [i, s] of IDS.entries()) {
      race.sides[s].tree = made[i]!
      race.sides[s].mark = await deps.check.mark(made[i]!.path)
      opening.add(key(race, s))
    }
    const before = races
    races = [...races, race].slice(-RACES_MAX)
    // Before anyone works: after a crash the owner still sees both. What cannot be written down does not start.
    try { save() } catch (err) {
      races = before
      for (const s of IDS) opening.delete(key(race, s))
      for (const t of made) await deps.works.clear(t.path, m).catch((e: unknown) => deps.log('blue: race tree', e))
      deps.log('blue: races', err)
      throw new UserError('Nem sikerült elmenteni a verseny adatait, ezért egyik ügynök sem indult el.')
    }
    // One may stand before a question of its own for an hour; the other does not wait for it.
    for (const s of IDS) void open(race, s, project.path, m, alive)
  }
  async function open(race: Race, s: SideId, from: string, m: Machine, alive: () => boolean): Promise<void> {
    const side = race.sides[s], tree = side.tree!
    try {
      side.startedAt = now()
      save()
      await deps.works.open(m, { kind: side.kind, folder: placeIn(tree), name: race.name, task: `${race.task}\n\n${HOW}`, from, owners: true }, alive, () => { live.set(key(race, s), 'waiting') })
      side.startedAt = now()
    } catch (err) {
      deps.log('blue: race agent', err)
      // A panel that stayed open may still get its task there, so its side is looked at like any other.
      const there = await agentIn(await m.list().catch(() => []), tree)
      if (!there) side.failed = alive() ? 'Az ügynök nem indult el.' : 'Közben kikapcsoltad a gép elérését, ezért nem indult el.'
    } finally {
      opening.delete(key(race, s))
      live.delete(key(race, s))
      try { save() } catch (err) { deps.log('blue: races', err) }
    }
  }

  // ── How they stand ──────────────────────────────────────────────────────

  async function agentIn(agents: readonly MachineAgent[], tree: MadeTree): Promise<MachineAgent | null> {
    for (const a of agents) if (a.folder && a.kind !== 'worker' && inside(await real(a.folder), tree.path)) return a
    return null
  }
  /** What it has used so far; what cannot be read now leaves the number as it was. */
  async function measure(k: string, side: Side): Promise<void> {
    if (!side.logs.length) return
    if (side.kind === 'codex') {
      const sum: Usage = { input: 0, output: 0, cache: 0 }
      let any = false
      for (const file of side.logs) {
        const log = codexLogs.get(file) ?? new CodexLog(file)
        codexLogs.set(file, log)
        const u = await log.read()
        if (u) { any = true; sum.input += u.input; sum.output += u.output; sum.cache += u.cache }
      }
      if (any) side.tokens = sum
      return
    }
    // The meter of a run reads which logs count from a folder of its own.
    const dir = path.join(deps.dir, k)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeJson(path.join(dir, 'logs.json'), side.logs.map((log) => ({ log, ms: null })), FILE_MAX)
    const meter = meters.get(k) ?? createMeter()
    meters.set(k, meter)
    const { claude } = await meter.read([dir])
    if (claude) side.tokens = { input: claude.input, output: claude.output, cache: claude.cacheRead + claude.cacheWrite }
  }
  async function look(race: Race, s: SideId, m: Machine, agents: readonly MachineAgent[], blind: boolean, facts: Side['facts'] & { uncommitted: number } | null): Promise<void> {
    const side = race.sides[s], tree = side.tree, k = key(race, s)
    if (!tree || side.failed || side.deleted || opening.has(k) || side.startedAt === null) return
    if (!existsSync(tree.path)) { side.deleted = true; live.delete(k); return }
    if (facts) side.facts = { files: facts.files, added: facts.added, removed: facts.removed }
    const a = await agentIn(agents, tree)
    // A tmux that gave no answer says nothing about who has gone.
    if (!a && blind) return
    if (a) {
      const files = await deps.files(a).catch(() => [])
      for (const { file } of files) if (!side.logs.includes(file)) side.logs.push(file)
    }
    const quiet = a?.state === 'idle' || a?.state === 'done' || a?.state === 'stopped' || a?.state === 'failed'
    if (a && !quiet) {
      const waits = a.state === 'question' || a.state === 'permission'
      stuck.look(k, { at: now(), state: a.state, screen: await m.read(a.id).catch(() => '') })
      live.set(k, waits ? 'waiting' : stuck.current(k) ? 'stuck' : 'working')
      resting.delete(k)
      unseen.delete(k)
      side.endedAt = null
      delete side.cut
      delete side.untimed
    } else if (side.endedAt === null) {
      const since = resting.get(k) ?? now()
      resting.set(k, since)
      if (a && now() - since < REST_MS) return
      if (unseen.delete(k)) {
        // It ended while the app was closed: its own record knows when it last wrote.
        const last = Math.max(0, ...await Promise.all(side.logs.map((f) => stat(f).then((x) => x.mtimeMs, () => 0))))
        if (last >= side.startedAt) side.endedAt = last
        else { side.endedAt = now(); side.untimed = true }
      } else side.endedAt = since
      if (!a) side.cut = true
      live.delete(k)
      stuck.forget(k)
    }
    await measure(k, side)
    if (side.endedAt === null) return
    const print = JSON.stringify([side.endedAt, facts])
    if (side.checked?.key === print && (side.check?.ok !== null || now() - side.checked.at < CHECK_MS)) return
    side.check = (await deps.check.check(side.mark)).check
    side.checked = { key: print, at: now() }
    if (a) side.test = testOf((await deps.chat(a).catch(() => ({ items: [] }))).items)
  }
  let looking: Promise<void> | null = null
  const refresh = (m: Machine): Promise<void> => looking ??= (async () => {
    const open = races.filter((r) => IDS.some((s) => r.sides[s].tree && !r.sides[s].deleted && !r.sides[s].failed))
    if (!open.length) return
    const missed = new Set<string>()
    const agents = await m.list(missed)
    const works = await deps.works.list(agents)
    const before = JSON.stringify(races)
    for (const race of open) {
      const was = IDS.every((s) => isOver(race.sides[s]))
      await Promise.all(IDS.map(async (s) => {
        const w = works.find((x) => x.tree.path === race.sides[s].tree?.path)?.work
        await look(race, s, m, agents, missed.size > 0, w?.looked ? { files: w.files, added: w.added, removed: w.removed, uncommitted: w.uncommitted } : null)
      }))
      if (!was && race.winner === null && IDS.every((s) => isOver(race.sides[s]))) deps.over({ name: race.name, offered: IDS.filter((s) => offered(race.sides[s])).length })
    }
    if (JSON.stringify(races) !== before) save()
  })().finally(() => { looking = null })

  function shown(race: Race, s: SideId): BlueRaceSide {
    const side = race.sides[s], k = key(race, s), over = side.endedAt !== null
    const idle = over && side.check?.ok === false && side.check.files === 0
    const state: BlueRaceSide['state'] = side.deleted ? 'deleted' : side.failed ? 'failed' : opening.has(k) ? live.get(k) ?? 'starting' : over ? side.cut || idle ? 'failed' : 'done' : live.get(k) ?? 'working'
    const text = side.failed ?? (state === 'stuck' ? stuck.current(k)?.text ?? '' : side.cut ? 'A panelje bezárult, mielőtt végzett.' : idle ? 'Nem változtatott semmin.' : '')
    return {
      id: s, kind: side.kind, branch: side.tree ? short(side.tree.branch, 200) : null, state, text, ...(side.facts ?? { files: null, added: null, removed: null }),
      check: over ? side.check : null, test: over ? side.test : null, tokens: side.tokens,
      ms: side.failed || side.untimed || side.startedAt === null ? null : Math.max(0, (side.endedAt ?? now()) - side.startedAt), offered: offered(side)
    }
  }
  async function view(m: Machine): Promise<BlueRaceView> {
    await refresh(m)
    return { races: [...races].reverse().map((r): BlueRace => ({ id: r.id, at: new Date(r.at).toISOString(), task: r.task, name: r.name, repo: r.repo, base: r.base.slice(0, 10), sides: [shown(r, 'a'), shown(r, 'b')], winner: r.winner, advice: r.advice })) }
  }

  // ── The owner's choice ──────────────────────────────────────────────────

  async function choose(id: unknown, which: unknown, m: Machine): Promise<void> {
    const race = find(id), s = sideOf(which)
    await refresh(m)
    if (!offered(race.sides[s])) throw new UserError('Ez most nem választható: még dolgozik, vagy nincs kész munkája.')
    race.winner = s
    save()
  }
  async function remove(id: unknown, which: unknown, m: Machine, alive: () => boolean, seen?: unknown): Promise<{ removed: boolean; text: string; seen?: string; names?: string[] }> {
    const race = find(id), s = sideOf(which), side = race.sides[s], tree = side.tree
    if (race.winner === s) throw new UserError('Ezt választottad, ezért innen nem törölhető.')
    // A choice comes first, unless there is nothing to choose from.
    if (race.winner === null && (IDS.some((x) => offered(race.sides[x])) || !IDS.every((x) => isOver(race.sides[x])))) throw new UserError('Előbb válaszd ki, melyik maradjon.')
    if (!tree || side.deleted) throw new UserError('Ez már törölve van.')
    const stays = (text: string): { removed: false; text: string } => ({ removed: false, text: `Megmarad: ${text}` })
    async function free(): Promise<string | null> {
      const agents = await m.list()
      const work = (await deps.works.list(agents, 0, false)).find((w) => w.tree.path === tree!.path)?.work
      if (work && (await deps.works.find(work.id, m))?.busy) return 'nyitva van benne egy ügynök. Előbb zárd be.'
      // Not knowing is a no.
      const folders = await m.folders().catch(() => null)
      if (!folders) return 'most nem látszik biztosan, hogy senki nem dolgozik benne. Próbáld újra később.'
      for (const f of [...folders, ...deps.terminals()]) if (f && inside(await real(f), tree!.path)) return 'nyitva van benne egy terminál. Előbb zárd be.'
      return null
    }
    try {
      const busy = await free()
      if (busy) return stays(busy)
      const kept = await deps.trees.unsaid(tree.path)
      if (kept) return stays(kept.text)
      const off = await git.off(tree.path)
      if ((await git.run(tree.path, ['symbolic-ref', '--quiet', 'HEAD'], { ok: [1] })).trim() !== `refs/heads/${tree.branch}`) return stays('az ügynök másik ágra váltott benne. Nézd meg, mielőtt törlöd.')
      const look = async (): Promise<{ tip: string; status: string[]; print: string } | string> => {
        const tip = (await git.run(tree.path, ['rev-parse', '--verify', 'HEAD'])).trim()
        const status = (await git.run(tree.path, [...off, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--ignored=matching', '--ignore-submodules=all'])).split('\0').filter(Boolean)
        const walked = await walk(tree.path, status.map((l) => l.slice(3)).filter((f) => existsSync(path.join(tree.path, f))))
        if (!walked) return 'túl sok olyan fájl van benne, amit a git nem követ, ezért nem tudom végignézni.'
        if (walked.repo) return 'egy másik git-repó van benne. Azt előbb vidd ki onnan.'
        return { tip, status, print: createHash('sha256').update(JSON.stringify([tip, status, walked.print])).digest('hex') }
      }
      const found = await look()
      if (typeof found === 'string') return stays(found)
      const { tip, status, print } = found
      // A yes covers nothing that was not shown.
      if (status.length > NAMED_MAX) return stays(`${status.length} fájl és mappa veszne el vele, és ennyit nem tudok megmutatni. Előbb nézd át őket, és töröld, ami nem kell.`)
      const commits = Number((await git.run(tree.path, ['rev-list', '--count', `${race.base}..${tip}`, '--'])).trim())
      if (seen !== print) return { ...stays('előbb nézd át, mi veszik el.'), seen: print, names: [
        `A(z) ${short(tree.branch, 200)} ág, ${commits} saját committal`,
        ...status.map((l) => short(l.slice(3), 300) || '?')
      ] }
      // The looking took a while: once more, right before it goes.
      const late = await free()
      if (late) return stays(late)
      const lateKept = await deps.trees.unsaid(tree.path)
      if (lateKept) return stays(lateKept.text)
      const last = await look()
      if (typeof last === 'string' || last.print !== print) return stays('közben megváltozott. Nézd át újra, mi veszik el.')
      if (!alive()) return stays('közben kikapcsoltad a gép elérését.')
      await git.run(tree.root, [...off, 'worktree', 'remove', '--force', '--', tree.path], { timeout: 60_000 })
      side.deleted = true
      save()
      // Only the commit the owner has read about: with another one on it by now the branch stays.
      const gone = await git.run(tree.root, ['update-ref', '-d', `refs/heads/${tree.branch}`, tip]).then(() => true, (err: unknown) => { deps.log('blue: race branch', err); return false })
      // Its folder is gone: this only takes it off the app's list.
      await deps.trees.remove(tree.path).catch((err: unknown) => deps.log('blue: race tree', err))
      await rm(path.join(deps.dir, key(race, s)), { recursive: true, force: true }).catch(() => undefined)
      return { removed: true, text: gone ? 'A másik munkafa és az ága törölve.' : `A munkafa törölve, de a(z) ${short(tree.branch, 200)} ágat nem sikerült törölni.` }
    } catch (err) {
      deps.log('blue: race removal', err)
      return stays('a git nem engedte, vagy nem lehetett biztonságosan megnézni.')
    }
  }
  async function recommend(id: unknown, which: unknown, why: unknown, m: Machine): Promise<string> {
    const race = races.find((r) => r.id === id), reason = short(hideSecrets(cleanText(why, 600)), 600)
    if (!race || (which !== 'a' && which !== 'b') || !reason) throw new Error('race and side as list_races gives them, and a reason are required.')
    await refresh(m)
    if (race.winner !== null) throw new Error('The owner has chosen already.')
    if (!IDS.every((s) => isOver(race.sides[s]) || live.get(key(race, s)) === 'stuck')) throw new Error('One of them is still at work. Wait until both have ended.')
    if (!offered(race.sides[which])) throw new Error('That side has no finished work to choose.')
    race.advice = { side: which, reason }
    save()
    return 'The owner sees your recommendation beside the comparison. Only the owner chooses; do not merge or remove anything.'
  }

  // Their end is seen also while nobody has the page open: the time of each would be wrong otherwise.
  const timer = setInterval(() => {
    if (!races.some((r) => IDS.some((s) => !isOver(r.sides[s])))) return
    void deps.machine().then((m) => m && !disposed ? refresh(m) : undefined).catch((err: unknown) => deps.log('blue: races', err))
  }, LOOK_MS)
  timer.unref()

  return {
    plan, start, view, choose, remove, recommend,
    async forget(id) {
      const race = find(id)
      if (IDS.some((s) => !isOver(race.sides[s]))) throw new UserError('Az egyik ügynök még dolgozik. Előbb várd meg, vagy állítsd le.')
      races = races.filter((r) => r !== race)
      save()
      for (const s of IDS) await rm(path.join(deps.dir, key(race, s)), { recursive: true, force: true }).catch(() => undefined)
    },
    dispose() { disposed = true; clearInterval(timer) }
  }
}
