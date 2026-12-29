// „Automata mód”: the first of its two locks. It reads a command by itself (auto-plain.ts), and only what stands here by name goes on:
// this program, with these options, on these files. A command, an option or a place that is missing here is asked, never guessed at.
// What passes is then read once more by danger-rules.ts with auto-rules.ts, which know nothing of this file. It writes nothing; it reads
// the project's files and starts git, which only says what the project holds (own-check.ts).
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, type Dirent } from 'node:fs'
import { homedir } from 'node:os'
import { posix as path } from 'node:path'
import { readPlain, type Cmd, type Tok } from './auto-plain'
import { AWK_COMPARES, HARMLESS, HOLDS, MAINS, MORE, SCRIPT, SED_STEP, type Holds } from './auto-rules'
import { commonOf, KEPT, MAC_TEMP, readText, real, SAMPLE, stampOf, stat } from './danger-rules'
import { askGit, asInMain, inGit, knownCheck, standsAs, textInMain, twoMains } from './own-check'

type Verdict = Holds | null
type Words = readonly Tok[]
interface Options { until: number; /** Its bash is an old one. */ mac?: boolean }
/** One text, or a script or a check it starts. */
interface At { cwd: string; deep: number; /** One of the scripts of the project. */ script?: boolean; /** What the project's own check runs somewhere else. */ remote?: boolean }

const DEEP = 6
/** How many files are looked at before a program may read a whole folder. */
const FILES_MAX = 60_000

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '))
const base = (p: string): string => p.slice(p.lastIndexOf('/') + 1)
/** Folders that a build makes again. */
const BUILT = set('dist build out coverage .turbo .next .nuxt .vite .svelte-kit .parcel-cache .cache storybook-static __pycache__ .pytest_cache .mypy_cache .ruff_cache')
/** In a project these say what programs, agents and servers do there. Whatever begins with a dot is one of them. */
const STEERS = /^(?:claude(?:\.local)?|agents(?:\.override)?|gemini|skill|copilot-instructions)\.md$|^(?:[jt]sconfig.*\.json|deno\.jsonc?|rakefile|gemfile(?:\.lock)?|(?:cloudbuild|serverless|render|railway|app|mise|skaffold|chart|kustomization)\.(?:ya?ml|json|toml)|.*\.(?:tf|tfvars|hcl)|k8s|kubernetes|helm|terraform|(?:db-?)?migrations?)$|^(?:package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?|bunfig\.toml|pnpmfile\.\w+|(?:gnu)?makefile|justfile|procfile|caddyfile|jenkinsfile|dockerfile.*|(?:docker-)?compose.*\.ya?ml|vercel\.json|netlify\.toml|wrangler\.\w+|fly\.toml|firebase\.json|turbo\.json|nx\.json|lerna\.json|lefthook.*|commitlint.*|lint-staged.*|conftest\.py|setup\.(?:py|cfg)|pyproject\.toml|tox\.ini|[^/]*-pipelines\.yml|crontab)$|^node_modules$/
/** What a release runs on the live database once the new version is there. */
const CONTRACT = /(?:^|\/)db\/contract(?:\/|$)/i
/** at: from the project's root. */
const steers = (at: string): boolean => CONTRACT.test(at) || at.toLowerCase().split('/').some((x) => x.startsWith('.') || STEERS.test(x))
/** A shell reads such a script line by line while it runs. */
const SHELL = /\.(?:(?:ba|z|da|k|fi)?sh|command)$/i
/** A single &: what stands before it goes on beside the rest. */
const BESIDE = /(?<![&>|\\])&(?![&>])/
/** What repeats by itself: a small filter that never ends, or fills the memory. */
const JQ_REPEATS = /\b(?:def|range|limit|repeat|until|while|recurse\w*|combinations)\b/
/** Beside KEPT: what else holds a key, a login or somebody's private data, by its name. Whatever reads, takes a whole folder or fills in a * goes by
 *  this one list (keeps). */
const PRIVATE = /\/(?:\.env[^/]*|[^/]*\.env(?:\.[^/]*)?|env\.(?:local|dev\w*|stag\w*|prod\w*|test)|\.dev\.vars[^/]*|\.yarnrc\.yml|settings\.local\.json|auth\.json|\.vault-token|\.my\.cnf|\.s3cfg|\.boto|kubeconfig[^/]*|[^/]*\.(?:tfvars|tfstate|nmconnection|ovpn|keytab|agekey)|[^/]*(?:passwords?|passwd|jelsz[oó]\w*|secrets?|credentials?)[^/]*\.(?:txt|json|ya?ml|toml|ini|csv|conf|cfg|properties))$|\/(?:secrets?|credentials?)\/(?!.*\.(?:[cm]?[jt]sx?|py|go|rs|rb|php|java|kt|swift|vue|svelte|css|md)$)[^/]|\/tmux-\d/i
/** …and these words anywhere in a name, but for a source file: token.ts tells nobody a token. */
const NAMED = /\/(?:rclone\.conf|google-services\.json|(?:keys|session|cookies)(?:\.(?:json|txt|ya?ml|sqlite|db))?|wg\d+\.conf|[^/]*jelsz(?:[oó]|av)[^/]*|[^/]*password[^/]*|env\.[^/]*|[^/]*\.p8|[^/]*(?:token|api[-_]?key|adminsdk|service[-_]?account|storage[-_]?state|secret|credential)[^/]*|[^/]*\.key\.[^/]*)$/i
const SOURCE = /\.(?:[cm]?[jt]sx?|py|go|rs|rb|php|java|kts?|swift|dart|vue|svelte|astro|s?css|less|sass|html?|mdx?|sql|graphql|proto|cs|[ch]|cpp|hpp|svg)$/i
/** …but not where the texts of a page stand. */
const TEXTS = /\/(?:locales?|i18n|translations?)\/.*\.json$/i
/** A copy of a file is as private as the file. */
const COPY = /(?:~|[-._ ](?:(?:backup|bak|old|orig|save|copy|sw[op])\d*|\d+))+$/i
/** Of the computer itself: what says nothing about anybody. On macOS /etc is a link to /private/etc. */
const PUBLIC = /^\/(?:usr|opt|bin|lib|Applications)(?:\/|$)|^(?:\/private)?\/etc(?:\/(?:passwd|group|hosts|hostname|os-release|lsb-release|debian_version|issue|timezone|resolv\.conf|shells))?$|^\/$/
/** In the folder for temporary files: where other programs meet. */
const MEETS = /^\/(?:tmux|ssh|systemd|snap|com\.apple|\.)[^/]*|\.(?:lock|pid|sock|socket)$/
/** By its name it holds tests. */
const TESTS = /(?:\.(?:test|spec)\.[cm]?[jt]sx?|(?:^|\/)test_[\w-]+\.py|_test\.(?:py|go))$|(?:^|\/)(?:tests|__tests__)(?:\/|$)/
/** Settings that only say how something is shown, or that nobody can answer. */
const SETS = /^(?:CI=(?:1|0|true|false)|TZ=[A-Z][A-Za-z]+(?:\/[A-Z][A-Za-z_]+)*|FORCE_COLOR=[0-3]|NO_COLOR=1|LC_ALL=(?:C|C\.UTF-8|en_US\.UTF-8)|LANG=(?:C|C\.UTF-8|en_US\.UTF-8))$/
/** They only show what they are told, count or wait. */
const SHOWS = set('echo printf true false seq date sleep wait pwd whoami id uname uptime hostname nproc df free ps which basename dirname')
const VERSIONED = set('node npm pnpm yarn npx python3 python git gh gcc make cargo go docker tsc bash')
/** With a letter each: options of programs that read files and print. The first may be joined, the second takes the next word. */
const READERS: Readonly<Record<string, { one: RegExp; two?: RegExp; /** The first word is a pattern. */ pattern?: true; max?: number }>> = Object.assign(Object.create(null) as Record<string, never>, {
  cat: { one: /^-[nbsAE]+$/ }, head: { one: /^-(?:\d+|[nc]\d+|q)$/, two: /^-[nc]$/ }, tail: { one: /^-(?:\d+|[nc]\+?\d+|q)$/, two: /^-[nc]$/ }, wc: { one: /^-[lwcmL]+$/ }, nl: { one: /^-ba$/ }, tac: { one: /^$/ },
  cut: { one: /^-(?:[fc][\d,-]+|d.|s)$/, two: /^-[dfc]$/ }, column: { one: /^-(?:t|s.)$/, two: /^-s$/ }, paste: { one: /^-(?:s|d.|sd.)$/, two: /^-s?d$/ }, comm: { one: /^-[123]+$/ }, cmp: { one: /^-[sl]$/ },
  diff: { one: /^-(?:[uqbwBsi]+|U\d+)$|^--(?:brief|unified|side-by-side|color=never)$/ }, stat: { one: /^-[Lt]$/, two: /^-[cf]$/ }, realpath: { one: /^$/ }, readlink: { one: /^-f$/ },
  md5sum: { one: /^$/ }, sha1sum: { one: /^$/ }, sha256sum: { one: /^$/ }, shasum: { one: /^-a$/ , two: /^-a$/ }, od: { one: /^-(?:c|A[nxd]|t[xc]\w*|N\d+)$/, two: /^-[AtNj]$/ }, xxd: { one: /^-(?:p|u|l\d+)$/, two: /^-[lscg]$/, max: 1 },
  less: { one: /^-[NRSFX]+$/ }, file: { one: /^-[biL]+$|^--mime-type$/ }, sort: { one: /^-(?:[bdfghiMnrRVcus]+|k[\d.,bdfghinrMRV]+|t.)$/, two: /^-[kt]$/ }, uniq: { one: /^-[cdui]+$/, max: 1 }, strings: { one: /^-a$/, two: /^-n$/ },
  jq: { one: /^-[rcnsSMC]+$|^--(?:raw-output|compact-output|slurp|tab)$/, pattern: true }, du: { one: /^-(?:[shkmac]+|d\d)$/, two: /^-d$/ },
  grep: { one: /^-(?:[rnilLcvwxEFPohHsqaI]+|[ABCm]\d+)$|^--(?:line-number|ignore-case|recursive|count|word-regexp|files-with-matches|only-matching|invert-match|color=(?:never|always|auto)|(?:include|exclude|exclude-dir)=[\w.*-]+)$/, two: /^-[ABCm]$/, pattern: true },
  rg: { one: /^-(?:[nilcvwxFPosSNHI]+|[ABCm]\d+)$|^--(?:line-number|ignore-case|count|files|files-with-matches|word-regexp|fixed-strings|only-matching|no-heading|heading|smart-case|hidden|stats|sort=path|color=(?:never|always|auto)|glob=.+|type=\w+|max-count=\d+)$/, two: /^-(?:[ABCmgt]|-glob|-type|-max-count|-sort)$/, pattern: true }
})
/** What a tool of the project may be told, and which of its words have to stand first. files: what it is given it runs. */
const TOOLS: Readonly<Record<string, { verb?: RegExp; one?: RegExp; two?: RegExp; must?: RegExp; files?: true; none?: true }>> = Object.assign(Object.create(null) as Record<string, never>, {
  vitest: { verb: /^run$/, one: /^--(?:run|silent|coverage(?:=false)?|no-coverage|no-color|no-file-parallelism|passWithNoTests|(?:bail|retry|maxWorkers|minWorkers|testTimeout|hookTimeout)=\d+%?|shard=\d+\/\d+|pool=(?:forks|threads)|reporter=(?:dot|verbose|default|basic|json|junit|tap|tap-flat|github-actions)|(?:testNamePattern|project)=.+)$/, two: /^(?:-t|--(?:testNamePattern|project|reporter|bail|maxWorkers|testTimeout))$/ },
  jest: { one: /^(?:-i|--(?:runInBand|ci|silent|verbose|coverage|no-coverage|passWithNoTests|forceExit|detectOpenHandles|bail(?:=\d+)?|maxWorkers=\d+%?|testNamePattern=.+))$/, two: /^(?:-t|--testNamePattern)$/ },
  mocha: { one: /^--(?:bail|exit|reporter=(?:dot|spec|min)|timeout=\d+)$/, two: /^(?:-g|--(?:grep|timeout))$/, files: true },
  pytest: { one: /^(?:-[qxvsl]+|--(?:lf|ff|co|collect-only|no-header|maxfail=\d+|durations=\d+|tb=(?:short|long|no|line|native|auto)|color=(?:yes|no)))$/, two: /^-[km]$/, files: true },
  unittest: { one: /^-[vfqb]+$/, files: true },
  eslint: { one: /^--(?:quiet|cache|no-color|color|no-error-on-unmatched-pattern|report-unused-disable-directives|max-warnings=\d+|format=(?:stylish|json|compact|unix)|ext=[\w.,]+)$/, two: /^--(?:max-warnings|ext)$/ },
  stylelint: { one: /^--quiet$/ }, prettier: { one: /^(?:-[cl]|--(?:check|list-different|ignore-unknown|no-color))$/, must: /^(?:-[cl]|--check|--list-different)$/ }, biome: { verb: /^(?:check|lint|ci)$/, one: /^--(?:colors=off|max-diagnostics=\d+)$/ },
  'svelte-check': { one: /^--(?:fail-on-warnings|threshold=(?:warning|error))$/, none: true }, vite: { verb: /^build$/, one: /^--(?:mode=(?:development|test|production)|sourcemap)$/, none: true }, next: { verb: /^(?:build|lint)$/, none: true }, astro: { verb: /^(?:build|check)$/, none: true },
  'drizzle-kit': { verb: /^(?:generate|check)$/, one: /^--name=[\w-]+$/, two: /^--name$/, none: true }, prisma: { verb: /^(?:generate|validate)$/, none: true },
  ruff: { verb: /^check$/, one: /^(?:-q|--(?:quiet|no-cache|output-format=\w+))$/ }, mypy: { one: /^--(?:strict|ignore-missing-imports|no-incremental|pretty)$/ }, flake8: {}, black: { one: /^--(?:check|diff|quiet)$/, must: /^--(?:check|diff)$/ }, py_compile: {},
  cargo: { verb: /^(?:build|check|test|clippy|tree)$/, one: /^(?:-q|--(?:all|workspace|release|all-targets|all-features|locked|offline|lib|tests|quiet))$/, two: /^-p$/ }, go: { verb: /^(?:test|vet|version)$/, one: /^-(?:v|race|short|count=\d+|run=[\w^$|]+)$/, two: /^-run$/ }
})
const LOOKS: Readonly<Record<string, RegExp>> = Object.assign(Object.create(null) as Record<string, never>, { pr: /^(?:view|list|status|checks|diff)$/, issue: /^(?:view|list|status)$/, run: /^(?:view|list|watch)$/, release: /^(?:view|list)$/, repo: /^view$/, workflow: /^(?:view|list)$/, label: /^list$/ })
/** Git's commands that only look, and what they may be told. */
const SHARED = '--(?:stat|numstat|shortstat|name-only|name-status|summary|patch|no-patch|color|no-color|color=(?:never|always|auto)|no-ext-diff|no-textconv|ignore-all-space|word-diff|find-renames|unified=\\d+|diff-filter=\\w+|minimal|patience|histogram)|-(?:p|s|w|b|M|C|U\\d+)'
const LOGS = `${SHARED}|--(?:oneline|graph|all|decorate|no-decorate|merges|no-merges|first-parent|reverse|follow|abbrev-commit|left-right|cherry-pick|(?:grep|author|since|until|after|before|format|pretty|date|max-count|skip|abbrev)=.+)|-(?:\\d+|n\\d+|i|z)`
/** Those of the last that change only how it looks. */
const SHOWN = /^(?:-(?:p|U\d+|w|b)|--(?:patch|stat|oneline|graph|all|first-parent|decorate|no-decorate|abbrev-commit|no-color|color|word-diff|unified=\d+|no-ext-diff|no-textconv|(?:color|format|pretty|date|abbrev)=.+))$/
const whole = (s: string): RegExp => new RegExp(`^(?:${s})$`)
const GIT: Readonly<Record<string, { one?: RegExp; two?: RegExp }>> = Object.assign(Object.create(null) as Record<string, never>, {
  status: { one: /^(?:-(?:s|b|sb|u(?:no|all|normal)?|z)|--(?:short|branch|long|porcelain(?:=v[12])?|untracked-files(?:=\w+)?|ignored))$/ }, diff: { one: whole(`${SHARED}|--(?:cached|staged|check|quiet|exit-code|raw|merge-base)`) },
  log: { one: whole(LOGS), two: /^(?:-[nSG]|--(?:max-count|grep|author|since|until))$/ }, show: { one: whole(LOGS) }, shortlog: { one: /^-[sne]+$/ }, blame: { one: /^-(?:w|L\d+,\+?\d+)$/, two: /^-L$/ }, describe: { one: /^--(?:tags|always|dirty|long|abbrev=\d+)$/ },
  'rev-parse': { one: /^--(?:short(?:=\d+)?|abbrev-ref|verify|quiet|show-toplevel|git-dir|git-common-dir|is-inside-work-tree|symbolic-full-name)$/ }, 'rev-list': { one: /^--(?:count|all|left-right|no-merges|max-count=\d+)$/ }, 'merge-base': { one: /^--(?:is-ancestor|all)$/ },
  'ls-files': { one: /^(?:-[mosudcz]+|--(?:others|exclude-standard|cached|modified|deleted|stage))$/ }, 'ls-tree': { one: /^(?:-[rz]+|--(?:name-only|full-tree))$/ }, 'cat-file': { one: /^-[tspe]$/ }, 'show-ref': { one: /^--(?:heads|tags|verify|quiet)$/ }, 'name-rev': { one: /^--name-only$/ },
  'check-ignore': { one: /^-[vq]$/ }, reflog: { one: /^(?:-\d+|--(?:oneline|date=\w+))$/, two: /^-n$/ }, 'count-objects': { one: /^-[vH]+$/ },
  grep: { one: /^(?:-(?:[nilLcwEFPhHoqIv]+|[ABC]\d+)|--(?:line-number|ignore-case|name-only|count|cached))$/, two: /^-[ABC]$/ }
})

/** null: the whole text belongs to what may go without the owner. stands: the files that says it from, and how they stood. */
export function allowed(text: string, folder: string, o: Options): { why: Verdict; stands: Map<string, string>; /** It changes files of the project, or its branch. */ changes: boolean } {
  const stands = new Map<string, string>(), home = real(homedir()), temps = [...new Set(['/tmp', '/var/tmp', '/private/tmp', '/private/var/tmp'].flatMap((t) => [t, real(t)]))].filter((t) => t !== home)
  const root = rootOf(real(folder)), common = root && commonOf(root)
  /** What the text has done so far. */
  let wrote = false, ran = false, merged = false, switched = false, /** null: as the project stands now. */ onMain: boolean | null = null, wasMain: boolean | null = null, moved = false, removed = false, count = 0
  /** late: something else than cd and taking in the newest main stands before it. slept: it waits, and who knows what is there after that. */
  let late = false, stored = false, /** Made in the project: a folder, a file, a branch. */ made = false, brings = false, slept = false, hookDirs: string[] | null = null
  const targets = new Set<string>(), scans = new Map<string, Scan>(), scripts = new Map<string, Record<string, string> | null>()
  let why: Verdict
  try { why = process.platform === 'win32' ? HOLDS.unseen : read(text, { cwd: real(folder), deep: 0 }) } catch { why = HOLDS.unseen }
  return { why: why ?? (Date.now() > o.until ? HOLDS.unseen : null), stands, changes: wrote || moved || merged || switched || removed || stored || made }

  // ── Places ──────────────────────────────────────────────────────────────

  /** The repository a place lies in, as git finds it; null: none. A folder that looks like a repository itself is one to git. */
  function rootOf(p: string): string | null {
    for (let up = ''; p !== up; up = p, p = path.dirname(p)) {
      if (stat(path.join(p, '.git'))) return p === home || home.startsWith(`${p}/`) || p === '/' ? null : p
      if (stat(path.join(p, 'HEAD')) && stat(path.join(p, 'objects'))) return null
    }
    return null
  }
  /** In the project the command was given for, or in another work tree of it. */
  function mine(p: string): boolean {
    if (root === null) return false
    const its = stat(p)?.isDirectory() ? rootOf(p) : rootOf(near(path.dirname(p)))
    return its !== null && `${p}/`.startsWith(`${its}/`) && (its === root || (common !== null && commonOf(its) === common))
  }
  /** …in this one: what is not committed in another work tree belongs to whoever works there. */
  function ours(p: string): boolean { return mine(p) && (stat(p)?.isDirectory() ? rootOf(p) : rootOf(near(path.dirname(p)))) === root }
  function near(p: string): string { while (p !== '/' && !stat(p)) p = path.dirname(p); return p }
  function temp(p: string): boolean { return temps.some((t) => p.startsWith(`${t}/`)) || MAC_TEMP.test(p) }
  /** Where programs meet in the folder for temporary files. */
  function meets(p: string): boolean { const t = temps.find((x) => p.startsWith(`${x}/`)); return MEETS.test(t ? p.slice(t.length) : p) }
  /** The folders in the project out of which git runs programs by itself (core.hooksPath). */
  function hooks(): string[] {
    if (hookDirs) return hookDirs
    const said = root ? [askGit(root, ['config', '--get', 'core.hooksPath'], o.until)?.trim(), ...['.gitconfig', '.config/git/config'].map((f) => /^\s*hooksPath\s*=\s*"?([^"\n]+?)"?\s*$/im.exec(readBig(path.join(home, f)).text)?.[1])] : []
    return hookDirs = said.flatMap((d) => { const p = d ? real(path.resolve(root!, d.replace(/^~(?=\/)/, home))) : null; return p && mine(p) ? [p] : [] })
  }
  /** It is one of these, lies in one, or holds one. */
  function hooked(p: string): boolean { return hooks().some((d) => `${p}/`.startsWith(`${d}/`) || `${d}/`.startsWith(`${p}/`)) }
  /** The place itself, through every link on the way; null: it is written in a way that a shell and a program may take for two places,
   *  or, on macOS, as a part of a file under another name. */
  function place(t: string, cwd: string): string | null {
    if (!/^[\w./@+,=%:~^ áéíóöőúüűÁÉÍÓÖŐÚÜŰ-]+$/.test(t) || /(?:^|\/)(?!\.\.\/)[^/]+\/(?:.*\/)?\.\.(?:\/|$)/.test(t) || (t.startsWith('~') && !t.startsWith('~/')) || /\/\.\.namedfork/i.test(t)) return null
    const p = path.resolve(t.startsWith('~/') ? home : cwd, t.startsWith('~/') ? t.slice(2) || '.' : t), at = near(p)
    return at === p ? real(p) : path.join(real(at), p.slice(at.length))
  }
  function keeps(p: string): boolean { const its = `/${p}`.slice(-300).replace(COPY, ''); return (KEPT.test(its) || ((PRIVATE.test(its) || (NAMED.test(its) && !SOURCE.test(its))) && !TEXTS.test(its))) && !SAMPLE.test(its) }
  /** A script for a shell, by its name or by how it begins. One that runs may be another program after every line that is written into it. */
  function shell(p: string): boolean {
    if (SHELL.test(p)) return true
    const s = stat(p)
    if (!s?.isFile()) return false
    let at: number | undefined
    try {
      const start = Buffer.alloc(80)
      const said = start.toString('latin1', 0, readSync(at = openSync(p, 'r'), start, 0, 80, 0))
      return said.startsWith('#!') ? !base(p).includes('.') || /sh\b/.test(said.split('\n')[0]!) : !base(p).includes('.') && (s.mode & 0o111) !== 0
    } catch { return true } finally { if (at !== undefined) closeSync(at) }
  }
  /** Such a file that git has holds only settings. */
  function plainOne(p: string): boolean { return /\/(?:\.npmrc|\.yarnrc\.yml)$/.test(p) && plainSettings(p) }
  /** A file that a program reads, or only names. */
  function reads(t: string, cwd: string): Verdict {
    const p = place(t, cwd)
    // A ^ leaves names out in some shells, and then it stands for other files.
    if (p === null || t.includes('^')) return HOLDS.unseen
    if (keeps(p) || keeps(t) || /\/\.git(?:\/|$)/i.test(p) || (/^\/proc\//.test(p) && !/^\/proc\/(?:cpuinfo|meminfo|loadavg|version)$/.test(p))) return HOLDS.secret
    if (/^\/(?:dev|sys)(?:\/|$)/.test(p)) return HOLDS.unseen
    // Logins, histories and settings lie in hidden folders, on macOS in the Library, which any mix of small and capital letters opens.
    return !mine(p) && !temp(p) && !temps.includes(p) && !/^\/proc\//.test(p) && (/\/\.[^/]/.test(p) || `${p}/`.toLowerCase().startsWith(`${home}/library/`.toLowerCase()) || !(PUBLIC.test(p) || `${p}/`.startsWith(`${home}/`))) ? HOLDS.secret : null
  }
  /** What a program that takes a whole folder would come to. */
  interface Scan { kept: string[]; /** Names that another program may take for something else. */ odd: boolean; /** rg has rules of its own there. */ rules: boolean; all: boolean }
  function scan(p: string): Scan {
    const had = scans.get(p)
    if (had) return had
    const found: Scan = { kept: [], odd: false, rules: false, all: true }, open = [p]
    let n = 0
    while (open.length) {
      const dir = open.pop()!
      let list: Dirent[]
      try { list = readdirSync(dir, { withFileTypes: true }) } catch { if (stat(dir)?.isDirectory()) found.all = false; continue }
      if ((n += list.length) > FILES_MAX || Date.now() > o.until) { found.all = false; break }
      for (const e of list) {
        const at = path.join(dir, e.name)
        if (/^-|[\s'"\\]/.test(e.name)) found.odd = true
        if (e.name === '.ignore' || e.name === '.rgignore') found.rules = true
        if (e.name === '.git') { if (login(dir)) found.kept.push(at) } else if (e.isDirectory()) { if (e.name !== 'node_modules') open.push(at) } else if ((keeps(at) || (e.isSymbolicLink() && keeps(real(at)))) && !plainOne(at)) found.kept.push(at)
      }
    }
    scans.set(p, found)
    return found
  }
  function plainSettings(p: string): boolean { const { text } = readText(p); return typeof text === 'string' && !/auth|pass|token|key|:\/\/[^/\s]*@/i.test(text) }
  /** Whether an address in the project's own git settings holds a login. */
  function login(at = root): boolean { const dir = at && commonOf(at), text = dir ? readBig(path.join(dir, 'config')).text : ''; return !text || /:\/\/[^/\s@]*:[^/\s@]*@|extraheader|:\/\/[^/\s@]{20,}@/i.test(text) }
  /** Everything under it is read. only: whether this kept file is one of those that are. */
  function readsAll(t: string, cwd: string, only: (p: string) => boolean = () => true): Verdict {
    const p = place(t, cwd), bad = reads(t, cwd)
    if (p === null || bad) return bad ?? HOLDS.unseen
    if (!stat(p)?.isDirectory()) return null
    if (!mine(p) && !temp(p)) return HOLDS.unseen
    const { kept, all } = scan(p)
    return !all ? HOLDS.unseen : kept.some(only) ? HOLDS.secret : null
  }
  /** * and ? at the end: whatever they mean now must be nothing that is kept. */
  function many(w: Tok, cwd: string, names = false): Verdict {
    w.known = true
    const cut = w.t.lastIndexOf('/') + 1, dir = w.t.slice(0, cut) || '.', bad = reads(dir, cwd)
    if (bad) return bad
    const sign = new RegExp(`^${w.t.slice(cut).replace(/[.+^]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`)
    let list: Dirent[]
    const at = place(dir, cwd)!
    try { list = readdirSync(at, { withFileTypes: true }) } catch { return null }
    const here = list.filter((e) => sign.test(e.name))
    if (here.length > 2000 || here.some((e) => (!cut && e.name.startsWith('-')) || (!names && (keeps(path.join(at, e.name)) || e.isSymbolicLink())))) return HOLDS.secret
    return null
  }
  function writes(t: string, cwd: string, how: { adds?: boolean; makes?: boolean; /** Not even over a log. */ copies?: boolean } = {}): Verdict {
    const p = place(t, cwd)
    if (p === null || t.includes('^')) return HOLDS.unseen
    const own = ours(p), its = own ? rootOf(near(path.dirname(p)))! : null, at = own ? p.slice(its!.length + 1) : p
    if (own) made = true
    if (!own && (!temp(p) || meets(p))) return HOLDS.away
    if (!at || keeps(p)) return HOLDS.secret
    if (steers(at) || hooked(p)) return HOLDS.away
    if (shell(p)) return HOLDS.unseen
    // Another project may be kept in the folder for temporary files.
    if (!own && rootOf(near(p))) return HOLDS.away
    try { if (lstatSync(path.resolve(cwd, t.startsWith('~/') ? path.join(home, t.slice(2)) : t)).isSymbolicLink()) return HOLDS.away } catch { /* there is none yet */ }
    const had = stat(p)
    if (how.makes) return null
    // What was put there a moment ago would be gone.
    if (targets.has(p) && !how.adds) return HOLDS.deletes
    targets.add(p)
    // Whose it is there nobody can say, but for a log.
    if (!own && had && !(how.adds ? /\.(?:log|txt|out)$/ : how.copies ? /^$/ : /\.log$/).test(p)) return HOLDS.deletes
    if (!had || how.adds) return had && !had.isFile() ? HOLDS.unseen : null
    if (!had.isFile()) return HOLDS.unseen
    stands.set(p, stampOf(had))
    return had.size === 0 || /\.log$/.test(p) || built(p, its!) || inGit(its!, p.slice(its!.length + 1), o.until) ? null : HOLDS.deletes
  }
  /** In a folder that a build makes again, as the project's own .gitignore has it. */
  function built(p: string, its: string): boolean {
    const parts = p.slice(its.length + 1).split('/'), n = parts.findIndex((x, i) => BUILT.has(x) && !(x === '.cache' && parts[i - 1] !== 'node_modules')), dir = parts.slice(0, n + 1).join('/')
    return n >= 0 && !parts.includes('.git') && (parts.includes('node_modules') ? parts[n - 1] === 'node_modules' && !parts.slice(0, n - 1).includes('node_modules') : true) && askGit(its, ['check-ignore', '--', `${dir}/`], o.until) !== null && askGit(its, ['ls-files', '-z', '--', dir], o.until) === ''
  }

  // ── One text ────────────────────────────────────────────────────────────

  function read(words: string, at: At): Verdict {
    const list = at.deep > DEEP || Date.now() > o.until ? null : readPlain(words, { script: at.script, mac: o.mac })
    if (!list) return HOLDS.unseen
    let cwd = at.cwd
    for (const [i, c] of list.entries()) {
      if (++count > 60) return HOLDS.unseen
      // It would go on when nobody waits for it any more, and beside it nobody knows what comes first.
      if (c.after === '&') return HOLDS.unseen
      if (c.words[0]!.t === 'cd') {
        const p = c.words.length === 2 && !c.words[1]!.raw && i === 0 && c.after === '&&' && !c.sets.length && !c.outs.length ? place(c.words[1]!.t, cwd) : null
        if (!p || c.words[1]!.t.startsWith('-') || !stat(p)?.isDirectory() || !mine(p) || /\/\.git(?:\/|$)/.test(p)) return HOLDS.unseen
        cwd = p
        continue
      }
      brings = false
      // That it left main holds only as long as every command up to here must have worked.
      if (i && c.before !== '&&' && onMain === false) onMain = wasMain
      const stood = onMain
      const bad = one(c, { ...at, cwd }, words)
      if (bad) return bad
      if (onMain === false && stood !== false) { wasMain = stood; if (i && c.before !== '&&' && c.before !== ';' && c.before !== '\n') onMain = stood }
      if (!brings) late = true
      const odd = c.words.find((w) => (w.raw || w.glob || w.lines) && !w.known)
      if (odd) return HOLDS.unseen
    }
    return null
  }
  /** Something that takes its orders from files begins: they must be those that were read. */
  function runs(): Verdict { ran = true; return wrote || slept ? HOLDS.unseen : null }

  function one(c: Cmd, at: At, text: string): Verdict {
    if (!c.sets.every((s) => SETS.test(s) || HARMLESS.test(s))) return HOLDS.setting
    for (const { to, adds } of c.outs) {
      const bad = writes(to.t, at.cwd, { adds })
      if (bad) return bad
      if (keepsLog(to.t, at.cwd)) continue
      const early = did()
      if (early) return early
    }
    if (c.body !== undefined && (c.words.length !== 1 || c.outs.length !== 1 || c.outs[0]!.adds || c.before === '|' || stat(place(c.outs[0]!.to.t, at.cwd)!))) return HOLDS.deletes
    return program(c.words, c, at, text)
  }
  /** Its words that are no options; null: one of the options is not known. two: the next word belongs to it. */
  function args(words: Words, one?: RegExp, two?: RegExp): Tok[] | null {
    const left: Tok[] = []
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!
      if (w.t === '--') return [...left, ...words.slice(i + 1)]
      if (!w.t.startsWith('-') || w.t === '-') { left.push(w); continue }
      if (two?.test(w.t)) { const v = words[++i]; if (!v || v.raw || v.glob || v.t.startsWith('-')) return null; v.known = true; continue }
      if (!one?.test(w.t)) return null
    }
    return left
  }

  function program(words: Words, c: Cmd, at: At, text: string): Verdict {
    const [head, ...rest] = words, cwd = at.cwd, name = head!.t, texts = rest.map((w) => w.t)
    if (head!.quoted || head!.glob) return HOLDS.unseen
    if (VERSIONED.has(name) && texts.length === 1 && texts[0] === '--version') return null
    if (name === 'timeout') return /^\d+[smh]?$/.test(texts[0] ?? '') && rest.length > 1 && texts[1] !== 'cd' ? program(rest.slice(1), c, at, text) : HOLDS.unknown
    if (name === 'time') return rest.length && texts[0] !== 'cd' ? program(rest, c, at, text) : HOLDS.unknown
    if (name === 'set') return at.script && texts.every((t) => /^-(?:[eux]+|[eux]*o)$|^pipefail$/.test(t)) ? null : HOLDS.unknown
    if (SHOWS.has(name)) return shows(name, rest)
    if (name === '[' || name === 'test') return tests(name === '[' ? texts.at(-1) === ']' ? rest.slice(0, -1) : [] : rest, cwd)
    if (name === 'command') return texts[0] === '-v' && rest.length === 2 && /^[\w.-]+$/.test(texts[1]!) ? null : HOLDS.unknown
    if (name === 'ls') return ls(rest, cwd)
    if (name in READERS) return reader(name, rest, c, cwd)
    switch (name) {
      case 'find': return find(rest, cwd)
      case 'tree': { const left = args(rest, /^-(?:a|d|L\d)$/, /^-[LI]$/); return left ? firstOf(left, (w) => reads(w.t, cwd)) : HOLDS.unknown }
      case 'tr': rest.forEach((w) => { w.known = true }); return texts.filter((t) => t.startsWith('-')).every((t) => /^-[dsc]+$/.test(t)) ? null : HOLDS.unknown
      case 'sed': return sed(rest, cwd)
      case 'awk': return awk(rest, cwd)
      case 'tar': return /^-?t[vzjJ]*f$/.test(texts[0] ?? '') && rest.length === 2 && !texts[1]!.includes(':') ? reads(texts[1]!, cwd) : HOLDS.unknown
      case 'unzip': return texts[0] === '-l' && rest.length === 2 ? reads(texts[1]!, cwd) : HOLDS.unknown
      case 'ss': return texts.every((t) => /^-[ltnpua46]+$/.test(t)) ? null : HOLDS.unknown
      case 'lsof': return texts.length && texts.every((t) => /^-(?:nP|n|P|t|i(?:tcp|udp)?(?::\d+)?|sTCP:LISTEN)$/i.test(t) || /^:\d+$/.test(t)) ? null : HOLDS.unknown
      case 'pgrep': return texts.every((t) => /^-[fal]+$|^[\w./ -]+$/.test(t)) ? null : HOLDS.unknown
      case 'xargs': return xargs(rest, c, cwd)
      case 'mkdir': case 'touch': { const left = args(rest, name === 'mkdir' ? /^-[pv]+$/ : undefined); if (left?.some((w) => { const p = place(w.t, cwd); return !p || ours(p) })) made = true; return left?.length ? firstOf(left, (w) => writes(w.t, cwd, { makes: true })) : HOLDS.unknown }
      case 'cp': case 'mv': case 'tee': case 'rm': return changes(name, rest, cwd)
      case 'git': return git(rest, cwd)
      case 'gh': return gh(rest)
      case 'gx': return /^(?:overlap|status)$/.test(texts[0] ?? '') && texts.slice(1).every((t) => /^[\wáéíóöőúüű-]+$/i.test(t) && (!t.startsWith('-') || t === '--days')) ? null : HOLDS.code
      case 'curl': return curl(rest)
      case 'docker': return docker(texts)
      case 'make': return make(rest, at)
      case 'node': return node(rest, c, at, text)
      case 'bash': case 'sh': { const left = args(rest, /^-[eux]+$/); return left?.length && (rest.indexOf(left[0]!) + left.length === rest.length) ? script(left[0]!, left.slice(1), c, at, true) : HOLDS.unseen }
      case 'python3': case 'python': return texts[0] === '-m' && /^(?:pytest|unittest|mypy|ruff|py_compile)$/.test(texts[1] ?? '') ? tool(texts[1]!, rest.slice(2), cwd) : HOLDS.unseen
      case 'npm': case 'pnpm': case 'yarn': return packages(name, rest, c, at, text)
      case 'npx': {
        const left = rest[0]?.t === '--no-install' ? rest.slice(1) : rest
        // One that is not there would come from the net.
        return left[0] && installed(left[0].t, cwd) ? tool(left[0].t, left.slice(1), cwd) : HOLDS.net
      }
    }
    if (name in TOOLS || /^(?:vue-)?tsc$/.test(name)) return tool(name, rest, cwd)
    if (/^(?:\.\/)?node_modules\/\.bin\/[\w-]+$/.test(name)) return installed(base(name), cwd) ? tool(base(name), rest, cwd) : HOLDS.unseen
    if (name.includes('/')) return script(head!, rest, c, at)
    if (/^(?:push|vercel|vc|netlify|wrangler|flyctl?|firebase|supabase|heroku|kubectl|helm|terraform|tofu|pulumi|aws|gcloud|az|twine)$/.test(name)) return HOLDS.live
    return HOLDS.unknown
  }
  function firstOf(words: Words, look: (w: Tok) => Verdict): Verdict { for (const w of words) { const bad = look(w); if (bad) return bad } return null }

  // ── Looking ─────────────────────────────────────────────────────────────

  function shows(name: string, rest: Words): Verdict {
    const texts = rest.map((w) => w.t), all = (sign: RegExp): Verdict => texts.every((t) => sign.test(t)) ? null : HOLDS.unknown
    switch (name) {
      case 'echo': rest.forEach((w) => { if (w.glob) w.known = true }); return null
      // %n writes into a variable, and a width can be gigabytes.
      case 'printf': if (rest[0]) rest[0].known = true; return !texts[0] || texts[0].startsWith('-') || /%[^a-z%]*[hlLjzt]*n|%[^a-z%]*(?:\d{4}|\*)/i.test(texts[0]) ? HOLDS.setting : null
      case 'date': return all(/^(?:-u|-I\w*|-Iseconds|\+[\w%:./ -]+)$/)
      case 'sleep': slept = true; return texts.length === 1 ? all(/^\d+(?:\.\d+)?[smh]?$/) : HOLDS.unknown
      case 'seq': return all(/^\d{1,6}$/)
      case 'ps': return all(/^(?:aux|ax|-ef|-e|-A|-f|-u|-p|-o|-eo|-axo|\d+|[a-z%]+(?:,[a-z%]+)+)$/)
      case 'df': case 'free': return all(/^-[hTmgk]+$/)
      case 'uname': return all(/^-[asrmo]+$/)
      case 'which': return all(/^[\w.-]+$/)
      case 'basename': case 'dirname': return all(/^[\w./]/)
    }
    if (name === 'wait') slept = true
    return texts.length ? HOLDS.unknown : null
  }
  function tests(words: Words, cwd: string): Verdict {
    const left = words[0]?.t === '!' ? words.slice(1) : words, [a, b, d] = left
    if (left.length === 2 && /^-[fdesrLxwzn]$/.test(a!.t)) return /[zn]$/.test(a!.t) ? null : place(b!.t, cwd) ? null : HOLDS.unseen
    return left.length === 3 && /^!?=$/.test(b!.t) && !/^[-(!]/.test(a!.t + d!.t) ? null : HOLDS.unknown
  }
  function ls(rest: Words, cwd: string): Verdict {
    const left = args(rest, /^-[lahtrS1RdFAisGp]+$|^--(?:color=(?:never|always|auto)|full-time)$/)
    return left ? firstOf(left, (w) => w.glob ? many(w, cwd, true) : reads(w.t, cwd)) : HOLDS.unknown
  }
  function reader(name: string, rest: Words, c: Cmd, cwd: string): Verdict {
    const { one, two, pattern, max } = READERS[name]!
    let left = rest, given = false
    if (name === 'grep') {
      // Each -e is a pattern.
      const cut = new Set<Tok>()
      for (const [i, w] of rest.entries()) if (/^-[nirEFlw]*e$/.test(w.t) && !cut.has(w)) { const v = rest[i + 1]; if (!v || v.glob) return HOLDS.unknown; v.known = true; cut.add(w).add(v); given = true }
      if ([...cut].some((w) => /^-\w*r\w*e$/.test(w.t))) return HOLDS.unknown
      left = rest.filter((w) => !cut.has(w))
    }
    if (name === 'cut' || name === 'column' || name === 'paste' || name === 'sort') for (const w of left) if (w.lines) return HOLDS.unseen
    const files = args(left, one, two)
    if (!files || (name === 'less' && files.some((w) => w.t.startsWith('+')))) return HOLDS.unknown
    const listing = name === 'rg' && rest.some((w) => w.t === '--files')
    if (pattern && !given && !listing) {
      const p = files.shift()
      if (!p || p.glob) return HOLDS.unknown
      p.known = !p.lines
      // In jq they name other programs, or everything in the environment.
      if (name === 'jq' && /\$|\\\(|@|\b(?:env|import|include|input\w*|debug|halt\w*|getpath|builtins|modulemeta|get_search_list)\b/.test(p.t)) return HOLDS.secret
      if (name === 'jq' && JQ_REPEATS.test(p.t)) return HOLDS.unknown
    }
    if (max && files.length > max) return HOLDS.unknown
    // It reads what is in a folder, or a file of the same name there.
    if (name === 'diff' && files.some((w) => w.glob || stat(place(w.t, cwd) ?? '/')?.isDirectory())) return HOLDS.unseen
    const deep = name === 'rg' || (name === 'grep' && left.some((w) => /^-[a-zA-Z]*r|^--recursive$/.test(w.t)))
    if (!files.length && deep && !(name === 'rg' && c.before === '|')) return inside('.', name, left, cwd)
    return firstOf(files, (w) => w.t === '-' ? null : w.glob ? many(w, cwd) ?? (deep ? HOLDS.unseen : null) : deep ? inside(w.t, name, left, cwd) : reads(w.t, cwd))
  }
  /** What one of the searching programs reads of a folder. rg leaves out by itself what git ignores and what is hidden. */
  function inside(t: string, name: string, words: Words, cwd: string): Verdict {
    if (name !== 'rg') {
      const only = words.flatMap((w) => /^--include=(.+)$/.exec(w.t)?.[1] ?? [])
      return readsAll(t, cwd, (p) => !only.length || only.some((g) => like(g, base(p))))
    }
    const globs = words.flatMap((w, i) => /^(?:-g|--glob)$/.test(words[i - 1]?.t ?? '') ? [w.t] : /^--glob=(.+)$/.exec(w.t)?.[1] ?? []), types = words.flatMap((w, i) => /^(?:-t|--type)$/.test(words[i - 1]?.t ?? '') ? [w.t] : /^--type=(.+)$/.exec(w.t)?.[1] ?? [])
    if (!types.every((x) => /^(?:ts|js|py|rust|go|css|html|md|java|ruby|php|sql|sh|vue|svelte|swift|kotlin|c|cpp)$/.test(x))) return HOLDS.unknown
    for (const w of words) if (globs.includes(w.t) || w.t.startsWith('--glob=')) w.known = true
    // A glob that takes something in brings back what is hidden or ignored: then it has to end in something harmless.
    const takes = globs.filter((g) => !g.startsWith('!')), hidden = words.some((w) => w.t === '--hidden')
    const p = place(t, cwd), its = p && rootOf(p), here = p && stat(p)?.isDirectory() && (mine(p) || temp(p)) ? scan(p) : null
    if (here?.rules) return HOLDS.unseen
    // What is named itself is searched, ignored or not.
    const ignored = new Set(here?.kept.length && its && !hidden && askGit(its, ['check-ignore', '--', p!], o.until) === null ? askGit(its, ['check-ignore', '-z', '--stdin'], o.until, { input: here.kept.join('\0') })?.split('\0') : [])
    return readsAll(t, cwd, (k) => takes.length ? takes.some((g) => like(g, base(k))) : !ignored.has(k))
  }
  /** Whether a glob for names could mean this one; in doubt it does. */
  function like(glob: string, name: string): boolean {
    const end = /\*(\.[\w.]+)$/.exec(glob)?.[1], ends = /\*\.\{([\w,]+)\}$/.exec(glob)?.[1]
    if (/^[\w.-]+$/.test(glob)) return name.toLowerCase() === glob.toLowerCase()
    return end ? name.toLowerCase().endsWith(end.toLowerCase()) : ends ? ends.split(',').some((x) => name.toLowerCase().endsWith(`.${x.toLowerCase()}`)) : true
  }
  function find(rest: Words, cwd: string): Verdict {
    const exec = rest.findIndex((w) => w.t === '-exec'), looks = exec < 0 ? rest : rest.slice(0, exec), from = looks.findIndex((w) => w.t.startsWith('-') || w.t === '!'), roots = from < 0 ? looks : looks.slice(0, from)
    if (roots.some((w) => w.glob)) return HOLDS.unseen
    for (let i = roots.length; i < looks.length; i++) {
      const t = looks[i]!.t, v = looks[i + 1]
      if (/^(?:!|-not|-o|-or|-a|-print|-print0|-empty|-prune)$/.test(t)) continue
      if (!v || v.raw || v.glob || !/^-(?:i?name|i?path|type|maxdepth|mindepth|size|mtime|mmin|newer)$/.test(t) || (/^-newer$/.test(t) && reads(v.t, cwd))) return HOLDS.unknown
      i++
    }
    const where = roots.length ? roots.map((w) => w.t) : ['.']
    for (const t of where) { const p = place(t, cwd), bad = reads(t, cwd); if (bad || !p) return bad ?? HOLDS.unseen; if (stat(p)?.isDirectory() && !mine(p) && !temp(p)) return HOLDS.unseen }
    if (exec < 0) return null
    const inner = rest.slice(exec + 1), end = inner.at(-1)
    return !end || !/^(?:\+|\\;)$/.test(end.t) || end.quoted || inner.at(-2)?.t !== '{}' ? HOLDS.unknown : feeds(inner.slice(0, -2), () => found(looks, where, cwd))
  }
  /** What a find comes to is read: nothing among it may be kept, and no name may be taken for something else. */
  function found(looks: Words, where: string[], cwd: string): Verdict {
    const plain = !looks.some((w) => /^(?:!|-not|-o|-or|-prune)$/.test(w.t)), only = plain ? looks.flatMap((w, i) => /^-name$/.test(looks[i - 1]?.t ?? '') ? [w.t] : []) : []
    for (const t of where) {
      const p = place(t, cwd)!
      const bad = readsAll(t, cwd, (k) => !only.length || only.every((g) => like(g, base(k))))
      if (bad || (stat(p)?.isDirectory() && scan(p).odd)) return bad ?? HOLDS.unseen
    }
    return null
  }
  /** Programs that may be given the names of files by another one. */
  function feeds(words: Words, files: () => Verdict): Verdict {
    const [head, ...rest] = words
    if (!head || head.quoted || !/^(?:cat|wc|grep|head|ls|basename|dirname)$/.test(head.t)) return HOLDS.unseen
    if (/^(?:ls|basename|dirname)$/.test(head.t)) return rest.every((w) => /^-[la1dh]+$/.test(w.t)) ? null : HOLDS.unknown
    const { one, two } = READERS[head.t]!, left = args(rest, one, two)
    if (!left || left.length !== (head.t === 'grep' ? 1 : 0) || rest.some((w) => w.glob || w.lines || /^-[a-zA-Z]*r|^--(?:rec|incl|excl)/.test(w.t))) return HOLDS.unknown
    left.forEach((w) => { w.known = true })
    return files()
  }
  function xargs(rest: Words, c: Cmd, cwd: string): Verdict {
    let i = 0
    for (; i < rest.length && rest[i]!.t.startsWith('-'); i++) if (!/^-(?:0|r|n\d+|P\d)$/.test(rest[i]!.t)) { if (/^-[nP]$/.test(rest[i]!.t) && /^\d+$/.test(rest[i + 1]?.t ?? '')) i++; else return HOLDS.unknown }
    let from = c.feeds
    // Whole lines only: a name that is cut (-c) is another name.
    while (from && /^(?:head|tail|sort|uniq)$/.test(from.words[0]!.t)) {
      const [filter, ...options] = from.words
      const { one, two } = READERS[filter!.t]!
      // Use the reader's option arity: a positional operand replaces the incoming file list.
      if (args(options, one, two)?.length !== 0 || options.some(w => /^-(?:\w*c|-)/.test(w.t))) return HOLDS.unseen
      from = from.feeds
    }
    if (!from || from.sets.length) return HOLDS.unseen
    const [head, ...left] = from.words, texts = left.map((w) => w.t)
    return feeds(rest.slice(i), () => {
      if (head!.t === 'find' && !texts.includes('-exec')) { const at = left.findIndex((w) => w.t.startsWith('-') || w.t === '!'), roots = at < 0 ? texts : texts.slice(0, at); return found(left, roots.length ? roots : ['.'], cwd) }
      if (head!.t === 'git' && ((texts[0] === 'ls-files' && texts.slice(1).every((t) => /^(?:-[zcm]|--(?:cached|modified))$/.test(t))) || (texts[0] === 'diff' && texts.includes('--name-only') && texts.slice(1).every((t) => /^(?:--(?:name-only|cached|staged)|-z|HEAD)$/.test(t))) || (texts[0] === 'grep' && texts.some((t) => /^-\w*l\w*$/.test(t))))) return tracked(cwd, true)
      return HOLDS.unseen
    })
  }
  /** What git keeps of the project holds nothing that is kept secret. */
  function tracked(cwd: string, names = false): Verdict {
    const its = rootOf(cwd), list = its && ['', 'HEAD'].map((of) => names || !of ? entries(its, of) : new Map<string, Entry>())
    if (!its || !list || list.includes(null)) return HOLDS.unseen
    return list.some((all) => [...all!].some(([f, { link }]) => ((keeps(`${its}/${f}`) || (names && link && keeps(real(path.join(its, f))))) && !plainOne(path.join(its, f))) || (names && /^-|["'\\\s]/.test(f)))) ? HOLDS.secret : null
  }
  interface Entry { blob: string; link: boolean }
  /** What a commit of git's holds, or, with '', what is added; null: there is no telling. */
  function entries(its: string, of: string): Map<string, Entry> | null {
    const list = askGit(its, of ? ['ls-tree', '-r', '-z', '--full-tree', of] : ['ls-files', '-s', '-z'], o.until, { max: 16 * 1024 * 1024 })
    if (list === null) return null
    return new Map(list.split('\0').filter(Boolean).map((l) => { const [, mode, blob, at] = /^(\d+) (?:\w+ )?([0-9a-f]{40,64})(?: \d)?\t([^]*)$/.exec(l)!; return [at!, { blob: blob!, link: mode === '120000' }] }))
  }
  /** Printing and replacing, and nothing that could run or write something else. */
  function sed(rest: Words, cwd: string): Verdict {
    const options = rest.filter((w) => /^-./.test(w.t)), edits = options.some((w) => /i$/.test(w.t))
    if (!options.every((w) => /^-(?:[nE]+|n?E?i|e|[nE]+e)$/.test(w.t))) return HOLDS.unknown
    const by = rest.filter((_, i) => /^-\w*e$/.test(rest[i - 1]?.t ?? '')), left = rest.filter((w) => !options.includes(w) && !by.includes(w)), scripts = by.length ? by : left.splice(0, 1)
    for (const w of scripts) {
      // A sign that ends a part may stand in [ ] without ending it, and then the rest means something else.
      if (w.glob || w.lines || /\[/.test(w.t.replace(/\\./g, '').replace(/\[\^?[\w .-]+\]/g, '')) || !w.t.split(';').every((s) => SED_STEP.test(s.trim()))) return HOLDS.unknown
      w.known = true
    }
    if (!scripts.length) return HOLDS.unknown
    if (!edits) return firstOf(left, (w) => w.glob ? many(w, cwd) : reads(w.t, cwd))
    // On macOS the next word would be the end of a name for a copy.
    if (!left.length || left.some((w) => w.glob) || (o.mac ?? process.platform === 'darwin')) return HOLDS.unknown
    return firstOf(left, (w) => stat(place(w.t, cwd) ?? '/')?.isFile() ? writes(w.t, cwd) : HOLDS.unknown) ?? did()
  }
  /** It changed something. After a wait, or after what runs the project's code, somebody else may be at it by then. */
  function did(): Verdict { if (slept || ran) return HOLDS.unseen; wrote = true; return null }
  /** What is written there is only kept to be read: a log, or a text that is not in the project or holds nothing yet. */
  function keepsLog(t: string, cwd: string): boolean {
    if (/\.log$/.test(t)) return true
    const p = /\.(?:txt|out)$/.test(t) ? place(t, cwd) : null
    return !!p && (!ours(p) || !stat(p)?.size)
  }
  function awk(rest: Words, cwd: string): Verdict {
    const left = args(rest, /^-F.{1,3}$/, /^-F$/), p = left?.shift()
    if (!left || !p || p.glob || rest.some((w) => w.lines) || /system|getline|environ|arg[cvi]|symtab|functab|procinfo|close|fflush|include|load|extension|eval|[|>@`&]/i.test(p.t.replace(AWK_COMPARES, '').replace(/\|\||&&/g, '')) || repeats(p.t)) return HOLDS.unknown
    p.known = true
    rest.forEach((w) => { if (w.t.startsWith('-F')) w.known = !/[$`!]/.test(w.t) })
    return firstOf(left, (w) => w.glob ? many(w, cwd) : w.t.includes('=') ? HOLDS.unknown : reads(w.t, cwd))
  }
  /** It may go round for ever: only `for (k in a)` and `for (i=1; i<=NF; i++)` surely end, and the last only where nothing moves i or NF. */
  function repeats(program: string): boolean {
    let counts = false
    const left = program.replace(/\bfor\s*\(\s*(\w+)\s+in\s+\w+\s*\)/g, ' ;$1; ').replace(/\bfor\s*\(\s*(\w+)\s*=\s*\d+\s*;\s*\1\s*<=?\s*(?:NF|\d{1,4})\s*;\s*(?:\1\+\+|\+\+\1)\s*\)/g, (_, v: string) => { counts = true; return ` ;${v}; ` })
    const names = [...left.matchAll(/;(\w+); /g)].map((m) => m[1]!)
    return /\b(?:while|for|do|func(?:tion)?)\b/.test(left) || (counts && (new Set(names).size < names.length || /\$[^=;{}\n]*[^=;{}\n!<>~]?=(?!=)/.test(left.replace(/[!<>=]=/g, ' ')) || ['NF', ...names].some((v) => new RegExp(`(?:\\+\\+|--)\\s*${v}\\b|\\b${v}\\s*(?:\\+\\+|--|[-+*/%^]?=(?!=))|\\bg?sub\\(`).test(left))))
  }
  /** Only a look whether a program on this very computer is there: any other address may do something. */
  function curl(rest: Words): Verdict {
    let there = 0
    for (let i = 0; i < rest.length; i++) {
      const w = rest[i]!, t = w.t, next = rest[i + 1]?.t ?? ''
      if (/^-[sSfivIk]+$|^--(?:silent|show-error|include|fail|head)$/.test(t)) continue
      if (/^(?:-m|--max-time|--connect-timeout)$/.test(t) && /^\d+$/.test(next)) { i++; continue }
      if (/^(?:-w|--write-out)$/.test(t) && /^(?:%\{(?:http_code|time_total|size_download|content_type)\}|\\n| )+$/.test(next)) { rest[++i]!.known = true; continue }
      if (/^-[sSf]*o$/.test(t) && next === '/dev/null') { i++; continue }
      if (/^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?:\/(?:health|version)?)?$/.test(t)) { there++; continue }
      return HOLDS.net
    }
    return there === 1 ? null : HOLDS.net
  }
  function docker(texts: string[]): Verdict {
    const [verb, next] = texts, all = (list: string[], sign: RegExp): Verdict => list.every((t) => sign.test(t)) ? null : HOLDS.unknown
    if (verb === 'ps' || verb === 'images') return all(texts.slice(1), /^(?:-[aq]+|--no-trunc|--format=.+)$/)
    if (verb === 'logs' || (verb === 'compose' && next === 'logs')) return all(texts.slice(verb === 'logs' ? 1 : 2), /^(?:--(?:tail|since)(?:=\w+)?|-n|--timestamps|-t|[A-Za-z0-9][\w.-]*)$/)
    return verb === 'version' ? all(texts.slice(1), /^$/) : verb === 'compose' && next === 'ps' ? all(texts.slice(2), /^(?:-[aq]|[\w-]+)$/) : HOLDS.unknown
  }
  function gh(rest: Words): Verdict {
    const [what = '', verb = ''] = rest.map((w) => w.t), left = rest.slice(2)
    if (what === 'auth') return verb === 'status' && !left.length ? null : HOLDS.secret
    if (/^(?:secret|variable|ssh-key|gpg-key)$/.test(what)) return HOLDS.secret
    const api = what === 'api', words = api ? rest.slice(1) : left, places: string[] = []
    if (!api && !LOOKS[what]?.test(verb)) return HOLDS.code
    for (let i = 0; i < words.length; i++) {
      const t = words[i]!.t, v = words[i + 1]
      if (/^(?:--jq|-q)$/.test(t)) { if (!v || /\$|\\\(|\b(?:env|import|include|input\w*|debug|halt\w*|builtins)\b/.test(v.t)) return HOLDS.secret; if (JQ_REPEATS.test(v.t)) return HOLDS.unknown; v.known = !v.lines; i++; continue }
      if (api ? /^(?:-X|--method)$/.test(t) : /^(?:--(?:json|state|limit|author|assignee|label|head|base|job|branch|workflow|search|interval|repo)|-[LRbsABlS])$/.test(t)) {
        if (!v || v.raw || v.glob || v.t.startsWith('-') || (api && v.t !== 'GET') || (/^(?:-R|--repo)$/.test(t) && !/^[\w.-]+\/[\w.-]+$/.test(v.t))) return HOLDS.code
        i++
        continue
      }
      if (api ? /^--(?:paginate|slurp)$/.test(t) : /^--(?:comments|name-only|patch|watch|required|log|log-failed|exit-status|verbose|all)$/.test(t) && !(t === '--watch' && what !== 'pr')) continue
      if (t.startsWith('-')) return HOLDS.code
      places.push(t)
    }
    if (!api) return places.length < 2 && places.every((t) => /^[\w./@#-]+$/.test(t)) ? null : HOLDS.unknown
    return places.length === 1 && /^\/?(?:repos|orgs|users|user)(?:\/[\w.{}-]+)+(?:\?[\w=&%.+-]+)?$/.test(places[0]!) && !/secret|token|key|graphql|\.\./i.test(places[0]!) && !keeps(`/${places[0]!.split('?')[0]}`) ? null : HOLDS.code
  }

  // ── Files ───────────────────────────────────────────────────────────────

  function changes(name: string, rest: Words, cwd: string): Verdict {
    const left = args(rest, name === 'rm' ? /^-[rRfv]+$/ : name === 'tee' ? /^-a$/ : name === 'cp' ? /^-[rRapnv]+$/ : /^-[nv]+$/)
    if (!left?.length || left.some((w) => w.glob || w.raw || w.lines || !w.t)) return HOLDS.unknown
    if (name === 'rm') return firstOf(left, (w) => removes(w.t, cwd, rest.some(({ t }) => /^-\w*[rR]/.test(t))))
    if (name === 'tee') return firstOf(left, (w) => writes(w.t, cwd, { adds: rest.some((x) => x.t === '-a') })) ?? (rest.every((w) => w.t.startsWith('-') || keepsLog(w.t, cwd)) ? null : ran ? HOLDS.unseen : did())
    const to = left.pop()!, into = place(to.t, cwd), isDir = !!into && !!stat(into)?.isDirectory()
    if (!left.length || !into || (left.length > 1 && !isDir)) return HOLDS.unknown
    for (const w of left) {
      const from = place(w.t, cwd), s = from ? stat(from) : null
      const bad = s?.isDirectory() ? readsAll(w.t, cwd) : reads(w.t, cwd)
      if (bad || !from) return bad ?? HOLDS.unseen
      // The folder it goes to may only just be made in the same text: then it keeps its own name there.
      const end = isDir ? path.join(to.t, base(from)) : to.t, ends = [end, ...isDir ? [] : [path.join(to.t, base(from))]]
      if (/(?:^|\/)\.{1,2}\/?$|\/$/.test(w.t)) return HOLDS.unknown
      stands.set(from, stampOf(s))
      if (s?.isDirectory() && stat(place(end, cwd)!)) return HOLDS.deletes
      if (s?.isDirectory() ? scanSteers(from, end) : steers(path.normalize(end))) return HOLDS.away
      if (shell(from)) return HOLDS.unseen
      const wrong = writes(end, cwd, { copies: true }) ?? (ends[1] ? writes(ends[1], cwd, { makes: true }) : null)
      if (wrong) return wrong
      if (name !== 'mv') continue
      moved = true
      const its = ours(from) ? rootOf(near(path.dirname(from))) : null
      if (its === null ? !temp(from) || meets(from) || !!s?.isDirectory() : from === its || steers(from.slice(its.length + 1)) || hooked(from)) return HOLDS.away
      // Where it goes nobody would look for the only copy.
      const goes = place(end, cwd)!
      if (its !== null && (!ours(goes) || goes.slice(its.length + 1).split('/').some((x) => BUILT.has(x) || x === 'node_modules' || x === 'target'))) return HOLDS.deletes
    }
    return did()
  }
  /** A folder that brings settings with it, a script for a shell, or a link. to: where it goes. */
  function scanSteers(p: string, to: string): boolean {
    const open = [p]
    for (let n = 0; open.length;) {
      const dir = open.pop()!
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const at = path.join(dir, e.name)
        if (++n > 5000 || e.isSymbolicLink() || steers(e.name) || CONTRACT.test(path.join(to, at.slice(p.length))) || shell(at)) return true
        if (e.isDirectory()) open.push(at)
      }
    }
    return false
  }
  function removes(t: string, cwd: string, all: boolean): Verdict {
    const p = place(t, cwd)
    if (!p || t.includes('^') || /\/$|(?:^|\/)\.{1,2}$/.test(t.replace(/(?<=\w)\/$/, ''))) return HOLDS.deletes
    try { if (lstatSync(path.resolve(cwd, t.startsWith('~/') ? path.join(home, t.slice(2)) : t)).isSymbolicLink()) return HOLDS.deletes } catch { /* it is not there */ }
    if (shell(p)) return HOLDS.deletes
    if (ours(p)) { removed = true; return built(p, rootOf(near(path.dirname(p)))!) || modules(p) ? null : HOLDS.deletes }
    // A single file there; a folder may be somebody's work tree, or what another program needs.
    return temp(p) && !all && !moved && !rootOf(near(p)) && !meets(p) && (stat(p)?.isFile() ?? true) ? null : HOLDS.deletes
  }
  /** The packages of a project, which its own list brings back. */
  function modules(p: string): boolean {
    const its = rootOf(path.dirname(p)), at = its ? p.slice(its.length + 1) : ''
    return base(p) === 'node_modules' && at.split('/').filter((x) => x === 'node_modules').length === 1 && !!stat(path.join(path.dirname(p), 'package.json')) && askGit(its!, ['check-ignore', '--', `${at}/`], o.until) !== null && askGit(its!, ['ls-files', '-z', '--', at], o.until) === ''
  }

  // ── What runs the project's own code ────────────────────────────────────

  function installed(name: string, cwd: string): boolean {
    if (!/^[\w-]+$/.test(name) || root === null) return false
    const its = rootOf(cwd)
    for (let p = cwd; its && `${p}/`.startsWith(`${its}/`); p = path.dirname(p)) if (stat(path.join(p, 'node_modules/.bin', name))) return true
    return false
  }
  function inProject(t: string, cwd: string): string | null { const p = place(t, cwd); return p && mine(p) && !reads(t, cwd) ? p : null }
  function testFile(w: Tok, cwd: string): Verdict {
    const p = inProject(w.t.replace(/::[\w[\]:-]+$/, ''), cwd), its = p && rootOf(near(path.dirname(p)))
    return p && its && !w.glob && !w.raw && TESTS.test(p.slice(its.length + 1)) && !MORE.test(base(p).replace(/\.(?:test|spec)\.\w+$/, '')) ? null : HOLDS.unseen
  }
  function tool(name: string, rest: Words, cwd: string): Verdict {
    if (!mine(cwd)) return HOLDS.unseen
    if (/^(?:vue-)?tsc$/.test(name)) return tsc(rest, cwd) ?? runs()
    const spec = TOOLS[name]
    if (rest[0]?.t === 'generate') made = true
    if (!spec) return MORE.test(name) ? HOLDS.live : HOLDS.unknown
    if (spec.verb && !spec.verb.test(rest[0]?.t ?? '') && !(name === 'vitest' && rest.some((w) => w.t === '--run'))) return /deploy|push|migrate|publish/.test(rest[0]?.t ?? '') ? HOLDS.live : HOLDS.unknown
    const left = args(spec.verb && spec.verb.test(rest[0]?.t ?? '') ? rest.slice(1) : rest, spec.one, spec.two)
    if (!left || (spec.must && !rest.some((w) => spec.must!.test(w.t))) || (spec.none && left.length)) return HOLDS.unknown
    if (name === 'unittest') return left.every((w) => w.t === 'discover' || (/^(?:tests?\.)?test_\w+(?:\.\w+)*$|^tests(?:\.\w+)*$/.test(w.t) && !MORE.test(w.t))) ? runs() : HOLDS.unseen
    if (name === 'go') return left.every((w) => /^\.\/(?:[\w-]+\/)*(?:\.\.\.|[\w-]+)?$/.test(w.t)) ? runs() : HOLDS.unknown
    if (name === 'cargo') return left.every((w) => /^\w+$/.test(w.t)) ? runs() : HOLDS.unknown
    return firstOf(left, (w) => { if (spec.files) return testFile(w, cwd); return !w.raw && !w.glob && inProject(w.t, cwd) ? null : HOLDS.away }) ?? runs()
  }
  function tsc(rest: Words, cwd: string): Verdict {
    if (rest.length === 1 && /^(?:-v|--version)$/.test(rest[0]!.t)) return null
    const left = args(rest, /^--(?:noEmit|skipLibCheck|noErrorTruncation|pretty)$|^--pretty=\w+$/, /^(?:-p|--project)$/)
    // Of two projects TypeScript takes the last.
    if (!left || rest.filter((w) => /^(?:-p|--project)$/.test(w.t)).length > 1) return HOLDS.unknown
    // Without this it writes, and where to stands in its settings.
    if (!rest.some((w) => w.t === '--noEmit') || !left.every((w) => /^(?:true|false)$/.test(w.t) && rest[rest.indexOf(w) - 1]?.t === '--pretty')) return HOLDS.unseen
    const at = rest.findIndex((w) => /^(?:-p|--project)$/.test(w.t)), p = inProject(at < 0 ? '.' : rest[at + 1]!.t, cwd)
    return p ? compiles(p, false) : HOLDS.away
  }
  /** The settings TypeScript takes for a folder or a file of its own, with all that they build on: as in main, or, when it only looks, saying
   *  nothing of a file it would write all the same. */
  function compiles(from: string, writes: boolean): Verdict {
    const its = rootOf(near(from))
    let at = from
    // In a folder that has none it looks further up.
    if (stat(from)?.isDirectory()) {
      while (its && at !== its && `${at}/`.startsWith(`${its}/`) && !stat(path.join(at, 'tsconfig.json'))) at = path.dirname(at)
      at = path.join(at, 'tsconfig.json')
      if (!stat(at)) return its && !writes ? null : HOLDS.unseen
    }
    const open = [at], seen = new Set<string>()
    while (open.length) {
      const f = open.pop()!
      if (seen.has(f)) continue
      if (seen.add(f).size > 40 || !its || !f.startsWith(`${its}/`) || real(f) !== f) return HOLDS.unseen
      const { text, stamp } = readBig(f)
      if (!text || /\\u/.test(text) || (!same(its, f.slice(its.length + 1)) && (writes || /tsbuildinfo|incremental|composite/i.test(text)))) return HOLDS.unseen
      stands.set(f, stamp)
      const more = [...text.matchAll(/"extends"\s*:\s*(\[[^\]]*\]|"[^"]*")/g)].flatMap(([, list]) => [...list!.matchAll(/"([^"]*)"/g)].map(([, t]) => t!))
      // A name without a dot is a package, which nobody has read.
      if (!more.every((t) => /^[./]/.test(t)) || (more.length === 0 && text.includes('"extends"'))) return HOLDS.unseen
      for (const t of more) { const p = path.resolve(path.dirname(f), t); open.push(stat(p)?.isFile() ? p : `${p}.json`) }
      if (/"references"/.test(text)) for (const [, t] of text.matchAll(/"path"\s*:\s*"([^"]*)"/g)) { const p = path.resolve(path.dirname(f), t!); open.push(stat(p)?.isDirectory() ? path.join(p, 'tsconfig.json') : p) }
    }
    return null
  }
  /** It stands as in main. */
  function same(its: string, at: string): boolean {
    const had = asInMain(its, at, { merged, until: o.until })
    if (had) stands.set(path.join(its, at), stampOf(had.stat))
    return !!had
  }
  function node(rest: Words, c: Cmd, at: At, text: string): Verdict {
    const n = rest.findIndex((w) => !w.t.startsWith('-')), options = (n < 0 ? rest : rest.slice(0, n)).map((w) => w.t), left = n < 0 ? [] : rest.slice(n)
    if (options.length === 1 && options[0] === '-v' && !left.length) return null
    if (options.length === 1 && /^(?:--check|-c)$/.test(options[0]!) && left.length === 1) return inProject(left[0]!.t, at.cwd) ? null : HOLDS.unseen
    if (!options.includes('--test')) return left.length && options.every((t) => /^--(?:no-warnings|experimental-strip-types|max-old-space-size=\d+)$/.test(t)) ? check(left[0]!, left.slice(1), c, at) ?? runs() : HOLDS.unseen
    if (!mine(at.cwd) || !options.every((t) => /^--(?:test|test-reporter=(?:spec|tap|dot|junit)|test-(?:concurrency|timeout)=\d+|test-name-pattern=.+|test-force-exit|experimental-strip-types|no-warnings|enable-source-maps|max-old-space-size=\d+)$/.test(t))) return HOLDS.unknown
    // node looks a quoted pattern up by itself.
    return firstOf(left, (w) => { if (w.quoted && !w.raw && /^(?:[\w-]+\/)*(?:\*\*\/)?\*\.(?:test|spec)\.[cm]?[jt]s$/.test(w.t)) return null; return testFile(w, at.cwd) }) ?? runs()
  }
  /** bash x.sh, ./x.sh: a check as main has it, or a short script that holds nothing but what may stand in a command. */
  function script(file: Tok, rest: Words, c: Cmd, at: At, named = false): Verdict {
    if (check(file, rest, c, at) === null) return runs()
    const p = place(file.t, at.cwd), its = p && mine(p) ? rootOf(near(path.dirname(p))) : null
    if (!p || !its || file.raw || file.glob || !/\.(?:ba)?sh$/.test(p) || c.before === '|' || rest.some((w) => !/^[\w./=-]+$/.test(w.t))) return HOLDS.unseen
    const { text, stamp } = readText(p)
    if (typeof text !== 'string' || !text.trim() || !(/^#!\/(?:usr\/)?bin\/(?:env )?(?:ba)?sh\n/.test(text) || (named && !text.startsWith('#!'))) || wrote || merged || late || slept) return HOLDS.unseen
    stands.set(p, stamp)
    return read(text, { cwd: at.cwd, deep: at.deep + 1, script: true })
  }
  /** One of the project's own checks, as main has it, with nothing but what is written beside it in own-check.ts. It stands first: nobody
   *  can have put another one there between this look and its turn. What else it could hear must not be there. null: it is one. */
  function check(file: Tok, rest: Words, c: Cmd, at: At): Verdict {
    const p = place(file.t, at.cwd), its = p && mine(p) ? rootOf(near(path.dirname(p))) : null, name = its ? p!.slice(its.length + 1) : '', known = knownCheck(name, rest.map((w) => w.t), at.remote)
    if (!its || c.before === '|' || late || slept || !known || !same(its, name)) return HOLDS.unseen
    const w = rest[known.command]
    if (rest.some((x) => x.glob || x.lines)) return HOLDS.unseen
    if (!w) return null
    w.known = true
    // It may start it here or in the project's own folder.
    return anew(() => read(w.t, { cwd: at.cwd, deep: at.deep + 1, remote: true })) ?? (at.cwd === its ? null : anew(() => read(w.t, { cwd: its, deep: at.deep + 1, remote: true })))
  }
  /** A text of its own: what stands first there has nothing of it before it. */
  function anew(work: () => Verdict): Verdict { const was = late; const bad = work(); late = was; return bad }
  /** Each target asked for: the Makefile is main's, and every line it would run is read as a command of its own. */
  function make(rest: Words, at: At): Verdict {
    const cwd = at.cwd, its = rootOf(cwd), files = ['GNUmakefile', 'makefile', 'Makefile'].filter((f) => { try { return readdirSync(cwd).includes(f) } catch { return false } }), file = its && files.length === 1 ? path.join(cwd, files[0]!) : null
    const text = file && mine(cwd) && same(its!, file.slice(its!.length + 1)) ? readText(file).text : null
    if (!rest.length || typeof text !== 'string' || !rest.every((w) => SCRIPT.test(w.t) && !w.t.includes('=')) || /^\s*-?include\b|\$\((?:shell|eval)|^\s*[\w.]+\s*!=|^\s*(?:if(?:n?eq|n?def)|else|endif|define)\b|^\.(?:RECIPEPREFIX|ONESHELL)\b|^[^\t\n=#]*%/m.test(text)) return HOLDS.unseen
    // A computed target or variable name can also change make's error handling.
    if (/\.IGNORE\b|\b(?:GNU)?MAKEFLAGS\b|^[^\t\n#:=]*\$[^\n]*[:=]/m.test(text)) return HOLDS.unseen
    const all = text.split('\n').filter((l) => !l.startsWith('#')), recipes: string[] = []
    const seen = new Set<string>(), looks = (name: string): boolean => {
      if (seen.has(name)) return true
      seen.add(name)
      const rule = new RegExp(`^(?:[^\\t:=#]*\\s)?${name.replace(/[.+]/g, '\\$&')}(?:\\s[^:=]*)?:(?!=)`), n = all.findIndex((l) => rule.test(l))
      // Of two with that name make takes the second.
      if (all.filter((l) => rule.test(l)).length > 1) return false
      if (n < 0) return !!stat(path.join(cwd, name)) && !SCRIPT.test(name)
      const own = all.slice(n + 1), end = own.findIndex((l) => !l.startsWith('\t') && !/^\s*(?:#|$)/.test(l))
      const does = own.slice(0, end < 0 ? undefined : end).join('\n')
      const fine = !MORE.test(does) && !BESIDE.test(does) && !/[%$*]/.test(all[n]!) && all[n]!.replace(/^[^:]*:/, '').split(/\s+/).filter(Boolean).every((d) => /^[\w./-]+$/.test(d) && looks(d))
      // After those of what it waits for, as make runs them.
      // Continued shell lines and ignored errors can change which commands actually run.
      if (/^[\t @+]*-|\\\r?$/m.test(does)) return false
      recipes.push(...does.split('\n').map((l) => l.replace(/^[\s@+]+/, '').trim()).filter((l) => l && !l.startsWith('#')))
      return fine
    }
    if (!rest.every((w) => looks(w.t))) return HOLDS.unseen
    for (const line of recipes) { const bad = anew(() => read(line, { cwd, deep: at.deep + 1 })); if (bad) return bad }
    return runs()
  }

  // ── Packages ────────────────────────────────────────────────────────────

  function scriptsOf(dir: string): Record<string, string> | null {
    if (scripts.has(dir)) return scripts.get(dir)!
    const { text, stamp } = readBig(path.join(dir, 'package.json'))
    stands.set(path.join(dir, 'package.json'), stamp)
    scripts.set(dir, parsed(text))
    return scripts.get(dir)!
  }
  function readBig(p: string): { text: string; stamp: string } { const s = stat(p); try { return { text: s && s.isFile() && s.size < 256 * 1024 ? readFileSync(p, 'utf8') : '', stamp: stampOf(s) } } catch { return { text: '', stamp: stampOf(s) } } }
  function parsed(text: string | null): Record<string, string> | null {
    try { const v = JSON.parse(text ?? '') as { scripts?: Record<string, unknown> }; return Object.fromEntries(Object.entries(v.scripts ?? {}).map(([k, t]) => [k, String(t)])) } catch { return null }
  }
  /** The folders of the project that are packages of their own. */
  function packagesIn(its: string): string[] {
    const dirs = (p: string): string[] => readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules').map((e) => path.join(p, e.name))
    const found: string[] = [], open = dirs(its)
    for (let n = 0; open.length;) {
      // Who cannot see all of them cannot say what would run: allowed() asks then.
      if (++n > FILES_MAX || Date.now() > o.until) throw new Error('not all folders were seen')
      const d = open.pop()!
      if (stat(path.join(d, 'package.json'))) found.push(d)
      open.push(...dirs(d))
    }
    return found
  }
  function packageNamed(its: string, name: string): string | null {
    if (/^\.\/[\w./-]+$/.test(name)) { const p = inProject(name, its); return p && stat(path.join(p, 'package.json')) ? p : null }
    if (!/^(?:@[\w.-]+\/)?[\w-]+$/.test(name)) return null
    const all = packagesIn(its).map((dir) => { try { return { dir, name: String((JSON.parse(readBig(path.join(dir, 'package.json')).text) as { name?: unknown }).name) } } catch { return { dir, name: '' } } })
    const exact = all.filter((p) => p.name === name), found = exact.length ? exact : all.filter((p) => p.name.endsWith(`/${name}`))
    return found.length === 1 ? found[0]!.dir : null
  }
  /** A script of a package.json, and whatever else of these it starts: every text is the one of main, and none says that it does more than
   *  check or build. One that seems to is read as a command of its own. told: what stands after it. */
  function runScript(its: string, dir: string, name: string, told: string, at: At): Verdict {
    if (!SCRIPT.test(name)) return MORE.test(name) ? HOLDS.live : HOLDS.unseen
    const seen = new Set<string>(), texts: { dir: string; text: string }[] = [], mains = new Map<string, Record<string, string> | null>()
    const takes = (where: string, script: string, must = false): Verdict => {
      if (seen.has(`${where} ${script}`)) return null
      seen.add(`${where} ${script}`)
      if (seen.size > 200) return HOLDS.unseen
      const now = scriptsOf(where), rel = path.join(where.slice(its.length + 1), 'package.json')
      if (!now) return HOLDS.unseen
      if (!mains.has(where)) mains.set(where, parsed(textInMain(its, rel, o.until)))
      const main = mains.get(where)
      if (!Object.hasOwn(now, script)) return must || (main && Object.hasOwn(main, script)) ? HOLDS.unseen : null
      const text = now[script]!
      if (!main || !Object.hasOwn(main, script) || main[script] !== text) return HOLDS.unseen
      // What it starts by its name has to be main's too.
      for (const w of text.split(/[\s"'=]+/)) if (/^[\w./@-]+\.(?:[cm]?[jt]sx?|py|sh|bash|rb|pl|php)$/.test(w)) { const p = inProject(w, where); if (!p || late || !same(its, p.slice(its.length + 1))) return HOLDS.unseen }
      // It writes where its settings say.
      for (const [, more] of text.matchAll(/(?:^|[\s;&|"'(/])(?:vue-)?tsc(?=[\s;&|"')]|$)([^;&|]*)/g)) {
        const said = more!.split(/[\s"')]+/).filter(Boolean), at = said.findIndex((t) => /^(?:-p|--project|-b|--build)$/.test(t)), named = at < 0 ? [] : said.slice(at + 1).filter((t) => !t.startsWith('-') && (/[./]/.test(t) || !!stat(path.join(where, t)))).slice(0, /^-?-b/.test(said[at]!) ? undefined : 1)
        for (const t of named.length ? named : ['.']) { const bad = compiles(path.resolve(where, t), !/--noEmit\b(?! +false)/.test(more!) || /\s(?:-b|--build|--incremental|--composite)\b/.test(more!)); if (bad) return bad }
      }
      if (BESIDE.test(text)) return HOLDS.unseen
      texts.push({ dir: where, text })
      const all = /(?:^|\s)(?:-r|--recursive|--filter|-F|-C|--prefix|--dir|--workspaces?|-w)\b|\b(?:turbo|nx|lerna)\b/.test(text) ? [where, ...packagesIn(its)] : [where]
      for (const d of all) for (const other of Object.keys(scriptsOf(d) ?? {})) if (new RegExp(`(?:^|[\\s"':])${other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s"';&|])`).test(text)) for (const part of [`pre${other}`, other, `post${other}`]) { const bad = takes(d, part); if (bad) return bad }
      return null
    }
    for (const part of [`pre${name}`, name, `post${name}`]) { const bad = takes(dir, part, part === name); if (bad) return bad }
    const does = texts.filter(({ text }) => MORE.test(text))
    for (const { dir: d, text } of does) { const bad = anew(() => read(text === scriptsOf(dir)![name] && d === dir ? `${text} ${told}`.trim() : text, { cwd: d, deep: at.deep + 1 })); if (bad) return bad }
    // What it is told was read with it there.
    return MORE.test(scriptsOf(dir)![name]!) ? null : toldTests(told, dir)
  }
  /** Words for a program nobody has named here: how to show it, which test, a file of tests. */
  function toldTests(told: string, cwd: string): Verdict {
    if (!told) return null
    const words = readPlain(`echo ${told}`)?.[0]?.words.slice(1), left = words && args(words, /^(?:--(?:run|silent|verbose|coverage|no-coverage|ci|runInBand|passWithNoTests|noEmit|no-color|quiet|bail(?:=\d+)?|reporter=(?:dot|verbose|default|basic|json))|-[iv])$/, /^(?:-t|--testNamePattern)$/)
    return left ? firstOf(left, (w) => testFile(w, cwd)) : HOLDS.unknown
  }
  function packages(name: string, rest: Words, c: Cmd, at: At, text: string): Verdict {
    const its = rootOf(at.cwd)
    if (!its || !mine(at.cwd)) return HOLDS.unseen
    // The nearest package.json is the one that counts.
    let dir = at.cwd, i = 0, all = false, away = false
    while (dir !== its && !stat(path.join(dir, 'package.json'))) dir = path.dirname(dir)
    for (; i < rest.length && rest[i]!.t.startsWith('-'); i++) {
      const t = rest[i]!.t, only = /^--filter=(.+)$/.exec(t)?.[1]
      if (/^(?:-s|--silent|--if-present)$/.test(t)) continue
      if (name !== 'pnpm') return HOLDS.unknown
      if (/^(?:-r|--recursive)$/.test(t)) { all = true; continue }
      if (!only && !/^(?:--filter|-F|-C|--dir)$/.test(t)) return HOLDS.unknown
      const p = /^(?:-C|--dir)$/.test(t) ? inProject(rest[i + 1]?.t ?? '', at.cwd) : packageNamed(its, only ?? rest[i + 1]?.t ?? '')
      if (!p || away || (!only && rest[i + 1]!.t.startsWith('-'))) return HOLDS.unseen
      dir = p
      away = true
      if (!only) i++
    }
    const verb = rest[i]?.t ?? '', left = rest.slice(i + 1), texts = left.map((w) => w.t)
    if (/^(?:install|i|ci)$/.test(verb)) return texts.includes('--offline') && texts.includes('--ignore-scripts') && (verb === 'ci' || (name !== 'npm' && texts.includes('--frozen-lockfile'))) && texts.every((t) => /^--(?:frozen-lockfile|offline|prefer-offline|ignore-scripts|no-audit|no-fund|silent)$/.test(t)) ? did() : HOLDS.net
    if (/^(?:ls|list|why)$/.test(verb)) return texts.every((t) => /^(?:-r|--depth=\d+|--depth|\d+|--json|(?:@[\w.-]+\/)?[\w.-]+)$/.test(t)) ? null : HOLDS.unknown
    if (verb === 'exec' && name === 'pnpm') return left[0] && !all && (left[0].t in TOOLS || /^(?:vue-)?tsc$/.test(left[0].t)) ? tool(left[0].t, left.slice(1), dir) : HOLDS.unknown
    const run = verb === 'run', called = (run ? texts[0] : verb === 't' ? 'test' : verb) ?? '', told = run ? left.slice(1) : left, known = scriptsOf(dir)
    if (!called || (run ? left[0] : rest[i])!.quoted) return HOLDS.unknown
    if (!run && name !== 'npm' && !all && !(known && Object.hasOwn(known, called)) && (called in TOOLS || /^(?:vue-)?tsc$/.test(called))) return tool(called, left, dir)
    if ((!run && name === 'npm' && called !== 'test') || (name === 'npm' && told.length && told[0]!.t !== '--')) return HOLDS.unknown
    if (told.some((w) => w.glob || w.raw || w.lines)) return HOLDS.unseen
    const words = told[0]?.t === '--' ? told.slice(1) : told, say = words.length ? text.slice(words[0]!.from, words.at(-1)!.to) : ''
    // Which word stands there is known only for a command that is written here, not for one of another text.
    if (words.some((w) => text.slice(w.from, w.to).replace(/['"]/g, '') !== w.t.replace(/['"]/g, ''))) return HOLDS.unseen
    const where = all ? packagesIn(its).filter((d) => Object.hasOwn(scriptsOf(d) ?? {}, called)) : [dir]
    if (!where.length || c.before === '|') return HOLDS.unseen
    if (/^(?:format|fmt)\b/.test(called)) made = true
    for (const d of where) { const bad = runScript(its, d, called, say, at); if (bad) return bad }
    words.forEach((w) => { w.known = true })
    return runs()
  }

  // ── Git ─────────────────────────────────────────────────────────────────

  function git(rest: Words, from: string): Verdict {
    let i = 0, cwd = from
    for (; i < rest.length && rest[i]!.t.startsWith('-'); i++) {
      if (rest[i]!.t === '--no-pager') continue
      const p = rest[i]!.t === '-C' ? inProject(rest[i + 1]?.t ?? '', cwd) : null
      if (!p) return HOLDS.setting
      cwd = p
      i++
    }
    const its = rootOf(cwd), verb = rest[i], left = rest.slice(i + 1), texts = left.map((w) => w.t), name = verb?.t ?? ''
    // A repository in a folder that anybody may write to can hold orders of its own.
    if (!its || !mine(cwd) || temp(its) || verb?.quoted) return HOLDS.unseen
    if (Object.hasOwn(GIT, name)) return looks(name, left, cwd, its)
    const plain = (sign: RegExp, list = texts): boolean => list.every((t) => sign.test(t)), BRANCH = /^(?!-)[\w./-]+$/, // A name that git could take for another place, a commit or somebody's pull request is none for a branch.
      branch = (t: string | undefined): boolean => !!t && BRANCH.test(t) && !/\.\.|\.lock$|\/\/|^(?:origin|refs|heads|remotes|tags|pull|changes|merge-requests)(?:\/|$)|^[A-Z_]*HEAD$|^[0-9a-f]{7,64}$/i.test(t),
      main = (t: string): boolean => /^(?:refs\/remotes\/)?origin\/(?:main|master)$/.test(t) && !twoMains(its, commonOf(its)!, o.until),
      // A new branch begins here, or at the main of the remote: any other place may hold what a stranger wrote.
      started = (t: string | undefined): boolean => t === undefined || t === 'HEAD' || main(t),
      // What is not committed in another work tree, and which branch stands there, is the business of whoever works in it.
      theirs = its !== root, takes = (list: Words): Verdict => untracked(its, list.map((w) => path.relative(its, place(w.t, cwd)!) || '.'))
    if (/^(?:add|commit|stash|mv|reset|restore)$/.test(name)) stored = true
    switch (name) {
      case 'add': { const files = args(left, /^(?:-A|-u|-v|-N|-n|--all|--update)$/); return theirs ? HOLDS.away : files && files.every((w) => !w.glob && !w.raw && inProject(w.t, cwd)) ? texts.some((t) => /^(?:-A|--all)$/.test(t)) ? untracked(its) : takes(files) : HOLDS.secret }
      case 'commit': {
        for (let n = 0; n < left.length; n++) {
          const t = texts[n]!
          if (/^-[aqs]*m$|^--message$/.test(t)) { if (!left[n + 1] || left[n + 1]!.glob) return HOLDS.unknown; left[++n]!.known = true; continue }
          if (/^--message=/.test(t) || /^(?:-[aqs]+|--(?:all|quiet|signoff|allow-empty|no-edit|amend))$/.test(t)) continue
          if (/^(?:-F|--file)$/.test(t) && left[n + 1] && !reads(texts[n + 1]!, cwd)) { n++; continue }
          return HOLDS.unknown
        }
        return theirs ? HOLDS.away : (onMain ?? !working(its)) ? HOLDS.code : null
      }
      case 'mv': {
        const [a, b] = texts, x = a ? place(a, cwd) : null
        if (left.length !== 2 || !x || !mine(x) || a!.startsWith('-') || b!.startsWith('-') || left.some((w) => w.glob)) return HOLDS.unknown
        return changes('mv', left, cwd)
      }
      case 'restore': { const files = args(left, /^--staged$/); return !theirs && texts.includes('--staged') && files?.length && files.every((w) => !w.glob && inProject(w.t, cwd)) ? null : HOLDS.deletes }
      case 'reset': { const files = args(left, /^-q$/), at = files?.[0]?.t === 'HEAD' ? files.slice(1) : files; return !theirs && at && at.every((w) => !w.glob && !!inProject(w.t, cwd) && !!stat(place(w.t, cwd)!)) ? null : HOLDS.deletes }
      case 'switch': case 'checkout': {
        if (theirs) return HOLDS.away
        const words = texts.filter((t) => !/^(?:-q|--quiet)$/.test(t)), makes = words[0] === (name === 'switch' ? '-c' : '-b')
        if (makes) {
          const [, to, start, ...more] = words
          if (!branch(to) || MAINS.test(to!) || !started(start) || more.length) return HOLDS.code
          onMain = false
          made = true
          if (!start || start === 'HEAD') return null
          // Its own hooks would run at once.
          return hooks().length ? HOLDS.setting : did()
        }
        const [to] = words
        // The same word may mean a file, and then what is in it now is lost.
        if (words.length !== 1 || !branch(to) || askGit(its, ['show-ref', '--verify', `refs/heads/${to}`], o.until) === null || stat(path.join(cwd, to!))) return HOLDS.deletes
        if (hooks().length) return HOLDS.setting
        onMain = MAINS.test(to!)
        switched = true
        return did()
      }
      case 'branch': {
        if (!left.length || (plain(/^(?:-(?:a|r|v|vv|l)|--(?:show-current|list|all|remotes|merged|no-merged|contains|sort=[\w:-]+|format=.+))$/, texts.filter((t) => t.startsWith('-'))) && texts.some((t) => t.startsWith('-')) && /* With a name, git only lists when one of these is said: else it makes that branch. */ (texts.every((t) => t.startsWith('-')) || texts.some((t) => /^(?:-l|--(?:list|merged|no-merged|contains))$/.test(t))) && plain(/^[\w./*-]+$/, texts.filter((t) => !t.startsWith('-'))))) { left.forEach((w) => { if (w.quoted) w.known = true }); return null }
        made = true
        return !theirs && left.length < 3 && branch(texts[0]) && !MAINS.test(texts[0]!) && started(texts[1]) ? null : HOLDS.code
      }
      case 'tag': return !left.length || (/^(?:-l|--list|--points-at)$/.test(texts[0]!) && plain(/^[\w.*-]+$/)) ? null : HOLDS.live
      case 'stash': {
        const [what = 'push'] = texts[0]?.startsWith('-') ? ['push'] : texts, more = texts[0] === what ? left.slice(1) : left
        if (what === 'list' && !more.length) return null
        for (let n = 0; n < more.length; n++) if (/^(?:-m|--message)$/.test(more[n]!.t) && more[n + 1]) more[++n]!.known = true; else if (!/^(?:-u|--include-untracked|-q)$/.test(more[n]!.t)) return HOLDS.deletes
        if (what !== 'push' || theirs) return HOLDS.deletes
        return (more.some((w) => /^(?:-u|--include-untracked)$/.test(w.t)) ? untracked(its) : null) ?? did()
      }
      case 'remote': return left.length && !(texts.length === 1 && texts[0] === '-v') && !(texts.length === 2 && texts[0] === 'get-url' && texts[1] === 'origin') ? HOLDS.setting : login(its) ? HOLDS.secret : null
      case 'config': { const key = texts.length === 2 && texts[0] === '--get' ? texts[1]! : texts.length === 1 ? texts[0]! : ''; return /^(?:user\.(?:name|email)|init\.defaultbranch|core\.(?:hookspath|autocrlf|ignorecase)|remote\.origin\.url|branch\.[\w./-]+\.(?:remote|merge))$/i.test(key) ? login(its) ? HOLDS.secret : null : HOLDS.setting }
      case 'worktree': return texts[0] === 'list' && plain(/^--porcelain$/, texts.slice(1)) ? null : HOLDS.away
      case 'submodule': return texts[0] === 'status' && texts.length === 1 ? null : HOLDS.setting
      case 'clean': return texts.some((t) => /^-[dxX]*n[dxX]*$|^--dry-run$/.test(t)) && plain(/^-[ndxX]+$|^--dry-run$/) ? null : HOLDS.deletes
      // From the project's own origin, and into nothing: a : in it writes a branch here.
      case 'fetch': { const at = args(left, /^(?:-q|-p|--(?:quiet|prune|no-tags))$/); if (!at || !at.every((w, n) => n ? branch(w.t) : w.t === 'origin')) return HOLDS.code; brings = true; return null }
      case 'ls-remote': { const at = args(left, /^--(?:heads|tags|exit-code)$/); return at?.length && at.every((w, n) => n ? /^[\w./*-]+$/.test(w.t) : w.t === 'origin') ? null : HOLDS.net }
      case 'merge': case 'pull': {
        if (theirs) return HOLDS.away
        if (name === 'merge' && texts.length === 1 && texts[0] === '--continue') { made = true; return switched || !working(its) ? HOLDS.code : null }
        const at = args(left, /^(?:-q|--(?:no-edit|no-ff|ff|ff-only|no-rebase|quiet|stat|no-stat))$/, /^-m$/)?.map((w) => w.t)
        if (!at || switched || !working(its)) return HOLDS.code
        // With no words it takes in what the branch follows: its own copy on the server, or main.
        if (name === 'pull' && !at.length) {
          const [here, there] = ['HEAD', '@{upstream}'].map((x) => askGit(its, ['rev-parse', '--symbolic-full-name', x], o.until)?.trim())
          if (!there || (there !== here?.replace(/^refs\/heads\//, 'refs/remotes/origin/') && !/^refs\/remotes\/origin\/(?:main|master)$/.test(there))) return HOLDS.code
          return did()
        }
        if (name === 'merge' ? at.length !== 1 || !main(at[0]!) : at.length !== 2 || at[0] !== 'origin' || !/^(?:main|master)$/.test(at[1]!)) return HOLDS.code
        if (slept) return HOLDS.unseen
        merged = brings = true
        return null
      }
    }
    return /^(?:push|send-email|svn|rebase|cherry-pick|revert|am|apply)$/.test(name) ? HOLDS.code : HOLDS.unknown
  }
  /** What is not in git yet, and would be with everything in the folder: nothing among it may be kept. */
  function untracked(its: string, under: string[] = []): Verdict {
    const list = askGit(its, ['ls-files', '-o', '-z', '--exclude-standard', '--', ...under], o.until, { max: 16 * 1024 * 1024 })?.split('\0')
    return !list ? HOLDS.unseen : list.some((f) => f && keeps(`${its}/${f}`) && !plainOne(path.join(its, f))) ? HOLDS.secret : null
  }
  /** What a look at changes prints: the lines of files, those of the kept ones, too, whatever name stands in the command. */
  function prints(name: string, texts: string[], at: Words, cwd: string, its: string): Verdict {
    const lines = texts.some((t) => /^(?:-p|--patch|-U\d+|--unified=\d+|--word-diff|--check)$/.test(t)), secret = (f: string): boolean => keeps(`${its}/${f}`)
    if (!lines && (name === 'log' || texts.some((t) => /^(?:--(?:stat|numstat|shortstat|name-only|name-status|summary|raw|no-patch|quiet)|-s)$/.test(t)))) return null
    // The same text has put into git what stands on the disk now.
    if (stored) { stored = false; const bad = prints('diff', ['--cached'], [], cwd, its) ?? prints('diff', [], [], cwd, its); stored = true; if (bad) return bad }
    const cut = texts.indexOf('--'), files = new Set(cut < 0 ? [] : texts.slice(cut + 1)), revs = at.map((w) => w.t).filter((t) => !files.has(t) && !t.includes(':') && !stat(place(t, cwd) ?? '/none')), sides = revs.flatMap((t) => t.replace(/^\^/, '').split(/\.{2,3}/)).map((t) => t || 'HEAD')
    // Something else than a commit is a file under a name that says nothing.
    if (!sides.every((t) => askGit(its, ['rev-parse', '--verify', '--quiet', `${t}^{commit}`], o.until) !== null)) return HOLDS.unseen
    if (name === 'diff') {
      if (!revs.length && at.some((w) => w.t.includes(':'))) return null
      const disk = !texts.some((t) => /^--(?:cached|staged)$/.test(t)) && sides.length < 2, both = revs.find((t) => t.includes('...'))?.split('...').map((t) => t || 'HEAD'), left = both ? askGit(its, ['merge-base', ...both], o.until)?.trim() : undefined
      const all = [...sides, ...(both ? [left || 'none'] : []), ...(sides.length < 2 ? [''] : []), ...(disk || sides.length ? [] : ['HEAD'])].map((of) => entries(its, of))
      if (all.includes(null)) return HOLDS.unseen
      for (const f of new Set(all.flatMap((m) => [...m!.keys()].filter(secret)))) { const blob = all[0]!.get(f)?.blob; if (!blob || !all.every((m) => m!.get(f)?.blob === blob) || (disk && !standsAs(its, f, blob))) return HOLDS.secret }
      return null
    }
    if (name === 'show' && !revs.length && at.some((w) => w.t.includes(':'))) return null
    // How many it is told to show counts only when nothing else chooses among them.
    const many = texts.flatMap((t, n) => /^-n?\d+$|^--max-count=\d+$/.test(t) ? [t] : t === '-n' ? [`-n${texts[n + 1]}`] : []), simple = !files.size && at.length === revs.length && texts.every((t) => !t.startsWith('-') || SHOWN.test(t) || /^-n?\d*$|^--max-count=\d+$/.test(t))
    const list = askGit(its, [name, '--format=', '--name-only', '--no-renames', '-z', ...(name === 'show' || texts.includes('--first-parent') ? ['-m'] : []), ...(texts.includes('--all') ? ['--all'] : []), ...(simple ? many : []), ...revs, '--'], o.until, { max: 16 * 1024 * 1024 })
    return list === null ? HOLDS.unseen : list.split(/[\0\n]/).some((f) => f && secret(f)) ? HOLDS.secret : null
  }
  /** A branch of work is checked out. */
  function working(its: string): boolean { const at = askGit(its, ['symbolic-ref', '--short', 'HEAD'], o.until)?.trim(); return !!at && !MAINS.test(at) }
  function looks(name: string, left: Words, cwd: string, its: string): Verdict {
    const at = args(left, GIT[name]!.one, GIT[name]!.two)
    if (!at) return HOLDS.setting
    if (name === 'log') left.forEach((w, n) => { if (/^-[SG]$/.test(left[n - 1]?.t ?? '')) w.known = true })
    if (name === 'reflog' && at.length && at[0]!.t !== 'show') return HOLDS.deletes
    if (name === 'grep') {
      const p = at.shift(), bad = p && !p.glob && !p.lines ? tracked(cwd) : HOLDS.unknown
      if (bad) return bad
      p!.known = true
    }
    if (name === 'cat-file' && left.some((w) => w.t === '-p') && !at.every((w) => w.t.includes(':') || /^(?:commit|tree)$/.test(askGit(its, ['cat-file', '-t', w.t], o.until)?.trim() ?? ''))) return HOLDS.unseen
    return firstOf(at, (w) => {
      const t = w.t
      if (w.glob || w.raw || !/^(?![:-])[\w./@~^:=+, áéíóöőúüűÁÉÍÓÖŐÚÜŰ-]+$/.test(t)) return HOLDS.unseen
      const names = [t, ...t.split(':').slice(1)].filter(Boolean)
      // The name of a branch says nothing of what is in it: what it would show is looked at below.
      const rev = !t.includes(':') && !stat(place(t, cwd) ?? '/') && t.replace(/^\^/, '').split(/\.{2,3}/).every((x) => askGit(its, ['rev-parse', '--verify', '--quiet', `${x || 'HEAD'}^{commit}`], o.until) !== null)
      if (!rev && names.some((x) => keeps(`/${x}`) || keeps(path.resolve(cwd, x)))) return HOLDS.secret
      // Outside of the project git would compare any two files.
      const p = /^[/.~]|(?:^|\/)\.\.(?:\/|$)/.test(t) || !place(t, cwd) || stat(place(t, cwd)!) ? inProject(t.includes(':') ? '.' : t, cwd) : its
      return p ? null : HOLDS.away
    }) ?? (name === 'grep' ? firstOf(at, (w) => { if (stat(place(w.t, cwd) ?? '/none')) return null; const all = entries(its, w.t); return !all ? HOLDS.unseen : [...all.keys()].some((f) => keeps(`${its}/${f}`)) ? HOLDS.secret : null })
      : /^(?:diff|show|log)$/.test(name) ? prints(name, left.map((w) => w.t), at, cwd, its) : null)
  }
}
