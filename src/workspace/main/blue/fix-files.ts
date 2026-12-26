// Which changes of a „Javítás BLUE-val” may be merged without the owner. A file goes only when it is on the one list of what is free,
// and nothing on the other list, in its path or in its changed lines, asks. Words cannot prove code harmless: when in doubt, the card.
import { oneLine, visible } from './logic'
import { hideSecrets } from './machine'

export interface FixFile { name: string; /** Before a rename. */ was: string; status: string; added: number; removed: number; /** Null: GitHub did not show what changed in it. */ patch: string | null; /** As it stands in git's tree before and after: '' is not there, null could not be read. */ mode: [string, string] | null }
/** What the owner's tap was about: the measured site, and the to-do in the server's words. */
export interface Asked { domain: string; text: string }

// ── What is free ────────────────────────────────────────────────────────────

const PICTURE = /\.(?:png|jpe?g|webp|gif|avif|ico)$/
const VIEW = '(?:^|/)(?:components|pages|views|layouts?|sections)/'
const CONTENT = '(?:^|/)(?:components|pages|views|layouts?|sections|templates|partials|snippets|content|posts|articles|blog|public|static|assets|images|img|media|styles|css)/'
const within = (folder: string, file: string): RegExp => new RegExp(`${folder}(?:.*/)?[^/]+\\.(?:${file})$`)
const FREE: readonly RegExp[] = [
  // Components, where it is clear that they are what a visitor sees.
  within(VIEW, 'tsx|jsx|vue|svelte|astro'), /(?:^|\/)app\/(?:.*\/)?(?:page|layout)\.(?:tsx|jsx)$/,
  // Markup, templates, styles, texts and pictures.
  within(CONTENT, 'html?|liquid|twig|njk|hbs|handlebars|mustache|css|scss|sass|less|mdx?|png|jpe?g|webp|gif|avif|ico'),
  // Translations.
  within('(?:^|/)(?:locales|i18n|lang|translations)/', 'json|mdx?')
]

// ── What asks ───────────────────────────────────────────────────────────────

/** In the path, with its words apart (PayForm → pay-form). */
const PATHS: readonly (readonly [RegExp, string])[] = [
  [/^\.github\/|(?:^|\/)(?:\.gitlab|\.circleci|\.buildkite|\.drone|\.travis|\.woodpecker|jenkinsfile|azure-pipelines|bitbucket-pipelines|appveyor|\.husky|\.?lefthook|\.pre-commit|codeowners|\.git)/, 'az ellenőrzések vagy a tároló szabályainak fájlja.'],
  [/(?:^|\/)\.env|\.env$|\.(?:pem|key|p12|pfx|jks|keystore|kdbx|asc|gpg)$|id-?_?(?:rsa|dsa|ecdsa|ed25519)|secret|credential|password|(?:^|\/)\.(?:npmrc|netrc|pgpass|aws|ssh)/, 'titkos beállítás (.env, kulcs) fájlja.'],
  [/\.sql$|migrat|(?:^|\/)(?:drizzle|alembic|liquibase|flyway|prisma|supabase|database|db|schemas?)\//, 'adatbázis vagy migráció.'],
  [/(?:^|\/)(?:__\w+__|tests?|specs?|e2e|cypress|fixtures?|mocks?|testdata)\/|[._-](?:test|spec|cy|stories|snap)(?:\.|$)|(?:^|\/)test[_-]/, 'teszt vagy tesztadat.'],
  [/(?:^|\/)\.|(?:^|\/)(?:scripts?|bin|tools?|tooling|ci|build|dist|out|vendor|node-?_?modules|infra|ops|docker|terraform|functions|workers?|plugins?|mu-plugins)\//, 'nem a weboldal látható része.'],
  [/(?:^|[^a-z])(?:config|settings?|setup|env|environment|manifest|package|composer|lock|schema|deploy|release|publish|bootstrap|instrumentation)|(?:claude|agents?|gemini|skill|codex|instructions)\.mdx?$/, 'beállítás, vagy az ügynököknek szól.'],
  [/(?:^|[^a-z])(?:api|lib|http|route|auth|cron|pay|cart|order|hook|sw\.)|server|middleware|webhook|login|session|admin|price|pricing|payment|billing|checkout|kosar|penztar|fizet|rendeles|(?:^|[^a-z])arak?(?:[^a-z]|$)/, 'belépéshez, árhoz, rendeléshez, fizetéshez vagy a kiszolgálóhoz tartozhat.'],
  [/robots|sitemap|redirect|canonical|service-?worker/, 'a keresőknek vagy a böngészőknek ad utasítást.']
]
/** In a changed line, whether it came or went. */
const LINES: readonly (readonly [RegExp, string])[] = [
  [/<\/?script|\bjavascript:|\bvbscript:|\bdata:[a-z]+\//i, 'szkriptet érint.'],
  [/(?:^|[\s"'<{])(?:on(?:[a-z]+|:[\w|]+)|v-on:[\w.-]+|@[a-z][\w.:-]*)\s*=/i, 'eseménykezelőt érint.'],
  [/dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|v-html|@html|set:html|srcdoc|document\.write/i, 'nyers HTML-t illeszt be.'],
  [/\beval\b|\bFunction\b|\bconstructor\b|\b(?:exec|spawn|fork)\w*\s*\(|child_process|\bsystem\s*\(|passthru|shell_/, 'programot futtathat.'],
  [/\b(?:import|require)\b|\bfrom\s*['"`]|@(?:import|use|forward)\b/, 'betöltést (import) változtat.'],
  [/\bprocess\b|\bDeno\b|\bBun\b|\benv\b|globalThis|\b(?:window|document|self)\s*[.[]|localStorage|sessionStorage|\bcookie/i, 'a környezethez vagy a böngésző adataihoz nyúl.'],
  [/\b(?:fetch|axios|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b|<\/?form\b|\b(?:form)?action\s*=/i, 'adatot küldhet vagy kérhet.'],
  // <Link> is how many frameworks write a plain <a>.
  [/<\/?(?:iframe|embed|object|base|meta)\b|http-equiv/i, 'beágyazást vagy az oldal fejlécét érinti.'], [/<\/?(?:link|LINK)\b/, 'az oldal fejlécét érinti.'],
  [/noindex|nofollow|canonical|robots|hreflang/i, 'a keresőknek szóló beállítást érint.'],
  [/['"]use (?:server|client)['"]/, 'azt változtatja, hol fut a kód.'],
  [/\b(?:describe|it|test|suite)\.(?:skip|only|todo)\b|@ts-(?:ignore|nocheck|expect-error)|eslint-disable|(?:istanbul|c8|v8) ignore/, 'ellenőrzést kapcsol ki.'],
  // What stands around such a line may begin or stop to run by it, and the diff does not show it.
  [/<!--|-->|\/\*|\*\//, 'megjegyzést nyit vagy zár.'],
  [/\\[ux0-7]|&#|https?:(?!\/\/)|\/\\/i, 'kódolt vagy szokatlan írásmód van benne.']
]
/** Only text and markup go: no statement, condition, call or bare value. Of a translation, t('footer.link') may stand there. */
const LOGIC = /=>|[=!]==?|&&|\|\||\?\?|(?<!&\w+);\s*$|^\s*(?:export|const|let|var|return|if|else|for|while|do|function|class|throw|await|async|switch|case|try|catch|delete|new)\b(?!\s*=)|^\s*[\w$]+(?:\.[\w$.]+\s*=|\s+=\s)|[:=]\s*\{?\s*(?:true|false|null|undefined|-?\d)|[\p{L}\d_$)\]]\(|\]\s+\(|`/u
const TEMPLATE = /\{\{|\{%|<\?|<%|\$\{/
const PLAIN = /^[\p{L}\p{N} _.()[\]@+,&/-]+$/u

// ── The addresses ───────────────────────────────────────────────────────────

const ADDRESS = /(?:[a-z][a-z0-9+.-]*:)?\/\/[^\s"'`<>()[\]{}|\\]+|\b(?:mailto|tel|sms|callto|whatsapp|viber):[^\s"'`<>()]+|\bwww\.[^\s"'`<>()[\]{}|\\]+|[\w.+-]+@[\w-]+\.[\w.-]+/gi
const addresses = (text: string): string[] => (text.match(ADDRESS) ?? []).map((a) => a.replace(/[.,;:!?]+$/, ''))
function ofSite(address: string, domain: string): boolean {
  try {
    const u = new URL(address.startsWith('//') ? `https:${address}` : /^www\./i.test(address) ? `https://${address}` : address), plain = (h: string): string => h.toLowerCase().replace(/^www\./, '')
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port && plain(u.hostname) === plain(domain)
  } catch { return false }
}

// ── Together ────────────────────────────────────────────────────────────────

/** Why a file at this place is the owner's to look at, or null. */
export function placed(f: FixFile): string | null {
  for (const name of [f.name, f.was].filter(Boolean)) {
    const n = name.toLowerCase(), words = name.normalize('NFD').replace(/\p{M}/gu, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').toLowerCase()
    const asks = PATHS.find(([r]) => r.test(n) || r.test(words))
    if (asks) return asks[1]
    if (!PLAIN.test(name) || name.includes('//') || !FREE.some((r) => r.test(n))) return 'nem biztosan csak a weboldal látható része: kód, beállítás vagy ismeretlen fájl.'
  }
  return f.status === 'added' || f.status === 'modified' ? null : 'törölték, átnevezték vagy lemásolták.'
}

function changed(f: FixFile, asked: Asked): string | null {
  if (!f.mode) return 'nem tudom megnézni a gépeden, milyen fájl.'
  if (f.mode[1] !== '100644' || !(f.mode[0] === '100644' || (f.status === 'added' && f.mode[0] === ''))) return 'nem közönséges fájl (futtatható, hivatkozás vagy beágyazott tároló).'
  const n = f.name.toLowerCase()
  if (f.patch === null && f.added + f.removed === 0 && PICTURE.test(n)) return null
  const lines = (f.patch ?? '').split('\n'), of = (sign: string): string[] => lines.filter((l) => l.startsWith(sign)).map((l) => l.slice(1))
  const came = of('+'), all = [...came, ...of('-')]
  if (!all.length || came.length !== f.added || all.length - came.length !== f.removed) return 'a GitHub nem mutatja meg az egész változását.'
  const code = /\.(?:tsx|jsx|vue|svelte|astro)$/.test(n)
  for (const line of all) {
    const asks = LINES.find(([r]) => r.test(line))
    if (asks) return asks[1]
    if ((code || /\.html?$/.test(n)) && LOGIC.test(line.replace(/\bt\((['"])[\w.:-]+\1\)/g, ''))) return 'programlogikát érint.'
    if ((!code && TEMPLATE.test(line)) || (n.endsWith('.mdx') && line.includes('{'))) return 'a sablon logikáját érinti.'
  }
  const known = new Set(addresses(asked.text))
  if (all.some((l) => addresses(l).some((a) => !known.has(a) && !ofSite(a, asked.domain)))) return 'olyan külső cím van benne, amely nem szerepelt a teendőben.'
  return hideSecrets(all.join('\n')) === all.join('\n') ? null : 'kulcsnak vagy jelszónak látszó szöveg van benne.'
}

/** Why these files are the owner's to look at, with the name of the first such, or null. */
export function unfit(files: readonly FixFile[], asked: Asked): string | null {
  for (const f of files) {
    const why = placed(f) ?? changed(f, asked)
    if (why) return `„${oneLine(visible(f.name)).slice(0, 120)}”: ${why}`
  }
  return null
}
