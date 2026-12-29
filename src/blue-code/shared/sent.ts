// Why something the owner allowed at another agent did not happen, in words that may go to the phone: no title, no path and
// nothing from a screen. The errors themselves keep their own text, for BLUE and the log.
export type Why = 'gone' | 'question' | 'scrolls' | 'idle' | 'changed' | 'again' | 'works' | 'unseen' | 'left' | 'unsure' | 'mailed' | 'stopped' | 'browser'
  /* Of a stop at an open request. */ | 'asking' | 'waits' | 'other' | 'leaves' | 'stands' | 'next' | 'blind'
  /* Of a start, a command or a merge. */ | 'folder' | 'tmux' | 'program' | 'asks' | 'many' | 'room' | 'pull' | 'script' | 'payer'

const MESSAGE: Partial<Record<Why, string>> = {
  gone: 'Az az ügynök már nem fut, így az üzenet nem ment el.',
  question: 'Az az ügynök épp kérdez valamit, ezért az üzenet nem ment el. Előbb arra válaszolj, utána próbáld újra.',
  unseen: 'A gép most nem éri el azt az ablakot, ezért az üzenet nem ment el. Próbáld újra egy perc múlva.',
  left: 'Az üzenet elküldetlenül ott maradhatott az ügynök beviteli sorában. Nézd meg a gépnél; az app nem küldi el újra.',
  unsure: 'Nem biztos, hogy az üzenet odaért. Nézd meg a gépnél; az app nem küldi el újra.',
  mailed: 'Nem biztos, hogy az üzenet odaért. A következő lépésénél még megkaphatja, ne küldd újra.',
  stopped: 'Közben leállt a munka, így az üzenet nem ment el.',
  browser: 'Az ügynök-böngésző nem érhető el a gépen, így az üzenet nem ment el.'
}
const ACT: Partial<Record<Why, string>> = {
  gone: 'Az az ügynök már nem fut, így nem történt semmi.',
  scrolls: 'Valaki épp görget abban az ablakban, ezért nem történt semmi. Próbáld újra egy perc múlva.',
  idle: 'Az az ügynök most nem dolgozik, így nincs mit megállítani.',
  changed: 'Az a kérdés már nincs a képernyőn, így az app nem válaszolt rá.',
  again: 'A Claude Code előbb figyelmeztetett valamire, ezért még nem történt semmi. Nézd meg a beszélgetésében.',
  works: 'Az az ügynök még dolgozik, ezért az ablaka nyitva maradt. Előbb állítsd meg.',
  unseen: 'A gép most nem éri el azt az ablakot, ezért nem történt semmi. Próbáld újra egy perc múlva.',
  unsure: 'Nem biztos, hogy sikerült. Nézd meg a gépnél.',
  stopped: 'Közben leállt a munka, így nem történt semmi.',
  browser: 'Az ügynök-böngésző nem érhető el a gépen, így nem történt semmi.',
  asking: 'Az az ügynök közben engedélyt vagy választ kér, ezért az app nem nyomott meg semmit.',
  waits: 'Az az ügynök már befejezte, amit csinált, és a válaszodra vár, így nincs mit megállítani.',
  other: 'Az a kérés közben eltűnt vagy megváltozott, ezért az app nem nyomott meg semmit.',
  leaves: 'Ezt a kérést az app nem tudja biztonságosan elutasítani, ezért nem nyomott meg semmit. Válaszolj rá a gépnél.',
  stands: 'Az elutasítás elment, de a kérés továbbra is nyitva van. Nézd meg a gépnél.',
  next: 'A kérést az app elutasította, de az ügynök rögtön egy másikat nyitott. Nézd meg a gépnél.',
  blind: 'Az elutasítás elment, de utána nem látszott, mi lett a kéréssel. Nézd meg a gépnél.',
  folder: 'Abban a mappában nem indulhat el: a saját könyvtáradon belüli, létező mappa kell, ami nem rejtett és nem link.',
  tmux: 'A gépen nem fut a tmux, ezért nem indult el semmi. Indítsd el a gépnél, utána próbáld újra.',
  program: 'A programja nem indult el, vagy azonnal leállt. Nézd meg a gépnél, telepítve van-e.',
  asks: 'Az új ügynök előbb kérdez valamit, ezért nem kapta meg a feladatát. Válaszolj neki a gépnél.',
  many: 'Már túl sok fut egyszerre abból, amit BLUE indított, ezért nem indult el. Előbb zárj be egyet.',
  room: 'Most nem indulhat új ügynök: kevés a szabad memória, vagy elfogyott az előfizetés kerete.',
  pull: 'A pull request közben megváltozott, vagy most nem olvasztható be, ezért nem történt semmi.',
  script: 'A parancs egy fájlból futna, és az megváltozott, mióta a kérést láttad, ezért nem futott le. Ha még kell, BLUE újra megkérdez.',
  payer: 'Közben átállítottad, kinek a Claude-jával dolgozzon BLUE, ezért nem indult el semmi. Ha még kell, BLUE újra megkérdez.'
}
/** Certain that nothing was typed or pressed, and it may work soon: the ask stays open, so that it can be allowed again. */
const OPEN: ReadonlySet<Why> = new Set<Why>(['question', 'scrolls', 'unseen'])

/** The error with its reason; one that has a reason keeps it. */
export function because<E extends Error>(why: Why, err: E): E & { why: Why } {
  return whyOf(err) ? err as E & { why: Why } : Object.assign(err, { why })
}
/** For .catch(): whatever failed there has this reason. */
export const as = (why: Why) => (err: unknown): never => { throw because(why, err instanceof Error ? err : new Error(String(err))) }
export const whyOf = (err: unknown): Why | null => {
  const why = err instanceof Error ? (err as Error & { why?: unknown }).why : null
  return typeof why === 'string' && (Object.hasOwn(MESSAGE, why) || Object.hasOwn(ACT, why)) ? why as Why : null
}
export const staysOpen = (err: unknown): boolean => { const why = whyOf(err); return why !== null && OPEN.has(why) }
/** For what is not on a list. missed: the places that gave no answer (Machine.list); it may be there all the same.
 *  workers: it may also be an fcc-worker, else only the panels count. */
export const orUnseen = (missed: ReadonlySet<string>, words: string, kind: 'message' | 'act', workers = false): string =>
  [...missed].some((place) => workers || place !== FCC) ? (kind === 'message' ? MESSAGE : ACT).unseen! : words
export const FCC = 'fcc-worker'
/** A title as the end of a sentence: a question keeps its own mark. */
export const ended = (title: string): string => /[.?!…]$/.test(title) ? title : `${title}.`
/** null: the reason is not known. */
export const reasonOf = (err: unknown, kind: 'message' | 'act'): string | null => { const why = whyOf(err); return (why && (kind === 'message' ? MESSAGE : ACT)[why]) ?? null }
