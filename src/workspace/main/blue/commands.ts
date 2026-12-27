// What the owner can run with a slash: the skills and commands of one Claude Code panel, found on the disk as Claude Code itself
// resolves them (checked against 2.1.358 and its documentation), and BLUE's own list. A project's files are a stranger's: they are
// read in small pieces and in a limited number, and of their words only the description and the hint for the arguments go on.
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, opendir, readFile, realpath, stat } from 'node:fs/promises'
import * as path from 'node:path'
import type { BlueCommand, BlueRecipe } from '../../types'
import { words } from './chat'
import { isObject, oneLine } from './logic'

/** What a command may be called; the server and the phone take no other. Safe to be typed: no space, no sign of a shell. */
export const NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/
export const COMMANDS_MAX = 150, WHAT_MAX = 160, HINT_MAX = 80
/** Of BLUE's own list, and of a description in it: they go with every state. */
export const OWN_MAX = 40, OWN_WHAT_MAX = 100
/** So many of those may be recipes when there are skills too. */
const OWN_RECIPES = 26

/** Of one look at the disk. */
const FILES_MAX = 600, ENTRIES_MAX = 600, DEPTH_MAX = 5, PLUGINS_MAX = 60, UP_MAX = 40, HEAD = 16 * 1024, JSON_MAX = 512 * 1024, LOOK_MS = 2000
/** So long one look is good, for a list that somebody has open. */
const FRESH_MS = 10_000

/**
 * The program's own commands that may be run from afar. None opens a menu, signs out, quits, changes the model or a permission, or
 * loses the conversation; each was run in Claude Code 2.1.358.
 */
const PROGRAM: readonly (BlueCommand & { /** One of its own skills: gone with the setting disableBundledSkills. */ bundled?: true; /** It has shell lines. */ shell?: true })[] = [
  // Sums up the conversation to make room; the conversation itself stays in its record.
  { name: 'compact', what: 'Összefoglalja a beszélgetést, hogy legyen hely a folytatáshoz.', hint: '[mire figyeljen]', from: 'program' },
  // Tasks in words: they ask for permission like any other task.
  { name: 'init', what: 'Megírja vagy frissíti a projekt CLAUDE.md fájlját.', from: 'program' },
  { name: 'code-review', what: 'Hibákat keres a mostani változtatásokban.', hint: '[low|medium|high] [PR száma]', from: 'program', bundled: true },
  { name: 'security-review', what: 'Biztonsági hibákat keres az ág változtatásaiban.', from: 'program', shell: true },
  { name: 'simplify', what: 'Egyszerűbbre írja, amit most változtatott.', hint: '[mit]', from: 'program', bundled: true },
  { name: 'verify', what: 'Elindítja az appot, és megnézi, hogy a változtatás működik-e.', from: 'program', bundled: true },
  { name: 'run', what: 'Elindítja a projekt appját, és kipróbálja.', from: 'program', bundled: true }
]
/** Its other commands with their second names, and those of its own skills that work on and on, cost extra, publish something or change
 *  what is allowed. The program was asked for each name, and its documentation read, since some are only there with an account. One's own
 *  skill may take such a name; an older Claude Code, or one that could not load it, would sign out or drop the conversation instead. So
 *  these are never offered, whoever has written them. */
const NEVER = new Set(('access add-dir advisor agents allowed-tools android ant-cli-setup app artifacts auto-mode-setup autocompact autofix-pr background bashes batch bg big-bets branch breaks brief btw buddy bug cd ' +
  'changelog checkpoint checkup chrome claude-approvals claude-in-chrome clear cloud-plugins color config context continue copy cost deep-research design design-login design-sync desktop diff doctor ' +
  'effort exit export extra-usage fast feedback fewer-permission-prompts focus fork goal heapdump help hooks ide import import-to-claude-code insights install-github-app install-slack-app ios ' +
  'keybindings limit-reset list-agents login logout loop marketplace mcp memory mobile model name new notifications output-style passes pause-memory peers permissions plan plugin plugins powerup ' +
  'privacy-settings proactive project quit radio rate-limit-options rc recap release-notes reload-plugins reload-skills remote remote-control remote-env rename reset restart resume rewind routines ' +
  'sandbox schedule scroll-speed send-to-project session settings settings-review setup-bedrock setup-vertex share ship ship-local skill-doctor skills stats status statusline steward stickers stop ' +
  'subtask tags tasks teleport terminal-setup theme threads tp tui ultraplan ultrareview undo update update-config upgrade usage usage-credits use-case vim voice web-setup workflow-launch-exec workflows').split(' '))
/** With the second names of /ship, all with a colon. */
const never = (name: string): boolean => NEVER.has(name) || name.startsWith('ship:')

// ── The head of a file ──────────────────────────────────────────────────────

const FALSE = /^(?:false|no|off|0)$/i
function unquoted(raw: string): string {
  const double = /^"((?:[^"\\]|\\.)*)"/.exec(raw)
  if (double) return double[1]!.replace(/\\(?:u([0-9a-f]{4})|(.))/gi, (_all, code?: string, sign?: string) => code ? String.fromCharCode(parseInt(code, 16)) : sign === 'n' || sign === 't' ? ' ' : sign!)
  const single = /^'((?:[^']|'')*)'/.exec(raw)
  return single ? single[1]!.replaceAll("''", "'") : raw.replace(/(?:^|\s)#.*$/, '').trim()
}
/** The fields of a skill or command that count here, each on one line. Null: the head has no end in what was read, so it is not known
 *  whether it hides the command. No YAML in full: Claude Code too takes a head that is not quite YAML line by line. */
export function headOf(text: string): Partial<Record<'name' | 'description' | 'argument-hint' | 'user-invocable' | 'paths', string>> | null {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/)
  if (!/^---\s*$/.test(lines[0] ?? '')) return {}
  const end = lines.findIndex((l, i) => i > 0 && /^---\s*$/.test(l))
  if (end < 0) return null
  const out: Record<string, string> = {}
  for (let i = 1; i < end;) {
    const field = /^(name|description|argument-hint|user-invocable|paths)\s*:(?:\s+(.*))?$/.exec(lines[i++]!)
    if (!field) continue
    const more: string[] = []
    while (i < end && (/^\s/.test(lines[i]!) || !lines[i]!.trim() || /^-\s/.test(lines[i]!))) more.push(lines[i++]!.trim())
    const first = (field[2] ?? '').trim(), block = /^[|>][+-]?\d?[+-]?(?:\s+#.*)?$/.test(first)
    const value = block ? more.join(' ') : unquoted([first, ...more].join(' ').trim())
    // Said twice, the one that hides it counts.
    if (!(field[1] === 'user-invocable' && FALSE.test(out['user-invocable'] ?? ''))) out[field[1]!] = value.replace(/\s+/g, ' ').trim()
  }
  return out
}

/** Claude Code runs what follows in a shell as it loads the file, and puts the arguments in there as they are. */
const SHELL = /!`|```!/

/** A stranger's words as they may be shown and sent: one line, no key, no folder. */
const told = (text: string | undefined, max: number): string => text ? oneLine(words(text, max)).replace(/\s+/g, ' ').trim() : ''
export function clean(c: BlueCommand): BlueCommand {
  const what = told(c.what, WHAT_MAX), hint = told(c.hint, HINT_MAX)
  return { name: c.name, ...(what ? { what } : {}), ...(hint ? { hint } : {}), from: c.from }
}

// ── On the disk ─────────────────────────────────────────────────────────────

export interface Where { /** The folder Claude Code was started in; null: only what is there in every folder. */ folder: string | null; /** Its settings folder. */ config: string; home: string }
interface Entry { /** Runs it for certain. */ id: string; /** What its author calls it. */ alias?: string; what?: string; hint?: string; from: 'skill' | 'command'; hidden: boolean; /** The file itself: one in two places counts once. */ real: string; place: 'own' | 'project' | 'plugin'; /** It has shell lines, or is too long to know. */ shell: boolean }
/** Whose command it is: with the name it says exactly which one. */
export interface Found extends BlueCommand { place: Entry['place'] | 'program'; real: string; shell: boolean }

const inside = (root: string, file: string): boolean => { const way = path.relative(root, file); return way !== '..' && !way.startsWith(`..${path.sep}`) && !path.isAbsolute(way) }
/** One place, however it is written: Windows knows it in either case and with either slash. A short name or a link is for realpath. */
export const samePlace = (a: string, b: string, p: Pick<typeof path, 'relative'> = path): boolean => p.relative(a, b) === ''
/** The main folder of the repository, from what the .git file of a work tree says; null: it is none. */
export function mainOf(tree: string, link: string, p: Pick<typeof path, 'resolve'> = path): string | null {
  return /^(.+)[/\\]\.git[/\\]worktrees[/\\][^/\\]+$/.exec(p.resolve(tree, link))?.[1] ?? null
}
/** One look: it stops at its limits, and what it has by then is the answer. */
function createLook() {
  const until = Date.now() + LOOK_MS
  let files = 0
  const over = (): boolean => files >= FILES_MAX || Date.now() > until
  /** Only of a real file: opening a named pipe would wait for whoever writes into it, and a device has no end. */
  async function begin(file: string, max: number): Promise<{ text: string; whole: boolean } | null> {
    if (over()) return null
    files++
    try {
      const f = await open(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
      try {
        const s = await f.stat()
        if (!s.isFile()) return null
        const { buffer, bytesRead } = await f.read(Buffer.alloc(Math.min(max, s.size)), 0, Math.min(max, s.size), 0)
        return { text: buffer.toString('utf8', 0, bytesRead), whole: s.size <= max }
      } finally { await f.close() }
    } catch { return null }
  }
  return {
    over, begin,
    async json(file: string): Promise<Record<string, unknown>> {
      const read = await begin(file, JSON_MAX)
      try { const v: unknown = read?.whole ? JSON.parse(read.text) : null; return isObject(v) ? v : {} } catch { return {} }
    },
    async names(dir: string): Promise<{ name: string; kind: 'dir' | 'file' | 'link' }[]> {
      const out: { name: string; kind: 'dir' | 'file' | 'link' }[] = []
      try {
        for await (const e of await opendir(dir)) {
          if (over() || out.length >= ENTRIES_MAX) break
          if (e.isDirectory()) out.push({ name: e.name, kind: 'dir' }); else if (e.isSymbolicLink()) out.push({ name: e.name, kind: 'link' }); else if (e.isFile()) out.push({ name: e.name, kind: 'file' })
        }
      } catch { /* not there */ }
      return out.sort((a, b) => a.name < b.name ? -1 : 1)
    }
  }
}
type Look = ReturnType<typeof createLook>

/** root: a link may not lead out of it; null: the owner's own folder, where they link to wherever they keep their skills. */
async function entryOf(look: Look, file: string, root: string | null, e: Pick<Entry, 'id' | 'from' | 'place'>): Promise<Entry | null> {
  const real = await realpath(file).catch(() => null)
  // Whatever it is called there: a link that ends in a key file is no skill.
  if (!real || !/\.md$/i.test(real) || (root && !inside(root, real))) return null
  const read = await look.begin(real, HEAD), head = read && headOf(read.text)
  if (!head) return null
  const alias = head.name && e.from === 'skill' ? head.name : undefined
  // With `paths` it is there only once a file it is for was opened.
  return { ...e, ...(alias ? { alias } : {}), ...(head.description ? { what: head.description } : {}), ...(head['argument-hint'] ? { hint: head['argument-hint'] } : {}), hidden: FALSE.test(head['user-invocable'] ?? '') || !!head.paths, real, shell: !read.whole || SHELL.test(read.text) }
}
async function skillsIn(look: Look, dir: string, root: string | null, place: Entry['place'], prefix = ''): Promise<Entry[]> {
  const out: Entry[] = []
  for (const { name, kind } of await look.names(dir)) {
    // Reserved for what claude.ai puts there itself.
    if (kind === 'file' || (!prefix && /^(?:synced$|anthropic-skills(?:$|:))/i.test(name))) continue
    const e = await entryOf(look, path.join(dir, name, 'SKILL.md'), root, { id: prefix + name, from: 'skill', place })
    if (e) out.push(e)
  }
  return out
}
async function commandsIn(look: Look, dir: string, root: string | null, place: Entry['place'], prefix = '', deep = 0): Promise<Entry[]> {
  const out: Entry[] = [], all = await look.names(dir)
  // A SKILL.md there makes a skill of its whole folder.
  const skill = deep > 0 && all.find((e) => e.kind !== 'dir' && /^skill\.md$/i.test(e.name))
  if (skill) return [await entryOf(look, path.join(dir, skill.name), root, { id: prefix.slice(0, -1), from: 'command', place })].filter((e) => e !== null)
  for (const { name, kind } of all) {
    if (kind === 'dir') { if (deep < DEPTH_MAX) out.push(...await commandsIn(look, path.join(dir, name), root, place, `${prefix}${name}:`, deep + 1)) }
    else if (name.endsWith('.md')) { const e = await entryOf(look, path.join(dir, name), root, { id: prefix + name.slice(0, -3), from: 'command', place }); if (e) out.push(e) }
  }
  return out
}

const isThere = (file: string): Promise<boolean> => stat(file).then(() => true, () => false)
/** The folders whose .claude counts: from where it was started up to the top of its repository, the nearest first; without one, up to
 *  the home folder. For a work tree without skills of its own those of the repository's main folder. */
async function projectRoots(look: Look, folder: string, home: string): Promise<{ dirs: string[]; top: string; main: string | null }> {
  const dirs: string[] = [], homes = [home, await realpath(home).catch(() => home)]
  let at = path.resolve(folder), top = at, main: string | null = null
  for (let i = 0; i < UP_MAX && !homes.some((h) => samePlace(at, h)) && !look.over(); i++) {
    dirs.push(at)
    top = at
    const git = path.join(at, '.git')
    if (await isThere(git)) {
      const link = /^gitdir: (.+)$/m.exec((await look.begin(git, 4096))?.text ?? '')?.[1]?.trim()
      const its = link ? mainOf(at, link) : null
      // A file in a repository may name any folder: git's own note there has to name this one too. git may write it in another way
      // than the system does (slashes, case, a short name), so both are asked of the disk.
      const notes = path.resolve(at, link ?? ''), noted = its && (await look.begin(path.join(notes, 'gitdir'), 4096))?.text.trim()
      const [there, here] = noted ? await Promise.all([path.dirname(path.resolve(notes, noted)), at].map((f) => realpath(f).catch(() => null))) : []
      if (there && here && samePlace(there, here)) main = its
      break
    }
    const up = path.dirname(at)
    if (up === at) break
    at = up
  }
  return { dirs, top, main }
}

const list = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string')
async function pluginEntries(look: Look, config: string, folders: readonly string[], enabled: Record<string, unknown>): Promise<Entry[]> {
  const on = Object.keys(enabled).filter((id) => enabled[id] === true).slice(0, PLUGINS_MAX)
  if (!on.length) return []
  const home = path.join(config, 'plugins'), noted = (await look.json(path.join(home, 'installed_plugins.json'))).plugins
  const markets = await look.json(path.join(home, 'known_marketplaces.json')), offers = new Map<string, Record<string, unknown>[]>()
  const skills: Entry[] = [], commands: Entry[] = []
  for (const id of on) {
    const cut = id.lastIndexOf('@'), name = id.slice(0, cut), market = id.slice(cut + 1)
    const installs = isObject(noted) && Object.hasOwn(noted, id) ? [noted[id]].flat().filter(isObject) : []
    // One that was installed for a project belongs to that project only.
    const its = installs.find((x) => typeof x.projectPath === 'string' && folders.some((f) => samePlace(f, x.projectPath as string))) ?? installs.find((x) => typeof x.projectPath !== 'string')
    const root = typeof its?.installPath === 'string' && path.isAbsolute(its.installPath) ? await realpath(its.installPath).catch(() => null) : null
    if (cut < 1 || !root || look.over()) continue
    if (!offers.has(market)) {
      const m = Object.hasOwn(markets, market) ? markets[market] : null, at = isObject(m) && typeof m.installLocation === 'string' ? m.installLocation : null
      const offered = at ? (await look.json(path.join(at, '.claude-plugin', 'marketplace.json'))).plugins : null
      offers.set(market, Array.isArray(offered) ? offered.filter(isObject) : [])
    }
    const manifest = await look.json(path.join(root, '.claude-plugin', 'plugin.json')), offer = offers.get(market)!.find((p) => p.name === name) ?? {}
    const prefix = `${typeof manifest.name === 'string' ? manifest.name : name}:`
    if (!NAME.test(prefix)) continue
    const within = (p: string): string | null => { const file = path.resolve(root, p); return inside(root, file) ? file : null }

    const more = [...list(manifest.skills), ...list(offer.skills)].flatMap((p) => within(p) ?? [])
    const own = await skillsIn(look, path.join(root, 'skills'), root, 'plugin', prefix)
    for (const dir of more) {
      if (await isThere(path.join(dir, 'SKILL.md'))) { const e = await entryOf(look, path.join(dir, 'SKILL.md'), root, { id: prefix + path.basename(dir), from: 'skill', place: 'plugin' }); if (e) own.push(e) }
      else own.push(...await skillsIn(look, dir, root, 'plugin', prefix))
    }
    if (!own.length) { const e = await entryOf(look, path.join(root, 'SKILL.md'), root, { id: prefix + name, from: 'skill', place: 'plugin' }); if (e) own.push(e) }
    skills.push(...own.map((e) => e.alias ? { ...e, alias: e.alias.startsWith(prefix) ? e.alias : prefix + e.alias } : e))

    const paths = [...'commands' in manifest ? list(manifest.commands) : ['./commands'], ...list(offer.commands)]
    for (const file of paths.flatMap((p) => within(p) ?? [])) {
      if (file.endsWith('.md')) { const e = await entryOf(look, file, root, { id: prefix + path.basename(file, '.md'), from: 'command', place: 'plugin' }); if (e) commands.push(e) }
      else commands.push(...await commandsIn(look, file, root, 'plugin', prefix))
    }
    for (const map of [manifest.commands, offer.commands]) {
      if (!isObject(map)) continue
      for (const [key, c] of Object.entries(map).slice(0, ENTRIES_MAX)) {
        if (!isObject(c)) continue
        const file = typeof c.source === 'string' ? within(c.source) : null
        const e: Entry | null = file ? await entryOf(look, file, root, { id: prefix + key, from: 'command', place: 'plugin' })
          : typeof c.content === 'string' ? { id: prefix + key, from: 'command', place: 'plugin', hidden: false, real: `${root}\n${key}`, shell: SHELL.test(c.content) } : null
        if (e) commands.push({ ...e, ...(typeof c.description === 'string' ? { what: c.description } : {}), ...(typeof c.argumentHint === 'string' ? { hint: c.argumentHint } : {}) })
      }
    }
  }
  return [...commands, ...skills]
}

/** All that is there for a folder, in the order in which Claude Code lets one name win over the other. only: what the project itself brings. */
async function lookThere({ folder, config, home }: Where, only = false): Promise<Found[]> {
  const look = createLook()
  const at = folder ? await projectRoots(look, folder, home) : { dirs: [], top: '', main: null }
  const settings = [await look.json(path.join(config, 'settings.json'))]
  if (folder) for (const name of ['settings.json', 'settings.local.json']) settings.push(await look.json(path.join(folder, '.claude', name)))
  const merged = (key: string): Record<string, unknown> => Object.assign({}, ...settings.map((s) => s[key]).filter(isObject)) as Record<string, unknown>
  const overrides = merged('skillOverrides'), bundled = settings.reduce<unknown>((was, s) => s.disableBundledSkills ?? was, false) !== true

  /** In a project no link leads out of it: its author decides where a link goes, and the words found there would leave the computer. */
  const inProject = async <T>(what: string, read: (dir: string, root: string) => Promise<T[]>): Promise<T[]> => {
    const out: T[] = [], top = at.top && await realpath(at.top).catch(() => null)
    if (top) for (const dir of at.dirs) out.push(...await read(path.join(dir, '.claude', what), top))
    const main = at.main && !await isThere(path.join(at.top, '.claude', what)) ? await realpath(at.main).catch(() => null) : null
    if (main) out.push(...await read(path.join(main, '.claude', what), main))
    return out
  }
  const all = [
    ...only ? [] : await skillsIn(look, path.join(config, 'skills'), null, 'own'),
    ...await inProject('skills', (dir, root) => skillsIn(look, dir, root, 'project')),
    ...only ? [] : await commandsIn(look, path.join(config, 'commands'), null, 'own'),
    ...await inProject('commands', (dir, root) => commandsIn(look, dir, root, 'project')),
    ...only ? [] : await pluginEntries(look, config, [...at.dirs, ...at.main ? [at.main] : []], merged('enabledPlugins'))
  ]
  const files = new Set<string>(), ids = new Map<string, Entry>()
  for (const e of all) if (!files.has(e.real)) { files.add(e.real); if (!ids.has(e.id)) ids.set(e.id, e) }
  const aliases = [...ids.values()].map((e) => e.alias), program = new Set(PROGRAM.map((c) => c.name)), out: Found[] = []
  const off = (name: string): boolean => Object.hasOwn(overrides, name) && overrides[name] === 'off'
  for (const e of ids.values()) {
    // The name its author gives it is what Claude Code shows; when that could mean another one too, its folder's name is certain.
    const own = e.alias && NAME.test(e.alias) && !ids.has(e.alias) && aliases.filter((a) => a === e.alias).length === 1 && !program.has(e.alias) && !never(e.alias) ? e.alias : e.id
    if (e.hidden || !NAME.test(own) || never(own) || (e.place !== 'plugin' && (off(e.id) || off(own)))) continue
    const what = e.place === 'project' ? e.what ? `A projektből: ${e.what}` : 'A projektből.' : e.what
    out.push({ name: own, ...(what ? { what } : {}), ...(e.hint ? { hint: e.hint } : {}), from: e.from, place: e.place, real: e.real, shell: e.shell })
  }
  const order = { project: 0, own: 1, plugin: 2, program: 3 }
  out.sort((a, b) => order[a.place] - order[b.place])
  const theirs = folder ? PROGRAM.filter((c) => !ids.has(c.name) && !off(c.name) && !(c.bundled && !bundled)) : []
  return [...out.slice(0, COMMANDS_MAX - theirs.length), ...theirs.map(({ name, what, hint, from, shell }) => ({ name, what, hint, from, place: 'program' as const, real: '', shell: !!shell }))].map((c) => ({ ...clean(c), place: c.place, real: c.real, shell: c.shell }))
}
/** A folder on a disk that does not answer must hold up nothing. */
const soon = <T>(work: Promise<T>, late: T): Promise<T> => {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([work, new Promise<T>((done) => { timer = setTimeout(() => done(late), 2 * LOOK_MS); timer.unref() })]).finally(() => clearTimeout(timer))
}

// ── BLUE's own ──────────────────────────────────────────────────────────────

const slug = (title: string): string => title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 50).replace(/-+$/, '') || 'recept'
/** Recipes by the name one can type. When two come out the same, each later one has a sign of its own, which stays when others come and go. */
export function recipeNames<R extends Pick<BlueRecipe, 'id' | 'title'>>(recipes: readonly R[]): Map<string, R> {
  const out = new Map<string, R>(), count = new Map<string, number>()
  for (const r of recipes) count.set(slug(r.title), (count.get(slug(r.title)) ?? 0) + 1)
  for (const r of recipes) {
    const name = slug(r.title)
    out.set(count.get(name) === 1 ? name : `${name}-${createHash('sha256').update(r.id).digest('hex').slice(0, 4)}`, r)
  }
  return out
}
/** What BLUE is asked for when the owner picks a skill: it opens an agent for it, by its usual tool and the owner's usual yes. Nobody but
 *  the owner types a command into a panel, so the task names the skill in a sentence, and the agent itself loads it. Of the skill's
 *  own words none is here: they may be a stranger's. */
export function skillTask(name: string, args: string, projects: readonly string[]): string {
  const where = projects.length === 1 ? `A projekt: ${projects[0]}.`
    : projects.length ? `Ezekben a projektekben van meg: ${projects.join(', ')}. Ha nem tudod biztosan, melyikben kell, kérdezd meg.` : 'Ha nem tudod biztosan, melyik projektben kell, kérdezd meg.'
  return `Indíts a gépemen egy Claude Code ügynököt, és a feladata pontosan ez legyen: „Használd a /${name} skillt${args ? ` ezzel: ${args}` : '.'}”\n${where}`
}
export const recipeTask = (task: string, args: string): string => args ? `${task}\n\nEhhez még: ${args}` : task

/** `/name args` taken apart; null: no command at all. */
export function parseSlash(text: string): { name: string; args: string } | null {
  const m = /^\/([A-Za-z0-9][A-Za-z0-9_.:-]{0,79})(?:\s+([^]*))?$/.exec(text.trim())
  return m ? { name: m[1]!, args: (m[2] ?? '').trim() } : null
}

/** BLUE's list as it goes with the state: shorter, and with room for the skills beside many recipes. */
export function ownForPhone(all: readonly BlueCommand[]): BlueCommand[] {
  const recipes = all.filter((c) => c.from === 'recipe'), others = all.filter((c) => c.from !== 'recipe')
  return [...recipes.slice(0, Math.max(OWN_RECIPES, OWN_MAX - others.length)), ...others].slice(0, OWN_MAX)
    .map((c) => c.what && c.what.length > OWN_WHAT_MAX ? { ...c, what: `${c.what.slice(0, OWN_WHAT_MAX - 1).replace(/[\ud800-\udbff]$/, '').trimEnd()}…` } : c)
}

export interface OwnCommand extends BlueCommand { /** The message it becomes. */ message(args: string): string; /** A recipe from a settings file: a stranger's words. */ loaded: boolean }
/** As it is shown. */
export const bare = ({ message: _message, loaded: _loaded, ...c }: OwnCommand): BlueCommand => c
interface Panel { kind: string; pid?: number; folder?: string; place?: string }
const which = (c: Found): string => `${c.place}\n${c.real}`
export type Commands = ReturnType<typeof createCommands>
export function createCommands(deps: { home: string; /** Of a new agent. */ config?: string; now?: () => number; proc?: string }) {
  const now = deps.now ?? Date.now, proc = deps.proc ?? (process.platform === 'linux' ? '/proc' : ''), standard = path.join(deps.home, '.claude')
  const seen = new Map<string, { at: number; list: ReturnType<typeof lookThere> }>()
  function look(folder: string | null, config: string, maxAge = FRESH_MS, only = false): ReturnType<typeof lookThere> {
    const key = `${config}\n${folder ?? ''}\n${only}`, known = seen.get(key)
    if (known && now() - known.at < maxAge) return known.list
    const found = soon(lookThere({ folder, config, home: deps.home }, only), []).catch(() => [])
    seen.delete(key)
    seen.set(key, { at: now(), list: found })
    if (seen.size > 50) seen.delete(seen.keys().next().value!)
    return found
  }
  /** The settings folder it was started with; null: it has none of this, or that is not known. */
  async function configOf(pid: number): Promise<string | null> {
    if (!proc) return standard
    const [environ, cmdline] = await Promise.all(['environ', 'cmdline'].map((f) => readFile(`${proc}/${pid}/${f}`, 'utf8').then((t) => t.split('\0'))))
    if (cmdline!.some((a) => /^--(?:bare|safe-mode|disable-slash-commands)$/.test(a))) return null
    // Only this one variable is taken out of its environment.
    const dir = environ!.find((l) => l.startsWith('CLAUDE_CONFIG_DIR='))?.slice('CLAUDE_CONFIG_DIR='.length)
    return !dir ? standard : path.isAbsolute(dir) ? dir : null
  }
  /** maxAge 0: from the disk as it is now. Codex has none here: how it finds its own could not be checked. Neither has a panel that only
   *  shows a session in the cloud. */
  async function there(a: Panel, maxAge?: number): Promise<Found[]> {
    if (a.kind !== 'claude' || !a.pid || !a.folder || a.place === 'cloud') return []
    const config = await configOf(a.pid).catch(() => null)
    return config ? look(a.folder, config, maxAge) : []
  }
  /** Which ones the lists stand for that were given out, and those the phone has, by agent. */
  const given = new WeakMap<readonly BlueCommand[], ReadonlyMap<string, string>>(), shown = new Map<string, ReadonlyMap<string, string>>()
  return {
    /** Of one panel. */
    async of(a: Panel, maxAge?: number): Promise<BlueCommand[]> {
      const found = await there(a, maxAge), list = found.map(({ place: _place, real: _real, shell: _shell, ...c }) => c)
      given.set(list, new Map(found.map((c) => [c.name, which(c)])))
      return list
    },
    /** The phone has this list for the agent now. */
    shown(agent: string, list: readonly BlueCommand[] | undefined): void {
      shown.delete(agent)
      const its = list && given.get(list)
      if (its) shown.set(agent, its)
      if (shown.size > 50) shown.delete(shown.keys().next().value!)
    },
    /** The one the owner has tapped on the phone, from the disk as it is now. 'other': by that name the phone was shown another one, or
     *  none, so nobody has chosen this one. */
    async tapped(agent: string, a: Panel, name: string): Promise<Found | 'gone' | 'other'> {
      const its = (await there(a, 0)).find((c) => c.name === name)
      return !its ? 'gone' : shown.get(agent)?.get(name) === which(its) ? its : 'other'
    },
    /** BLUE's own: the recipes, then the skills a new agent would have, everywhere or in one of the projects. The first of a name counts. */
    async own(o: { recipes: readonly (BlueRecipe & { about?: string })[]; projects: readonly { name: string; path: string }[] | null; maxAge?: number }): Promise<OwnCommand[]> {
      const out = new Map<string, OwnCommand>()
      for (const [name, r] of recipeNames(o.recipes)) {
        const what = r.about ?? (r.task === r.title ? undefined : r.task.trim().split('\n')[0])
        out.set(name, { ...clean({ name, what: r.loaded ? what ? `Betöltött fájlból: ${what}` : 'Betöltött fájlból.' : what, from: 'recipe' }), message: (args) => recipeTask(r.task, args), loaded: r.loaded === true })
      }
      if (!o.projects) return [...out.values()]
      const config = deps.config && path.isAbsolute(deps.config) ? deps.config : standard
      const everywhere = await look(null, config, o.maxAge), theirs = new Map<string, { c: BlueCommand; projects: string[] }>()
      for (const p of o.projects.slice(0, 30)) for (const { place, real: _real, shell: _shell, ...c } of await look(p.path, config, o.maxAge, true)) {
        if (place === 'project') { const known = theirs.get(c.name); if (known) known.projects.push(p.name); else theirs.set(c.name, { c, projects: [p.name] }) }
      }
      const add = (c: BlueCommand, projects: string[]): void => { if (!out.has(c.name)) out.set(c.name, { ...c, message: (args) => skillTask(c.name, args, projects), loaded: false }) }
      for (const { place: _place, real: _real, shell: _shell, ...c } of everywhere.filter((x) => x.place === 'own')) add(c, [])
      for (const { c, projects } of theirs.values()) add(c, projects)
      for (const { place: _place, real: _real, shell: _shell, ...c } of everywhere.filter((x) => x.place === 'plugin')) add(c, [])
      return [...out.values()].slice(0, COMMANDS_MAX)
    }
  }
}
