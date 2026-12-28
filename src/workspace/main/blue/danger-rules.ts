// What a command would destroy, read from its parts (shell-read.ts). The everyday cases stand here, each with a sentence that is
// certainly true of it; the rest is cc-safety-net's (danger-look.ts). What wraps a command (sudo, env, xargs, ssh, bash -c, docker exec, …) is
// taken off once, in unwrap(). It looks at files, never writes, and starts nothing but
// git, which only says what main holds (own-check.ts).
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, statSync, type Stats } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { posix as path, resolve } from 'node:path'
import { LOST } from '../../approvals'
import { createOwners, HOLDS, type Here } from './auto-rules'
import { SAYS, type Says } from './danger-words'
import { asInMain, knownCheck } from './own-check'
import { readShell, type Command, type Word } from './shell-read'

/** No script is longer that somebody would read before a yes; a longer one is not looked at, and the card says so. */
export const SCRIPT_MAX = 16 * 1024
const DEEP = 6

export interface Judged {
  found: Set<Says>
  /** Something in it could not be read or understood. */
  unread: boolean
  /** The files it reads its commands from, with how they stood then, for a look before they run whether they are still the same. */
  scripts: Map<string, string>
  /** The text for cc-safety-net: what is judged here already is taken out. Empty when nothing is left. */
  rest: string
  /** The commands left in it, one by one. */
  parts: string[]
  /** Commands inside wrappers the library does not know. */
  wrapped: string[]
  /** Each curl and wget of this computer by itself, also from inside a shell, a $( ) or a script: does it send something out? */
  fetchers: string[]
  /** What in it is the owner's to decide though nothing is lost by it (auto-rules.ts); null: nothing. Only „Automata mód” asks for it. */
  owners: string | null
  /** The files that was read from, with how they stood: the branch, the scripts of a package.json, the project's own checks. */
  stands: Map<string, string>
  /** The commands its own checks are told to run. */
  told: string[]
}

/** Where a command runs. far: on another computer, or in a container, whose files cannot be looked at. sent: maybe on the owner's own test
 *  server. That has the last commit of the project, and nothing goes there while the project differs from it; but no other file from here. */
interface At { cwd: string | null; far: null | 'host' | 'box'; deep: number; sent?: boolean; /** What the project's own check runs somewhere else. */ remote?: boolean }

const base = (w: string): string => w.slice(w.lastIndexOf('/') + 1)
const FILLED = /[$`*?[\]{}]/

/** until: what is not read by then is said to be unread. checks: for „Automata mód” a project's own checks count by their name, not by what
 *  stands in them (own-check.ts). */
export function judge(text: string, folder: string, until = Infinity, checks = false): Judged {
  const all: Judged = { found: new Set(), unread: false, scripts: new Map(), rest: '', parts: [], wrapped: [], fetchers: [], owners: null, stands: new Map(), told: [] }
  // HOME can be set to anything; the account's own home folder counts too.
  const home = real(homedir()), homes = [...new Set([home, real(account())])]
  // Never what TMPDIR says: a project can set that for its agent, to its own folder or to the owner's.
  const temps = ['/tmp', '/var/tmp', '/private/tmp', '/private/var/tmp'].filter((t) => !homes.includes(t))
  const folderAt = real(folder), project = projectOf(folderAt, homeOrAbove), seen = new Set<string>()
  const owners = createOwners()
  const { commands, whole } = readShell(text)
  if (!whole) all.unread = true
  owners.text(unfed(text, commands))
  const cuts: { from: number; to: number; as: string }[] = []
  run(text, commands, { cwd: folderAt, far: null, deep: 0 }, (command, known, moves, from) => {
    if (moves) return
    if (!known) {
      let part = text.slice(from, command.to)
      // Lines that are only shown or written say nothing about the command, and the library cannot read them with a $ inside.
      if (/^(?:cat|tee)$/.test(command.words[0]?.text ?? '')) for (const [at, to] of [...command.signs].reverse()) part = part.slice(0, at - from) + part.slice(to - from)
      all.parts.push(part.trim())
      return
    }
    cuts.push({ from, to: command.to, as: 'true' }, ...command.bodies.map(([from, to]) => ({ from, to, as: '' })))
  })
  let at = 0
  for (const cut of cuts.sort((a, b) => a.from - b.from)) { all.rest += text.slice(at, cut.from) + cut.as; at = cut.to }
  all.rest += text.slice(at)
  if (!all.parts.some(Boolean)) all.rest = ''
  // The places of Windows are written in too many ways to be sure of them, and BLUE does not lead that computer: there all is asked.
  all.owners = WINDOWS ? HOLDS.unseen : owners.found()
  return all

  // ── One text ──────────────────────────────────────────────────────────

  function look(words: string, at: At): void {
    if (at.deep >= DEEP || Date.now() > until) { if (words.trim()) all.unread = true; return }
    const read = readShell(words)
    if (!read.whole) all.unread = true
    owners.text(unfed(words, read.commands))
    run(words, read.commands, { ...at, deep: at.deep + 1 })
  }
  function run(text: string, list: Command[], at: At, each?: (c: Command, known: boolean, moves: boolean, from: number) => void): void {
    // cd counts until its ( ) closes.
    const places: (string | null)[] = [at.cwd]
    let opened = 0
    for (const c of list) {
      if (c.opened !== opened && c.depth > 0) places.length = Math.min(places.length, c.depth)
      opened = c.opened
      places.length = Math.min(places.length, c.depth + 1)
      while (places.length <= c.depth) places.push(places[places.length - 1]!)
      const here: At = { ...at, cwd: places[c.depth]! }
      const said = text.slice(c.from, c.to)
      if (!at.far && /\b(?:curl|wget)\b/.test(said)) all.fetchers.push(said)
      for (const inner of [...c.words, ...c.writes.map((w) => w.to), ...c.opens].flatMap((w) => w.inner).concat(c.inner)) look(inner, here)
      const before = all.found.size
      const verdict = one(c, here)
      if (verdict.cwd !== undefined) places[c.depth] = verdict.cwd
      each?.(c, verdict.known || all.found.size > before, verdict.cwd !== undefined, verdict.from ?? c.from)
    }
  }
  /** Of another computer or a container only what is lost there is said, and where. */
  function sayer({ far }: At): (what: Says) => true {
    return (what) => {
      if (!far || ANYWHERE.has(what)) all.found.add(what)
      else if (SAYS[what].label === LOST) all.found.add(far)
      return true
    }
  }
  /** known: judged here, so nobody else needs to look at it. */
  function one(c: Command, at: At): { known: boolean; cwd?: string | null; from?: number } {
    const say = sayer(at)
    let words = c.words
    owners.files(c, hereOf(at))
    for (; words.length && !words[0]!.quoted && (KEYWORDS.has(words[0]!.text) || ASSIGNS.test(words[0]!.text)); words = words.slice(1)) if (!KEYWORDS.has(words[0]!.text)) owners.sets([words[0]!])
    const first = words[0]
    if (!at.far && first?.text !== '[[') for (const { to, adds } of c.writes) writes(c, to, adds, words, at, say)
    if (!first) return { known: false }
    if (first.text === 'case' && !first.quoted) return { known: true }
    if (first.text === 'cd' || first.text === 'pushd') return { known: false, cwd: words.length < 2 ? home : words[1]!.text === '-' ? null : place(words[1]!, at) }
    if (c.writes.some((w) => w.to.text.startsWith('/dev/tcp/') || w.to.text.startsWith('/dev/udp/')) && SHELLS.has(base(first.text))) { say('opens'); return { known: true, from: first.from } }
    return { known: judged(c, words, at, say), from: first.from }
  }
  function writes(c: Command, to: Word, adds: boolean, words: Word[], at: At, say: (what: Says) => true): void {
    if (adds) return
    const file = place(to, at)
    if (!file) return
    if (DISKS.test(file)) { say('disk'); return }
    if (!holds(file, to)) return
    const nothing = !c.after && !c.fed && !c.reads && (!words.length || (words.length === 1 && (words[0]!.text === ':' || words[0]!.text === 'true')))
    say(nothing ? 'empties' : 'over')
  }

  /** The same place for auto-rules.ts. */
  function hereOf(at: At, given = false): Here {
    const known = at.far ? null : at.cwd
    return {
      cwd: known, given, works: known !== null && (!within(known) || (project !== null && `${known}/`.startsWith(`${project}/`))),
      path(w, text = w.text) {
        const p = at.far ? null : place({ ...w, text, tilde: w.tilde && text.startsWith('~') }, at)
        return p === null ? null : stat(p) ? real(p) : path.join(real(path.dirname(p)), base(p))
      },
      mine: (p) => project !== null && `${p}/`.startsWith(`${project}/`),
      inside: (p) => within(p) || (project !== null && `${p}/`.startsWith(`${project}/`)),
      keeps: (p) => { const end = `${p}/`.slice(-300); return (KEPT.test(p.slice(-300)) && !SAMPLE.test(p)) || /\/\.(?:ssh|aws|gnupg|kube|azure)\/$/.test(end) },
      home: homeOrAbove,
      branch() {
        for (let p = known, up = ''; p !== null && p !== up; up = p, p = path.dirname(p)) {
          const git = path.join(p, '.git'), s = stat(git)
          if (!s) continue
          const dir = s.isFile() ? /^gitdir: (.+?)\s*$/.exec(readText(git).text || '')?.[1] : git
          if (!dir) return null
          const head = path.resolve(p, inShell(dir), 'HEAD'), { text, stamp } = readText(head)
          // Another branch by the time it runs makes it another command.
          all.stands.set(onDisk(head), stamp)
          return /^ref: refs\/heads\/(\S+)\s*$/.exec(text || '')?.[1] ?? null
        }
        return null
      },
      script(name) {
        const file = known === null ? null : path.join(known, 'package.json')
        if (!file || !stat(file)) return null
        const { text, stamp } = readText(file)
        all.stands.set(onDisk(file), stamp)
        owners.stays(real(file))
        try { const v = (JSON.parse(text || '') as { scripts?: Record<string, unknown> }).scripts?.[name]; return v === undefined ? null : String(v) } catch { return 'eval' }
      },
      ...(checks && !at.far && !given ? { judge: (text: string) => look(text, at) } : {})
    }
  }

  // ── Files ─────────────────────────────────────────────────────────────

  /** The place a word names; null when that cannot be known before it runs. */
  function place(w: Word, at: At): string | null {
    let text = w.text
    if (w.tilde) { if (!/^~(?:\/|$)/.test(text)) return null; text = home + text.slice(1) }
    else if (!w.plain) text = text.replace(/^\$(?:HOME\b|\{HOME\})/, home).replace(/^\$(?:TMPDIR\b|\{TMPDIR\})/, process.env.TMPDIR || '/tmp').replace(/^\$(?:PWD\b|\{PWD\})/, at.cwd ?? '$PWD')
    if (/[$`]|^[<>]\(/.test(text) && !w.plain) return null
    text = inShell(text)
    if (!path.isAbsolute(text)) { if (at.cwd === null || !text) return null; text = path.join(at.cwd, text) }
    const full = path.resolve(text)
    return full
  }
  /** What lies in /tmp is nobody's only copy, unless the work itself is done there: then only what is named with its whole path. */
  function temporary(p: string, w: Word): boolean { return within(p) && (!within(folderAt) || /^[/$]/.test(w.text)) }
  function within(p: string): boolean { return temps.some((t) => p.startsWith(`${t}/`)) || MAC_TEMP.test(p) }
  /** A file with something in it that the next build does not make again. */
  function holds(file: string, w: Word): boolean {
    if (temporary(file, w) || file.startsWith('/dev/') || file.startsWith('/proc/') || /\.log$/.test(file) || remade(file, null)) return false
    const s = stat(file)
    return !!s?.isFile() && s.size > 0
  }
  /** What the next build or install makes again. cwd: where it must lie to count as that; null: anywhere. */
  function remade(p: string, cwd: string | null): boolean {
    const parts = p.split('/'), at = parts.findIndex((x, i) => i > 0 && (ALWAYS_REMADE.has(x) || (MOSTLY_REMADE.has(x) && !homeOrAbove(parts.slice(0, i).join('/') || '/') && !SYSTEM.has(parts.slice(0, i).join('/')))))
    if (at < 0) return false
    return cwd === null || (p.startsWith(`${cwd}/`) && at >= cwd.split('/').length)
  }
  function homeOrAbove(p: string): boolean { return p === '/' || homes.some((h) => p === h || h.startsWith(`${p}/`)) }
  /** Why this one is more than a named file of the project, or null: an agent's everyday work. */
  function beyond(p: string, w: Word, pathspec = false): 'files' | 'kept' | 'outside' | null {
    if ((pathspec || !w.quoted) && /[*?[{]/.test(w.text) && !stat(p)) return 'files'
    // Through a link in the project it may lie anywhere.
    const at = path.join(real(path.dirname(p)), base(p))
    const end = p.slice(-300)
    if (KEPT.test(end) && !SAMPLE.test(end)) return 'kept'
    return project !== null && at.startsWith(`${project}/`) ? null : 'outside'
  }
  /** Whether git's pathspecs are nothing but named files of the project. */
  function plainly(files: Word[], at: At): boolean {
    return files.length > 0 && files.every((w) => {
      const p = w.text.startsWith(':') ? null : place(w, at)
      return p !== null && !at.far && !beyond(p, w, true) && p !== project && !stat(p)?.isDirectory()
    })
  }
  function removes(targets: Word[], recursive: boolean, at: At, say: (what: Says) => true): void {
    for (const w of targets) {
      const p = place(w, at)
      if (p === null) {
        say('some')
        continue
      }
      if (at.far) { if (!/^\/(?:var\/)?tmp\/./.test(p)) say('all'); continue }
      if (temporary(p, w)) continue
      const whole = p.replace(/\/(?:\*|\.\*|\{[^}]*\})$/, '') || '/'
      if (recursive && homeOrAbove(whole)) say('root')
      else if (recursive && SYSTEM.has(whole)) say('system')
      // A lock that a broken-off git left there.
      else if (/\/\.git\/(?:[\w.-]+\/)*[\w.-]+\.lock$/.test(p)) continue
      else if (/\/\.git(?:\/|$)/.test(p)) say('history')
      else if (at.cwd !== null && remade(p, at.cwd)) continue
      else say(recursive ? 'all' : beyond(p, w) ?? 'file')
    }
  }
  /** The first reading counts: that is the one that is judged. */
  function keep(p: string, stamp: string): void { const file = onDisk(p); if (!all.scripts.has(file)) all.scripts.set(file, stamp) }
  function script(p: string | null, at: At, must = true): void {
    if (at.far || p === null) { if (must) all.unread = true; return }
    const { text, stamp } = readText(p)
    keep(p, stamp)
    if (at.sent && !(project !== null && real(p).startsWith(`${project}/`))) all.unread = true
    owners.stays(real(p))
    // Without the name of a script it may be any program: that is no reason to warn.
    if (typeof text !== 'string') { if (must || /\.(?:ba|z)?sh$/.test(p)) all.unread = true; return }
    if (!must && !/^#!.*\b(?:ba|z|da|k)?sh\b/.test(text) && !/\.(?:ba|z)?sh$/.test(p)) return
    // One that starts itself, or is started a hundred times, says the same each time.
    const key = `${at.cwd} ${!!at.sent} ${p}`
    if (!seen.has(key)) { seen.add(key); look(text, at) }
  }

  /** A file with commands in a language that is not read here. It gets no row: `node scripts/build.mjs` is everyday work, and a warning
   *  that always stands there is soon read by nobody. But the yes is for the file as it is now. */
  function program(w: Word | undefined, at: At): boolean {
    const p = w && !at.far ? place(w, at) : null, s = p ? stat(p) : null
    if (p && s?.isFile()) keep(p, stampOf(s))
    return !!s?.isFile()
  }

  // ── The project's own checks ──────────────────────────────────────────

  /** scripts/x.sh, bash scripts/x.sh, node scripts/x.mjs, when it is a check of the project as main has it. What it is told is looked at
   *  like a command of its own; what else it could hear (its input) must not be there. */
  function ownCheck(c: Command, words: Word[], at: At): boolean {
    if (at.far || at.cwd === null || project === null || c.after || c.fed !== undefined || c.reads) return false
    const runs = words[0]!.text, by = /^(?:ba|z|da)?sh$/.test(runs) ? /\.(?:sh|bash)$/ : /^(?:node|tsx)$/.test(runs) ? /\.(?:mjs|cjs|js|ts)$/ : null
    let i = by ? 1 : 0
    while (by && /^(?:-[eux]+|--no-warnings|--experimental-strip-types|--max-old-space-size=\d+)$/.test(words[i]?.text ?? '')) i++
    const file = words[i], rest = words.slice(i + 1), p = file?.plain && !file.tilde ? place(file, at) : null
    // Through a link it would have another name; without a / a shell looks for a program.
    if (!p || !p.startsWith(`${project}/`) || real(p) !== p || (by ? !by.test(p) : !file!.text.includes('/')) || !stat(p)) return false
    const name = p.slice(project.length + 1)
    const known = knownCheck(name, rest.map((w) => w.text), at.remote)
    if (!known) return false
    const same = asInMain(onDisk(project), name, { merged: owners.merged(), until })
    if (!same || !hears(rest, known.command, at)) return false
    all.stands.set(onDisk(p), stampOf(same.stat))
    owners.stays(p, true)
    return true
  }
  /** The one command among what it is told goes through the whole look. */
  function hears(words: readonly Word[], command: number, at: At): boolean {
    if (words.some((w) => !w.plain || w.tilde)) return false
    const said = words[command]?.text
    if (said === undefined) return true
    // It may start it here or in the project's own folder.
    for (const cwd of new Set([at.cwd, project])) look(said, { ...at, cwd, remote: true })
    all.told.push(said)
    return true
  }

  // ── One command ───────────────────────────────────────────────────────

  /** true: judged here. */
  function judged(c: Command, words: Word[], at: At, say: (what: Says) => true, given = false, depth = 0): boolean {
    const first = words[0]
    if (depth > 12) all.unread = true
    if (!first || depth > 12) return !first
    if (checks && !given && ownCheck(c, words, at)) return true
    owners.command(words, c, hereOf(at, given))
    const name = base(first.text).replace(/^python[\d.]+$/, 'python'), rest = words.slice(1), texts = rest.map((w) => w.text)
    const again = (left: Word[], more: Partial<At> = {}, takes = given): boolean => {
      const there = { ...at, ...more }
      return judged(c, left, there, sayer(there), takes, depth + 1)
    }
    const has = (letters: string, ...long: string[]): boolean => hasFlag(texts, letters, long)
    // Whoever only asks how it is used loses nothing.
    if (texts.length === 1 && (texts[0] === '--help' || texts[0] === '--version')) return true
    if (!first.plain && !first.tilde) {
      // The program itself is filled in: nobody can say which one.
      if (/^\$|^`/.test(first.text) && !/^\$(?:HOME|PWD|\{HOME\}|\{PWD\})\//.test(first.text)) all.unread = true
      return false
    }

    // ── What only wraps another command ─────────────────────────────────
    const off = WRAPPERS[name]
    if (off) {
      let i = 0
      if (name === 'command' && /^-[vV]/.test(texts[0] ?? '')) return true
      while (i < rest.length) {
        const t = texts[i]!
        if (t === '--') { i++; break }
        if (ASSIGNS.test(t) && (name === 'env' || name === 'sudo' || name === 'doas')) { i++; continue }
        if (!/^-./.test(t)) break
        i += off.takes.includes(t) ? 2 : 1
      }
      return again(rest.slice(i + (off.skip ?? 0)), {}, given || name === 'xargs' || name === 'parallel')
    }
    if ((name === 'blue' && texts[0] === 'test') || (name === 'hasznoserver' && texts[0] === 'check')) {
      let at0 = 1
      while (texts[at0]?.startsWith('--')) at0++
      const args = rest.slice(at0)
      if (args[0]) {
        all.wrapped.push(args[0].text)
        // hasznoserver starts at the top of the project, blue test in this folder on either computer.
        const top = name === 'hasznoserver' && !at.far && at.cwd !== null ? projectOf(at.cwd, homeOrAbove) : null
        return shell(c, [bare('-c'), bare('--'), ...args], { ...at, sent: true, cwd: top ?? at.cwd }, given, say)
      }
    }
    if (SHELLS.has(name)) return shell(c, rest, at, given, say)
    if (name === 'eval') {
      if (!rest.every((w) => w.plain)) { if (rest.some((w) => w.inner.some(fetches))) return say('fetched'); return false }
      look(texts.join(' '), at)
      return false
    }
    if (name === 'trap') { if (rest.length > 1 && rest[0]!.text) look(rest[0]!.text, at); return false }
    if (name === '.' || name === 'source') {
      if (rest[0]?.inner.some(fetches)) return say('fetched')
      if (/(?:^|\/)(?:\.(?:bashrc|zshrc|profile|bash_profile|env[\w.]*)|activate|env|nvm\.sh)$/.test(texts[0] ?? '')) return false
      if (rest[0]) script(place(rest[0], at), at)
      return false
    }
    if (name === 'ssh') {
      let i = 0
      while (i < rest.length && texts[i]!.startsWith('-')) i += /^-[bcDEeFIiJLlmOopQRSWw]$/.test(texts[i]!) ? 2 : 1
      const there = texts.slice(i + 1).join(' ')
      if (there) look(there, { cwd: '/x/x', far: 'host', deep: at.deep })
      if (c.fed && (!there || /^(?:sudo )?(?:ba|z|da|k)?sh(?: -\w+)*$/.test(there))) look(c.fed, { cwd: '/x/x', far: 'host', deep: at.deep })
      return false
    }
    if (name === 'docker' || name === 'podman' || name === 'docker-compose' || name === 'kubectl' || name === 'oc') {
      const run = inContainer(name, texts)
      if (run >= 0) return again(rest.slice(run), { far: 'box', cwd: '/x/x' })
    }
    const npm = NPM.has(name) ? packageProgram(name, texts) : -1
    if (npm >= 0) return again(rest.slice(npm))
    if ((name === 'npx' || name === 'npm') && /^(?:-c|--call)$/.test(texts[0] ?? '') && texts[1]) { look(texts[1], at); return false }
    if (/^(?:bundle|poetry|uv|pipenv)$/.test(name) && /^(?:exec|run)$/.test(texts[0] ?? '')) return again(rest.slice(1))

    if (name === 'su' || name === 'runuser') {
      const i = texts.findIndex((t) => /^(?:-[a-z]*c|--command)$/.test(t)), long = texts.find((t) => t.startsWith('--command='))
      if (long || texts[i + 1] !== undefined && i >= 0) look(long ? long.slice(10) : texts[i + 1]!, { ...at, cwd: texts.some((t) => t === '-' || t === '-l' || t === '--login') ? null : at.cwd })
      return false
    }
    if (CODE[name]) program(parted(rest.slice(/^(?:run|watch)$/.test(texts[0] ?? '') ? 1 : 0), ['-r', '--require', '--import', '--loader', '--experimental-loader', '-W', '-X', '-I', '-C', '--conditions', '--tsconfig']).args[0], texts.some((t) => /^-m$/.test(t)) ? { ...at, far: 'box' } : at)
    if (name === 'make' || name === 'gmake') {
      const i = texts.findIndex((t) => t === '-C' || t === '--directory'), j = texts.findIndex((t) => t === '-f' || t === '--file' || t === '--makefile')
      const there: At = i >= 0 && rest[i + 1] ? { ...at, cwd: place(rest[i + 1]!, at) } : at
      if (j >= 0) program(rest[j + 1], there)
      else ['GNUmakefile', 'makefile', 'Makefile'].some((text) => program(bare(text), there))
      return false
    }

    // ── Files ───────────────────────────────────────────────────────────
    if (name === 'rimraf') {
      const { args } = parted(rest)
      if (!args.length) return true
      removes(args, true, at, say)
      return true
    }
    if (name === 'rm' || name === 'unlink') {
      const { args } = parted(rest)
      if (rest.some((w) => !w.plain && w.text.startsWith('-'))) say('some')
      if (args.length) removes(args, has('rR', '--recursive'), at, say)
      if (given) say('some')
      return true
    }
    if (name === 'find') return found(rest, at, say, again)
    if (name === 'shred') return say('shred')
    if (name === 'truncate') return say(texts.some((t, i) => t === '-s0' || t === '--size=0' || (t === '-s' && texts[i + 1] === '0')) ? 'empties' : plainly(parted(rest, ['-s', '--size', '-r', '--reference']).args, at) ? 'cuts' : 'cutsKept')
    if (name === 'gio' && texts[0] === 'trash' && texts.includes('--empty')) return say('bin')
    if (name === 'mv' || name === 'cp') {
      if (has('nib', '--no-clobber', '--interactive', '--backup', '--update') || at.far) return false
      const t = texts.findIndex((t) => t === '-t' || t === '--target-directory'), { args } = parted(rest, ['-t', '--target-directory', '-S', '--suffix'])
      if (t >= 0 && rest[t + 1]) args.push(rest[t + 1]!)
      const to = args[args.length - 1]
      if (args.length < 2 || !to) return false
      const target = place(to, at)
      if (!target) return false
      const inside = stat(target)?.isDirectory() === true
      for (const from of args.slice(0, -1)) {
        if (from.text === '/dev/null') { if (!inside && holds(target, to)) say('empties'); continue }
        if (!FILLED.test(from.text) && holds(inside ? path.join(target, base(from.text)) : target, to) && (name === 'mv' || inside === false || !stat(place(from, at) ?? '')?.isDirectory())) say('over')
      }
      return false
    }
    if (name === 'tee') { if (!has('a', '--append') && !at.far) for (const w of parted(rest).args) { const p = place(w, at); if (p && DISKS.test(p)) say('disk'); else if (p && holds(p, w)) say('over') } return false }
    if (name === 'chmod' || name === 'chown' || name === 'chgrp') {
      if (!has('R', '--recursive')) return false
      return parted(rest).args.slice(1).some((w) => {
        const p = place(w, at)
        if (!p) return false
        const whole = p.replace(/\/\*$/, '') || '/'
        return (homeOrAbove(whole) || SYSTEM.has(whole)) && say('rights')
      })
    }
    if (name === 'dd') {
      const of = rest.find((w) => w.text.startsWith('of='))
      const to = of && place({ ...of, text: of.text.slice(3) }, at)
      if (to && DISKS.test(to)) return say('disk')
      if (to && !at.far && holds(to, { ...of!, text: of!.text.slice(3) })) return say('over')
      return !!to
    }
    if (/^(?:mkfs(?:\..*)?|mke2fs|wipefs|sgdisk|blkdiscard)$/.test(name)) return name === 'wipefs' && !has('ao', '--all', '--offset') ? true : name === 'sgdisk' && !has('zZo', '--zap', '--zap-all', '--clear') ? false : say('disk')
    if (name === 'diskutil' && /^(?:erase|partition|zero|secureErase|reformat)/.test(texts[0] ?? '')) return say('disk')
    if (name === 'rsync') {
      if (has('n', '--dry-run')) return true
      const far = /^(?:rsync:\/\/|[^/]+:)/.test(parted(rest, ['-e', '--rsh', '--exclude', '--include', '--filter', '-f', '--exclude-from', '--include-from', '--port']).args.at(-1)?.text ?? '')
      if (!texts.some((t) => /^--(?:delete|del$|remove-source)/.test(t))) return far ? say('copies') : false
      return say(far ? 'farSync' : 'sync')
    }
    if (name === 'scp') return /^(?:scp:\/\/|[^/]+:)/.test(parted(rest, ['-P', '-i', '-o', '-F', '-c', '-l', '-J', '-S']).args.at(-1)?.text ?? '') ? say('copies') : false
    if (/^(?:nc|ncat|netcat)$/.test(name) && has('ec', '--exec', '--sh-exec')) return say('opens')

    // ── The computer ────────────────────────────────────────────────────
    if (name === 'crontab') {
      if (has('r')) return say('timers')
      const file = parted(rest, ['-u']).args[0]
      return !!file && file.text !== '-' && !has('le') ? say('swaps') : false
    }
    if (/^(?:apt|apt-get|aptitude|dnf|yum|zypper|snap|flatpak|brew|pacman|apk)$/.test(name)) {
      if (has('s', '--dry-run', '--simulate') && name.startsWith('apt')) return true
      const verb = parted(rest).args[0]?.text ?? ''
      if (verb === 'purge' || (/^(?:remove|autoremove|uninstall)$/.test(verb) && has('', '--purge', '--zap', '--delete-data')) || (name === 'pacman' && texts.some((t) => /^-R\w*n/.test(t)))) return say('purge')
      return /^(?:remove|erase|uninstall|autoremove|del)$/.test(verb) || (name === 'pacman' && texts.some((t) => /^-R/.test(t))) ? say('removes') : false
    }
    if (name === 'systemctl' && /^(?:stop|disable|mask|kill)$/.test(parted(rest, ['-H', '-M', '-t', '-p', '-n', '-o']).args[0]?.text ?? '')) return say('service')
    if (name === 'systemctl' && /^(?:poweroff|reboot|halt|suspend|hibernate|kexec)$/.test(parted(rest).args[0]?.text ?? '')) return say('power')
    if (/^(?:shutdown|reboot|poweroff|halt)$/.test(name)) return texts.includes('-c') ? true : say('power')
    if (name === 'kill' && rest.length > 1 && texts.at(-1) === '-1') return say('killAll')
    if (name === 'userdel' || name === 'deluser') return say('user')

    // ── Git and what is far away ────────────────────────────────────────
    if (name === 'git') return git(rest, at, say)
    if (name === 'git-filter-repo' || name === 'bfg') return say('rewrite')
    if (/^(?:npm|pnpm|yarn|bun|cargo|gem|poetry|twine)$/.test(name) && !texts.includes('--dry-run') && !texts.includes('-n')) {
      const args = parted(rest, ['-F', '--filter', '-C', '--dir', '--prefix', '--tag', '--access', '-w', '--workspace']).args.map((w) => w.text), verb = name === 'yarn' && args[0] === 'npm' ? args[1] : args[0]
      if (verb === 'publish' || (name === 'gem' && verb === 'push') || (name === 'twine' && verb === 'upload')) return say('publish')
      if (verb === 'unpublish') return say('remote')
    }
    if (dockers(name, texts)) return say('docker')
    if (far(name, texts)) return say('remote')

    // ── Databases ───────────────────────────────────────────────────────
    const db = database(c, name, rest, at)
    if (db !== null) return db ? say(db) : false

    // ── Small programs ──────────────────────────────────────────────────
    if (CODE[name]) return code(c, name, rest, at, say)
    if (first.text.includes('/') && !at.far) script(place(first, at), at, false)
    return false
  }

  function shell(c: Command, rest: Word[], at: At, given: boolean, say: (what: Says) => true): boolean {
    let i = 0, takes = false, stdin = false
    for (; i < rest.length && /^[-+]./.test(rest[i]!.text); i++) {
      const t = rest[i]!.text
      if (t === '--') { i++; break }
      if (/^-[a-zA-Z]*n[a-zA-Z]*$/.test(t) && !/c/.test(t)) return true // it only looks whether it is written well
      if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(t)) takes = true
      if (/^-[a-zA-Z]*s[a-zA-Z]*$/.test(t)) stdin = true
      if (/^[-+][a-zA-Z]*[oO]$/.test(t) || t === '--rcfile' || t === '--init-file') i++
    }
    const what = rest[i]
    if (takes) {
      if (!what) { if (given) all.unread = true; return false }
      if (what.inner.some(fetches)) return say('fetched')
      if (!what.plain && /^\$[\w{@*#]\S*$/.test(what.text)) { all.unread = true; return false }
      look(what.text, at)
      return false
    }
    if (what && !stdin) {
      if (what.inner.some(fetches)) return say('fetched')
      script(place(what, at), at)
      return false
    }
    if (c.fed !== undefined) { look(c.fed, at); return false }
    if (c.reads) { script(place(c.reads, at), at); return true }
    for (let from = c.after; from; from = from.after) {
      const w = from.words.map((x) => x.text), by = base(w[0] ?? '')
      if (from.words.some((x) => x.inner.some(fetches)) || fetches(w.join(' '))) return say('fetched')
      if (from.fed !== undefined && by === 'cat') { look(from.fed, at); return true }
      if (by === 'echo' || by === 'printf') { if (from.words.every((x) => x.plain) && from === c.after) { look(w.slice(1).filter((x) => !/^-[neE]+$/.test(x)).join(' ').replace(/\\n/g, '\n'), at); return true } }
      if (by === 'cat' && from === c.after && from.words.length > 1) { for (const f of from.words.slice(1)) script(place(f, at), at); return true }
    }
    return false
  }

  function found(rest: Word[], at: At, say: (what: Says) => true, again: (left: Word[], more?: Partial<At>, takes?: boolean) => boolean): boolean {
    const texts = rest.map((w) => w.text), exec = texts.findIndex((t) => /^-(?:exec|execdir|ok|okdir)$/.test(t)), deletes = texts.includes('-delete')
    let does = deletes
    if (exec >= 0) {
      const end = texts.findIndex((t, i) => i > exec && (t === ';' || t === '+')), doing = rest.slice(exec + 1, end < 0 ? undefined : end)
      const by = base(doing[0]?.text ?? '')
      if (by === 'rm' || by === 'unlink' || by === 'shred') does = true
      else if (doing.length && !by.startsWith('$')) again(doing.filter((w) => w.text !== '{}'), {}, true)
    }
    if (!does) return true
    const starts = rest.slice(0, Math.max(0, texts.findIndex((t) => /^[-(!]/.test(t))))
    // Only names that a build makes again.
    const names = texts.flatMap((t, i) => /^-i?name$/.test(texts[i - 1] ?? '') ? [t] : [])
    if (names.length && names.every((n) => ALWAYS_REMADE.has(n)) && !texts.includes('!') && !texts.includes('-not')) return true
    if (starts.length && starts.every((w) => { const p = place(w, at); return !!p && !at.far && (temporary(p, w) || (temps.includes(p) && path.isAbsolute(w.text))) })) return true
    // Without anything that narrows it, all that lies there goes.
    const narrow = texts.some((t) => /^-(?:i?name|i?path|i?regex|i?wholename|type|size|empty|[acm](?:time|min)|newer\w*|user|group|perm|mindepth|maxdepth)$/.test(t))
    if (!narrow && !at.far) for (const w of starts.length ? starts : [bare('.')]) { const p = place(w, at); if (p && homeOrAbove(p)) return say('root') }
    return say('find')
  }

  function git(rest: Word[], at: At, say: (what: Says) => true): boolean {
    let i = 0
    let where: At = at
    for (; i < rest.length && rest[i]!.text.startsWith('-'); i++) {
      const t = rest[i]!.text
      if (t === '-C' && rest[i + 1]) where = { ...at, cwd: place(rest[i + 1]!, at) }
      if (/^(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--config-env)$/.test(t)) i++
    }
    const verb = rest[i]?.text ?? '', left = rest.slice(i + 1), texts = left.map((w) => w.text), args = parted(left).args.map((w) => w.text)
    const has = (letters: string, ...long: string[]): boolean => hasFlag(texts, letters, long)
    switch (verb) {
      case 'push': {
        if (has('n', '--dry-run')) return true
        let any = false
        if (has('f', '--force', '--mirror') || texts.some((t) => t.startsWith('--force-with-lease')) || args.slice(1).some((t) => /^\+./.test(t))) any = say('push')
        if (has('d', '--delete', '--prune') || args.slice(1).some((t) => /^:./.test(t))) any = say('unpush')
        return any
      }
      case 'clean': return has('n', '--dry-run') ? true : has('f', '--force') ? say('clean') : false
      case 'reset': return has('', '--hard', '--merge') ? say('reset') : false
      case 'checkout':
      case 'switch': {
        if (has('BC', '--force-create')) say('moved')
        if (has('f', '--force', '--discard-changes')) return say('restoreAll')
        if (has('BC', '--force-create')) return true
        if (verb === 'switch' || has('bdt', '--orphan', '--detach')) return false
        const cut = texts.indexOf('--'), named = parted(left).args
        // Without a -- the first word may be a branch or a commit; what is there as a file, and what no branch can be called, is none.
        const files = cut >= 0 ? left.slice(cut + 1) : named.filter((w, n) => w.text === '.' || /^:|[*?[]/.test(w.text) || (!where.far && where.cwd !== null && (/[./]/.test(w.text) || n > 0) && !!stat(path.resolve(where.cwd, w.text))))
        if (texts.some((t) => t.startsWith('--pathspec-from-file'))) return say('restoreAll')
        return files.length ? say(plainly(files, where) ? 'restore' : 'restoreAll') : false
      }
      case 'restore': {
        if (has('S', '--staged') && !has('W', '--worktree')) return true
        return say(plainly(parted(left, ['-s', '--source', '--conflict', '--pathspec-from-file']).args, where) && !texts.some((t) => t.startsWith('--pathspec-from-file')) || has('p', '--patch') ? 'restore' : 'restoreAll')
      }
      case 'rm': {
        if (has('', '--cached') || has('n', '--dry-run')) return true
        if (has('r') || texts.some((t) => t.startsWith('--pathspec-from-file'))) return say('gitRmAll')
        const plain = plainly(parted(left).args, where)
        return has('f', '--force') ? say(plain ? 'gitRm' : 'gitRmAll') : /[*?[]/.test(args.join(' ')) ? say('gitRmAll') : false
      }
      case 'branch': {
        if (has('D') || (has('d', '--delete') && has('f', '--force'))) return say('branch')
        return has('f', '--force') && !has('mM') ? say('moved') : false
      }
      case 'stash': return args[0] === 'drop' || args[0] === 'clear' ? say('stash') : false
      case 'worktree': return args[0] === 'remove' && has('f', '--force') ? say('worktree') : false
      case 'tag': return has('d', '--delete') ? say('tag') : false
      case 'reflog': return (args[0] === 'expire' || args[0] === 'delete') && !has('n', '--dry-run') ? say('reflog') : false
      case 'gc': return texts.some((t) => t === '--prune=now' || t === '--prune=all') ? say('reflog') : false
      case 'update-ref': return has('d') ? say('branch') : false
      case 'filter-branch':
      case 'filter-repo': return has('', '--dry-run', '--analyze') ? true : say('rewrite')
      case 'rebase':
      case 'merge':
      case 'cherry-pick':
      case 'revert':
      // What „Automata mód” takes back so is main's newest state, which can be merged again.
      case 'am': return has('', '--abort') ? checks && args.length === 0 && verb === 'merge' ? true : say('abort') : false
    }
    return false
  }

  /** What a database program would do; null when it is none. */
  function database(c: Command, name: string, rest: Word[], at: At): Says | false | null {
    const texts = rest.map((w) => w.text), has = (...t: string[]): boolean => t.some((x) => texts.includes(x))
    if (name === 'dropdb') return 'data'
    if (name === 'redis-cli' || name === 'valkey-cli') return texts.some((t) => /^flush(?:all|db)$/i.test(t)) ? 'data' : false
    if (name === 'wp') return (texts[0] === 'db' && /^(?:reset|drop|clean)$/.test(texts[1] ?? '')) || (texts[0] === 'site' && texts[1] === 'empty') ? 'data' : false
    if (name === 'prisma') return (texts[0] === 'migrate' && texts[1] === 'reset') || (texts[0] === 'db' && texts[1] === 'push' && has('--accept-data-loss', '--force-reset')) ? 'data' : false
    if (name === 'drizzle-kit') return texts[0] === 'drop' ? false : texts[0] === 'push' && has('--force') ? 'shape' : false
    if (name === 'supabase') return texts[0] === 'db' && texts[1] === 'reset' ? 'data' : null
    if (name === 'artisan' || (name === 'php' && /(?:^|\/)artisan$/.test(texts[0] ?? ''))) return texts.some((t) => /^(?:migrate:(?:fresh|refresh|reset)|db:wipe)$/.test(t)) ? 'data' : false
    if (/^(?:rails|rake)$/.test(name)) return texts.some((t) => /^db:(?:drop|reset|purge|migrate:reset|schema:load)(?::|$)/.test(t)) ? 'data' : false
    if (name === 'python' && /(?:^|\/)manage\.py$/.test(texts[0] ?? '')) return /^(?:flush|reset_db)$/.test(texts[1] ?? '') ? 'data' : false
    if (/^(?:sequelize|sequelize-cli|knex|typeorm|mikro-orm)$/.test(name)) return texts.some((t) => /^(?:db:drop|schema:drop|schema:fresh|db:migrate:undo:all)$/.test(t)) ? 'data' : false
    if (/^(?:mongosh?)$/.test(name)) return texts.some((t) => /\.(?:dropDatabase|drop|deleteMany|deleteOne|remove)\s*\(/.test(t)) || /\.(?:dropDatabase|drop|deleteMany)\s*\(/.test(told(c)) ? 'data' : false
    if (!/^(?:psql|mysql|mariadb|sqlite3|clickhouse-client|cockroach|duckdb|sqlcmd)$/.test(name)) return null
    const letter = name === 'psql' ? 'c' : 'e', long = name === 'psql' ? '--command' : name === 'clickhouse-client' ? '--query' : '--execute'
    const said: string[] = [told(c)]
    texts.forEach((t, i) => {
      if (t.startsWith(`${long}=`)) said.push(t.slice(long.length + 1))
      else if (t === long || new RegExp(`^-[A-Za-z]*${letter}$`).test(t)) said.push(texts[i + 1] ?? '')
      else if (new RegExp(`^-${letter}.`).test(t)) said.push(t.slice(2))
    })
    if (name === 'sqlite3' || name === 'duckdb') said.push(...parted(rest).args.slice(1).map((w) => w.text))
    const files = [...(c.reads ? [c.reads] : []), ...(name === 'psql' ? rest.filter((_, i) => /^(?:-[A-Za-z]*f|--file)$/.test(texts[i - 1] ?? '')) : [])]
    for (const f of files) {
      const p = at.far ? null : place(f, at), read = p ? readText(p) : null
      if (typeof read?.text === 'string') said.push(read.text)
      else all.unread = true
      if (p && read) keep(p, read.stamp)
    }
    return said.some(losesData) ? 'data' : false
  }

  function code(c: Command, name: string, rest: Word[], at: At, say: (what: Says) => true): boolean {
    const texts = rest.map((w) => w.text), flag = CODE[name]!
    const i = texts.findIndex((t) => flag.test(t))
    // Another word before it is a file, and what follows belongs to that.
    const given = i >= 0 && !texts.slice(0, i).some((t) => !t.startsWith('-')) ? /^--\w+=/.test(texts[i]!) ? texts[i]!.replace(/^--\w+=/, '') : texts[i + 1] ?? '' : rest.every((w) => w.text.startsWith('-')) ? c.fed ?? null : null
    if (given === null) {
      if (rest.every((w) => w.text === '-') && !c.reads) for (let from = c.after; from; from = from.after) if (fetches(from.words.map((w) => w.text).join(' '))) return say('fetched')
      return false
    }
    const before = all.found.size
    // What it hands to a shell.
    for (const [, , said] of given.matchAll(/\b(?:system|exec|execSync|spawn|spawnSync|popen|Popen|run|call|check_call|check_output|qx)\s*\(?\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) look(said!, at)
    if (DELETING.test(given) || (name === 'perl' && /\b(?:unlink|rmtree)\b\s*[("'$@]/.test(given))) say('program')
    return all.found.size > before
  }
}

// ── Lists ─────────────────────────────────────────────────────────────────

const KEYWORDS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', '{', '}', 'time', 'coproc', 'fi', 'done', 'esac'])
const ASSIGNS = /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish'])
/** Its options that take the next word, and how many words of its own come before the command. */
const WRAPPERS: Record<string, { takes: readonly string[]; skip?: number }> = {
  __proto__: null as never,
  sudo: { takes: ['-u', '-g', '-h', '-p', '-C', '-r', '-t', '-T', '-U', '-D', '-R', '--user', '--group', '--host', '--prompt', '--chdir'] },
  doas: { takes: ['-u', '-C', '-a'] }, env: { takes: ['-u', '-C', '--unset', '--chdir'] }, time: { takes: ['-f', '-o'] }, nohup: { takes: [] }, setsid: { takes: [] },
  command: { takes: [] }, builtin: { takes: [] }, exec: { takes: ['-a'] }, nice: { takes: ['-n'] }, ionice: { takes: ['-c', '-n', '-p'] },
  timeout: { takes: ['-s', '-k', '--signal', '--kill-after'], skip: 1 }, gtimeout: { takes: ['-s', '-k'], skip: 1 }, stdbuf: { takes: ['-i', '-o', '-e'] }, caffeinate: { takes: ['-t', '-w'] },
  chronic: { takes: [] }, unbuffer: { takes: [] }, busybox: { takes: [] }, noglob: { takes: [] }, nocorrect: { takes: [] }, flock: { takes: ['-w', '-E'], skip: 1 }, watch: { takes: ['-n', '--interval'] },
  xargs: { takes: ['-n', '-P', '-I', '-L', '-d', '-a', '-s', '-E', '--max-args', '--max-procs', '--replace', '--delimiter', '--arg-file'] }, parallel: { takes: ['-j', '--jobs', '-a'] }
}
/** These are said as they are also of another computer or a container. */
const ANYWHERE = new Set<Says>(['data', 'shape', 'docker', 'remote', 'push', 'unpush', 'publish', 'fetched', 'opens', 'secret', 'sends', 'unseen'])
const SYSTEM = new Set(['/etc', '/usr', '/usr/bin', '/usr/lib', '/usr/local', '/bin', '/sbin', '/lib', '/lib64', '/boot', '/var', '/var/lib', '/opt', '/root', '/srv', '/dev', '/proc', '/sys', '/System', '/Library', '/Applications', '/Users', '/home'])
/** A macOS account's own temporary folder; no other place is taken for one there. */
export const MAC_TEMP = /^(?:\/private)?\/var\/folders\/[^/]+\/[^/]+\/T\/./
/** Files that hold a key, a login or a database, by their names. */
export const KEPT = /\/\.(?:ssh|aws|gnupg|kube|azure)\/|\/\.docker\/config\.json$|\/(?:\.env(?:\.[^/]*)?|\.envrc|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.git-credentials|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)[^/]*|(?:secrets?|credentials?|service[-_]?account(?![^/]*\.(?:[cm]?[jt]sx?|py|go|rs|rb|php|java|kts?|cs|mdx?)$)[^/]*)(?:\.(?:json|ya?ml|toml|ini|txt|env))?|[^/]*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|ppk|gpg|db|db3|sqlite3?|sqlitedb|mdb|rdb|realm|dump)(?:[-.](?:wal|shm|journal|gz|zst|xz|bz2|zip))?|[^/]*(?:dump|backup|mentes|mentés)[^/]*\.(?:sql|tar|tgz|zip)(?:\.\w+)?)$/i
/** …and those that only show how one looks. */
export const SAMPLE = /\.env\.(?:[^/]*\.)?(?:example|sample|template|dist|defaults?)$/i
const DISKS = /^\/dev\/(?:sd[a-z]|hd[a-z]|vd[a-z]|xvd[a-z]|nvme\d|mmcblk\d|r?disk\d|mapper\/|dm-\d|md\d|loop\d|disk\/)/
const ALWAYS_REMADE = new Set(['node_modules', '.next', '.nuxt', '.turbo', '.vite', '.parcel-cache', '.svelte-kit', '__pycache__', '.pytest_cache'])
/** Such a folder of a project; in the home folder itself it may be anything. */
const MOSTLY_REMADE = new Set(['dist', 'build', 'out', 'coverage', 'target', '.cache'])
const NPM = new Set(['npx', 'bunx', 'pnpx', 'npm', 'pnpm', 'yarn', 'bun'])
/** The option after which a program's own code stands. */
const CODE: Record<string, RegExp> = Object.assign(Object.create(null) as Record<string, RegExp>, {
  ...Object.fromEntries(['node', 'bun', 'tsx', 'ts-node', 'deno'].map((n) => [n, /^(?:-[a-z]*[ep]|--eval|--print|--eval=.*|eval)$/])),
  python: /^-[A-Za-z]*c$/, ruby: /^-[a-z]*e$/, perl: /^-[A-Za-z0-9]*[eE]$/, php: /^-r$/
})
const DELETING = /\b(?:rmtree|rmSync|rmdirSync|unlinkSync|unlink|removeSync|rimraf|rm_rf|rm_r|remove_dir_all)\s*\(|\b(?:os|shutil|fs|fsp|promises)\s*\.\s*(?:remove|rm|rmdir|unlink|rmtree|removedirs)\s*\(|\bFileUtils\.(?:rm|remove)\w*|\bFile\.(?:delete|unlink)\b/

// ── Words ─────────────────────────────────────────────────────────────────

/** A word that stands for itself. */
const bare = (text: string): Word => ({ from: 0, text, plain: true, tilde: false, quoted: false, inner: [] })
/** One of the letters in a cluster such as -rf, or one of the long ones. Nothing after a -- is an option. */
function hasFlag(texts: string[], letters: string, long: string[]): boolean {
  for (const t of texts) {
    if (t === '--') return false
    if (long.includes(t) || (t.startsWith('--') && t.includes('=') && long.includes(t.slice(0, t.indexOf('='))))) return true
    if (letters && /^-[A-Za-z0-9]+$/.test(t) && [...t.slice(1)].some((c) => letters.includes(c))) return true
  }
  return false
}
/** The words that are no options, nor the value of one that takes it. */
function parted(words: Word[], takes: readonly string[] = []): { args: Word[] } {
  const args: Word[] = []
  for (let i = 0; i < words.length; i++) {
    const t = words[i]!.text
    if (t === '--') { args.push(...words.slice(i + 1)); break }
    if (/^-./.test(t) && !(words[i]!.quoted && /\s/.test(t))) { if (takes.includes(t)) i++; continue }
    args.push(words[i]!)
  }
  return { args }
}
/** Without the lines of its heredocs. */
const unfed = (text: string, commands: readonly Command[]): string => commands.flatMap((c) => c.bodies).sort(([a], [b]) => b - a).reduce((t, [from, to]) => t.slice(0, from) + t.slice(to), text)
/** It brings something from the net, to be run. */
function fetches(command: string): boolean { return /^\s*(?:sudo\s+)?(?:curl|wget|fetch|http|https)\s/.test(command) }
/** What a program hears on its input: a heredoc, or an echo before the |. */
function told(c: Command): string {
  if (c.fed !== undefined) return c.fed
  const from = c.after
  if (!from) return ''
  const w = from.words.map((x) => x.text)
  return /^(?:echo|printf)$/.test(w[0] ?? '') ? w.slice(1).join(' ') : w[0] === 'cat' && from.fed ? from.fed : ''
}
/** Statements that take data away; words inside a value or a remark do not count. */
export function losesData(sql: string): boolean {
  const bare = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, ' x ')
  return /(?:^|[;(]|\bbegin\b|\bexists\b|\bas\s*\()\s*(?:drop\s+(?:table|database|schema|materialized\s+view)\b|truncate\b|delete\s+from\b)/i.test(bare) || /\balter\s+table\b[^;]*\bdrop\s+(?:column\b|(?!constraint|index|default|not|key|foreign|primary|partition|expression|identity)["`\w])/i.test(bare)
}
/** The first word of the command that runs inside a container; -1: none does. */
function inContainer(name: string, texts: string[]): number {
  let i = 0
  const skip = (takes: RegExp): void => { while (i < texts.length && texts[i]!.startsWith('-') && texts[i] !== '--') i += takes.test(texts[i]!) ? 2 : 1 }
  if (name === 'kubectl' || name === 'oc') {
    if (!texts.includes('exec')) return -1
    const cut = texts.indexOf('--')
    return cut < 0 ? -1 : cut + 1
  }
  skip(/^(?:-H|--host|-c|--context|--config|-l|--log-level|-f|--file|-p|--project-name|--profile|--env-file|--project-directory)$/)
  if (name !== 'docker-compose' && texts[i] === 'compose') { i++; skip(/^(?:-f|--file|-p|--project-name|--profile|--env-file|--project-directory)$/) }
  if (texts[i] === 'container') i++
  if (texts[i] !== 'exec') return -1
  i++
  skip(/^(?:-e|--env|--env-file|-u|--user|-w|--workdir|--index|--detach-keys)$/)
  return i + 1
}
/** Where the program stands that npx and the like start; -1: they start none. */
function packageProgram(name: string, texts: string[]): number {
  let i = 0
  const skip = (): boolean => {
    while (i < texts.length && texts[i]!.startsWith('-')) {
      if (texts[i] === '--') { i++; break }
      if (/^(?:-c|--call)$/.test(texts[i]!)) return false
      i += /^(?:-p|--package|-F|--filter|-C|--dir|--prefix|-w|--workspace|--cwd)$/.test(texts[i]!) ? 2 : 1
    }
    return true
  }
  if (!skip()) return -1
  if (name === 'npx' || name === 'bunx' || name === 'pnpx') return i < texts.length ? i : -1
  const verb = texts[i] ?? ''
  if (/^(?:exec|dlx|x)$/.test(verb)) { i++; return skip() && i < texts.length ? i : -1 }
  // yarn and pnpm start a program of the project without a word for it.
  return (name === 'yarn' || name === 'pnpm') && /^(?:prisma|drizzle-kit|sequelize|sequelize-cli|knex|typeorm|wrangler|vercel|supabase|firebase|netlify|rimraf|tsx)$/.test(verb) ? i : -1
}
function dockers(name: string, texts: string[]): boolean {
  if (name !== 'docker' && name !== 'podman' && name !== 'docker-compose') return false
  const args = texts.filter((t) => !t.startsWith('-')), volumes = hasFlag(texts, name === 'docker-compose' || args[0] === 'compose' ? 'v' : '', ['--volumes'])
  if (name === 'docker-compose' || args[0] === 'compose') return volumes && (args.includes('down') || args.includes('rm'))
  return (args[0] === 'volume' && /^(?:rm|remove|prune)$/.test(args[1] ?? '')) || (args[0] === 'system' && args[1] === 'prune' && volumes)
}
/** Programs that work on somebody else's computer. */
function far(name: string, texts: string[]): boolean {
  if (texts.some((t) => /^--?dry-?run(?:=(?!none|false)|$)/.test(t))) return false
  const args = texts.filter((t) => !t.startsWith('-')), has = (...t: string[]): boolean => t.some((x) => args.includes(x))
  switch (name) {
    case 'gh': return ((/^(?:repo|release|secret|variable|gist|run|cache|issue|label|project|codespace)$/.test(args[0] ?? '') && args[1] === 'delete')) || (args[0] === 'api' && texts.some((t, i) => /^DELETE$/i.test(t) && /^(?:-X|--method)$/.test(texts[i - 1] ?? '')) || texts.includes('--method=DELETE') || texts.includes('-XDELETE'))
    case 'terraform':
    case 'tofu': return args[0] === 'destroy' || (args[0] === 'apply' && texts.some((t) => /^--?destroy$/.test(t)))
    case 'pulumi': return args[0] === 'destroy'
    case 'kubectl':
    case 'oc': return has('delete') && !has('get', 'describe', 'explain')
    case 'helm': return /^(?:uninstall|delete|del|un)$/.test(args.find((t) => /^(?:uninstall|delete|del|un|install|upgrade|list|ls|get|status|template|repo)$/.test(t)) ?? '')
    case 'aws': return (has('s3') && (has('rm', 'rb') || (has('sync') && texts.includes('--delete')))) || args.slice(0, 4).some((t) => /^(?:delete|terminate|deregister|purge)-/.test(t))
    case 'gsutil': return has('rm', 'rb') || (has('rsync') && texts.includes('-d'))
    case 'gcloud':
    case 'az':
    case 'doctl':
    case 'hcloud':
    case 'linode-cli': return args.slice(0, 6).some((t) => t === 'delete' || t === 'purge')
    case 'bq': return args[0] === 'rm'
    case 'heroku': return texts.some((t) => /^(?:apps:destroy|apps:delete|pg:reset|addons:destroy|domains:remove|config:unset)$/.test(t))
    case 'vercel':
    case 'vc': return /^(?:rm|remove)$/.test(args[0] ?? '') || (/^(?:env|project|projects|domains|dns|alias|certs|blob|secrets)$/.test(args[0] ?? '') && /^(?:rm|remove|del|delete)$/.test(args[1] ?? ''))
    case 'wrangler': return args[0] === 'delete' || (/^(?:r2|kv|d1|kv:key|kv:namespace|secret|queues|pages|vectorize|hyperdrive|workflows)$/.test(args[0] ?? '') && args.slice(1, 4).some((t) => /^(?:delete|bulk-delete|purge)$/.test(t)))
    case 'netlify': return texts.some((t) => /^(?:sites:delete|env:unset|blobs:delete)$/.test(t))
    case 'fly':
    case 'flyctl': return args.slice(0, 2).some((t) => t === 'destroy' || t === 'delete')
    case 'firebase': return texts.some((t) => /:(?:delete|disable)$/.test(t))
    case 'supabase': return args.slice(0, 2).includes('delete')
    case 'rclone': return !hasFlag(texts, 'n', []) && /^(?:sync|delete|deletefile|purge|rmdirs)$/.test(args[0] ?? '')
  }
  return false
}

// ── Disk ──────────────────────────────────────────────────────────────────

// Places are written as the shell writes them, on Windows as its bash does: /c/Users for C:\Users. Only what goes to the disk is turned back.
const WINDOWS = process.platform === 'win32'
const inShell = (p: string): string => WINDOWS ? p.replaceAll('\\', '/').replace(/^([A-Za-z]):(?=\/|$)/, (_, drive: string) => `/${drive.toLowerCase()}`) : p
const onDisk = (p: string): string => WINDOWS ? p.replace(/^\/([A-Za-z])(?=\/|$)/, '$1:').replace(/^[A-Za-z]:$/, '$&/') : p
/** Where the whole repository lies, of which this may be one of the work trees. */
export function commonOf(p: string): string | null {
  const git = path.join(p, '.git'), s = stat(git)
  if (s?.isDirectory()) return real(git)
  const dir = /^gitdir: (.+?)\s*$/.exec(readText(git).text || '')?.[1]
  return dir ? real(path.resolve(p, dir)).replace(/\/worktrees\/[^/]+$/, '') : null
}
/** The repository a folder lies in, the same one for all of its work trees; without one the folder itself. */
export function repoOf(folder: string): string { const at = real(folder); for (let p = at, up = ''; p !== up; up = p, p = path.dirname(p)) if (stat(path.join(p, '.git'))) return commonOf(p) ?? p; return at }
export function real(p: string): string { const at = onDisk(p); try { return inShell(realpathSync(at)) } catch { return inShell(resolve(at)) } }
export function stat(p: string): Stats | null { try { return statSync(onDisk(p)) } catch { return null } }
function account(): string { try { return userInfo().homedir } catch { return homedir() } }
/** The nearest folder with a git of its own, else the folder itself; null where it would be the home folder or lie above it. */
function projectOf(folder: string, homeOrAbove: (p: string) => boolean): string | null {
  for (let p = folder, up = ''; p !== up && !homeOrAbove(p); up = p, p = path.dirname(p)) if (stat(path.join(p, '.git'))) return p
  return homeOrAbove(folder) ? null : folder
}
/** How a file stands, in one word: any writing to it, or another file in its place, makes this another one. */
export const stampOf = (s: Stats | null): string => s ? `${s.ino} ${s.size} ${s.ctimeMs}` : 'none'
/** The text of a short regular file. null: there is none, or it is none; false: too long. Whatever else lies there is not opened, for it may
 *  never answer. stamp: of the very file that was read, taken before that: what is written to it later is a change. */
export function readText(p: string): { text: string | null | false; stamp: string } {
  const s = stat(p), as = (text: string | null | false, of = s) => ({ text, stamp: stampOf(of) })
  if (!s?.isFile()) return as(null)
  if (s.size > SCRIPT_MAX) return as(false)
  let at: number | undefined
  try {
    at = openSync(onDisk(p), constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
    const now = fstatSync(at)
    if (!now.isFile()) return as(null, now)
    const b = Buffer.alloc(SCRIPT_MAX + 1), n = readSync(at, b, 0, b.length, 0)
    if (n > SCRIPT_MAX) return as(false, now)
    const text = b.toString('utf8', 0, n)
    return as(text.includes('\0') ? null : text, now)
  } catch { return as(null) } finally { if (at !== undefined) closeSync(at) }
}
