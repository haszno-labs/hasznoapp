// What can be typed here besides words for BLUE: the list under the text box, and /help.
import { askedFor, commandsFor } from '../workspace/renderer/blue/slash-menu'
import type { BlueCommand } from '../workspace/types'
import { MEANING } from './swarm'
import { bold, cyan, dim, fit, width, wrap } from './text'

/** hint: what it needs behind it. */
export type Command = BlueCommand & { what: string }
export const COMMANDS: Command[] = ([
  ['claude', 'új Claude-ügynök ebben a mappában', 'feladat'], ['plan', 'terv, szétosztva az ügynökök között', 'cél'], ['agents', 'az összes ügynök'], ['agent', 'Alt+1…9: követés, Alt+0: vissza BLUE-hoz', 'szám'],
  ['login', 'belépés a Claude Code-ba vagy a Codexbe'],
  ['valtozasok', 'mi változott itt, és melyik pull requestben'], ['tokenek', 'ki mennyi tokent használt eddig'], ['korabbi', 'a korábbi beszélgetéseid'], ['modell', 'melyik Claude, és mennyit gondolkodjon'],
  ['teszt', 'a projekt tesztje, vagy a megadott parancs'], ['code', 'BLUE maga szerkeszt, jóváhagyással', 'feladat'], ['search', 'fájlnév és szöveg keresése', 'szöveg'], ['resume', 'régi beszélgetés folytatása: szám, majd feladat', 'szám'],
  ['continue', 'egy ügynök megnyitása folytató üzenettel', 'szám'], ['stop', 'BLUE és a csapata leáll'], ['undo', 'BLUE utolsó szerkesztésének visszavonása'], ['clear', 'törli a képernyőt, a beszélgetés megmarad'],
  ['help', 'mit tudok itt'], ['tree', 'ki kinek dolgozik, és mit csinál (ki/be)'], ['tools', 'Ctrl+O: BLUE lépéseinek részletei'], ['split', 'változások régi és új oszlopban'],
  ['checkpoint', 'mentési pont, ide később visszaállhatsz', 'név'], ['restore', 'vissza egy mentési ponthoz, lépésenként jóváhagyva', 'név'], ['compact', 'a beszélgetés kivonata a beviteli sorba'], ['memory', 'e mappa utolsó /code munkája; feladattal folytatja'],
  ['worktree', 'külön mappa és ág az új munkának', 'nev'], ['gx', 'GitGuardex állapot'], ['ship', 'pull request és átnézés kérése, beolvasztás nélkül'], ['fix', 'felhős teszt, hibánál feladatot ír; --auto: el is küldi', 'parancs'],
  ['phone', 'telefonos elérés: állapot, on vagy off'], ['detach', 'Ctrl+V-vel csatolt kép levétele'], ['history', 'keresés az előzményben'], ['model', 'automatikus választás: /model auto'], ['exit', 'kilépés (BLUE tovább dolgozik)']
] as [string, string, string?][]).map(([name, what, hint]) => ({ name, what, ...(hint ? { hint } : {}), from: 'command' }))
const COUNTS = `Munka közben a legutóbbi üzeneted óta elhasznált tokeneket látod, alul az egész beszélgetését, BLUE minden ügynökével együtt. Minden modellhívás után nő. ${MEANING} Az ügynökök sorában minden az egész beszélgetésre szól, a munkaidejük is; a hívás ott eszközhívás: parancs, olvasás, keresés. Ami visszafelé számol: a kontextusból és a Claude-keretedből megmaradt rész. Amit egyik program sem jegyzett fel, az „nem ismert”, nem nulla.`
const KEYS: [string, string][] = [
  ['Ctrl+O', 'eszközrészletek'], ['Ctrl+V', 'kép csatolása egy üzenethez'],
  ['Alt+1…9', 'ügynök követése'], ['Alt+0', 'vissza BLUE-hoz'],
  ['Enter', 'küldés'], ['Tab', 'BLUE javaslata a sorba kerül'], ['Alt+Enter', 'új sor (vagy \\ és Enter)'], ['@', 'egy fájl neve ebből a mappából'], ['↑ ↓', 'korábbi üzeneteid'], ['2× Esc', 'BLUE és a csapata leáll'],
  ['/', 'a BLUE Code parancsai'], ['!parancs', 'bármilyen parancs, itt helyben'], ['Ctrl+L', 'a képernyő újrarajzolása'], ['2× Ctrl+C', 'kilépés (BLUE tovább dolgozik)']
]

/** What the typed text may become, as in the app's own list. */
const MENU = COMMANDS.filter(c => c.name !== 'history' && c.name !== 'model')
export const matching = (text: string, all = COMMANDS): Command[] => { const asked = askedFor(text); return asked === null ? [] : commandsFor(all, asked) as Command[] }
export const menuChoices = (text: string): Command[] => matching(text, MENU)
/** The command is there, what it needs is not yet. */
export const lacking = (text: string): Command | undefined => COMMANDS.find((c) => c.hint && text === `/${c.name} `)

const call = (c: Command): string => `/${c.name}${c.hint ? ` ${c.hint}` : ''}`
const pairs = (list: [string, string][], columns: number, at = -1): string[] => {
  const wide = Math.max(...list.map(([a]) => width(a)))
  return list.map(([a, b], i) => {
    const name = fit(a, columns - 3), left = columns - 2 - wide - 2, own = i === at
    return `${own ? cyan('▸') : ' '} ${own ? bold(cyan(name)) : cyan(name)}${left > 5 ? ' '.repeat(wide - width(name) + 2) + (own ? fit(b, left) : dim(fit(b, left))) : ''}`
  })
}
export function menuRows(list: Command[], at: number, columns: number, most: number): string[] {
  if (!list.length || most < 1) return []
  const from = Math.max(0, Math.min(at - (most >> 1), list.length - most))
  return pairs(list.map((c) => [call(c), c.what]), columns, at).slice(from, from + most)
}
export function keyRows(columns: number, most: number): string[] {
  const half = KEYS.length / 2, one = Math.floor((columns - 2) / 2)
  if (columns < 90) return pairs(KEYS, columns).slice(0, Math.max(0, most))
  const left = pairs(KEYS.slice(0, half), one), right = pairs(KEYS.slice(half), one)
  return left.map((r, i) => `${r}${' '.repeat(Math.max(0, one + 2 - width(r)))}${right[i]}`).slice(0, Math.max(0, most))
}
/** On a narrow screen what a command does stands under it. */
export function helpRows(columns: number): string[] {
  const list = (all: [string, string][]): string[] => columns < 56 ? all.flatMap(([a, b]) => [cyan(fit(a, columns)), ...wrap(b, columns - 2).map((x) => `  ${dim(x)}`)]) : pairs(all, columns)
  return [...wrap('Írd le, mit szeretnél, és Enter. BLUE a gépeden dolgozik, és ügynököket is nyit hozzá.', columns), '', bold('Parancsok'), ...list(COMMANDS.map((c) => [call(c), c.what])), '', bold('Billentyűk'), ...list(KEYS), '', bold('Számláló'), ...wrap(COUNTS, columns).map(dim), '', bold('Téma'), ...wrap('Indításkor HASZNO_BLUE_THEME=codex blue · blue, codex, claude, midnight, dark, light', columns)]
}
