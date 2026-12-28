// The sentences of the warnings on a command's card, the gravest first: in this order they stand on it, and what does not fit is left
// out from the end. `stops`: before such a command an agent, too, has to ask its owner (danger-check.ts).
import { LOST, WATCH } from '../../approvals'

export interface Sentence { label: string; value: string; stops: boolean }
/** ordinary: everyday work for an agent, a named file or two of its project that are no key and no database: a warning on BLUE's card, no
 *  question of the agent. Whatever goes further has a sentence of its own (danger-rules.ts, plainly()). */
const lost = (value: string, ordinary = false): Sentence => ({ label: LOST, value, stops: !ordinary })
const watch = (value: string, stops = false): Sentence => ({ label: WATCH, value, stops })

export const SAYS = {
  root: lost('A saját mappádat vagy az egész gépet törli, mindennel, ami benne van.'),
  disk: lost('Lemezt, partíciót vagy lemezképet ír felül vagy formáz: ami rajta volt, elvész.'),
  system: lost('A rendszer egyik mappáját törli: utána a gép vagy a programjai nem biztos, hogy működnek.'),
  rights: lost('A saját mappád, a rendszer vagy az egész gép jogosultságait írja át: utána programok vagy a belépés is elromolhat, és a korábbi jogokat semmi nem őrzi meg.'),
  history: lost('A git saját fájljait törli vagy írja át: a projekt egész előélete elveszhet.'),
  host: lost('Egy másik gépen töröl vagy ír felül valamit, és lehet, hogy azt ott sem lehet visszahozni.'),
  box: lost('Egy konténerben töröl vagy ír felül valamit, és lehet, hogy azt nem lehet visszahozni.'),
  data: lost('Adatokat töröl egy adatbázisból.'),
  shape: lost('Átírja egy adatbázis szerkezetét, és közben adatot is törölhet belőle.'),
  remote: lost('Távoli rendszerből töröl, nem csak a gépedről.'),
  docker: lost('Törli a Docker tárolt adatait, például egy adatbázis tartalmát.'),
  rewrite: lost('Átírja a projekt egész előéletét: a régi commitok elveszhetnek.'),
  push: lost('Felülírja, ami a távoli tárolóban (például a GitHubon) van: az ottani munka elveszhet.'),
  unpush: lost('Ágat vagy címkét töröl a távoli tárolóból (például a GitHubról).'),
  reset: lost('Eldobja a még nem commitolt módosításokat, és korábbi állapotba teszi vissza a fájlokat.'),
  restoreAll: lost('Eldobja a még nem commitolt módosításokat, és ez egyszerre sok fájlt vagy fontos adatot is érinthet.'),
  restore: lost('Eldobja a még nem commitolt módosításokat az érintett fájlokban.', true),
  clean: lost('Törli azokat a fájlokat, amelyeket a git még nem követ.'),
  gitRmAll: lost('Egyszerre sok fájlt vagy fontos adatot törölhet a projektből: csak az marad meg belőle, amit már commitoltál.'),
  gitRm: lost('Törli a fájlokat a mappából, a nem commitolt módosításaikkal együtt.', true),
  branch: lost('Akkor is törli az ágat, ha a rajta lévő munka még nincs beolvasztva.'),
  moved: lost('Máshová teszi át az ágat: ami csak rajta volt meg, elveszhet.'),
  stash: lost('Törli a félretett (stash) módosításokat.'),
  worktree: lost('Törli a munkafát, a nem commitolt módosításokkal együtt.'),
  reflog: lost('Törli a git naplóját, amelyből az elveszett munkát vissza lehetne hozni.'),
  abort: lost('Félbehagyja a megkezdett egyesítést (merge, rebase vagy hasonló), és eldobja, amit közben javítottál benne.', true),
  tag: lost('Címkét töröl a gitből.', true),
  shred: lost('Úgy semmisíti meg a fájlokat, hogy semmivel nem lehet visszahozni őket.'),
  all: lost('Mindent töröl a megadott helyen, a lomtárba sem kerül.'),
  some: lost('Töröl, de előre nem látszik, hogy pontosan mit.'),
  find: lost('Egyszerre több fájlt töröl, a lomtárba sem kerülnek.'),
  sync: lost('A célmappából törli mindazt, ami a forrásban nincs meg.'),
  farSync: lost('A másik gép célmappájából törli mindazt, ami a forrásban nincs meg.'),
  program: lost('Egy kis program fájlokat töröl vele, a lomtárba sem kerülnek.'),
  timers: lost('Törli az összes időzített feladatodat a gépről.'),
  bin: lost('Kiüríti a lomtárat.'),
  empties: lost('Kiüríti a fájlt: a mostani tartalma elvész.'),
  cutsKept: lost('Levágja egy fájl tartalmát: ami kimarad belőle, elvész.'),
  cuts: lost('Levágja egy fájl tartalmát: ami kimarad belőle, elvész.', true),
  kept: lost('Olyan fájlt töröl, amelyben kulcs, belépési adat vagy adatbázis szokott lenni; a lomtárba sem kerül.'),
  files: lost('Egyszerre több fájlt is törölhet, a lomtárba sem kerülnek.'),
  outside: lost('Fájlt töröl, de nem a mostani projektből; a lomtárba sem kerül.'),
  file: lost('Fájlt töröl, a lomtárba sem kerül.', true),
  purge: lost('Programot távolít el a gépről, a beállításaival együtt.'),
  publish: lost('Kiad egy csomagot a csomagtárba: onnan később csak korlátozottan vagy egyáltalán nem vonható vissza.'),
  user: lost('Felhasználót töröl a gépről.'),
  killAll: lost('Minden futó programodat leállítja: ami nincs elmentve, elvész.'),
  general: lost('Törölhet vagy felülírhat valamit, és lehet, hogy azt utólag nem lehet visszahozni.'),
  opens: watch('Hozzáférést nyithat a gépedhez egy másik gépről.', true),
  fetched: watch('Az internetről letöltött programot futtat, amelyet előtte senki sem nézett meg.', true),
  secret: watch('Titkos adathoz nyúl: olyan fájlhoz vagy címhez, amelyben kulcs vagy belépési adat szokott lenni.'),
  sends: watch('Adatot küld ki a gépedről egy külső címre.', true),
  copies: watch('Fájlt másol a gépedről egy másik gépre.', true),
  unseen: watch('Menet közben letöltött vagy összerakott parancsot futtat, ezért előre nem látszik, mit csinál.'),
  over: watch('Felülír egy meglévő fájlt: a mostani tartalma elvész.'),
  swaps: watch('Lecseréli az összes időzített feladatodat a gépen.'),
  removes: watch('Programot távolít el a gépről.'),
  service: watch('Leállít vagy kikapcsol egy szolgáltatást a gépen.'),
  power: watch('Leállítja vagy újraindítja a gépet, és vele minden futó programot és ügynököt.')
} satisfies Record<string, Sentence>
export type Says = keyof typeof SAYS
export const GRAVITY = Object.keys(SAYS) as Says[]

/** Before these an agent asks even when the owner lets BLUE lead without asking („Kérdezés nélkül irányíthat”): what is lost here is the
 *  computer, a database, another machine, the past of a project, a key, or what others see already; and whatever leaves the computer (owner, 2026-12-28). */
export const GRAVE: ReadonlySet<Says> = new Set<Says>(['root', 'disk', 'system', 'rights', 'history', 'host', 'data', 'shape', 'remote', 'docker', 'rewrite', 'push', 'unpush', 'shred', 'kept', 'publish', 'user', 'opens', 'fetched', 'sends', 'copies', 'farSync'])

/** Nothing was found, and not everything could be looked at. */
export const CANNOT = 'Nem tudtam ellenőrizni, hogy töröl vagy felülír-e valamit.'
/** Beside what was found. */
export const NOT_ALL = 'A parancs többi részét nem tudtam teljesen ellenőrizni.'
export const MORE = 'És még mást is.'
