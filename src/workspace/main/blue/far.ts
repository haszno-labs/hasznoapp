// The computer's other agents as the owner's phone shows them: which panels work, and what they ask. Only while the owner's
// switch lets the phone lead the computer; names, the project's name and words only with the second one. No path or panel id goes out.
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import type { BlueWaiting, BlueWork, BlueWorkPull } from '../../types'
import type { ContextUse } from './context'
import { cleanText, oneLine, visible } from './logic'
import { isCloud } from './cloud'
import { hideSecrets, type MachineAgent, type Prompt } from './machine'
import { accountName, outwardName, withoutPlaces } from './outward'
import { steady } from './waiting'

export interface FarPanel { name: string; state: 'working' | 'waiting' | 'idle'; /** Says nothing of the panel (taskId). */ id: string; kind: MachineAgent['kind']
  /** Since when it is at work, or at rest after its work; absent when that began before anyone looked. */ since?: string; /** BLUE opened it. */ own?: true; /** The further Claude account it runs with. */ account?: string; /** The phone may stop it now. */ stops?: true; /** It takes a message from the phone now. */ takes?: true; /** The phone may open its conversation (chat.ts). */ chat?: true
  /** The name of the project it works in. */ project?: string; /** The last line it said. */ doing?: string; /** The tool it is in now. */ tool?: string
  /** How full its context is. */ context?: ContextUse; /** Where its work runs, when not on this computer. */ place?: MachineAgent['place']; /** Of an agent in the Claude cloud: its session on claude.ai. */ link?: string }
/** What is known of an agent beside its title; told only with the second switch. */
export type About = (a: MachineAgent) => { project?: string; doing?: string }
/** text null: to be read at the computer only. */
export interface FarQuestion { id: string; /** The panel that asks (taskId). */ agent?: string; name: string; kind: BlueWaiting['kind']; text: string | null; /** What may be chosen from the phone; text is the whole question then. */ options?: Choice['options'] }
/** An open choice as machine.prompt() reads it: whole, or not at all. */
export type Choice = Prompt
export interface Far { panels: FarPanel[]; questions: FarQuestion[] }

/** As many as the phone has squares for. */
export const PANELS_MAX = 38
export const QUESTIONS_MAX = 10
/** A question stands this long before it calls the owner: they may be sitting in front of it. */
export const STANDS_MS = 60_000
/** …and this long while the owner has the phone page open: long enough to be no screen in motion. */
export const WATCHED_MS = 2000
/** A longer question is not cut: it is answered at the computer. */
export const CHOICE_MAX = 2000
/** Characters that take no place on a screen: a prompt with one of them would not look like what it is. */
const UNSEEN = /\p{Default_Ignorable_Code_Point}/u
/** Looks like what it is. In the owner's own window that is enough. */
export const allSeen = (c: Choice): boolean => !UNSEEN.test(c.text)
/** May be answered from the phone, as far as its words go. */
export const showsWhole = (c: Choice): boolean => c.text.length <= CHOICE_MAX && allSeen(c)
export const KIND: Record<MachineAgent['kind'], string> = { claude: 'Claude Code', codex: 'Codex', worker: 'Háttérmunkás' }

/** The same while the same words stand in the same panel; it tells the server nothing of either. */
export const questionId = (w: Pick<BlueWaiting, 'id' | 'kind' | 'text'>): string => idOf([w.id, w.kind, steady(w.text).replace(/\s+/g, ' ')])
/** Of an agent, for the phone's stop button. Another agent in the same panel has another one. */
export const taskId = (a: Pick<MachineAgent, 'id' | 'kind' | 'pid'>): string => idOf(['task', a.id, a.kind, a.pid ?? null])
/** Of an open choice: another word in it, or another agent there, and it is another one. */
export const choiceId = (a: Pick<MachineAgent, 'id' | 'kind' | 'pid'>, text: string): string => idOf(['choice', taskId(a), steady(text)])
/** …and of a member of BLUE's own team. */
export const memberId = (run: string, agent: string): string => idOf(['member', run, agent])
/** Of a piece of work: the same as long as the app knows its tree, whatever branch is checked out there. */
export const workId = (tree: { path: string; branch: string }): string => idOf(['work', tree.path, tree.branch])
/** Of a project the owner may start work in; it does not leave the computer. */
export const projectId = (folder: string): string => idOf(['project', folder])
function idOf(what: unknown[]): string {
  const h = createHash('sha256').update(JSON.stringify(what)).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

export const nameOf = (a: MachineAgent, words: boolean): string =>
  // The sign Claude Code puts before its title goes; a path or a name of the home folder keeps its beginning, so that it is seen as one.
  (words && outwardName(a.title.replace(/^[^\p{L}\p{N}[~/\\.]+/u, ''), 80)) || KIND[a.kind]

/** The button is only for one that can be told from the next one in the same panel (taskId). */
const canStop = (a: MachineAgent, state: FarPanel['state']): boolean => a.kind === 'worker' || isCloud(a.id) ? state === 'working' || a.state === 'queued' : state === 'working' && a.pid !== undefined
/** The owner's home folder, where its name says something: /root does not. */
const HOME = /^\/[^/]+\/.*[^/]/.exec(homedir())?.[0] ?? null
/** …and as Claude Code names a project's folder (-home-x-project). */
const HOMES = HOME ? [HOME, HOME.replace(/[^A-Za-z0-9]/g, '-')] : []
/** A path that does not go on from a word: after an option (-I/x) and a line break inside JSON (\n/x) too. Of other addresses than the web's, those of a folder. */
const PATHS = /https?:\/\/\S+|(?:(?<![\w/.])|(?<=\\[nrt])|(?<=(?<![\w-])-[A-Za-z]))(?:file:\/\/|[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/"'`()<>]*(?=\/(?:home|Users|root|mnt|opt|srv|tmp|var|Volumes)\/))?(?:~\w{0,32}|\$HOME|\$\{HOME\})?(?!(?<=:)\/\/|\/\/[^\s/]*\.)(?:\/+(?:\\ |[^\s/"'`()<>])+){2,}/g
/** The same in quotes, where a name may have spaces. */
const QUOTED_PATHS = /(["'`])((?:file:\/\/)?(?:~|\$HOME|\$\{HOME\})?\/[^"'`<>\n]{1,1000})(?=\1)/g
function lastOf(p: string): string {
  const at = p.lastIndexOf('/') + 1, name = /^[\p{L}\p{N}_. -]*[\p{L}\p{N}_-]/u.exec(p.slice(at))?.[0] ?? ''
  // The home folder's own name is a name of the owner's.
  const home = /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]*)?\/+(?:home|Users)\/+$/.test(p.slice(0, at)) || (HOME !== null && p.slice(0, at + name.length).endsWith(HOME))
  return home ? `~${p.slice(at + name.length)}` : `…/${p.slice(at)}`
}
/** Of Windows, from its drive or from the computer that shares it (\\server\share), also as JSON writes it (C:\\Users). In quotes a name
 *  may have spaces; without them only one that a backslash follows. */
const WINDOWS = /(["'`])((?:[A-Za-z]:\\{1,8}|\\{2,8}[\p{L}\p{N}._-]{2,64}\\{1,8})[^"'`<>|\n]{2,1000})(?=\1)|(?:(?<![\p{L}\p{N}_])[A-Za-z]:[\\/]{1,8}|(?<![\p{L}\p{N}_:\\])\\{2,8}[\p{L}\p{N}._-]{2,64}\\{1,8})(?:[^\s\\/"'`()<>|:*?]+(?: [^\s\\/"'`()<>|:*?]+){1,6}(?=\\)|[^\s\\/"'`()<>|:*?]{2,})(?:[\\/]{1,8}(?:[^\s\\/"'`()<>|:*?]+(?: [^\s\\/"'`()<>|:*?]+){1,6}(?=\\)|[^\s\\/"'`()<>|:*?]+)){0,60}[\\/]{0,8}/gu
function lastOfWindows(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean)
  if (p.startsWith('\\')) return `…/${parts.at(-1)!}`
  return parts.length === 3 && /^users$/i.test(parts[1]!) ? '~' : parts.length > 2 ? `…/${parts.at(-1)!}` : p
}

/** What looks like a key was hidden first, and may have been a piece out of the middle of a path: a folder with a random name, or with
 *  long base64 also all that stands before it. What is left on both sides no longer looks like a path, but still names folders. */
const GONE = '[elrejtve]'
const WITH_GONE = /https?:\/\/\S+|(["'`])\[elrejtve\](?!@)[^"'`<>\n\\/]{0,1000}[\\/][^"'`<>\n]{0,1000}(?=\1)|(?:\\ |[^\s"'`()<>]){1,1000}/g
const PATH_BEFORE = /(^|[=:,;{[])(?:file:\/\/)?(?:~\w{0,32}|\$HOME|\$\{HOME\}|[A-Za-z]:)?[\\/].*$/
/** Not the sign at the end of a line that goes on. */
const GOES_ON = /\/|\\[\p{L}\p{N}_.-]{2}/u
function wholePaths(text: string): string {
  return !text.includes(GONE) ? text : text.replace(WITH_GONE, (word: string, quote?: string) => {
    if (quote) return quote + GONE
    const first = word.indexOf(GONE), last = word.lastIndexOf(GONE) + GONE.length
    if (first < 0 || /^https?:/.test(word)) return word
    const before = word.slice(0, first), behind = word.slice(last)
    // The password in an address: user:password@host/…
    if (behind.startsWith('@') || (before.includes('://') && !before.includes('file://'))) return word
    return `${before.replace(PATH_BEFORE, '$1…/')}${GOES_ON.test(word.slice(first)) ? GONE + (/[,;:)\]}]+$/.exec(behind)?.[0] ?? '') : word.slice(first)}`
  })
}

/** A path in a screen's line keeps only its last part, after a colon and as file:// too; a web address stays whole. One with a hidden part
 *  keeps nothing behind that part. */
export function short(text: string): string {
  const out = wholePaths(text).replace(WINDOWS, (all, quote?: string, p?: string) => quote ? quote + lastOfWindows(p!) : lastOfWindows(all).replace(/^~$/, '~\0'))
    // The rest of a user's name that has spaces in it, at the end of the path.
    .replace(/\0(?: \p{Lu}[\p{L}.-]+){0,3}/gu, '')
    .replace(QUOTED_PATHS, (all, quote: string, p: string) => /\s/.test(p) && !/\s[~$]?\//.test(p) && p.indexOf('/') < p.replace(/\/+$/, '').lastIndexOf('/') ? quote + lastOf(p.replace(/\/+$/, '')) : all)
    .replace(PATHS, (p) => p.startsWith('http') ? p : lastOf(p))
  // Where it is left after the paths: in a web address, or in the name of another folder.
  return HOMES.reduce((t, home) => t.split(home).reduce((all, rest) => all + (/^[\p{L}\p{N}_]/u.test(rest) ? home : '~') + rest), out)
}
const told = (text: string | undefined, max: number): string => hideSecrets(oneLine(visible(cleanText(text ?? '', 500)))).trim().slice(0, max).replace(/[\ud800-\udbff]$/, '')

/** The project a folder belongs to: the nearest known one, else the folder's own name. Nothing for the home folder and what is above it. */
export function projectOf(folder: string | undefined, known: readonly { name: string; path: string }[], home: string): string | undefined {
  if (!folder || `${home}/`.startsWith(`${folder.replace(/\/+$/, '')}/`)) return undefined
  const near = known.filter((p) => folder === p.path || folder.startsWith(`${p.path}/`)).sort((a, b) => b.path.length - a.path.length)[0]
  return near?.name ?? path.basename(folder)
}

/** questions: those that go to the owner now. waiting: everything that stands on a screen. */
export function farOf(agents: readonly MachineAgent[], waiting: readonly BlueWaiting[], questions: readonly BlueWaiting[], words: boolean, about: About = () => ({}), choices: ReadonlyMap<string, Choice> = new Map()): Far {
  const asking = new Set(waiting.map((w) => w.id))
  const stateOf = (a: MachineAgent): FarPanel['state'] => asking.has(a.id) || a.state === 'question' || a.state === 'permission' ? 'waiting' : a.state === 'working' || a.state === 'running' ? 'working' : 'idle'
  // A worker that is done is no panel any more.
  const panels = agents.filter((a) => a.kind !== 'worker' || a.state === 'running' || a.state === 'queued').map((a): FarPanel => {
    const known = words ? about(a) : {}
    const project = outwardName(known.project, 80), doing = told(withoutPlaces(short(oneLine(visible(cleanText(known.doing ?? '', 500))))), 160), account = words ? accountName(a.account) : null
    const state = stateOf(a), cloud = isCloud(a.id)
    return { name: nameOf(a, words), state, id: taskId(a), kind: a.kind, ...(a.own ? { own: true as const } : {}), ...(canStop(a, state) ? { stops: true as const } : {}), ...(words && a.kind !== 'worker' && !cloud && state !== 'waiting' ? { takes: true as const } : {}), ...(words && a.kind !== 'worker' && !cloud ? { chat: true as const } : {}), ...(account ? { account } : {}), ...(project ? { project } : {}), ...(doing ? { doing } : {}), ...(a.place ? { place: a.place } : {}), ...(words && cloud && a.where.startsWith('https://claude.ai/code/') ? { link: a.where } : {}) }
  })
  // Too many for the phone: those at rest give way.
  const shown = panels.length > PANELS_MAX ? [...panels.filter((p) => p.state !== 'idle'), ...panels.filter((p) => p.state === 'idle')].slice(0, PANELS_MAX) : panels
  return {
    panels: shown,
    questions: questions.flatMap((w): FarQuestion[] => {
      const a = agents.find((x) => x.id === w.id)
      const open = words ? choices.get(w.id) : undefined
      if (a && open && showsWhole(open)) return [{ id: choiceId(a, open.text), agent: taskId(a), name: nameOf(a, words), kind: w.kind, text: open.text, options: open.options }]
      return a ? [{ id: questionId(w), agent: taskId(a), name: nameOf(a, words), kind: w.kind, text: words ? w.text.slice(0, 900).replace(/[\ud800-\udbff]$/, '') : null }] : []
    }).slice(0, QUESTIONS_MAX)
  }
}

/** A piece of work as the phone lists it. project: a name, never the folder. agent: the id in panels of the one open in it. */
export interface FarWork { id: string; name: string; project: string; branch: string; state: BlueWork['state']; agent?: string; madeAt?: string; added: number; removed: number; files: number; pull?: BlueWorkPull }
export const WORK_MAX = 30
/** What the server takes as a repository and a number. */
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/
const NUMBER_MAX = 99_999_999
/** A branch has slashes of its own, so each part is judged alone. */
export const outwardBranch = (branch: string): string => told(branch.split('/').map((part) => outwardName(part, 120) ?? '…').join('/'), 120)
/** The app makes its own ones of the name, so they go with that. */
const branchOf = (w: BlueWork, named: boolean): string => !named && w.branch.startsWith('blue/') ? 'blue/…' : outwardBranch(w.branch)
/** Only with the words. panels: what the phone is shown of the agents at the same time. */
export function workOf(list: readonly { work: BlueWork; agent: MachineAgent | null; tree: { root: string } }[], panels: readonly FarPanel[], known: readonly { name: string; path: string }[]): FarWork[] {
  return list.slice(0, WORK_MAX).map(({ work: w, agent, tree }): FarWork => {
    const panel = agent && panels.find((p) => p.id === taskId(agent))
    const name = outwardName(w.name, 80)
    return {
      id: w.id, name: name ?? 'Munka', project: outwardName(known.find((p) => p.path === tree.root)?.name, 80) ?? outwardName(w.repo, 80) ?? 'Projekt', branch: branchOf(w, name !== null),
      // The same agent never looks different in the two lists.
      state: panel?.state ?? w.state, ...(panel ? { agent: panel.id } : {}), ...(w.madeAt ? { madeAt: w.madeAt } : {}),
      added: w.added, removed: w.removed, files: w.files, ...(w.pull && REPO.test(w.pull.repo) && w.pull.number <= NUMBER_MAX ? { pull: w.pull } : {})
    }
  })
}

/** Longer than this between two looks, and what happened meanwhile is not known. */
export const LOOKS_MS = 2 * 60_000
/** Since when each is at work. What was at work already at the first look has no time: when it began is not known. A question in
 *  between belongs to the same work, a rest ends it. */
export function createClock(now: () => number): (list: readonly { id: string; busy: boolean }[]) => (id: string) => string | undefined {
  let since = new Map<string, number | null>(), looked = -Infinity
  return (list) => {
    const at = now(), blind = at - looked > LOOKS_MS
    looked = at
    since = new Map(list.filter((x) => x.busy).map((x) => [x.id, blind ? null : since.has(x.id) ? since.get(x.id)! : at]))
    return (id) => { const t = since.get(id); return t == null ? undefined : new Date(t).toISOString() }
  }
}

/** Since when each is at rest after its work. What was at rest at the first look, or has not worked yet, has no time: it has nothing new to tell. */
export function createRest(now: () => number): (list: readonly { id: string; busy: boolean }[]) => (id: string) => string | undefined {
  /** null: at work. */
  let rest = new Map<string, number | null>(), looked = -Infinity
  return (list) => {
    const at = now(), blind = at - looked > LOOKS_MS
    looked = at
    rest = new Map(list.flatMap((x): [string, number | null][] => {
      if (x.busy) return [[x.id, null]]
      const since = rest.get(x.id)
      // At work before nobody looked for a while: when it ended is not known, and it may have been long ago.
      return since === undefined || (since === null && blind) ? [] : [[x.id, since ?? at]]
    }))
    return (id) => { const t = rest.get(id); return t == null ? undefined : new Date(t).toISOString() }
  }
}

/** Which questions have stood long enough. One that has gone out stays, though the owner closes the phone page: it must not be news twice. */
export function createStanding(now: () => number, watched: () => boolean = () => false): (waiting: readonly BlueWaiting[]) => BlueWaiting[] {
  let since = new Map<string, { at: number; out: boolean }>()
  return (waiting) => {
    const at = now(), needed = watched() ? WATCHED_MS : STANDS_MS
    since = new Map(waiting.map((w) => [questionId(w), since.get(questionId(w)) ?? { at, out: false }]))
    return waiting.filter((w) => { const q = since.get(questionId(w))!; return q.out ||= at - q.at >= needed })
  }
}

/** Never the first character of the input line is the phone's own: / ! or # would be a command there. The one exception is a command the
 *  owner picks as one (kind 'slash'): it takes a way of its own (slash.ts), and only a name that is on the disk at that moment. */
export const REPLY = 'A tulajdonos válasza telefonról: '
export const MESSAGE = 'A tulajdonos üzenete telefonról: '
