// The ready levels of what BLUE may do. A level is no setting of its own: it is a known state of the switches that are
// there anyway, so an update changes nobody's, and the level shown is always what the switches say. Pure, for the app and its page.
import type { BlueState } from './types'

export const LEVELS = ['look', 'ask', 'free', 'pilot'] as const
export type BlueLevel = (typeof LEVELS)[number]
export type Switches = Pick<BlueState, 'looksOnly' | 'machine' | 'machineFree' | 'machineTerminal' | 'machineAuto' | 'machineAccounts' | 'machineAnswers' | 'machinePhone' | 'machinePhoneWords' | 'machinePhonePicks'>

const OFF: Switches = { looksOnly: false, machine: false, machineFree: false, machineTerminal: false, machineAuto: false, machineAccounts: false, machineAnswers: false, machinePhone: false, machinePhoneWords: false, machinePhonePicks: false }
export const LEVEL_SWITCHES: Readonly<Record<BlueLevel, Switches>> = {
  look: { ...OFF, looksOnly: true },
  // What a new user has.
  ask: OFF,
  free: { ...OFF, machine: true, machineFree: true },
  pilot: { ...OFF, machine: true, machineFree: true, machineAuto: true, machineTerminal: true }
}
export const isLevel = (v: unknown): v is BlueLevel => LEVELS.some((l) => l === v)
const KEYS = Object.keys(OFF) as (keyof Switches)[]
/** Null: „Egyéni”, the switches fit none. */
export const levelOf = (s: Switches): BlueLevel | null => LEVELS.find((l) => KEYS.every((k) => s[k] === LEVEL_SWITCHES[l][k])) ?? null

export const LEVEL_WORD: Record<BlueLevel, string> = { look: 'Csak néz', ask: 'Kérdez', free: 'Önálló', pilot: 'Autopilot' }
export const LEVEL_ABOUT: Record<BlueLevel, string> = {
  look: 'Megnézi a webshopodat és a Hasznót, válaszol és javasol. Semmin nem változtat.',
  ask: 'A webshopod vázlatába dolgozik a csapatával, minden máshoz az igenedet kéri. A géped többi ügynökéhez nem fér hozzá. Új felhasználónál ez van beállítva.',
  free: 'A géped többi ügynökét is vezeti: kérdezés nélkül indít, megállít és üzen, amíg az visszavonható, és vázlat marad.',
  pilot: 'Önállóan vezeti az ügynököket, és a terminálban is végrehajthat ellenőrzött parancsokat. Ha kevés a memória, újra ellenőrzi, és felajánlhatja a Claude felhőt. Oda csak a jóváhagyásoddal küld feladatot.'
}
export const CUSTOM_WORD = 'Egyéni'
export const CUSTOM_ABOUT = 'A kapcsolóid most egyik szinttel sem egyeznek meg pontosan.'
/** True on every level; needs-owner.ts keeps it. */
export const ALWAYS_ASKED = 'Minden szinten külön megkérdez, mielőtt közzétenne, fizetne vagy kreditet költene, vevőnek vagy beszállítónak írna, törölne, rendeléshez nyúlna, vagy kódot töltene fel és olvasztana be. Egy kivétel van: a „Javítás BLUE-val” gomb egy egyszerű linkjavítást kérdés nélkül is beolvaszthat, ha minden ellenőrzése zöld. Az ügynököknek szánt feladatokban és üzenetekben ezt a szavakról ismeri fel: ez biztonsági háló, nem garancia.'
export const STAYS = 'Nem változik: a telefonos elérés, a reggeli átnézés, a kis ablak, az időzített feladataid és a „többé ne kérdezd” engedélyeid.'

/** „Automata mód” in full, the same words wherever the owner says yes to it: what goes without them, what never does, and what it cannot see. */
export const AUTO_FREE = 'Lefuttatja azt a parancsot, amelyet az app teljesen végignézett, és nem talált benne semmit, ami a te döntésed. A többi ügynöknek az ilyen parancsra egyszeri igent ad, akkor is, ha BLUE épp nem dolgozik, felel a hétköznapi kérdésükre, és nemet is mondhat nekik. Ügynököt indít, megállít, szüneteltet és bezár, és üzen nekik.'
export const AUTO_WHEN = 'Saját parancsot csak akkor futtat, ha a „Terminált is használhat” is be van kapcsolva, és ami így indult, azt 30 perc után leállítja. Telefonos feladatnál csak akkor nem kérdez, ha a „Telefonról is irányíthatja a gépet” is be van kapcsolva.'
export const AUTO_ASKED = 'Törlés (a build, a letöltött csomagok és egy-egy ideiglenes fájl kivételével), kód feltöltése, beolvasztás a mainbe, közzététel, pénz és kredit, rendelés, levél, kulcsok, telepítés és letöltés, módosítás a Hasznóban, és minden, amit az app nem ismer vagy nem tudott végignézni.'
export const AUTO_LIMIT = 'Egy projekt tesztjei és buildje a projekt saját kódját futtatják, amelyet az ügynök talán épp most írt, akár egy másik ágon vagy munkafában: abba az app nem lát bele.'

/** Named as in the settings below them. */
const ROWS: readonly { key: keyof Switches; name: string; on: string; off: string }[] = [
  { key: 'looksOnly', name: 'Csak nézhet', on: 'Vázlatot sem ment, csapatot nem indít, és módosítást sem kér. Az időzített feladatai is csak körülnéznek.', off: 'A webshop vázlatába dolgozhat, csapatot indíthat, és módosítást kérhet tőled.' },
  { key: 'machine', name: 'Egész gép', on: 'Látja a géped Claude- és Codex-paneleit, üzenhet nekik, és újat indíthat.', off: 'A géped többi ügynökét nem látja, és nem éri el.' },
  { key: 'machineFree', name: 'Kérdezés nélkül irányíthat', on: 'Magától indít külön munkafában, megállít és üzen. Skillnél, telefonos üzenet, bolti adat és terv után így is kérdez. Az ügynökök is csak a legsúlyosabb parancsok előtt állnak meg, és mielőtt curl, wget, scp vagy rsync paranccsal adatot küldenek ki.', off: 'Minden indítást, megállítást és üzenetet te hagysz jóvá.' },
  { key: 'machineTerminal', name: 'Terminált is használhat', on: 'Látja a terminálablakaidat, és parancsot kérhet. Mindegyiket te hagyod jóvá, hacsak az Automata mód át nem engedi.', off: 'A terminálablakaidat nem látja, parancsot nem kérhet.' },
  { key: 'machineAuto', name: 'Automata mód', on: `Kérdezés nélkül: ${AUTO_FREE} ${AUTO_WHEN} Mindig megkérdez: ${AUTO_ASKED} ${AUTO_LIMIT}`, off: 'Minden parancsot és engedélykérést te hagysz jóvá.' },
  { key: 'machineAccounts', name: 'Másik Claude-fiókodat is használhatja', on: 'Ha fogytán a keret, kérdezés nélkül másik fiókoddal indít.', off: 'Másik fiókodhoz a te igened kell.' },
  { key: 'machineAnswers', name: 'Válaszol az ügynökök kérdéseire', on: 'Egy perc után helyetted felel, a céljaid szerint.', off: 'Az ügynökeid kérdései rád várnak.' },
  { key: 'machinePhone', name: 'Telefonról is irányíthatja a gépet', on: 'A telefonos üzeneteid után is látja és vezeti a gépedet.', off: 'Telefonos üzenet után a gépedhez nem nyúl.' },
  { key: 'machinePhoneWords', name: 'A telefonon BLUE válaszai is olvashatók', on: 'A telefonodon is látszik, amit a gépeden dolgozott.', off: 'Amit a gépeden dolgozott, csak itt látszik.' },
  { key: 'machinePhonePicks', name: 'Telefonról engedélyt is adhatok', on: 'A többi ügynök engedélykérésére a telefonodról is válaszolhatsz.', off: 'A többi ügynök engedélykérésére csak a gépnél válaszolhatsz.' }
]
/** more: BLUE may do more by it than now. */
export interface LevelRow { key: keyof Switches; name: string; on: boolean; text: string; changes: boolean; more: boolean }
/** Every switch as the level sets it, in plain words. */
export const rowsOf = (now: Switches, level: BlueLevel): LevelRow[] => ROWS.map(({ key, name, on, off }) => {
  const next = LEVEL_SWITCHES[level][key], changes = now[key] !== next
  return { key, name, on: next, text: next ? on : off, changes, more: changes && next === (key !== 'looksOnly') }
})
/** One switch alone, turned on: for the second yes to it. */
export const rowOn = (key: keyof Switches): LevelRow[] => ROWS.filter((r) => r.key === key).map(({ name, on }) => ({ key, name, on: true, text: on, changes: true, more: true }))
/** One thing more is enough: then a second yes is asked, whatever else the level takes away. */
export const raises = (now: Switches, level: BlueLevel): boolean => rowsOf(now, level).some((r) => r.more)
export const switchesOf = (s: Switches): Switches => ({ looksOnly: s.looksOnly, machine: s.machine, machineFree: s.machineFree, machineTerminal: s.machineTerminal, machineAuto: s.machineAuto, machineAccounts: s.machineAccounts, machineAnswers: s.machineAnswers, machinePhone: s.machinePhone, machinePhoneWords: s.machinePhoneWords, machinePhonePicks: s.machinePhonePicks })
