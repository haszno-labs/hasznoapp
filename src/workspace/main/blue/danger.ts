// What a command would destroy, in plain words on the card that asks for it. It only warns: whatever it finds, or fails to find, the
// command still waits for the same yes. cc-safety-net reads the command; a rule of it is looked up here, and its English is not shown.
import { LOST, UNCHECKED, WATCH } from '../../approvals'

type Row = { label: string; value: string }
type Settings = { level: 'standard' | 'strict'; secrets: boolean; allDeletes: boolean }
type Library = { rule(command: string, cwd: string, settings: Settings): string | null }

/** Bundled by scripts/build-safety-net.mjs. Read at the first command, so neither its size nor a fault of it touches the start. */
let library: Library | undefined
const load = (): Library => library ??= require('./safety-net.js') as Library

const DELETES = 'Mindent töröl a megadott helyen, a lomtárba sem kerül.'
const GENERAL = 'Törölhet vagy felülírhat valamit, és lehet, hogy azt utólag nem lehet visszahozni.'
const UNSEEN = 'Menet közben letöltött vagy összerakott parancsot futtat, ezért előre nem látszik, mit csinál.'

/** The first that fits counts. null: the rule is about something else than a loss, so the card says that nobody could check it. */
const WORDS: readonly (readonly [RegExp, string, string] | readonly [RegExp, null])[] = [
  [/^git\.reset/, LOST, 'Eldobja a még nem commitolt módosításokat, és korábbi állapotba teszi vissza a fájlokat.'],
  [/^git\.(?:checkout|switch|restore)/, LOST, 'Eldobja a még nem commitolt módosításokat az érintett fájlokban.'],
  [/^git\.clean/, LOST, 'Törli azokat a fájlokat, amelyeket a git még nem követ.'],
  [/^git\.rm-/, LOST, 'Törli a fájlokat a mappából, a nem commitolt módosításaikkal együtt.'],
  [/^git\.push-delete/, LOST, 'Ágat vagy címkét töröl a távoli tárolóból (például a GitHubról).'],
  [/^git\.push/, LOST, 'Felülírja, ami a távoli tárolóban (például a GitHubon) van: az ottani munka elveszhet.'],
  [/^git\.branch/, LOST, 'Akkor is törli az ágat, ha a rajta lévő munka még nincs beolvasztva.'],
  [/^git\.(?:rebase|merge)-abort/, LOST, 'Félbehagyja az egyesítést, és eldobja, amit közben javítottál benne.'],
  [/^git\.tag/, LOST, 'Címkét töröl a gitből.'],
  [/^git\.reflog/, LOST, 'Törli a git naplóját, amelyből az elveszett munkát vissza lehetne hozni.'],
  [/^git\.stash/, LOST, 'Törli a félretett (stash) módosításokat.'],
  [/^git\.worktree/, LOST, 'Törli a munkafát, a nem commitolt módosításokkal együtt.'],
  [/^(?:git\.(?:ssh-env|alias)|unshare\.)/, null],
  [/git-metadata/, LOST, 'A git saját fájljait törli vagy írja át: a projekt egész előélete elveszhet.'],
  [/root-or-home/, LOST, 'A saját mappádat vagy az egész gépet törli, mindennel, ami benne van.'],
  [/^(?:rm|powershell|cmd|xargs\.rm|parallel\.rm).*dynamic|^powershell\.nested/, LOST, 'Töröl, de előre nem látszik, hogy pontosan mit.'],
  [/^(?:rm|powershell|cmd)\./, LOST, DELETES],
  [/^find\./, LOST, 'Egyszerre több fájlt töröl, a lomtárba sem kerülnek.'],
  [/^rsync\./, LOST, 'A célmappából törli mindazt, ami a forrásban nincs meg.'],
  [/^(?:dd|mkfs|disk|redirect)\./, LOST, 'Egy egész lemezt ír felül vagy formáz: minden elvész róla.'],
  [/^shred\./, LOST, 'Úgy semmisíti meg a fájlokat, hogy semmivel nem lehet visszahozni őket.'],
  [/^(?:secret|network\.cloud)/, WATCH, 'Titkos adathoz nyúl: olyan fájlhoz vagy címhez, amelyben kulcs vagy belépési adat szokott lenni.'],
  [/^network\./, WATCH, 'Adatot küld ki a gépedről egy külső címre.'],
  [/^(?:shell|xargs|parallel|awk)\.|^analysis\.dynamic/, WATCH, UNSEEN],
  [/^(?:analysis|cwd|tool-call)\./, null]
]

/** The library lets these through, by choice or because it does not know them, yet nothing brings back what they take. Only where a command begins. */
const AT = String.raw`(?:^|[;&|(\n]|\b(?:do|then|else)\s)\s*(?:sudo\s+(?:-\w+\s+)*)?`
const MORE: readonly (readonly [RegExp, string])[] = [
  [new RegExp(`${AT}find\\s[^;&|\\n]*\\s-exec(?:dir)?\\s+rm\\s`), 'Egyszerre több fájlt töröl, a lomtárba sem kerülnek.'],
  [new RegExp(`${AT}truncate\\s`), 'Levágja egy fájl tartalmát: ami kimarad belőle, elvész.'],
  [new RegExp(`${AT}crontab\\s+-r`), 'Törli az összes időzített feladatodat a gépről.'],
  [new RegExp(`${AT}git\\s[^;&|\\n]*\\bpush\\s[^;&|\\n]*--force-with-lease`), 'Felülírja, ami a távoli tárolóban (például a GitHubon) van: az ottani munka elveszhet.'],
  [new RegExp(`${AT}docker(?:\\s+|-)(?:compose\\s[^;&|\\n]*\\bdown\\s[^;&|\\n]*(?:-v\\b|--volumes)|volume\\s+(?:rm|prune)|system\\s+prune\\s[^;&|\\n]*--volumes)`), 'Törli a Docker tárolt adatait, például egy adatbázis tartalmát.'],
  [new RegExp(`${AT}(?:gh\\s+repo\\s+delete|terraform\\s+destroy|kubectl\\s+delete)\\b`), 'Távoli rendszerből töröl, nem csak a gépedről.']
]
const RM = new RegExp(`${AT}rm\\s([^;&|\\n)<>]+)`, 'g')
/** What a program is given inside quotes: these look at the command as it is. */
const QUOTED: typeof MORE = [
  [new RegExp(`${AT}(?:psql|mysql|mariadb|sqlite3)\\s[\\s\\S]*\\b(?:drop\\s+(?:table|database|schema)|truncate|delete\\s+from)\\b`, 'i'), 'Adatokat töröl egy adatbázisból.'],
  [new RegExp(`${AT}(?:python[\\d.]*|node|bun|deno|ruby|perl|php)\\s[\\s\\S]*\\b(?:rmtree|rmSync|rmdirSync|unlinkSync|unlink|os\\.remove|rm_rf)\\b`), 'Egy kis program fájlokat töröl vele, a lomtárba sem kerülnek.']
]
/** Lines that are only written somewhere. Not taken out where the library could not tell what becomes of them. */
const HEREDOC = /(<<-?\s*(["']?)(\w+)\2[^\n]*)\n[\s\S]*?\n\s*\3(?=\s|\)|$)/g
const more = (command: string, unread: boolean): string | null => {
  const quoted = QUOTED.find(([sign]) => sign.test(command))
  if (quoted) return quoted[1]
  const bare = (unread ? command : command.replace(HEREDOC, '$1')).replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, 'x')
  // What lies in /tmp is nobody's only copy.
  const takes = [...bare.matchAll(RM)].some(([, words]) => words!.split(/\s+/).some((w) => w && !w.startsWith('-') && !/^\/tmp\/(?!.*\.\.)./.test(w)))
  return takes ? 'Fájlt töröl, a lomtárba sem kerül.' : MORE.find(([sign]) => sign.test(bare))?.[1] ?? null
}

/** What the next build or install makes again. Only a name inside the folder itself, and only as what an rm would delete. */
const REMADE = /(?<=\s)(["']?)(?:\.\/)?(?:(?!\.\.?\/)[\w@.-]+\/)*(?:node_modules|dist|build|out|coverage|target|\.next|\.nuxt|\.turbo|\.cache|\.vite|\.parcel-cache|\.svelte-kit|__pycache__|\.pytest_cache)(?:\/[\w@.-]*)?\1(?=\s|$|[;&|)])/g
const withoutRemade = (command: string): string => command.replace(/\brm\s[^;&|\n]*/g, (rm) => rm.replace(REMADE, '/tmp/x'))

const CANNOT: Row = { label: UNCHECKED, value: 'Nem tudtam ellenőrizni, hogy töröl vagy felülír-e valamit.' }

function readOne(command: string, folder: string): Row[] {
  const { rule } = load()
  const rules: string[] = []
  const ask = (text: string, more: Partial<Settings> = {}): string | null => rule(text, folder, { level: 'strict', secrets: true, allDeletes: false, ...more })
  let found = ask(command)
  // It names one thing only, and the owner should not read of a key alone when a deletion comes after it.
  if (found?.startsWith('secret.')) { rules.push(found); found = ask(command, { secrets: false }) }
  // Its own settings lie in the home folder: whoever deletes that hears of the home folder.
  if (found === 'guard.policy-config') found = ask(`bash -c '${command.replaceAll('\'', '\'\\\'\'')}'`, { secrets: false }) ?? found
  // Inside the folder it lets anything be deleted, but the owner's own files are there too. In the home folder itself the first look has said so.
  const bare = withoutRemade(command)
  if (!found) found = ask(bare, { secrets: false, allDeletes: true })
  if (found) rules.push(found)
  const rows: Row[] = []
  let unread = false
  for (const id of rules) {
    const [, label, value] = WORDS.find(([sign]) => sign.test(id)) ?? [null, LOST, GENERAL]
    if (label && value) rows.push({ label, value })
    else unread = true
  }
  if (!rows.some((r) => r.label === LOST)) {
    const value = more(bare, unread)
    if (value) rows.push({ label: LOST, value })
  }
  return rows.length || !unread ? rows : [CANNOT]
}

/** Commands one after the other; a quote is never cut. */
const PARTS = /(?:'[^']*'|"(?:[^"\\]|\\.)*"|\\[\s\S]|[^;&|\n'"\\])+/g
const PARTS_MAX = 8

function look(command: string, folder: string): Row[] {
  const rows = readOne(command, folder)
  if (rows.length && !command.includes('<<')) {
    // A small loss must not stand there alone when a big one comes after it.
    const parts = (command.match(PARTS) ?? []).map((p) => p.trim()).filter(Boolean)
    if (parts.length > 1) for (const part of parts.slice(0, PARTS_MAX)) rows.push(...readOne(part, folder))
  }
  const said = (label: string): Row[] => {
    const values = [...new Set(rows.filter((r) => r.label === label).map((r) => r.value))]
    return values.length ? [{ label, value: values.join(' ') }] : []
  }
  const found = [...said(LOST), ...said(WATCH)]
  return found.length ? found : said(UNCHECKED)
}

/** The warnings for the card of this command, for the app and the phone alike; none for an ordinary one. Never throws. */
export function dangers(command: string, folder: string): Row[] {
  try { return look(command, folder) } catch { return [CANNOT] }
}
