// „Automata mód”: which commands may run without the owner's yes. Beside what danger-rules.ts finds, which only knows what is lost,
// here stands what is the owner's to decide though nothing is lost by it: pushing, merging into main, publishing, reading keys, sending
// something out. It is a list of what may go, never of what may not: a program, an option or a place that is not known here is asked.
// danger-rules.ts hands it every command it comes to, also those inside a wrapper, a $( ) or a shell script. It reads and runs nothing itself.
import type { Command, Word } from './shell-read'

/** What a command holds that is the owner's to decide, as it stands on the card („szerepel benne: …”). */
export const HOLDS = {
  code: 'kód feltöltése vagy beolvasztása', live: 'közzététel vagy élesítés', secret: 'kulcs, jelszó vagy más titkos adat', net: 'letöltés vagy adatküldés az interneten',
  unknown: 'olyan program vagy kapcsoló, amelyről az app nem tudja biztosan, mit tesz', unseen: 'olyan rész, amelyet az app nem tud előre végignézni', away: 'írás a projekten kívülre vagy a beállításai közé',
  setting: 'olyan beállítás, amely más programot futtathat', deletes: 'törlés'
} as const
export type Holds = (typeof HOLDS)[keyof typeof HOLDS]

/** What the reader of the command knows of the place it runs in. */
export interface Here {
  cwd: string | null
  /** The project itself, or another one by its path: a tool that runs here runs what the owner has, not what was only just written to /tmp. */
  works: boolean
  /** Its words come from another program (xargs, find -exec): nobody can see them all. */
  given: boolean
  /** The full path a text names, through every link; null: it cannot be known before it runs. */
  path(w: Word, text?: string): string | null
  /** In the project the command was given for. */
  mine(p: string): boolean
  /** …or in a folder for temporary files. */
  inside(p: string): boolean
  /** By its name it holds a key, a login or a database. */
  keeps(p: string): boolean
  /** The home folder, or one that holds it. */
  home(p: string): boolean
  /** The branch that is checked out there; null: none, or there is no telling. */
  branch(): string | null
  /** A script of the package.json there; null: there is no such script or file. */
  script(name: string): string | null
  /** Only where a project's own checks count (own-check.ts): the text goes through the whole look like a command of its own. */
  judge?(text: string): void
  /** …and what such a check is told, word by word. */
  told?(words: readonly Word[]): boolean
}
type Verdict = Holds | null

// ── Lists ─────────────────────────────────────────────────────────────────

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '))
/** The options of these whose value is the next word, as danger-rules.ts passes over them. */
const TAKES: Readonly<Record<string, readonly string[]>> = Object.assign(Object.create(null) as Record<string, readonly string[]>, { nice: ['-n'], ionice: ['-c', '-n'], timeout: ['-s', '-k'], gtimeout: ['-s', '-k'], stdbuf: ['-i', '-o', '-e'], xargs: ['-n', '-P', '-I', '-L', '-d', '-a'] })
/** They only wrap another command, which comes by itself. */
const WRAPS = set('command builtin time nohup setsid nice ionice timeout gtimeout stdbuf caffeinate noglob chronic unbuffer env xargs')
/** …and the options of these that are known, with nothing or their value behind them. By any other one the program could not be told from it. */
const WRAP_OPTIONS: Readonly<Record<string, RegExp>> = Object.assign(Object.create(null) as Record<string, RegExp>, {
  command: /^-[vVp]$/, time: /^-p$/, nice: /^-(?:n-?\d*|\d+)$/, ionice: /^-[cn]\d?$/, timeout: /^(?:-[ks]\w*|--(?:signal|kill-after)=\w+|--foreground|--preserve-status)$/, gtimeout: /^-[ks]\w*$/,
  stdbuf: /^-[ioe](?:L|\d+)?$/, caffeinate: /^-[dimsu]+$/, xargs: /^-(?:[0rt]+|[nPL]\d*|I.*|d.*|a)$/
})
/** What an unseen word cannot make write a file or run a program. */
const GIVEN = set('echo basename dirname ls wc stat du realpath readlink md5sum sha1sum sha256sum sha512sum shasum cksum')
/** Those of them that print what stands in a file: only for names of which it is known that none is a secret one. */
const SHOWS = set('cat head tail grep egrep fgrep cut nl tac rev')
/** The names of code and texts. Not among them: json, yml, … that may hold a login. */
const CODE = /^[\w*-][\w*.-]*\.(?:[cm]?[jt]sx?|vue|svelte|css|scss|less|html|md|mdx|svg|py|rb|rs|go|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sql|sh|txt)$/
/** find that gives nothing but such files, straight or through what only puts them in order. */
function findsCode(c: Command): boolean {
  const at = c.words.findIndex((w) => w.text === 'find')
  if (at >= 0 && c.words.slice(at).some((w) => /^-exec(?:dir)?$/.test(w.text))) return onlyCode(c.words.slice(at + 1))
  let from = c.after
  while (from && /^(?:head|tail|sort|uniq)$/.test(from.words[0]?.text ?? '') && !from.opens.length && from.words.slice(1).every((w, i, all) => /^-/.test(w.text) || (/^\d+$/.test(w.text) && all[i - 1]?.text === '-n'))) from = from.after
  return from?.words[0]?.text === 'find' && onlyCode(from.words.slice(1))
}
function onlyCode(words: readonly Word[]): boolean {
  const stop = words.findIndex((w) => /^-exec(?:dir)?$/.test(w.text)), texts = (stop < 0 ? words : words.slice(0, stop)).map((w) => w.text)
  const names = texts.filter((_, i) => /^-i?name$/.test(texts[i - 1] ?? ''))
  // Each side of an "or" has to say it, and none the opposite.
  return names.length > 0 && names.every((n) => CODE.test(n)) && names.length === texts.filter((t) => t === '-o' || t === '-or').length + 1 && !texts.some((t, i) => t === ',' || (/^(?:!|-not)$/.test(t) && !/^-(?:path|type)$/.test(texts[i + 1] ?? '')))
}
/** A file whose name begins with a - would be an option of these, and they have dangerous ones. */
const OBEYS = set('find rg ag sort uniq tree file sed awk gawk git')
/** They print what they are given, count, wait, or say something of the shell itself. */
const PRINTS = set('echo printf true false : test [ [[ expr seq date basename dirname pwd sleep wait exit return break continue shift read local let unset for whoami id uname uptime free df nproc which type whereis popd')
/** They read files and print. */
const READS = set('ls cat head tail wc grep egrep fgrep rg ag cut tr column nl tac rev paste comm join diff cmp stat du realpath readlink md5sum sha1sum sha256sum sha512sum shasum cksum od strings fold fmt jq tree sort uniq find sed awk gawk file pgrep lsof ps')
/** They look through whole folders. */
const SEARCHES = set('grep egrep fgrep rg ag find tree')
/** They write files, and every one they name has to be in the project. */
const WRITES = set('cp mv mkdir touch tee ln rmdir rm unlink chmod')
/** Tools of a developer that work on the project they stand in. The words: the only first words they may have. */
const TOOLS: Readonly<Record<string, RegExp | null>> = Object.assign(Object.create(null) as Record<string, RegExp | null>, {
  tsc: null, 'vue-tsc': null, 'svelte-check': null, vitest: null, jest: null, mocha: null, eslint: null, prettier: null, biome: null, stylelint: null, esbuild: null, rollup: null, knip: null,
  pytest: null, ruff: null, mypy: null, flake8: null, black: null, playwright: /^test$/, vite: /^(?:build|dev|preview)$/, next: /^(?:build|lint)$/, astro: /^(?:build|check)$/,
  'drizzle-kit': /^(?:generate|check)$/, prisma: /^(?:generate|validate|format)$/, cargo: /^(?:build|check|test|clippy|fmt|tree)$/, go: /^(?:build|test|vet|fmt|version)$/
})
/** Options by which such a tool runs another program or takes its settings from elsewhere. */
const RUNS_MORE = /^--?(?:exec|toolexec|ldflags|overlay|modfile|config=\w+\.|globalSetup|setupFiles|require|import|loader|resolve-plugins-relative-to|rulesdir|rsc|plugin|override-ini|rootdir|host)(?:=|$)/
/** Scripts of a project that check it or build it here. */
const SCRIPT = /^(?:test|tests|typecheck|type-check|types|tsc|lint|build|check|format|fmt|unit|e2e|coverage|dev|preview|gate)(?::[\w:.-]+)?$/
/** …but not when its name or its text says more. */
const MORE = /deploy|releas|publish|upload|\bpush|\bprod|\blive\b|migrat|\bseed|\bsync|\bsend|mail|\bpay|order|merge|\bland\b|rollback|promot|delet|remov|destroy|\bdrop|\breset|\bwipe|purge|truncat|\brm\b(?! (?:-\w+ )*(?:\.\/)?(?:dist|build|out|coverage|node_modules|\.next|\.turbo|\.cache)(?:\s|$))|\b(?:gh|gx|ssh|scp|sftp|rsync|curl|wget|nc|sudo|vercel|netlify|wrangler|flyctl?|firebase|supabase|heroku|aws|gcloud|az|kubectl|helm|terraform|docker|eval)\b/i
/** Another script it starts has to be one of these too. */
const STARTS = /\b(?:npm|pnpm|yarn|bun)\s+(?:-\S+\s+)*(?:run(?:-script)?\s+)(?:-\S+\s+)*([^\s;&|]+)/g
/** Tools that only look, unless one of these options tells them to write somewhere. */
const QUIET = set('tsc vue-tsc svelte-check vitest jest mocha eslint knip')
const PUTS = /^-(?!-frozen-lockfile$).*(?:out|write|dir|fix|file|update|save|init|\breport(?!er))|^-[ou]$/i
/** The part of a place before its first pattern. */
const fixed = (p: string): string => { const at = p.search(/[*?[{]/); return at < 0 ? p : p.slice(0, p.lastIndexOf('/', at)) || '/' }
const MAINS = /^(?:main|master|trunk|develop|staging|stable|live|prod\w*|release\b.*)$/i
/** The newest state of the project's own main branch, taken into a branch of work. */
const FROM_MAIN = /^(?:(?:refs\/remotes\/)?origin\/)?(?:main|master)$/
/** By name something secret that the environment holds. */
const SECRET_NAME = /\$\{?[#!]?\w*(?:KEY|TOKEN|SECRET|PASS|PWD_|CRED|AUTH|COOKIE|SESSION|DATABASE|DSN|_URL)\w*|\$\{!/i
/** Variables by which a program is made to run another one, or to work on something else. */
const STEERS = /^(?:PATH|HOME|IFS|ENV|SHELL\w*|BASH\w*|PS4|PROMPT_COMMAND|CDPATH|TMPDIR|CC|CXX|VISUAL|\w*(?:EDITOR|PAGER|BROWSER|PROXY|CONFIG|COMMAND|PROGRAM|WRAPPER|OPTS|OPTIONS)|(?:LD|DYLD|GIT|GH|SSH|NODE|NPM|PNPM|YARN|PYTHON|PERL|RUBY|JAVA|CARGO|RUST\w*|GO|DOCKER|XDG|LESS|AWS|VERCEL)\w*)$/i
const HARMLESS = /^(?:NODE_ENV=(?:test|development)|NODE_OPTIONS=--max-old-space-size=\d+|NODE_NO_WARNINGS=1|(?:GIT_)?PAGER=cat|GIT_EDITOR=true)$/
const ASSIGNS = /^([A-Za-z_]\w*)\+?=([\s\S]*)$/
/** In a project these say what programs do there: git's hooks, an agent's own rights. */
const STEERING = /\/\.(?:git|claude|codex|cursor|husky|vscode|github)(?:\/|$)|\/\.(?:mcp\.json|npmrc|envrc|yarnrc[^/]*|pnpmfile\.cjs|gitconfig|gitmodules)$/
/** Plain text with the letters of the languages written in Latin ones. Not among them: letters of another script that look the same,
 *  hidden signs, and those that turn a line around. */
export const plainText = (text: string): boolean => /^[\t\n\x20-\x7e\u00a1-\u00ac\u00ae-\u024f€–—‘’‚“”„…→]*$/.test(text)

const base = (t: string): string => t.slice(t.lastIndexOf('/') + 1)
const option = (w: Word): boolean => /^-./.test(w.text)

/** What one text holds, command by command. */
export function createOwners(): { /** One text as it stands, without the lines of its heredocs. */ text(text: string): void; command(words: readonly Word[], c: Command, here: Here): void; /** What stands before a command, or alone: NAME=value. */ sets(words: readonly Word[]): void; /** > file, < file */ files(c: Command, here: Here): void; found(): Verdict
  /** The commands of this file run: nothing in the same text may write to it. check: it is a project's own check, taken by its name. */
  stays(file: string, check?: boolean): void; /** Main was merged into the branch in what came so far. */ merged(): boolean } {
  let what: Verdict = null
  /** The files that have to stay as they were read, and the places the same text writes to. Which comes first does not matter: a shell
   *  reads a script while it runs, and a loop or an & turns the order around. */
  const stay: string[] = [], written: string[] = []
  /** Files change of which nobody can say which ones; a link gives one of them a second name; a variable that a check may obey is set. */
  let checks = false, swaps = false, links = false, named = false
  /** Both in one text: then the branch that is looked at now is not certainly the one that gets the merge. */
  let merges = false, moves = false

  // ── Places ──────────────────────────────────────────────────────────────

  function readable(p: string, here: Here): Verdict {
    // git's own settings may hold a login in an address.
    if (here.keeps(p) || /\.env$|\/\.git\/(?:.*\/)?config(?:\.worktree)?$/.test(p) || /^\/proc\/(?!cpuinfo$|meminfo$|loadavg$|version$)/.test(p)) return HOLDS.secret
    if (p.startsWith('/dev/') && !/^\/dev\/(?:null|stdin|stdout|stderr|tty|fd\/\d)$/.test(p)) return HOLDS.unseen
    // Logins, histories and settings lie in hidden folders.
    return !here.inside(p) && /\/\.[^/]/.test(p) ? HOLDS.secret : null
  }
  /** The parts of a word that may name a file: --file=x, HEAD:x, a,b */
  const parts = (t: string): string[] => [...new Set([t, ...t.split(/[=:,@]/)])].filter(Boolean)
  /** Whatever it is for its program, no part of it may name something secret. loose: what is filled in may stay unknown. */
  function reads(w: Word, here: Here, loose = false): Verdict {
    if (SECRET_NAME.test(w.text)) return HOLDS.secret
    if ((!w.plain || w.tilde) && !loose && here.path(w) === null) return HOLDS.unseen
    // A pattern may mean a hidden file, or one with a telling name.
    if (w.pattern && (/(?:^|[/{,])\.(?![./])/.test(w.text) || /env|secret|key|pem|cred|ssh|token|pass/i.test(w.text))) return HOLDS.secret
    for (const t of parts(w.text)) { const p = here.path(w, t), bad = p && readable(p, here); if (bad) return bad }
    return null
  }
  function writes(w: Word, here: Here, text = w.text): Verdict {
    const p = here.path(w, text)
    if (p === null) return HOLDS.unseen
    if (/^\/dev\/(?:null|stdout|stderr|tty)$/.test(p)) return null
    written.push(fixed(p).toLowerCase())
    return !here.inside(p) || STEERING.test(p) ? HOLDS.away : here.keeps(p) ? HOLDS.secret : null
  }
  /** A tool's word: a path in it has to lie in the project. */
  function own(w: Word, here: Here): Verdict {
    const bad = reads(w, here)
    if (bad || RUNS_MORE.test(w.text)) return bad ?? HOLDS.unknown
    for (const t of parts(w.text)) if (/^[/~]|(?:^|\/)\.\.(?:\/|$)/.test(t)) { const p = here.path(w, t); if (!p || !here.mine(p)) return HOLDS.away }
    return null
  }
  const first = (words: readonly Word[], look: (w: Word) => Verdict): Verdict => { for (const w of words) { const bad = look(w); if (bad) return bad } return null }

  // ── Programs ────────────────────────────────────────────────────────────

  function assigned({ text, raw }: Word): Verdict {
    const m = ASSIGNS.exec(text)
    if (!m || HARMLESS.test(text)) return null
    named = true
    // [[ x -eq 1 ]] and $(( x )) run a $( ) that stands in the variable.
    if (raw) return HOLDS.unseen
    return STEERS.test(m[1]!) ? HOLDS.setting : /:\/\//.test(m[2]!) ? HOLDS.net : null
  }

  function program(words: readonly Word[], c: Command, here: Here): Verdict {
    const head = words[0]!, rest = words.slice(1), texts = rest.map((w) => w.text)
    if (!head.plain || head.tilde) return HOLDS.unseen
    let name = head.text
    if (name.includes('/')) {
      const p = here.path(head)
      if (!p) return HOLDS.unseen
      // A shell script is read like the command itself (danger-rules.ts), so what it holds comes by itself.
      if (/\.(?:ba|z)?sh$/.test(p)) return here.inside(p) && !here.given ? first(rest, (w) => own(w, here)) : HOLDS.unknown
      if (!/^\/(?:usr\/(?:local\/)?)?bin\/[^/]+$/.test(name) && !/^(?:\.\/)?node_modules\/\.bin\/[^/]+$/.test(name)) return HOLDS.unknown
      name = base(name)
    }
    if (words.some((w) => w.spreads) || (OBEYS.has(name) && rest.some((w) => w.globs))) return HOLDS.unseen
    // What is filled in by another program may be anything.
    if (here.given && !(SHOWS.has(name) ? findsCode(c) : GIVEN.has(name))) return HOLDS.unseen
    if (WRAPS.has(name)) return wraps(name, rest, here)
    if (PRINTS.has(name)) {
      // The place in a list is counted out, and a $( ) in it runs: test -v 'a[$(x)]'.
      if (!/^(?:echo|printf)$/.test(name) && rest.some((w) => w.raw)) return HOLDS.unseen
      if (/^(?:test|\[\[?)$/.test(name) && texts.includes('-v')) return HOLDS.unseen
      // Some of them give a variable its value, and one of those may steer what comes after it.
      if (name === 'printf' && texts[0] === '-v') return HOLDS.setting
      if (/^(?:for|read|local|let|unset)$/.test(name) && texts.some((t) => STEERS.test(ASSIGNS.exec(t)?.[1] ?? t))) return HOLDS.setting
      if (/^(?:for|read|local|let|unset)$/.test(name)) named = true
      return first(rest, (w) => SECRET_NAME.test(w.text) ? HOLDS.secret : null)
    }
    if (READS.has(name)) return looks(name, rest, here)
    if (name === 'ln') links = true
    if (/^(?:cp|mv|tee)$/.test(name) && texts.some((t) => /^-\w*t.|^--.*=/.test(t))) swaps = true
    if (/^(?:mkdir|touch|chmod)$/.test(name)) { const had = written.length, bad = puts(name, rest, texts, here); written.length = had; return bad }
    if (WRITES.has(name)) return puts(name, rest, texts, here)
    if (/^(?:sh|bash|zsh|dash)$/.test(name)) return shell(rest, c, here)
    // What stands in that file is not looked at (danger-rules.ts).
    if (name === '.' || name === 'source') return HOLDS.unseen
    if (name === 'cd' || name === 'pushd' || name === 'trap') return null
    if (name === 'set') return texts.length && texts.every((t) => /^[-+][a-zA-Z]+$|^pipefail$/.test(t)) ? null : HOLDS.unknown
    if (name === 'export' || name === 'declare' || name === 'readonly' || name === 'typeset') return !rest.length || texts.some((t) => t.startsWith('-') || SECRET_NAME.test(t)) ? HOLDS.secret : first(rest, assigned)
    if (name === 'git') return git(rest, here)
    if (name === 'gh') return gh(rest, here)
    if (name === 'gx') return /^(?:overlap|status)$/.test(texts[0] ?? '') ? first(rest, (w) => own(w, here)) : HOLDS.code
    if (/^(?:npm|pnpm|yarn|bun|npx|bunx|pnpx|node|python[\d.]*|g?make)$/.test(name) || name in TOOLS) {
      // The project's own tests and scripts could do anything by themselves; here it counts what BLUE could tell a tool to write.
      if (texts.some((t) => PUTS.test(t)) || !(QUIET.has(name) || /^(?:npm|pnpm|yarn|bun|npx|bunx|pnpx|node)$/.test(name))) swaps = true
      return here.works ? tool(name, words, texts, c, here) : HOLDS.unseen
    }
    if (name === 'curl') return curl(rest)
    if (name === 'docker') return /^(?:ps|images|version)$/.test(texts[0] ?? '') && texts.slice(1).every((t) => /^-/.test(t)) ? null : HOLDS.unknown
    if (/^(?:vercel|vc|netlify|wrangler|flyctl?|firebase|supabase|heroku|kubectl|helm|terraform|tofu|pulumi|aws|gcloud|az|twine)$/.test(name)) return HOLDS.live
    if (/^(?:wget|http|https|ssh|scp|sftp|rsync|nc|ncat|netcat|telnet|ftp|rclone|mail|mailx|sendmail|mutt|msmtp)$/.test(name)) return HOLDS.net
    if (/^(?:printenv|pass|op|gpg|security|secret-tool|bw|ssh-add|history)$/.test(name)) return HOLDS.secret
    return HOLDS.unknown
  }

  function puts(name: string, rest: readonly Word[], texts: readonly string[], here: Here): Verdict {
    return first(rest, (w) => option(w) ? /[/~$`]/.test(w.text) ? HOLDS.unseen : null : name === 'chmod' && w === rest.find((x) => !option(x)) && /^[-+=\w,]+$/.test(w.text) ? /s/.test(w.text) ? HOLDS.setting : null : writes(w, here))
      ?? (name === 'chmod' && texts.some((t) => /^-[a-zA-Z]*R/.test(t)) ? HOLDS.unknown : null)
  }

  /** What runs the project's own code: its tests, checks and builds. */
  function tool(name: string, words: readonly Word[], texts: string[], c: Command, here: Here): Verdict {
    const rest = words.slice(1)
    if (name === 'node') return nodes(rest, here)
    if (name.startsWith('python')) return texts[0] === '--version' && rest.length === 1 ? null : texts[0] === '-m' && /^(?:pytest|unittest|mypy|ruff|py_compile)$/.test(texts[1] ?? '') ? first(rest.slice(2), (w) => own(w, here)) : HOLDS.unseen
    if (name.endsWith('make')) return rest.length && texts.every((t) => SCRIPT.test(t) && !MORE.test(t)) ? null : HOLDS.unseen
    if (!(name in TOOLS)) return packages(name, words, c, here)
    const verb = TOOLS[name]
    return (verb && !verb.test(texts[0] ?? '')) || MORE.test(texts.filter((t) => t.startsWith('-')).join(' ')) || (name === 'cargo' && texts.some((t) => t.startsWith('--config'))) ? HOLDS.unknown : first(rest, (w) => own(w, here))
  }

  function wraps(name: string, rest: readonly Word[], here: Here): Verdict {
    if (name !== 'env') for (let i = 0; i < rest.length && option(rest[i]!) && rest[i]!.text !== '--'; i++) {
      const t = rest[i]!.text
      if (!rest[i]!.plain || !WRAP_OPTIONS[name]?.test(t)) return HOLDS.unknown
      if (TAKES[name]?.includes(t)) i++
    }
    if (name === 'xargs') return first(rest, (w) => reads(w, here))
    if (name !== 'env') return null
    let i = 0
    for (; i < rest.length; i++) {
      const t = rest[i]!.text
      if (t === '-i') continue
      if (/^-/.test(t)) return HOLDS.unknown
      if (!ASSIGNS.test(t)) return null
      const bad = SECRET_NAME.test(t) ? HOLDS.secret : assigned(rest[i]!)
      if (bad) return bad
    }
    // Alone it prints all of them.
    return HOLDS.secret
  }

  function looks(name: string, rest: readonly Word[], here: Here): Verdict {
    if (here.cwd === null) return HOLDS.unseen
    const texts = rest.map((w) => w.text), has = (sign: RegExp): boolean => texts.some((t) => sign.test(t))
    const bad = first(rest, (w) => reads(w, here))
    if (bad) return bad
    // A whole home folder holds the logins too.
    if (SEARCHES.has(name) && (rest.some((w) => { const p = here.path(w); return p !== null && !option(w) && here.home(p) && /^[/~.$]/.test(w.text) }) || ((!/grep$/.test(name) || has(/^-\w*[rR]|^--(?:dereference-)?recursive$/)) && here.home(here.cwd)))) return HOLDS.secret
    switch (name) {
      case 'find': return has(/^-(?:fprint\w*|fls|ok|okdir)$/) || texts.filter((t) => /^-exec(?:dir)?$/.test(t)).length > 1 ? HOLDS.unknown : has(/^-delete$/) ? HOLDS.deletes : null
      case 'rg': return has(/^--(?:pre|hostname-bin)/) ? HOLDS.unknown : has(/^--(?:hidden|no-ignore)|^-\w*[u.]/) ? HOLDS.secret : null
      case 'ag': return has(/^--(?:p|hid|unr)|^-\w*u/) ? HOLDS.unknown : null
      case 'sort': return rest.every((w) => !option(w) || /^-(?:[bdfghiMnRrVcCmsuz]+|k[\d.,bdfghinrMRV]*|t.?)$|^--(?:reverse|unique|numeric-sort|version-sort|human-numeric-sort)$/.test(w.text)) ? null : HOLDS.unknown
      // The second name is where it writes to.
      case 'uniq': return rest.filter((w) => !option(w)).length > 1 ? HOLDS.unknown : null
      case 'tree': return has(/^-o|^--output/) ? HOLDS.unknown : null
      case 'file': return has(/^-\w*C|^--c/) ? HOLDS.unknown : null
      case 'jq': return has(/\benv\b|\$ENV/) ? HOLDS.secret : null
      // Without a sign before it an e shows what stands in the environment of every program.
      case 'ps': return texts.some((t, i) => /^-\w*E/.test(t) || (/^[^-]*e/.test(t) && !/^-\w*[oCup]$/.test(texts[i - 1] ?? ''))) ? HOLDS.secret : null
      case 'awk':
      case 'gawk': return has(/system|getline|ENVIRON|ARG[VC]|[|>@]/) || has(/^-(?:[^Fv]|-)/) ? HOLDS.unknown : null
      case 'sed': return sed(rest, here)
    }
    return null
  }
  /** It can run commands and write files: only plain printing, deleting of lines and replacing are known here. */
  function sed(rest: readonly Word[], here: Here): Verdict {
    const args = rest.filter((w) => !option(w)), options = rest.filter(option).map((w) => w.text), edits = options.some((t) => /^-\w*i|^--in-place/.test(t))
    if (options.some((t) => !/^-(?:[nEr]+|[nEr]*i|e|[nEr]+e)$/.test(t))) return HOLDS.unknown
    const scripts = options.some((t) => /e$/.test(t)) ? rest.filter((_, i) => /^-\w*e$/.test(rest[i - 1]?.text ?? '')) : args.slice(0, 1)
    const at = '(?:\\d+|\\$|/(?:\\\\.|[^/\\\\\\n])+/)', step = new RegExp(`^(?:${at}(?:,(?:\\+?${at}))?!?)?\\s*(?:[pdq=]|s([/|#,~])(?:\\\\.|(?!\\1)[^\\\\\\n])*\\1(?:\\\\.|(?!\\1)[^\\\\\\n])*\\1[gpIi\\d]*)$`)
    if (!scripts.length || !scripts.every((w) => w.plain && (step.test(w.text.trim()) || w.text.split(';').every((s) => step.test(s.trim()))))) return HOLDS.unknown
    return edits ? first(args.filter((w) => !scripts.includes(w)), (w) => writes(w, here)) : null
  }

  function shell(rest: readonly Word[], c: Command, here: Here): Verdict {
    const flags = rest.findIndex((w) => !/^-[a-z]+$/.test(w.text)), at = flags < 0 ? rest.length : flags
    const options = rest.slice(0, at).map((w) => w.text), what = rest[at]
    if (options.some((t) => !/^-[ceuxln]+$/.test(t))) return HOLDS.unknown
    // What it is told comes by itself, when it stands here.
    if (options.some((t) => t.includes('c'))) return what?.plain ? null : HOLDS.unseen
    if (!what) return c.fed !== undefined && !c.after ? null : HOLDS.unseen
    return what.plain ? reads(what, here) ?? first(rest.slice(at + 1), (w) => own(w, here)) : HOLDS.unseen
  }

  function nodes(rest: readonly Word[], here: Here): Verdict {
    const texts = rest.map((w) => w.text)
    if (texts.length === 1 && /^(?:-v|--version)$/.test(texts[0]!)) return null
    // The tests of the project, or only whether a file is written well: said before the first file, for what comes after it goes to that
    // program. What any other program does nobody can say here.
    const file = texts.findIndex((t) => !t.startsWith('-'))
    if (!texts.slice(0, file < 0 ? undefined : file).some((t) => t === '--test' || t === '--check' || t === '-c')) return HOLDS.unseen
    return first(rest, (w) => option(w) && !/^(?:--test(?:-(?:reporter|concurrency|timeout|name-pattern|skip-pattern|only|force-exit)(?:=.*)?)?|--check|-c|--max-old-space-size=\d+|--experimental-strip-types|--no-warnings|--enable-source-maps)$/.test(w.text) ? HOLDS.unknown : own(w, here))
  }

  function script(name: string, here: Here, near: boolean, args: readonly Word[]): Verdict {
    let more = false
    if (!SCRIPT.test(name) || MORE.test(name)) return MORE.test(name) ? HOLDS.live : HOLDS.unseen
    for (const part of near ? [`pre${name}`, name, `post${name}`] : []) {
      const text = here.script(part)
      if (text === null || !(MORE.test(text) || [...text.matchAll(STARTS)].some(([, n]) => !SCRIPT.test(n!)))) continue
      // It may still be a check of the project: then the whole text is looked at as if it stood here.
      if (!here.judge) return HOLDS.unseen
      here.judge(text)
      more = true
    }
    return more && !here.told?.(args) ? HOLDS.unseen : null
  }
  function packages(name: string, words: readonly Word[], c: Command, here: Here): Verdict {
    const rest = words.slice(1), runner = /x$/.test(name)
    let i = 0, near = true
    const skip = (): Verdict => {
      for (; i < rest.length && option(rest[i]!); i++) {
        const t = rest[i]!.text
        if (/^(?:-s|--silent|--if-present|-y|--yes|--no-install|--parallel|--stream|--prefer-offline|--offline)$/.test(t)) continue
        if (/^(?:-r|--recursive|--workspaces|--filter=.+)$/.test(t)) { near = false; continue }
        if (/^(?:--filter|-F|-w|--workspace)$/.test(t) && rest[i + 1]) { near = false; i++; continue }
        if (/^(?:-C|--dir|--prefix)$/.test(t) && rest[i + 1]) { near = false; i++; const p = here.path(rest[i]!); if (!p || !here.inside(p)) return HOLDS.away; continue }
        if (/^(?:-v|--version)$/.test(t) && rest.length === 1) continue
        return HOLDS.unknown
      }
      return null
    }
    const bad = skip()
    if (bad || i >= rest.length) return bad ?? (rest.length ? null : HOLDS.unknown)
    // The program itself comes by itself.
    if (runner) return null
    const verb = rest[i]!.text, left = rest.slice(i + 1), texts = left.map((w) => w.text)
    if (verb === 'dlx') return HOLDS.net
    if (/^(?:exec|x)$/.test(verb)) { i++; return skip() ?? (i < rest.length ? null : HOLDS.unknown) }
    if (/^(?:publish|unpublish|deprecate|dist-tag|version|login|logout|token|owner|access)$/.test(verb)) return HOLDS.live
    if (/^(?:install|i|ci)$/.test(verb)) return texts.every((t) => /^--(?:frozen-lockfile|offline|prefer-offline|ignore-scripts|no-audit|no-fund|silent)$/.test(t)) ? null : HOLDS.net
    if (/^(?:ls|list|why|outdated)$/.test(verb)) return first(left, (w) => own(w, here))
    const runs = /^run(?:-script)?$/.test(verb)
    if (runs) { i++; const also = skip(); if (also) return also }
    // npm takes what stands before a -- for itself.
    if (name === 'npm') for (const w of rest.slice(i + 1)) { if (w.text === '--') break; if (option(w) && !/^(?:-s|--silent|--if-present)$/.test(w.text)) return HOLDS.unknown }
    const called = runs ? rest[i]?.text : /^t(?:st)?$/.test(verb) ? 'test' : verb, args = rest.slice(i + 1)
    if (!called) return runs ? null : HOLDS.unknown
    if (!runs && name !== 'npm' && called in TOOLS && !SCRIPT.test(called) && (!near || here.script(called) === null)) return program(rest.slice(i), c, here)
    if (!runs && name === 'npm' && called !== 'test') return HOLDS.unknown
    return script(called, here, near, args) ?? first(args, (w) => own(w, here))
  }

  /** Only a look at a program on this very computer. */
  function curl(rest: readonly Word[]): Verdict {
    let there = 0
    for (let i = 0; i < rest.length; i++) {
      const w = rest[i]!, t = w.text
      if (!w.plain) return HOLDS.net
      if (/^-[sSifvIk]+$|^--(?:silent|show-error|include|fail|head|verbose)$/.test(t)) continue
      if (/^(?:-m|--max-time|--connect-timeout|--retry|-w|--write-out)$/.test(t)) { if (/^@|%output/.test(rest[++i]?.text ?? '@')) return HOLDS.net; continue }
      if (/^-[sSf]*o$/.test(t) && rest[i + 1]?.text === '/dev/null') { i++; continue }
      if (/^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:[/?][^@\\]*)?$/.test(t)) { there++; continue }
      return HOLDS.net
    }
    return there ? null : HOLDS.net
  }

  function gh(rest: readonly Word[], here: Here): Verdict {
    const texts = rest.map((w) => w.text), [what, verb] = texts
    if (rest.some((w) => !w.plain)) return HOLDS.unseen
    if (what === 'auth') return verb === 'status' && texts.length === 2 ? null : HOLDS.secret
    if (what === 'api') {
      // A field makes a writing call of it by itself.
      const args = texts.slice(1), ok = args.every((t, i) => /^(?:--paginate|--jq|-q|--jq=.*)$/.test(t) || /^(?:--jq|-q)$/.test(args[i - 1] ?? '') || (!t.startsWith('-') && !/graphql|secret|token|key/i.test(t)))
      return ok ? null : HOLDS.code
    }
    if (/^(?:secret|variable|ssh-key|gpg-key)$/.test(what ?? '')) return HOLDS.secret
    const looking: Record<string, RegExp> = { pr: /^(?:view|list|status|checks|diff)$/, issue: /^(?:view|list|status)$/, run: /^(?:view|list|watch)$/, release: /^(?:view|list)$/, repo: /^(?:view|list)$/, workflow: /^(?:view|list)$/, label: /^list$/, search: /^(?:prs|issues|commits|repos|code)$/ }
    return what && Object.hasOwn(looking, what) && looking[what]!.test(verb ?? '') && !texts.some((t) => /^(?:--web|-w)$/.test(t)) ? first(rest, (w) => reads(w, here)) : HOLDS.code
  }

  // ── Git ─────────────────────────────────────────────────────────────────

  function git(rest: readonly Word[], here: Here): Verdict {
    let i = 0, elsewhere = false
    for (; i < rest.length && option(rest[i]!); i++) {
      const t = rest[i]!.text
      if (t === '--no-pager' || t === '-P' || t === '--no-optional-locks') continue
      if (t === '--version' && rest.length === 1) return null
      if (t !== '-C' || !rest[i + 1]) return HOLDS.setting
      elsewhere = true
      const bad = reads(rest[++i]!, here)
      if (bad) return bad
    }
    const verb = rest[i], left = rest.slice(i + 1), texts = left.map((w) => w.text)
    if (!verb?.plain) return HOLDS.unseen
    /** A message may say anything. */
    const said = (w: Word): boolean => /^(?:-\w*m|--message)$/.test(left[left.indexOf(w) - 1]?.text ?? '') || /^--message=/.test(w.text)
    const has = (sign: RegExp): boolean => left.some((w) => !said(w) && sign.test(w.text)), args = left.filter((w) => !option(w) && !said(w)).map((w) => w.text)
    const plain = first(left, (w) => said(w) ? SECRET_NAME.test(w.text) ? HOLDS.secret : null : reads(w, here))
    if (plain) return plain
    // Git takes the beginning of a long option for the whole. These name a program, or a file it writes to.
    if (has(/^--(?:ou|op|upl|exe|ext|rec|textc|conf|te$|tem|sep)|^--\w[\w-]*=.*(?:::|\|)|::/)) return HOLDS.setting
    if (/^(?:checkout|switch|restore|reset|stash|apply|cherry-pick|revert|mv|rm)$/.test(verb.text)) swaps = true
    switch (verb.text) {
      case 'push': case 'send-pack': case 'send-email': case 'request-pull': case 'svn': return HOLDS.code
      case 'status': case 'diff': case 'log': case 'show': case 'blame': case 'shortlog': case 'describe': case 'rev-parse': case 'rev-list': case 'merge-base': case 'ls-files': case 'ls-tree': case 'cat-file': case 'show-ref': case 'range-diff': case 'name-rev': case 'check-ignore': return null
      case 'grep': return has(/^-\w*O/) ? HOLDS.setting : null
      // What a patch writes, and where, stands in its file.
      case 'apply': return has(/^--(?:check|stat|numstat|summary)$/) ? null : HOLDS.unseen
      case 'add': case 'commit': case 'mv': case 'cherry-pick': case 'revert': return has(/^--uns/) ? HOLDS.away : null
      case 'restore': case 'reset': return null
      case 'rm': return has(/^--cached$/) ? null : HOLDS.deletes
      case 'checkout': case 'switch': moves = true; return null
      case 'branch': return has(/^-\w*[dDmMfcC]|^--(?:d|m|f|c(?!on)|e)/) ? HOLDS.deletes : null
      case 'tag': return !left.length || /^(?:-l|--list|-n\d*)$/.test(texts[0]!) && !has(/^-\w*[dfasu]|^--d/) ? null : HOLDS.live
      case 'stash': return /^(?:push|list|show|apply|pop)?$/.test(args[0] ?? '') ? null : HOLDS.deletes
      case 'remote': return !left.length || (texts.length === 1 && texts[0] === '-v') || texts[0] === 'get-url' ? null : HOLDS.setting
      case 'config': return (texts.length === 2 && texts[0] === '--get' || texts.length === 1) && /^(?:user\.(?:name|email)|core\.\w+|branch\.[\w./-]+|remote\.\w+\.url|init\.defaultbranch)$/i.test(args[0] ?? '') ? null : HOLDS.setting
      case 'worktree': return texts[0] === 'list' ? null : texts[0] === 'add' && !has(/^(?:-\w*[fB]|--f)/) ? first(left.slice(1).filter((w, n, all) => !option(w) && !/^-b$/.test(all[n - 1]?.text ?? '')).slice(0, 1), (w) => writes(w, here)) : HOLDS.deletes
      // From the project's own origin, and into nothing: a : in it writes a branch here.
      case 'fetch': return args.every((t, n) => n ? /^[\w./-]+$/.test(t) : t === 'origin') && texts.every((t) => !t.startsWith('-') || /^(?:-q|--quiet|-p|--prune|--tags|--no-tags|--all|--depth=\d+)$/.test(t)) ? null : HOLDS.code
      case 'ls-remote': return args.every((t, n) => n ? /^[\w./*-]+$/.test(t) : t === 'origin') ? null : HOLDS.net
      case 'merge': case 'pull': {
        merges = true
        const at = elsewhere ? null : here.branch(), pull = verb.text === 'pull', going = !pull && texts.length === 1 && texts[0] === '--continue'
        const from = pull ? !args.length || (args[0] === 'origin' && (args.length === 1 || (args.length === 2 && /^(?:main|master)$/.test(args[1]!)))) : args.length === 1 && FROM_MAIN.test(args[0]!)
        const flags = left.every((w) => said(w) || !option(w) || /^(?:--no-edit|--no-ff|--ff|--ff-only|--no-rebase|--no-commit|-q|--quiet|--stat|--no-stat|-m|--continue)$/.test(w.text))
        return at !== null && !MAINS.test(at) && flags && (from || going) ? null : HOLDS.code
      }
    }
    return HOLDS.unknown
  }

  return {
    text(text) {
      // $'\x2e' is another way to write a sign, and a function gives a known name another meaning.
      if (/\$'[^']*\\/.test(text) || /[^\s;&|(]\s*\(\s*\)/.test(text.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, 'x').replace(/x+/g, 'x'))) what ??= HOLDS.unseen
    },
    // What it leads to may have said something itself meanwhile.
    command(words, c, here) { if (what || !words.length) return; const bad = program(words, c, here); what ??= bad },
    stays(file, check) { stay.push(file.toLowerCase()); if (check) checks = true },
    merged: () => merges,
    sets(words) { if (words.some((w) => !HARMLESS.test(w.text))) named = true; what ??= first(words, (w) => SECRET_NAME.test(w.text) ? null : assigned(w)) },
    files(c, here) { what ??= first(c.writes.map((w) => w.to), (w) => writes(w, here)) ?? first(c.opens, (w) => reads(w, here)) },
    found: () => what ?? (merges && moves ? HOLDS.code : null) ?? (checks && named ? HOLDS.setting : null)
      ?? ((links && stay.length) || (checks && swaps) || written.some((p) => stay.some((f) => f === p || f.startsWith(p === '/' ? p : `${p}/`))) ? HOLDS.unseen : null)
  }
}
