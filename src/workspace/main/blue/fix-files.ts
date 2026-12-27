// Which changes of a „Javítás BLUE-val” may be merged without the owner: only what is proven to be the repair of a broken link.
// Every changed line has to be such a repair, in a file of the page kinds. Nothing here lists what is dangerous in a line:
// whatever is not proven goes to the owner, with the file and the reason.
import { oneLine, visible } from './logic'

export interface FixFile { name: string; /** Before a rename. */ was: string; status: string; added: number; removed: number; /** Null: GitHub did not show what changed in it. */ patch: string | null; /** As it stands in git's tree before and after: '' is not there, null could not be read. */ mode: [string, string] | null }
/** What the owner's tap was about: the measured site, and the to-do in the server's words. */
export interface Asked { domain: string; text: string }

// ── The files ───────────────────────────────────────────────────────────────

const VIEW = '(?:^|/)(?:components|pages|views|layouts?|sections)/'
const CONTENT = '(?:^|/)(?:components|pages|views|layouts?|sections|templates|partials|snippets|content|posts|articles|blog|public|static|data|_data|locales|i18n|lang|translations)/'
const within = (folder: string, file: string): RegExp => new RegExp(`${folder}(?:.*/)?[^/]+\\.(?:${file})$`)
/** Where the links of a page stand. */
const PAGES: readonly RegExp[] = [
  within(VIEW, 'tsx|jsx|vue|svelte|astro'), /(?:^|\/)app\/(?:.*\/)?(?:page|layout)\.(?:tsx|jsx)$/,
  within(CONTENT, 'html?|liquid|twig|njk|hbs|handlebars|mustache|mdx?|json'), /^[^/]+\.html?$/
]
const LEGAL = /aszf|altalanos-szerzodesi|felhasznalasi|adatkezel|adatved|impresszum|imprint|szerzodes|feltetel|elallas|visszakuld|garancia|jotallas|jogi|legal|privacy|terms|gdpr|cookie|suti|refund|returns|polic(?:y|ies)|licen[cs]e|conditions|cancel|withdraw|lemond|bankszamla|iban/
/** In the path, with its words apart (PayForm → pay-form). */
const PATHS: readonly (readonly [RegExp, string])[] = [
  [/^\.github\/|(?:^|\/)(?:\.gitlab|\.circleci|\.buildkite|\.drone|\.travis|\.woodpecker|jenkinsfile|azure-pipelines|bitbucket-pipelines|appveyor|\.husky|\.?lefthook|\.pre-commit|codeowners|\.git)/, 'az ellenőrzések vagy a tároló szabályainak fájlja.'],
  [/(?:^|\/)\.env|\.env$|\.(?:pem|key|p12|pfx|jks|keystore|kdbx|asc|gpg)$|id-?_?(?:rsa|dsa|ecdsa|ed25519)|secret|credential|password|(?:^|\/)\.(?:npmrc|netrc|pgpass|aws|ssh)/, 'titkos beállítás (.env, kulcs) fájlja.'],
  [/\.sql$|migrat|(?:^|\/)(?:drizzle|alembic|liquibase|flyway|prisma|supabase|database|db|schemas?)\//, 'adatbázis vagy migráció.'],
  [/(?:^|\/)(?:__\w+__|tests?|specs?|e2e|cypress|fixtures?|mocks?|testdata)\/|[._-](?:test|spec|cy|stories|snap)(?:\.|$)|(?:^|\/)test[_-]/, 'teszt vagy tesztadat.'],
  [/(?:^|\/)\.|(?:^|\/)(?:scripts?|bin|tools?|tooling|ci|build|dist|out|vendor|node-?_?modules|infra|ops|docker|terraform|functions|workers?|plugins?|mu-plugins)\//, 'nem a weboldal látható része.'],
  [/(?:^|[^a-z])(?:config|settings?|setup|env|environment|manifest|package|composer|lock|schema|deploy|release|publish|bootstrap|instrumentation)|(?:claude|agents?|gemini|skill|codex|instructions)\.mdx?$/, 'beállítás, vagy az ügynököknek szól.'],
  [/(?:^|[^a-z])(?:api|lib|http|route|auth|cron|pay|cart|order|hook|sw\.)|server|middleware|webhook|login|session|admin|price|pricing|payment|billing|checkout|kosar|penztar|fizet|rendeles|(?:^|[^a-z])arak?(?:[^a-z]|$)/, 'belépéshez, árhoz, rendeléshez, fizetéshez vagy a kiszolgálóhoz tartozhat.'],
  [LEGAL, 'jogi szöveg vagy feltétel lehet.'],
  [/robots|sitemap|redirect|canonical|service-?worker/, 'a keresőknek vagy a böngészőknek ad utasítást.']
]
const PLAIN = /^[\p{L}\p{N} _.()[\]@+,&/-]+$/u
/** Without accents and with its words apart. */
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').toLowerCase()

/** Why a file at this place is the owner's to look at, or null. */
export function placed(f: FixFile): string | null {
  if (f.name.length > 300) return 'túl hosszú a neve.'
  const n = f.name.toLowerCase(), asks = PATHS.find(([r]) => r.test(n) || r.test(plain(f.name)))
  if (asks) return asks[1]
  if (!PLAIN.test(f.name) || f.name.includes('//') || !PAGES.some((r) => r.test(n))) return 'nem a weboldal egyik oldala vagy szövege.'
  return f.status === 'modified' && !f.was ? null : 'új, törölt vagy átnevezett fájl.'
}

// ── The addresses ───────────────────────────────────────────────────────────

/** Letters, digits and a few signs, one slash at a time: no backslash, entity, space, scheme or second host fits in. */
const PATH = /^\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*\/?)?(?:\?[A-Za-z0-9._=&%-]*)?(?:#[A-Za-z0-9_-]*)?$/
/** Beside being known: nothing where a tap does something, or that may lead on. By the beginning of a word, and by the whole of it. */
const ACTS = /(?:^|[/_-])(?:(?:cart|basket|kosar|checkout|penztar|pay|fizet|buy|purchase|vasarl|megvasarol|megvesz|vedd|order|rendel|megrendel|account|fiok|profil|user|login|logout|sign|belep|kilep|bejelentkez|kijelentkez|regis|admin|auth|delet|remov|torl|torol|clear|empty|urit|cancel|lemond|megszun|megszak|unsub|subscri|leiratkoz|feliratkoz|redirect|atirany|forward|confirm|verify|megerosit|activat|aktival|reset|submit|send|kuld|elkuld|hozzaad|update|edit|szerkeszt|modosit|callback|webhook|token|download|export)|(?:api|wp|my|go|goto|to|out|away|exit|url|uri|link|r|add|log|jump|next|return)(?:[/_?#-]|$))/i
/** Like another host. Only a page's own ending may hold a dot. */
const DOT = /\.(?!html?(?:[?#]|$))/i
/** Without query, place in the page and last slash. */
const pathOf = (address: string): string => address.replace(/[?#].*$/, '').replace(/\/$/, '')
/** The paths the changed lines lead to now, for a look whether the site knew them before. */
export const newPaths = (files: readonly FixFile[]): string[] => [...new Set(files.flatMap((f) => (f.patch ?? '').split('\n')).filter((l) => l.startsWith('+') && l.length <= LINE_MAX)
  .flatMap((l) => [...l.matchAll(LINK)].map((m) => l.slice(m.index + m[0].length).split(/["'\s()]/, 1)[0]!.replace(/^https:\/\/[^/]*(?=\/)/, ''))).filter((a) => PATH.test(a) && !DOT.test(a)).map(pathOf).filter(Boolean))].slice(0, 100)
const queryOf = (address: string): string => /\?([^#]*)/.exec(address)?.[1] ?? ''

/** Host, path and query of what an address leads to; null when it cannot be told. */
function target(address: string, page: string): string | null {
  try {
    const u = new URL(address.replace(/&amp;/g, '&'), page)
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port ? `${u.hostname.replace(/^www\./, '')}${u.pathname}${u.search}` : null
  } catch { return null }
}
interface Task { domain: string; /** Paths that surely are pages of the site: '' is its front page. */ known: Set<string>; /** Where the broken links lead to. */ broken: Set<string>; pages: string[] }
/** The server writes each on a line of its own, and no text measured on a page can hold a line break (fix-text.ts there). */
function taskOf({ domain, text }: Asked, linked: ReadonlySet<string>): Task {
  const home = `https://${domain}/`, all = (r: RegExp): string[] => [...text.matchAll(r)].map((m) => m[1]!)
  const pages = [home, ...all(/^- (https?:\/\/\S+?):?(?:\s|$)/gm)], own = pages.flatMap((p) => { const to = target(p, home); return to?.startsWith(`${domain.replace(/^www\./, '')}/`) ? [pathOf(new URL(p).pathname)] : [] })
  return { domain, pages, known: new Set([...own, ...linked]), broken: new Set(all(/^ {2}hibás link: (https?:\/\/\S+) \(HTTP \d{3}\)/gm).map((a) => target(a, home)).filter((a) => a !== null)) }
}
const wasBroken = (address: string, task: Task): boolean => task.pages.some((p) => { const to = target(address, p); return to !== null && task.broken.has(to) })
/** Only the last slash or the case of letters apart. */
const alike = (a: string): string => a.toLowerCase().replace(/\/(?=\?|$)/, '')
function mayLead(now: string, was: string, task: Task): boolean {
  const own = `https://${task.domain}/`, to = now.startsWith(own) ? now.slice(own.length - 1) : now, leads = target(to, own)
  // A new query could send the visitor on to another site.
  return PATH.test(to) && !ACTS.test(to) && !DOT.test(to) && ['', queryOf(was)].includes(queryOf(to)) && task.known.has(pathOf(to)) && leads !== null && ![...task.broken].some((b) => alike(b) === alike(leads))
}

// ── The links of a line ─────────────────────────────────────────────────────

/** Longer lines are the owner's. Around a link so much is looked at. */
const LINE_MAX = 2000, AROUND = 10
/** Up to where the address begins: an attribute, the field of a nav entry, a Markdown link. A picture is none. */
const LINK = /(?<![\w:.@$-])(?:href|to)=(?<attr>["'])|(?<![\w$.-])(?<key>["']?)(?:href|to|url|link)\k<key>\s*:\s*(?<field>["'])|(?<![!\\])\[[^[\]]*\](?<md>\()/g
/** The tag the attribute stands in, seen whole up to it. */
const TAG = /^<(a|Link|NavLink|NuxtLink|RouterLink|router-link|nuxt-link)\s(?:[^>]*\s)?$/
function inLink(before: string, after: string): string | null {
  const from = before.lastIndexOf('<'), tag = from < 0 ? null : TAG.exec(before.slice(from)), to = tag ? after.indexOf(`</${tag[1]!}>`) : -1
  return to < 0 ? null : before.slice(from) + after.slice(0, to)
}
const KEYS = new Set(['label', 'title', 'name', 'text', 'description', 'icon', 'id', 'key', 'target', 'rel', 'children', 'items', 'links', 'href', 'to', 'url', 'link'])
/** One field after the other: what one step has read, no other reads again. */
const FIELD = /[\s,]+|(["']?)([\w-]+)\1\s*:\s*(?:"[^"\n]*"|'[^'\n]*'|[A-Z]\w*|\[\s*\]?)/y
/** What stands around an address in braces is an entry of a menu: something to read, and nothing but known fields. */
function inEntry(before: string, after: string): string | null {
  const from = before.lastIndexOf('{'), to = after.search(/[{}]/)
  if (from < 0 || to < 0) return null
  const entry = before.slice(from + 1) + after.slice(0, to)
  let named = false
  for (let at = 0; at < entry.length; at = FIELD.lastIndex) {
    FIELD.lastIndex = at
    const m = FIELD.exec(entry)
    if (!m || (m[2] !== undefined && !KEYS.has(m[2]))) return null
    named ||= ['label', 'title', 'name', 'text'].includes(m[2] ?? '')
  }
  return named ? entry : null
}
interface Links { /** What stands between the addresses. */ rest: string[]; addresses: string[]; /** Each link whole, with its words. */ about: string[] }
/** before, after: what the file shows around the line. Only what is surely a link counts as one. */
function linksOf(line: string, before: string, after: string, markdown: boolean): Links {
  const rest: string[] = [], addresses: string[] = [], about: string[] = []
  let at = 0
  for (const m of line.matchAll(LINK)) {
    const from = m.index + m[0].length, { attr, field, md } = m.groups!
    const end = from + line.slice(from).search(md ? /[\s()]/ : attr || field!)
    if (m.index < at || end < from) continue
    const ahead = `${before}${line.slice(0, m.index)}`.slice(-LINE_MAX), behind = `${line.slice(m.index)}\n${after}`.slice(0, LINE_MAX)
    const title = md && markdown ? /^(?:\)|\s+(?:"[^"]*"|'[^']*')\))/.exec(line.slice(end)) : null
    const whole = md ? title && `${m[0]}${line.slice(from, end)}${title[0]}` : attr ? inLink(ahead, behind) : inEntry(ahead, behind)
    if (whole === null) continue
    about.push(whole)
    rest.push(line.slice(at, from))
    addresses.push(line.slice(from, end))
    at = end
  }
  return { rest: [...rest, line.slice(at)], addresses, about }
}
/** The whole line is one link, its list item with it. */
const SOLE = [/^\s*(<li(?:\s[^<>{}]*)?>\s*)?<(a|Link|NavLink|NuxtLink|RouterLink|router-link|nuxt-link)\s[^<>{}]*>[^<>{}]*<\/\2>(\s*<\/li>)?\s*$/, /^\s*[-*+] \[[^[\]]*\]\([^()\s]*\)\s*$/, /^\s*\{[^{}]*\},\s*$/]
function sole(line: string): boolean {
  const li = SOLE[0]!.exec(line)
  return li ? !li[1] === !li[3] : SOLE.slice(1).some((r) => r.test(line))
}

// ── Line by line ────────────────────────────────────────────────────────────

interface Hunk { lines: string[]; was: number; now: number }
/** Null: not a whole patch. */
function hunksOf(f: FixFile): Hunk[] | null {
  const hunks: Hunk[] = []
  for (const line of (f.patch ?? '').split('\n')) {
    const h = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line)
    if (h) hunks.push({ lines: [], was: Number(h[1] ?? 1), now: Number(h[2] ?? 1) })
    else if (!hunks.length || !/^[ +\-\\]/.test(line)) return null
    else hunks.at(-1)!.lines.push(line)
  }
  const count = (lines: string[], signs: string): number => lines.filter((l) => signs.includes(l[0]!)).length, all = hunks.flatMap((h) => h.lines)
  return hunks.length && hunks.every((h) => count(h.lines, ' -') === h.was && count(h.lines, ' +') === h.now) && count(all, '+') === f.added && count(all, '-') === f.removed ? hunks : null
}

const ELSE = 'nem csak a teendőben felsorolt hibás linkek címe változott benne.', WHERE = 'nem biztos, hogy az új cím a weboldal egy másik, egyszerű oldala.', DUTY = 'jogi, lemondási vagy fizetési oldal linkjét érinti.'
const MONEY = /fizet|payment|(?:^|[^a-z])pay|bank|szamla|penztar|checkout|utalas/
const duty = (text: string): boolean => LEGAL.test(plain(text)) || MONEY.test(plain(text))

/** Every removed line has to be repaired by the next added one, or to be nothing but a broken link. Null: so it is. */
function repairs({ lines }: Hunk, task: Task, markdown: boolean): string | null {
  const side = (sign: string): { at: number; links: Links; line: string }[] => {
    const shown = lines.map((l, at) => ({ at, sign: l[0]!, line: l.slice(1) })).filter((l) => l.sign === ' ' || l.sign === sign), text = shown.map((l) => l.line)
    return shown.flatMap((l, i) => l.sign === sign ? [{ at: l.at, line: l.line, links: linksOf(l.line, text.slice(Math.max(0, i - AROUND), i).map((x) => `${x}\n`).join(''), text.slice(i + 1, i + 1 + AROUND).join('\n'), markdown) }] : [])
  }
  const came = side('+')
  for (const { at, line, links: was } of side('-')) {
    const next = came[0], now = next?.links
    // The added one has to stand in its place: between them only other changed lines.
    if (now && !lines.slice(Math.min(at, next.at), Math.max(at, next.at)).some((l) => l[0] === ' ') && now.rest.join('\n') === was.rest.join('\n')) {
      const pairs = was.addresses.map((a, i) => ({ a, b: now.addresses[i]!, about: was.about[i]! })).filter(({ a, b }) => a !== b)
      if (!pairs.length || !pairs.every(({ a }) => wasBroken(a, task))) return ELSE
      if (pairs.some(({ about }) => duty(about))) return DUTY
      if (!pairs.every(({ a, b }) => mayLead(b, a, task))) return WHERE
      came.shift()
    } else if (!sole(line) || was.addresses.length !== 1 || !wasBroken(was.addresses[0]!, task)) return ELSE
    else if (duty(line) || PATHS.some(([r]) => r.test(plain(line)))) return DUTY
  }
  return came.length ? ELSE : null
}

const UNSEEN = 'nem tudom megnézni a gépeden, milyen fájl.'
/** The most serious first: money and login, secrets, the database, the checks, the terms. What only could not be looked at comes last. */
const GRAVE: readonly string[] = [PATHS[6]!, PATHS[1]!, PATHS[2]!, PATHS[0]!, PATHS[7]!].map(([, why]) => why).concat(DUTY)
const weight = (why: string): number => why === UNSEEN ? GRAVE.length + 1 : GRAVE.includes(why) ? GRAVE.indexOf(why) : GRAVE.length

/** Why these files are the owner's to look at, with the name of the one that matters most, or null. linked: the paths the site's own files led to before. */
export function unfit(files: readonly FixFile[], asked: Asked, linked: ReadonlySet<string> = new Set()): string | null {
  const task = taskOf(asked, linked)
  const look = (f: FixFile): string | null => {
    const place = placed(f)
    if (place) return place
    if (!f.mode) return UNSEEN
    if (f.mode.some((m) => m !== '100644')) return 'nem közönséges fájl (futtatható, hivatkozás vagy beágyazott tároló).'
    if (f.patch?.split('\n').some((l) => l.length > LINE_MAX)) return 'túl hosszú sor van benne.'
    const hunks = hunksOf(f)
    if (!hunks) return 'a GitHub nem mutatja meg az egész változását.'
    if (!task.broken.size) return 'a teendő nem nevez meg hibás linket, így nem látom biztosan, hogy egyszerű linkjavítás.'
    for (const h of hunks) { const why = repairs(h, task, /\.mdx?$/i.test(f.name)); if (why) return why }
    return null
  }
  const first = files.flatMap((f) => { const why = look(f); return why ? [{ f, why }] : [] }).sort((a, b) => weight(a.why) - weight(b.why))[0]
  return first ? `„${oneLine(visible(first.f.name)).slice(0, 120)}”: ${first.why}` : null
}
