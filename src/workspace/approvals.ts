// "Mire mondtál igent?": what the owner was asked, what they said and what became of it. The shapes and the words of a card, for
// the app and its page alike; what is written down is what stood on the card. Pure.
import type { BlueAsk } from './types'

/** waiting: nobody has answered yet. gone: it was taken back before an answer (the run ended, a switch went off). free: nothing was asked. */
export type ApprovalAnswer = 'waiting' | 'yes' | 'no' | 'expired' | 'gone' | 'free'
/** Where the answer came from; of what was not asked, what allowed it. */
export type ApprovalFrom = 'computer' | 'phone' | 'schedule' | 'machine' | 'switch' | 'answers' | 'rule' | 'plan' | 'fix' | 'auto'
/** started: written before anything happens, so it is what a crash leaves behind; the next start turns it into unknown. */
export type ApprovalOutcome = 'started' | 'later' | 'done' | 'failed' | 'unsure' | 'queued' | 'dry' | 'dropped' | 'undone' | 'unknown'
export interface BlueApproval {
  id: string; at: string
  /** The conversation it belongs to; it may be gone by now. */ run: string | null
  title: string; why: string; details: { label: string; value: string }[]
  /** What the card said a yes would do; empty where nothing was asked. */ after: string
  answer: ApprovalAnswer; answeredAt: string | null; from: ApprovalFrom | null
  outcome: ApprovalOutcome | null
  /** The same thing went through so many times in one scheduled run. */ times?: number
  /** It changed the webshop's draft, so taking the run back takes it back too. */ draft?: true
}
/** trouble: the last write failed; what is on the list then is only in the app's memory. */
export interface BlueApprovals { list: BlueApproval[]; trouble: boolean }

/** The labels of what the app itself says about a command, and no other row of its card has them (main/blue/danger.ts). */
export const LOST = 'Nem vonható vissza', WATCH = 'Figyelem', UNCHECKED = 'Nem ellenőrizve'

/** The rows of a card that say whose Claude an agent works with, as the app itself writes them (main/blue/index.ts). */
export const ACCOUNT = 'Claude-fiók', PAYS = 'Ki fizeti', BY_CREDITS = 'Haszno-kredit', BY_OWN = 'A saját Claude-előfizetésed, nem Haszno-kredit'
/** Whose logo belongs to such a row. Only on a card about starting an agent: the labels of other cards may be BLUE's own words, and a logo would make them look like the app's. */
export const payerOf = (ask: Pick<BlueAsk, 'kind'> & { action?: string }, d: { label: string; value: string }): 'own' | 'credits' | null =>
  ask.kind !== 'machine' || ask.action !== 'start' ? null : d.label === ACCOUNT || (d.label === PAYS && d.value === BY_OWN) ? 'own' : d.label === PAYS && d.value === BY_CREDITS ? 'credits' : null

export type Card = Pick<BlueApproval, 'title' | 'why' | 'details' | 'after'>

/** The title of a stop at an open request begins with it: its yes refuses that request. */
export const REFUSE = 'Nyitott kérés elutasítása'

export const TEST_CARD = 'A projekt tesztje: '

/** What happens after a yes, in one sentence. */
export function afterYes(ask: BlueAsk): string {
  if (ask.kind === 'message') return `Ha igent mondasz, BLUE elküldi ezt az üzenetet neki: „${ask.to}”.`
  if (ask.kind === 'haszno') return 'Ha igent mondasz, BLUE egyszer elvégzi ezt a módosítást a Haszno-fiókodban, pontosan az itt leírtak szerint.'
  if (ask.action === 'plan') return `Ha igent mondasz, elindul a ${ask.steps?.length ?? 0} lépéses terv${ask.steps?.some((s) => s.after?.length) ? ': ami nem vár másra, rögtön, a többi a maga sorában' : ''}.`
  if (ask.action === 'workflow') {
    const n = ask.phases?.reduce((sum, p) => sum + p.agents.length, 0) ?? 0
    return (ask.phases?.length ?? 0) > 1 ? `Ha igent mondasz, elindul az első fázis, utána magától a többi: összesen ${n} ügynök.` : `Ha igent mondasz, mind a ${n} ügynök elindul egyszerre.`
  }
  if (ask.action === 'cloud') return `Ha igent mondasz, mind a ${ask.details.filter((d) => /^\d+\. /.test(d.label)).length} ügynök elindul a Claude felhőben, egyszerre legfeljebb kettő indul.`
  if (ask.action === 'start') return 'Ha igent mondasz, BLUE új ügynököt indít a gépeden az itt leírt feladattal.'
  if (ask.action === 'interrupt' && ask.title.startsWith(`${REFUSE}: `)) return 'Ha igent mondasz, BLUE elutasítja ezt az egy nyitott kérést: amit az ügynök kért, nem történik meg, amit eddig csinált, az megmarad.'
  if (ask.action === 'interrupt') return 'Ha igent mondasz, BLUE megállítja, amit a másik ügynök most csinál.'
  if (ask.action === 'close' && ask.title.startsWith('Munkamenet törlése: ')) return 'Ha igent mondasz, BLUE törli ezt a munkafát a gépedről.'
  if (ask.action === 'close') return 'Ha igent mondasz, BLUE bezárja ezt a panelt.'
  if (ask.action === 'merge') return 'Ha igent mondasz, BLUE beolvasztja ezt a pull requestet a GitHubon. Ezt utólag csak egy visszavonó változtatással lehet helyrehozni.'
  if (ask.action === 'edit' && ask.title.startsWith(TEST_CARD)) return 'Ha igent mondasz, ez a parancs ezentúl külön kérdés nélkül lefut minden tervlépés végén, a projekt kódjával és a te jogaiddal. Ezen a gépen fut, a saját Hasznoservereden, ha van beállítva, vagy a Claude-felhődben, ha azt a „blue test cloud on” paranccsal bekapcsoltad. A Beállításokban visszavonhatod.'
  if (ask.action === 'edit') return 'BLUE csak ezt az egy módosítást végezheti el. A visszavonás csak ebben a beszélgetésben, ugyanebben a mappában elérhető.'
  if (ask.action === 'inspect') return 'Ha igent mondasz, BLUE ebben a beszélgetésben olvashatja a mappa és az almappák szöveges fájljait. A tartalmuk eljut a modellhez. Ez nem enged írást vagy parancsfuttatást.'
  if (ask.action === 'command') return 'Ha igent mondasz, ez a parancs egyszer lefut a gépeden, a te jogaiddal, pontosan így.'
  if (ask.action === 'pause') return 'Ha igent mondasz, BLUE megállítja vagy folytatni engedi a böngészős ügynököt az itt leírtak szerint.'
  return 'Ha igent mondasz, BLUE válaszol a másik ügynök kérdésére az itt leírtak szerint.'
}

/** The words of the card as rows; the steps of a plan and the agents of a workflow, which the window draws, are rows here. */
export function cardOf(ask: BlueAsk): Card {
  const after = afterYes(ask)
  if (ask.kind === 'message') return { title: `Üzenet küldése: ${ask.to}`, why: 'BLUE üzenne egy másik ügynöknek a gépeden.', details: [{ label: 'Üzenet', value: ask.text }], after }
  if (ask.kind === 'haszno') return { title: ask.title, why: ask.why, details: ask.details, after }
  return { title: ask.title, why: ask.why, after, details: [
    ...ask.details,
    ...(ask.steps ?? []).map((s, i) => ({ label: `${i + 1}. ${s.name}`, value: `${s.program === 'claude' ? 'Claude Code' : 'Codex'} · ${s.account ? `fiók: ${s.account} · ` : ''}${s.panel ? `már nyitott panel: ${s.panel} · ` : 'új panel · '}${s.folder}\n${s.task}` })),
    ...(ask.phases ?? []).flatMap((p, i) => p.agents.map((a) => ({ label: `${i + 1}. fázis: ${a.name}`, value: `${p.title} · ${a.free ? 'ingyenes modell' : 'a Claude-keretedből'} · ${a.write ? 'írhat' : 'csak olvas'} · ${a.folder}\n${a.task}` })))
  ] }
}

export const ANSWER_WORD: Record<ApprovalAnswer, string> = {
  waiting: 'Rád vár', yes: 'Igent mondtál', no: 'Nemet mondtál', expired: 'Lejárt válasz nélkül', gone: 'Válasz előtt lekerült', free: 'Kérdés nélkül ment'
}
export const FROM_WORD: Record<ApprovalFrom, string> = {
  computer: 'a gépnél', phone: 'a telefonról', schedule: 'az időzített feladat engedélyével', machine: 'az „Egész gép” kapcsolóddal', switch: 'a „Kérdezés nélkül irányíthat” kapcsolóddal', auto: 'az Automata móddal', answers: 'a „Válaszol az ügynökök kérdéseire” kapcsolóddal', rule: 'a „többé ne kérdezd” engedélyeddel', plan: 'a jóváhagyott terv részeként', fix: 'a „Javítás BLUE-val” koppintásoddal'
}
export const OUTCOME_WORD: Record<ApprovalOutcome, string> = {
  started: 'Folyamatban', later: 'Sorban áll, a panel foglalt', done: 'Megtörtént', failed: 'Nem sikerült', unsure: 'Nem biztos, hogy megtörtént', queued: 'A Haszno Jóváhagyás oldalán vár rád',
  dry: 'Csak próba volt, semmi nem változott', dropped: 'Elmaradt, közben leállt', undone: 'Visszavontad', unknown: 'Nem tudni, megtörtént-e: az app közben leállt'
}

export type ApprovalFilter = 'all' | 'yes' | 'no' | 'none' | 'free'
export const FILTER_WORD: Record<ApprovalFilter, string> = { all: 'Mind', yes: 'Igen', no: 'Nem', none: 'Nem volt válasz', free: 'Kérdés nélkül' }
export const fits = (a: Pick<BlueApproval, 'answer'>, filter: ApprovalFilter): boolean =>
  filter === 'all' || (filter === 'none' ? a.answer === 'waiting' || a.answer === 'expired' || a.answer === 'gone' : a.answer === filter)
