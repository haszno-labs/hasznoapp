// Texts and small rules of BLUE's page; no React here.
import { madeDrafts } from '../../timed-drafts'
import type { BlueAgentState, BlueMessage, BlueRun, BlueState, BlueSuggestion, KeyTrouble, PhoneLink } from '../../types'

export const hasChanges = (run: BlueRun): boolean => !!run.draft?.after && run.draft.after !== run.draft.before
/** How an ended run stands. What was drafted while nobody was there still waits for the owner's look. */
export const outcome = (run: BlueRun): string =>
  madeDrafts(run) && !run.draft?.undone ? run.state === 'finished' ? 'Vázlat kész, nézd át' : 'Félbemaradt vázlat, nézd át' : run.state === 'finished' ? 'Kész' : 'Leállítva'

/** One request and what followed it. steps: the team's own talk and saves; answers: what was said to the owner. */
export interface Turn { ask: BlueMessage | null; steps: BlueMessage[]; answers: BlueMessage[] }
export function turns(messages: BlueMessage[]): Turn[] {
  const out: Turn[] = []
  for (const m of messages) {
    const asks = m.kind === 'message' && m.to === 'blue' && (m.from === 'owner' || m.from === 'machine')
    if (asks || !out.length) out.push({ ask: asks ? m : null, steps: [], answers: [] })
    if (!asks) out[out.length - 1][m.kind === 'message' && m.to === 'owner' ? 'answers' : 'steps'].push(m)
  }
  return out
}

/** "dec. 24." in local time. */
export function day(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('hu', { month: 'short', day: 'numeric' })
}

export const STATE_LABEL: Record<BlueAgentState, string> = { working: 'Dolgozik', waiting: 'Rád vár', done: 'Kész', blocked: 'Elakadt', idle: 'Várakozik', stopped: 'Leállt' }
export const STATE_DOT: Record<BlueAgentState, string> = {
  working: 'bg-busy motion-safe:animate-pulse', waiting: 'bg-claude', done: 'bg-ok', blocked: 'bg-destructive', idle: 'bg-muted-foreground', stopped: 'bg-accent'
}

export const PHONE_LINK: Record<PhoneLink, string> = {
  off: 'Kikapcsolva', connecting: 'Kapcsolódás…', connected: 'Kapcsolódva', other: 'Most egy másik gép van összekötve a fiókoddal; percenként újrapróbáljuk.',
  nokey: 'Nincs módosítási jogú Haszno-kulcs.', refused: 'A Haszno elutasította a kapcsolatot.', offline: 'Nincs hálózat vagy a haszno.com nem válaszol; újrapróbáljuk.'
}

export const keptOrNot = (s: BlueState): string => s.keyForgets
  ? 'A korábbi kulcsról nem derült ki, kié volt, ezért BLUE korábbi jegyzetei, szabályai, időzített feladatai és futásai az új kulccsal nem jelennek meg. A fájljaik a gépen maradnak.'
  : 'Ha ugyanazzal a fiókkal kötöd össze, BLUE jegyzetei és időzített feladatai megmaradnak.'

/** Said in the settings while a key is still there; the rest is on the first screen. */
export const KEY_TROUBLE: Partial<Record<KeyTrouble, string>> = {
  again: 'A Haszno új összekötést kér ehhez a géphez. A mostani kulcs addig megmarad.',
  unsure: 'A Haszno elutasította a gép kulcsát, de nem mondta meg, miért. Az app magától újrapróbálja; ha nem akarsz várni, kösd össze újra.'
}

export const pageName = (page: string): string => page === 'home' ? 'főoldal' : page

/** The pages a run worked on; brand and menu show on the home page. */
export function changedPages(run: BlueRun): string[] {
  const pages = run.messages.filter((m) => m.kind === 'save').map((m) => /^[a-z0-9][a-z0-9-]*$/.test(m.text) ? m.text : 'home')
  return pages.length ? [...new Set(pages)] : ['home']
}

export function whoName(run: BlueRun, id: string): string {
  if (id === 'owner') return 'Te'
  if (id === 'app') return 'Haszno app'
  if (id === 'blue') return 'BLUE'
  if (id === 'machine') return 'más ügynök a gépen'
  return run.agents.find((a) => a.id === id)?.name ?? 'Ügynök'
}

export interface Need { title: string; text: string; copy?: string; connect?: string }
/** What is still missing before BLUE can start; one thing at a time, in the order it must be done. */
export function missing(s: BlueState): Need | null {
  if (!s.supported) return { title: 'Windowson még nem megy', text: 'BLUE csapata tmux-panelekben dolgozik, ez egyelőre Linuxon és macOS-en érhető el.' }
  if (!s.tmux) return { title: 'Hiányzik a tmux', text: 'Ez nyitja a paneleket. Linuxon ezzel telepítheted, macOS-en: brew install tmux.', copy: 'sudo apt install tmux' }
  if (!s.claude) return { title: 'Hiányzik a Claude Code', text: 'BLUE és a csapata a saját Claude-előfizetéseddel dolgozik.', copy: 'curl -fsSL https://claude.ai/install.sh | bash' }
  if (s.access === 'none' && s.keyTrouble === 'revoked') return { title: 'Kösd össze újra a Haszno-fiókoddal', text: 'A Haszno visszavonta ennek a gépnek a kulcsát: megváltozott a jelszavad, vagy leválasztottad a gépet. ' + keptOrNot(s), connect: 'Összekötés újra' }
  if (s.access === 'none' && s.keyTrouble === 'unreadable') return { title: 'A Haszno-kulcs nem olvasható', text: 'A rendszer kulcstartója nem adja ki. Oldd fel a kulcstartót, és nyisd meg újra ezt az oldalt. Ha így sem megy, kösd össze újra: a mostani kulcsfájlt az app félreteszi, ha a rendszer engedi. ' + keptOrNot(s), connect: 'Összekötés újra' }
  if (s.access === 'none') return { title: 'Kösd össze a Haszno-fiókoddal', text: 'BLUE így éri el a webshopod. A kulcs ezen a gépen, titkosítva marad, az ügynökök nem látják.', connect: 'Összekötés' }
  if (s.access === 'read') return { title: 'Írási jog kell hozzá', text: 'A mostani kulcs csak olvas. BLUE írási joggal vázlatot tud menteni, közzétenni azzal sem tud.', connect: 'Írási jog megadása' }
  return null
}

export type TodayItem = { kind: 'waiting' } | { kind: 'phone' } | { kind: 'suggestion'; suggestion: BlueSuggestion } | { kind: 'last'; run: BlueRun }
const TODAY_MAX = 4
/** "Ma" on the first screen: only what is known, what needs the owner first. more: the suggestions that did not fit. */
export function today(s: BlueState, waiting: number): { items: TodayItem[]; more: BlueSuggestion[] } {
  const first: TodayItem[] = []
  if (waiting > 0) first.push({ kind: 'waiting' })
  if (s.phone.on && s.phone.link !== 'connected') first.push({ kind: 'phone' })
  const run = s.past[s.past.length - 1]
  const last: TodayItem[] = run ? [{ kind: 'last', run }] : []
  const room = TODAY_MAX - first.length - last.length
  return { items: [...first, ...s.suggestions.slice(0, room).map((suggestion): TodayItem => ({ kind: 'suggestion', suggestion })), ...last], more: s.suggestions.slice(room) }
}

export type Area = 'Weboldal' | 'Rendelések' | 'Árak' | 'Vásárlók' | 'Statisztika'
/** One real request for each thing BLUE can reach. */
export const EXAMPLES: readonly { area: Area; text: string }[] = [
  { area: 'Weboldal', text: 'Frissítsd a főoldalt és a Rólunk oldalt karácsonyi hangulatúra. Az árakhoz ne nyúlj.' },
  { area: 'Rendelések', text: 'Mely rendelések várnak még feladásra? Írd össze, melyik a legsürgősebb.' },
  { area: 'Árak', text: 'Melyik terméken keresek a legkevesebbet? Javasolj új árat, de csak a jóváhagyásom után írd át.' },
  { area: 'Vásárlók', text: 'Nézd meg a megválaszolatlan vásárlói üzeneteket, és írj mindegyikre választervet.' },
  { area: 'Statisztika', text: 'Hogyan alakult a forgalmam az elmúlt 30 napban, és mi esett vissza?' }
]

/** "13:45" in local time. */
export function clock(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('hu', { hour: '2-digit', minute: '2-digit' })
}
