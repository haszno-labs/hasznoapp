// BLUE on the owner's phone: the computer opens no port, it asks the Haszno API what the phone has written. What goes
// out is the owner's own conversation with BLUE; what comes in is run once, and its id is on disk before it starts.
import { parseFix, type Fix, type FixState } from './fix'
import type { OwnPull } from './repo'
import type { BlueCommand, BlueHasznoAsk, BlueIdeas, BlueMessage, BluePull, BlueRepo, BlueRun, BlueShop, BlueStore, BlueWorkflow, PhoneLink } from '../../types'
import type { ControlStatus } from './control'
import { withoutFiles, type Chat } from './chat'
import { createChatSender, wantedBefore, wantedChats } from './chat-send'
import { short, type FarPanel, type FarQuestion, type FarWork } from './far'
import { BLUE_ID, cleanText, isObject, oneLine, type PhoneHandled } from './logic'
import { hideOnCard } from './hide'
import { parseStore } from './store'
import { hideSecrets } from './machine'
import { brainOf, type Brain } from '../../brain'
import { parseSlash } from './commands'
import { ARGS_MAX } from './slash'
import { outwardName, withoutPlaces } from './outward'
import type { ContextUse } from './context'
import type { Open } from './answers'
import { CAPTION_MAX, EXTRAS_MAX, newestPictured, PICTURES_MAX, picturesOf } from './pictures'
import { FILES_MAX, parseOffer, type FileOffer } from './phone-file'
import { PULLS_SENT } from './pulls'
import type { DoneTask } from './tasks'
import { verdictOf, type PhoneTry } from './tries'

const TIMEOUT_MS = 15_000
/** A picture is half a megabyte, and the way up can be slow. */
const PICTURE_MS = 60_000
const PICTURE_TRIES = 3
/** Between two tries of a picture that did not get up. */
const PICTURE_WAIT_MS = 30_000
/** A server that knew no pictures, or no panels, is asked again after this. */
const NO_PICTURES_MS = 60 * 60_000
const STATE_MAX = 64 * 1024
const MESSAGES_MAX = 40
const COMMANDS_MAX = 10
const ACKS_MAX = 20
const SHOPS_MS = 10 * 60_000
const POLL_MS = 20_000
/** The phone page is open while the server asks for a sync this often. */
const ACTIVE_MS = 5000
/** Changes on the computer bring at most one sync in this time. */
const SOON_MS = 1000
/** The server holds a wait for about 25 seconds. */
const WAIT_MS = 35_000
/** A wait that ends sooner than this without news was not held: the next one is not sent at once. */
const HELD_MS = 5000
/** So often at most a chat or a page of it opened on the phone lifts the pause of a server that calls again and again. */
const OPENED_MS = 2000
/** How often a changed key is looked for while there is nothing to ask the server. */
const KEY_MS = 5000
const BACKOFF_MAX = 60_000
/** The server counts a computer as gone after this; another one may have taken the link meanwhile. */
const GONE_MS = 60_000
/** The name with its slash, a space, and what the server lets through as arguments. */
const SLASH_MAX = 2 + 80 + ARGS_MAX
/** What was fetched longer ago than this does not start any more, for example after the computer has slept. */
const LATE_MS = 5 * 60_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One tool call of the team: who, which tool and how it ended. What went in and came out leaves the computer only with the owner's second switch. */
export interface PhoneStep { at: string; from: string; tool: string; state: 'working' | 'done' | 'refused' | 'failed'; input?: string; output?: string }
export const STEPS_MAX = 40
/** Of so many newest steps the phone gets the words too, cut to what the server takes. */
const STEP_WORDS = 12
const STEP_INPUT = 600
const STEP_OUTPUT = 1500

export interface PhoneState {
  status: ControlStatus['state'] | 'starting'
  shop: string | null
  /** The connected store the run is about; `shop` is null then. */
  store?: Pick<BlueStore, 'id' | 'name' | 'domain'>
  goal: string | null
  summary: string | null
  /** id, since and stops: of the team's members, not of BLUE itself (it has its own stop button). */
  agents: { name: string; page: string | null; state: string; id?: string; since?: string; stops?: true; /** The further Claude account it runs with. */ account?: string; /** How full its context is; only BLUE's. */ context?: ContextUse }[]
  /** The other agents of the computer and what they ask, while the owner lets the phone lead it (far.ts). */
  panels?: (Pick<FarPanel, 'name' | 'state'> & Partial<FarPanel>)[]
  questions?: FarQuestion[]
  /** What the team has done in this run, oldest first. */
  steps?: PhoneStep[]
  /** The names of the owner's projects in the workspace, never their folders: the phone offers them beside the message. */
  projects?: string[]
  /** The owner's earlier tasks, newest first. summary null: none, or it stays at the computer. */
  chats?: { at: string; title: string; state: 'finished' | 'stopped'; summary: string | null }[]
  /** The pull requests the run worked on, the newest last; the title only with the owner's second switch. */
  runPulls?: (Omit<BluePull, 'title'> & { title: string | null })[]
  /** What has ended on the owner's tasks, the newest first; what still works is in panels and agents. */
  done?: DoneTask[]
  /** Next messages BLUE offers: the phone puts one into the message box, the owner sends it. */
  prompts?: string[]
  /** The owner's switches at the computer as they hold for this key. To be read only, but for `auto` (the command of that name). */
  permissions?: { /** BLUE works without asking. */ free: boolean; /** …also with the other Claude accounts. */ accounts: boolean; /** The phone leads the computer. */ machine: boolean; /** …and shows BLUE's words. */ words: boolean; /** BLUE may ask to run commands. */ terminal?: boolean; /** „Automata mód”: what the app has checked goes without asking. */ auto?: boolean }
  /** The owner's open pull requests on GitHub, for the list beside the chat. */
  pulls?: OwnPull[]
  /** Finished work the owner can try, newest last. */
  tries?: PhoneTry[]
  /** The pieces of work that stand apart, newest first. */
  work?: FarWork[]
  /** How the owner's projects stand in git (all-repos.ts). */
  repos?: BlueRepo[]
  /** What the owner can run with a slash in BLUE's own field (commands.ts); only for a server that takes it, and with the second switch. */
  commands?: BlueCommand[]
  /** This app fetches what the owner sends: the phone offers pictures only then. */
  takesPictures?: true
  /** …and up to five of them with one message. */
  takesMorePictures?: true
  /** Which Claude BLUE starts with and how hard it thinks (brain.ts); the phone may choose another one. */
  brain?: Brain
  /** …and files (phone-file.ts). */
  takesFiles?: true
  /** …and starts a „Javítás BLUE-val” with the merge at its end (fix.ts); only while the owner's switch lets the phone lead the computer. */
  takesFixes?: true
  /** The „Javítás BLUE-val” that came to their end within a day, the newest first. „merged” says nothing of the live website. */
  fixes?: { action: string; state: FixState; number?: number; repo?: string }[]
  /** A message may name a connected store (store.ts). */
  takesStores?: true
  /** The phone may switch „Automata mód” on and off. */
  takesAuto?: true
  /** BLUE can start agents in the Claude cloud (cloud.ts): Claude Code is here and signed in, and the owner's own plan pays. */
  takesCloud?: true
  /** …or say that it is about none of the owner's shops (NO_SHOP_PROMPT in store.ts). */
  takesNoShop?: true
  /** This app can be paired anew after its key was refused (key-watch.ts): the phone may say so. */
  pairsAgain?: true
  app?: PhoneApp
  /** topic null, no names and an empty list: BLUE has worked on the computer, the words stay there. */
  ideas?: Omit<BlueIdeas, 'topic'> & { topic: string | null }
  /** A workflow on the computer. title null, and the names only numbered: the words stay there. id: also for its stop. */
  workflow?: Omit<BlueWorkflow, 'title' | 'phases' | 'mark'> & { title: string | null; phases: { title: string | null; agents: { name: string; state: BlueWorkflow['phases'][number]['agents'][number]['state']; free: boolean; startedAt?: string; endedAt?: string; said?: string }[] }[] }
  messages: { /** The command of the phone that brought it. */ id?: string; at: string; from: string; kind: 'message' | 'save'; text: string; /** The id of a picture the server has. */ picture?: string; /** The owner's more of the same message; never without `picture`. */ pictures?: string[] }[]
  /** What waits for a yes that can only be given at the computer. */
  approvals: number
  /** Changes in Haszno that wait for the owner's yes. */
  asks: PhoneAsk[]
  shops: BlueShop[]
}
/** What the app makes of it, before the shops. file: `picture` names a file of the owner's, which the server has. video: it names a video. The marks stay here. */
export type PhoneView = Omit<PhoneState, 'shops' | 'messages'> & { messages: (PhoneState['messages'][number] & { file?: true; video?: true })[] }
/** An ask as the phone shows it. */
export type PhoneAsk = Omit<BlueHasznoAsk, 'kind' | 'tool' | 'at'>
/** masks: what looks like a key in it may be left out, with a row that says so. Without it the whole card stays at the computer. Never sent itself. */
export type CardAsk = PhoneAsk & { masks?: true }
/** The app on the computer. next: a newer version it knows of. here: that one can only be installed at the computer. asked: the owner wants it, and it comes once nothing works. */
export interface PhoneApp { version: string; asked: boolean; next?: string; here?: true }
/** update: the owner wants the newest app. answer: text is 'yes' or 'no', ask is what is answered. reply: the owner's words for the agent whose question (ask) stands. halt: the owner stops one agent (ask: its id in panels or agents). slash: the owner picked a command of the lists; text is /name or /name args, ask the agent, or null for BLUE. */
export interface PhoneCommand { id: string; kind: 'slash' | /** The owner's tap on a to-do (fix); text says what it is, and is measured data. */ 'fix' | 'say' | 'stop' | 'answer' | 'reply' | 'halt' | 'choose' | 'tell' | 'update' | /** text: the model and the effort, as brainOf reads them. */ 'brain' | /** text: 'on' or 'off'. */ 'auto' | /** The owner's word on a card (ask); text as verdictOf gives it. */ 'try'; text: string; shop: string | null; /** With 'say': the connected store it is about. */ store?: BlueStore; /** With 'say' and 'fix': it is about none of the owner's shops. */ noShop?: true; ask?: string | null; fix?: Fix; /** The owner sent a picture with it (phone-picture.ts). */ picture?: true; /** …and more: their ids, in the owner's order; null: not in their shape, or with a command that takes none. */ pictures?: string[] | null; /** …or a file (phone-file.ts); null: one this app does not take. */ file?: FileOffer | null }

/** The server takes no more. */
const CHATS_MAX = 10
const cut = (text: string, max: number): string => text.slice(0, max).replace(/[\ud800-\udbff]$/, '')
/** What leaves the computer: no control characters, and nothing that looks like a key. */
// Hidden before it is cut: half a key no longer looks like one.
const out = (text: unknown, max: number): string => cut(hideSecrets(cleanText(text, WHOLE)), max)
/** What an agent of a workflow answered: often a list of files, so without where they lie. */
const said = (text = ''): { said?: string } => { const words = out(text.split('\n').map((l) => withoutPlaces(short(l))).join('\n'), 600).trim(); return words ? { said: words } : {} }
/** Hiding takes long on a long text without spaces, and this runs in the main process. */
const WHOLE = 8000
/** What is kept of a step: hidden first, and without the last word of a cut text, which may be the beginning of a key. */
export const stepWords = (text: string): string => (text.length > WHOLE ? hideSecrets(text.slice(0, WHOLE).replace(/\S*$/, '')) : hideSecrets(text)).slice(0, 4000)

/** What the server takes of one ask. */
const ROWS_MAX = 20, VALUE_MAX = 500, LABEL_MAX = 60
/** The whole text in pieces the server takes, cut between words where it can be. Joined they are the text again. */
function pieces(text: string): string[] {
  const list: string[] = []
  while (text.length > VALUE_MAX) {
    const head = cut(text, VALUE_MAX)
    const at = Math.max(head.lastIndexOf('\n'), head.lastIndexOf(' ')) + 1
    list.push(head.slice(0, at > VALUE_MAX / 2 ? at : head.length))
    text = text.slice(list.at(-1)!.length)
  }
  return [...list, text]
}
const numbered = (label: string, text: string): PhoneAsk['details'] => pieces(text).map((value, i, all) =>
  ({ label: all.length > 1 ? `${cut(label, LABEL_MAX - 10)} (${i + 1}/${all.length})` : label, value }))

/** The facts of an ask as the phone shows them. Only what it can show whole, word for word, may be answered there; null: it
 *  waits at the computer. A long task goes in several rows. */
export function phoneDetails(a: Pick<CardAsk, 'details' | 'masks'> & Partial<PhoneAsk>, sawMachine: boolean): PhoneAsk['details'] | null {
  const card = cardOf(a, sawMachine)
  return typeof card === 'string' ? null : card.details
}
const hiddenRow = (places: number, chars: number): PhoneAsk['details'][number] => ({ label: 'Rejtett rész',
  value: `${places} helyen összesen ${chars} karakter van elrejtve [elrejtve] jellel, mert kulcsnak vagy jelszónak látszik. Az egészet a gépednél olvashatod el. Ha igent mondasz, az ügynök ezt a részt is megkapja.` })
const LONG_WHY = 'Hogy miért kéri, azt lejjebb, a „Miért” sorban olvashatod.'
const WHY_MAX = 600
/** A reason longer than its place on the card becomes a row of it. */
const longWhy = (a: Pick<CardAsk, 'masks'> & Partial<PhoneAsk>): boolean => a.masks === true && (a.why?.length ?? 0) > WHY_MAX
/** …or why it stays at the computer: something in it looks like a key, or it is too long. */
export function cardOf(a: Pick<CardAsk, 'details' | 'masks'> & Partial<PhoneAsk>, sawMachine: boolean): { details: PhoneAsk['details']; title?: string; why?: string } | 'key' | 'long' {
  if (a.details.some((d) => d.label.length > LABEL_MAX)) return 'long'
  let { title, why, details } = a
  if (a.masks) {
    let places = 0, chars = 0, other = false
    const masked = (t: string): string => {
      const hid = hideOnCard(t)
      if (!hid) other = true
      places += hid?.places ?? 0
      chars += hid?.chars ?? 0
      return hid?.text ?? ''
    }
    // Each looked at whole and behind its label, as below.
    details = [...(longWhy(a) ? [{ label: 'Miért', value: a.why! }] : []), ...details].map((d) => {
      const text = masked(`${d.label}: ${d.value}`)
      if (!text.startsWith(`${d.label}: `)) other = true
      return { ...d, value: text.slice(d.label.length + 2) }
    })
    title &&= masked(title)
    why &&= longWhy(a) ? LONG_WHY : masked(why)
    if (other) return 'key'
    if (places) details = [hiddenRow(places, chars), ...details]
  } else if (sawMachine && details.some((d) => hideSecrets(`${d.label}: ${d.value}`) !== `${d.label}: ${d.value}`)) return 'key'
  // Looked at whole, before it is cut: half a key no longer looks like one.
  const rows = rowsOf(details)
  return rows === 'long' ? rows : { details: rows, ...(a.masks ? { title, why } : {}) }
}
function rowsOf(details: PhoneAsk['details']): PhoneAsk['details'] | 'long' {
  const rows = details.flatMap((d) => numbered(d.label, d.value))
  if (rows.length <= ROWS_MAX) return rows
  // Many short rows: one after the other they take less room.
  const all = numbered('Részletek', details.map((d) => `${d.label}: ${d.value}`).join('\n\n'))
  return all.length <= ROWS_MAX ? all : 'long'
}
export const fitsPhone = (a: Pick<CardAsk, 'details' | 'masks'> & Partial<PhoneAsk>, sawMachine: boolean): boolean => phoneDetails(a, sawMachine) !== null

/** Stands for words that stay on the computer. */
export const KEPT_HERE = 'BLUE ebben a futásban a gépen is dolgozott, ezért ezt a szöveget csak a gépnél olvashatod.'

/** Stands for a picture that is not on the phone. */
export const PICTURE_HERE = 'Kép is van hozzá, azt a gépnél nézheted meg.'
export const VIDEO_HERE = 'Videó is van hozzá, azt a gépnél nézheted meg.'
/** The server takes no longer text of a message. */
const TEXT_MAX = 2000
/** The words with that line under them, shortened so that both fit: one text that is too long, and the server refuses the whole state. */
function withNote(text: string, video?: boolean): string {
  const note = `\n${video ? VIDEO_HERE : PICTURE_HERE}`
  return cut(text, TEXT_MAX - note.length) + note
}
/** The caption that goes up with a picture; null: the picture stays on the computer. words: the owner lets the phone show what
 *  BLUE has seen here. Without it a picture of a draft still goes, as the draft is in Haszno anyway, but not BLUE's words. */
export const pictureCaption = (m: BlueMessage, words: boolean): string | null =>
  !m.picture || (m.screen && !words) ? null : m.local && !words ? '' : out(m.text, CAPTION_MAX)

/** Stands for another agent's question while its words stay on the computer. */
export const ASKS_HERE = 'Egy ügynök rád vár a gépeden. Hogy mit kérdez, azt csak a gépnél olvashatod.'

/** questions: other agents' questions that BLUE has left to the owner. They are answered at the computer.
 *  run: null when there is none, or when it belongs to another key. words: the owner's second switch, see pictureCaption. pulls: the names of the repositories may go.
 *  past: runs of this account that are over, oldest first. */
export function phoneView(o: { run: BlueRun | null; past?: readonly BlueRun[]; words?: boolean; pulls?: boolean; status: PhoneState['status']; approvals: number; asks?: readonly CardAsk[]; questions?: readonly Open[]; /** Of a team member: its id for the phone, and since when it works. */ member?: (id: string) => { id: string; since?: string; account?: string }; /** from: the id of the agent. */ steps?: readonly PhoneStep[]; /** Of BLUE itself. */ context?: ContextUse }): PhoneView {
  const r = o.run
  const here = (o.asks ?? []).flatMap((a) => {
    const card = cardOf(a, r?.sawMachine === true)
    return typeof card === 'string' ? [] : [{ ...a, ...card }]
  }).slice(0, 5)
  const words = o.words === true
  const kept = r?.keptHere === true && !words
  // BLUE names its agents itself, so after it has worked on the computer the names and pages stay here too.
  const nameOf = (id: string): string => id === BLUE_ID ? 'BLUE' : (!kept && out(r?.agents.find((a) => a.id === id)?.name, 80)) || 'Ügynök'
  const questions = (o.questions ?? []).slice(-10)
  const asked = questions.map((q): PhoneView['messages'][number] => ({ at: q.at, from: 'Haszno app', kind: 'message',
    text: words ? `${out(q.title, 120)} rád vár: ${out(q.why, 200)}\n${out(q.text, 900)}\nVálaszolni a gépnél tudsz.` : ASKS_HERE }))
  const messages: PhoneView['messages'] = [...(r?.messages ?? []).flatMap((m): PhoneView['messages'] => {
    // The words of another agent never go from the conversation (only a question left to the owner does, see above), and neither do BLUE's words to one, or to its workers.
    if (m.from === 'machine' || m.to === 'machine') return []
    // A goal that began as BLUE's suggestion is noted as the owner's, but suggestions stay here.
    if (!r?.ownWords && !r?.fix && m.from === 'owner' && m.text === r?.goal) return []
    const from = m.kind === 'save' ? nameOf(m.from) : m.from === 'owner' && m.to === BLUE_ID ? 'owner' : m.from === BLUE_ID && m.to === 'owner' ? 'BLUE' : m.from === 'app' && m.to === 'owner' ? 'Haszno app' : null
    const text = m.local && !words ? KEPT_HERE : out(m.text, TEXT_MAX)
    if (!from || !text) return []
    const goes = pictureCaption(m, words) !== null
    return [{ ...(from === 'owner' && m.command ? { id: m.command } : {}), at: m.at, from, kind: m.kind, text: m.picture && !goes ? withNote(text, m.video) : text, ...(goes ? { picture: m.picture, ...(m.video ? { video: true as const } : {}), ...(from === 'owner' && m.pictures?.length ? { pictures: m.pictures } : {}) } : from === 'owner' && m.file ? { picture: m.file.id, file: true as const } : {}) }]
  }), ...asked].slice(-MESSAGES_MAX)
  // The run keeps no more either; the server refuses a state with more.
  const shown = messages.filter((x) => x.picture && !x.file), newest = newestPictured(shown, PICTURES_MAX)
  for (const m of shown) if (!newest.has(m)) { delete m.picture; delete m.pictures }
  // The owner's files have six places of their own (see forOlder).
  for (const m of messages.filter((x) => x.file).slice(0, -FILES_MAX)) { delete m.picture; delete m.file }
  // As with the run itself: only the owner's own words as a title, and no summary that stays at the computer.
  const chats = (o.past ?? []).filter((p) => (p.ownWords || p.fix) && p.id !== r?.id).slice(-CHATS_MAX).reverse().flatMap((p) => {
    const title = oneLine(out(p.goal, 120)).trim()
    return title ? [{ at: p.createdAt, title, state: p.state === 'finished' ? 'finished' as const : 'stopped' as const, summary: (p.keptHere || p.sawMachine) && !words ? null : out(p.summary ?? '', 600) || null }] : []
  })
  return {
    ...(chats.length ? { chats } : {}),
    status: o.status,
    shop: r?.shop ?? null,
    ...(r?.store ? { store: { id: r.store.id, name: out(r.store.name, 80) || `#${r.store.id}`, domain: r.store.domain } } : {}),
    goal: r?.ownWords || r?.fix ? out(r.goal, 4000) : null,
    summary: r?.summary ? kept ? KEPT_HERE : out(r.summary, 4000) : null,
    agents: (r?.agents ?? []).filter((a) => a.id === BLUE_ID || a.state !== 'stopped').slice(0, 10)
      .map((a) => ({ name: kept ? nameOf(a.id) : out(a.name, 80), page: a.page === null || kept ? null : out(a.page, 80), state: a.state,
        ...(o.context && a.id === BLUE_ID ? { context: o.context } : {}),
        ...(o.member && a.id !== BLUE_ID ? { ...o.member(a.id), ...(r?.state === 'running' ? { stops: true as const } : {}) } : {}) })),
    messages,
    ...(r?.ideas ? { ideas: { ...r.ideas, topic: kept ? null : out(r.ideas.topic, 300), thinkers: r.ideas.thinkers.map((x) => ({ name: kept ? 'Ügynök' : out(x.name, 40), state: x.state })),
      list: kept ? [] : r.ideas.list.map((x) => ({ title: out(x.title, 120), why: out(x.why, 300) })) } } : {}),
    ...(r?.workflow ? { workflow: { id: r.workflow.id, title: words ? outwardName(r.workflow.title, 80) : null, state: r.workflow.state, startedAt: r.workflow.startedAt, endedAt: r.workflow.endedAt, phases: r.workflow.phases.map((p) => ({ title: words ? outwardName(p.title, 60) : null,
      agents: p.agents.map((a, i) => ({ name: (words && outwardName(a.name, 80)) || `${i + 1}. ügynök`, state: a.state, free: a.free, ...(a.startedAt ? { startedAt: a.startedAt } : {}), ...(a.endedAt ? { endedAt: a.endedAt } : {}), ...said(words ? a.said : undefined) })) })) } } : {}),
    ...(r && o.steps ? { steps: o.steps.slice(-STEPS_MAX).map(({ input, output, ...s }, i, all): PhoneStep => {
      // The words of the computer's other agents, and those to them, stay here with the second switch too.
      const told = words && i >= all.length - STEP_WORDS && !/_(?:machine|browser|terminals?)$|^(?:propose_plan|run_workflow|read_workflow|start_cloud_agents|look_cloud|run_command|list_work|list_repos|remove_work|offer_try)$/.test(s.tool)
      const [asked, answered] = told ? [out(input, STEP_INPUT), out(output, STEP_OUTPUT)] : ['', '']
      return { ...s, from: nameOf(s.from), ...(asked ? { input: asked } : {}), ...(answered ? { output: answered } : {}) }
    }) } : {}),
    ...(o.pulls && r?.pulls?.length ? { runPulls: r.pulls.slice(-PULLS_SENT).map((p) => ({ ...p, title: (words && out(p.title, 200)) || null })) } : {}),
    // BLUE's own words: they stay here when its summary does. None lies ready while something waits for the owner's yes or answer.
    ...(r?.prompts?.length && !kept && !o.approvals && !o.asks?.length && !o.questions?.length ? { prompts: r.prompts.slice(0, 3) } : {}),
    approvals: o.approvals + (o.asks?.length ?? 0) - here.length + (o.questions?.length ?? 0),
    asks: here.map((a) => ({ id: a.id, title: a.masks ? cut(cleanText(a.title, WHOLE), 120) : out(a.title, 120), why: a.masks ? cut(cleanText(a.why, WHOLE), WHY_MAX) : out(a.why, WHY_MAX), risk: a.risk, details: a.details }))
  }
}

/** A choice that cannot be sent as one. What is no permission would get a box for free words instead, and beside a sign-in nobody may be asked to type. */
const withoutOptions = (q: Omit<FarQuestion, 'options'>, max: number): FarQuestion => ({ ...q, text: q.kind === 'question' ? null : q.text && cut(q.text, max) })

/** The server takes 64 KB; the oldest messages give way. */
export function fitState(view: Omit<PhoneState, 'shops'>, shops: readonly BlueShop[]): PhoneState {
  const state: PhoneState = { ...view, messages: [...view.messages], shops: shops.filter((s) => s.slug.length <= 40).slice(0, 50).map((s) => ({ slug: s.slug, name: cut(s.name, 80) })) }
  const tooBig = (): boolean => Buffer.byteLength(JSON.stringify(state)) > STATE_MAX
  // The repositories and the commands first, then the steps: their words from the oldest on, then all of them.
  if (state.repos && tooBig()) delete state.repos
  if (state.commands && tooBig()) delete state.commands
  for (let i = 0; state.steps && i < state.steps.length && tooBig(); i++) {
    const { input: _input, output: _output, ...bare } = state.steps[i]!
    state.steps = state.steps.map((s, j) => j === i ? bare : s)
  }
  if (state.steps && tooBig()) delete state.steps
  if (state.work && tooBig()) delete state.work
  while (state.done?.length && tooBig()) state.done = state.done.slice(0, -1)
  if (state.done && !state.done.length) delete state.done
  if (state.pulls && tooBig()) delete state.pulls
  if (state.runPulls && tooBig()) delete state.runPulls
  if (state.prompts && tooBig()) delete state.prompts
  if (state.permissions && tooBig()) delete state.permissions
  if (state.chats && tooBig()) delete state.chats
  if (state.tries && tooBig()) delete state.tries
  if (state.ideas && tooBig()) state.ideas = { ...state.ideas, list: [] }
  if (state.workflow && tooBig()) state.workflow = { ...state.workflow, phases: state.workflow.phases.map((p) => ({ ...p, agents: p.agents.map(({ said: _said, ...a }) => a) })) }
  while (state.messages.length && tooBig()) state.messages.shift()
  while (state.shops.length && tooBig()) state.shops.pop()
  // Last, the newest asks: they can still be answered at the computer.
  state.asks = [...state.asks]
  while (state.asks.length && tooBig()) { state.asks.pop(); state.approvals++ }
  // Too big, the server takes nothing, and not even a stop would get here. These can be answered at the computer as well.
  for (let i = (state.questions?.length ?? 0) - 1; i >= 0 && tooBig(); i--) state.questions = state.questions!.map(({ options, ...q }, j) => j === i ? options ? withoutOptions(q, 300) : { ...q, text: q.text && cut(q.text, 300) } : options ? { ...q, options } : q)
  if (state.panels && tooBig()) state.panels = state.panels.map(({ project: _project, doing: _doing, tool: _tool, ...p }) => p)
  return state
}

/** The ids of the pictures beside the first one. null: not in their shape. The message must not go with fewer than the owner sent, and the phone hears so. */
function moreOf(v: Record<string, unknown>): string[] | null {
  if (v.pictures === undefined || v.pictures === null) return []
  if (v.picture !== true || !Array.isArray(v.pictures) || v.pictures.length > EXTRAS_MAX || !v.pictures.every((id): id is string => typeof id === 'string' && UUID.test(id))) return null
  const ids = v.pictures.map((id) => id.toLowerCase())
  return new Set([String(v.id).toLowerCase(), ...ids]).size === ids.length + 1 ? ids : null
}

/** A slash and a fix take no picture. One that comes with it all the same is not left out in silence. */
const takesNone = (v: Record<string, unknown>): { pictures?: null } => v.picture === true || moreOf(v)?.length !== 0 ? { pictures: null } : {}

export function parseCommand(v: unknown): PhoneCommand | null {
  if (!isObject(v) || typeof v.id !== 'string' || !UUID.test(v.id) || (v.kind !== 'say' && v.kind !== 'stop' && v.kind !== 'answer' && v.kind !== 'reply' && v.kind !== 'halt' && v.kind !== 'choose' && v.kind !== 'tell' && v.kind !== 'update' && v.kind !== 'brain' && v.kind !== 'auto' && v.kind !== 'try' && v.kind !== 'slash' && v.kind !== 'fix')) return null
  if (v.kind === 'answer') return (v.text === 'yes' || v.text === 'no') && typeof v.ask === 'string' && UUID.test(v.ask) ? { id: v.id, kind: 'answer', text: v.text, shop: null, ask: v.ask } : null
  if (v.kind === 'stop' || v.kind === 'update') return { id: v.id, kind: v.kind, text: '', shop: null }
  if (v.kind === 'brain') return typeof v.text === 'string' && brainOf(v.text) ? { id: v.id, kind: 'brain', text: v.text, shop: null } : null
  if (v.kind === 'auto') return v.text === 'on' || v.text === 'off' ? { id: v.id, kind: 'auto', text: v.text, shop: null } : null
  if (v.kind === 'halt') return typeof v.ask === 'string' && UUID.test(v.ask) ? { id: v.id, kind: 'halt', text: '', shop: null, ask: v.ask.toLowerCase() } : null
  // ask: the open choice; text: the number of one of its options.
  if (v.kind === 'choose') return typeof v.text === 'string' && /^[1-9]$/.test(v.text) && typeof v.ask === 'string' && UUID.test(v.ask) ? { id: v.id, kind: 'choose', text: v.text, shop: null, ask: v.ask.toLowerCase() } : null
  if (v.kind === 'try') {
    const said = verdictOf(v.text)
    return said && typeof v.ask === 'string' && UUID.test(v.ask) ? { id: v.id, kind: 'try', text: said, shop: null, ask: v.ask.toLowerCase(), ...(v.picture === true ? { picture: true as const } : {}) } : null
  }
  if (v.kind === 'slash') {
    // One line, and else as it is: a command that was cut or cleaned is another one.
    const line = typeof v.text === 'string' && v.text.length <= SLASH_MAX ? v.text.replace(/[\t\r\n\u2028\u2029]+/g, ' ') : null
    const asked = line !== null && !/\p{Cc}/u.test(line) ? parseSlash(line) : null
    if (!asked || !(v.ask === null || (typeof v.ask === 'string' && UUID.test(v.ask)))) return null
    return { id: v.id, kind: 'slash', text: asked.args ? `/${asked.name} ${asked.args}` : `/${asked.name}`, shop: null, ask: v.ask && v.ask.toLowerCase(), ...takesNone(v) }
  }
  const text = cleanText(v.text, 4000)
  if (v.kind === 'reply' || v.kind === 'tell') return text && typeof v.ask === 'string' && UUID.test(v.ask) ? { id: v.id, kind: v.kind, text, shop: null, ask: v.ask.toLowerCase() } : null
  if (!text || !(v.shop === null || (typeof v.shop === 'string' && /^[\w.-]{1,40}$/.test(v.shop)))) return null
  const shop = v.shop === null ? null : v.shop.toLowerCase()
  // One that cannot be read must not become a message about the default webshop.
  const store = v.store === undefined || v.store === null ? undefined : parseStore(v.store)
  if (store === null || (store && shop !== null)) return null
  if (v.noShop !== undefined && v.noShop !== null && (v.noShop !== true || shop !== null || store)) return null
  const none = v.noShop === true ? { noShop: true as const } : {}
  if (v.kind === 'fix') { const fix = store ? null : parseFix(v.fix); return fix && { id: v.id, kind: 'fix', text, shop, fix, ...none, ...takesNone(v) } }
  const more = moreOf(v)
  return { id: v.id, kind: 'say', ...(v.picture === true ? { picture: true as const } : {}), ...(!more || more.length ? { pictures: more } : {}), ...(v.file !== undefined && v.file !== null ? { file: parseOffer(v.file) } : {}), text, shop, ...(store ? { store } : {}), ...none }
}

export interface PhoneDeps {
  origin: string
  /** Of this computer, at most 60 characters. */
  name: string
  /** The key with write access, or null. Read afresh every time: it can become another account's. */
  key(): string | null
  fetch: typeof fetch
  now(): number
  /** Runs fn after ms; the answer cancels it. */
  later(fn: () => void, ms: number): () => void
  /** commands: the server takes the lists of what can be run with a slash. */
  view(key: string, commands: boolean): Promise<PhoneView>
  shops(key: string): Promise<BlueShop[]>
  /** A picture the phone may have at this very moment (JPEG, base64), or null. */
  picture(key: string, id: string): { data: string; caption: string; video?: boolean } | null
  /** Haszno did not take these cards: their link leads neither to haszno.com nor to a shop of the owner. */
  refusedTries?(ids: string[]): void
  /** The conversation of a panel (its id in panels) that the phone may read at this very moment, or null. before: the page before that mark of it. commands: as in view. */
  chat?(key: string, id: string, before: string | undefined, commands: boolean): Promise<Chat | null>
  /** The phone has this conversation of the panel now. */
  chatSent?(id: string, chat: Chat): void
  /** Runs a command. alive turns false when it may no longer be delivered; ask again after every wait. */
  command(c: PhoneCommand, alive: () => boolean): Promise<void>
  /** This failure came before anything was given to anybody or opened: the command may run once more. */
  again?(err: unknown): boolean
  /** The Hungarian words for the phone about a command that failed. */
  explain(err: unknown): string
  memory: {
    device(): string
    find(id: string): PhoneHandled | undefined
    /** Those whose end is known, oldest first. */
    answered(): PhoneHandled[]
    /** False when it could not be written to disk. */
    remember(h: PhoneHandled): boolean
  }
  /** The link or its note is different now. */
  changed(): void
  log(message: string, err?: unknown): void
}

export interface Phone {
  status(): { link: PhoneLink; note: string | null }
  /** The owner's switch. Turning off also removes the link at Haszno. */
  set(on: boolean): Promise<void>
  /** The phone may see less than before: a chat on its way stops, and the server hears of it now, however rarely it is asked. It deletes the chats then. */
  withdraw(): void
  /** Something the phone shows may have changed. asks: also what waits for the owner's yes. That goes also while no phone looks, or the owner would hear of it with the next poll only. */
  poke(asks?: boolean): void
  /** What the phone has of this panel's conversation is out of date, though it may read the same: it goes up once more. */
  resend(id: string): void
  /** A command of the phone is being carried out, or waits for its turn. */
  busy(): boolean
  /** The owner has the phone page open. */
  watched(): boolean
  /** The app is closing: nothing more starts, the link stays. */
  dispose(): void
}

/** What an older server may not know, the newest first: it refuses a state with any unknown field. */
const OLDER: ((s: PhoneState) => PhoneState)[] = [
  ({ takesCloud: _takesCloud, ...s }) => ({ ...s, ...(s.panels ? { panels: s.panels.map(({ link: _link, ...p }) => p) } : {}) }),
  ({ takesAuto: _takesAuto, ...s }) => { if (!s.permissions) return s; const { auto: _auto, ...permissions } = s.permissions; return { ...s, permissions } },
  ({ brain: _brain, ...s }) => s,
  // It takes fewer ids too (forOlder).
  ({ takesMorePictures: _more, ...s }) => ({ ...s, messages: s.messages.map(({ pictures: _pictures, ...m }) => m) }),
  ({ takesNoShop: _takesNoShop, ...s }) => s,
  ({ fixes: _fixes, ...s }) => ({ ...s, messages: s.messages.map(({ id: _id, ...m }) => m) }),
  ({ takesStores: _takesStores, store: _store, ...s }) => s,
  // It has said that it takes them; but while Haszno is renewed an old server and a new one answer in turn.
  ({ takesFixes: _takesFixes, ...s }) => s,
  ({ commands: _commands, ...s }) => s,
  (s) => { if (!s.permissions) return s; const { terminal: _terminal, ...permissions } = s.permissions; return { ...s, permissions } },
  ({ repos: _repos, ...s }) => s,
  (s) => ({ ...s, ...(s.panels ? { panels: s.panels.map(({ tool: _tool, ...p }) => p) } : {}) }),
  (s) => ({ ...s, agents: s.agents.map(({ context: _context, ...a }) => a), ...(s.panels ? { panels: s.panels.map(({ context: _context, place: _place, ...p }) => p) } : {}) }),
  ({ tries: _tries, ...s }) => s,
  (s) => ({ ...s, ...(s.panels ? { panels: s.panels.map(({ chat: _chat, ...p }) => p) } : {}), ...(s.questions ? { questions: s.questions.map(({ agent: _agent, ...q }) => q) } : {}) }),
  ({ workflow: _workflow, ...s }) => s,
  ({ pairsAgain: _pairsAgain, ...s }) => s,
  ({ takesFiles: _takesFiles, ...s }) => s,
  ({ work: _work, ...s }) => s,
  ({ permissions: _permissions, runPulls: _runPulls, prompts: _prompts, done: _done, ...s }) => ({ ...s, agents: s.agents.map(({ account: _account, ...a }) => a), ...(s.panels ? { panels: s.panels.map(({ account: _account, ...p }) => p) } : {}) }),
  ({ app: _app, ...s }) => s,
  // An older server cuts off longer words, and its page cannot answer a choice.
  (s) => ({ ...s, ...(s.panels ? { panels: s.panels.map(({ takes: _takes, ...p }) => p) } : {}), ...(s.questions ? { questions: s.questions.map(({ options, ...q }) => options ? withoutOptions(q, 900) : q) } : {}) }),
  ({ pulls: _pulls, ...s }) => s,
  ({ ideas: _ideas, ...s }) => s,
  (s) => ({ ...s, agents: s.agents.map(({ name, page, state }) => ({ name, page, state })),
    ...(s.panels ? { panels: s.panels.map(({ name, state, project, doing }) => ({ name, state, ...(project ? { project } : {}), ...(doing ? { doing } : {}) })) } : {}) }),
  ({ chats: _chats, ...s }) => ({ ...s, ...(s.panels ? { panels: s.panels.map(({ name, state }) => ({ name, state })) } : {}) }),
  ({ panels: _panels, questions: _questions, takesPictures: _takes, steps: _steps, projects: _projects, ...s }) => s
]
/** The first twenty-three came to the server in no fixed order: a server may lack any of them and know the others. It lacks a later one
 *  only together with all before it. */
const FREE = 23
/** Which of them are switches: that for terminals and „Automata mód”. */
const SWITCHES: readonly number[] = [9, 1]
const asOlder = (state: PhoneState, out: readonly number[]): PhoneState => out.reduce((s, i) => OLDER[i]!(s), state)
/** The groups that are in this state. */
const groupsIn = (state: PhoneState): number[] => { const json = JSON.stringify(state); return OLDER.flatMap((less, i) => JSON.stringify(less(state)) === json ? [] : [i]) }

/** Finds out which groups a server refuses, in as many tries as there are groups, about twice: first each of the free ones is left out
 *  alone, the newest first; then all of them, and those it takes come back one by one. Older groups go one after another. A group may
 *  come up at any time during the search: it is left out too, and has its own try to come back. present: the groups in the whole state. */
function createSparing(): { /** What is left out of the next state. */ out(): number[]; /** The next state has one more group than what the server took. */ adding(): boolean; /** false: there is nothing left to try. */ refused(present: readonly number[]): boolean; /** true: there is one more to try at once. */ taken(present: readonly number[]): boolean } {
  let out: number[] = []
  /** Of the last state it took. */
  let known: number[] = []
  /** base: left out before this search. singles: still to be left out alone; alone: have been. all: all are left out together. */
  let search: { base: number[]; singles: number[]; alone: number[]; all: boolean; /** Not even that helped. */ end: boolean } | null = null
  /** Left out together, so each may be known after all; the first of them is in the next state. */
  let doubtful: number[] = [], trying: number | null = null
  const addOne = (): boolean => {
    for (;;) {
      trying = doubtful.shift() ?? null
      if (trying === null || !search) { search = null; return trying !== null }
      const { base, alone, end } = search, left = out.filter((i) => i !== trying && !base.includes(i))
      // With only that one left out, or none, it was refused already; all others have come back since.
      if (end || left.length > 1 || (left.length === 1 && !alone.includes(left[0]!))) return true
    }
  }
  return {
    out: () => trying === null ? out : out.filter((i) => i !== trying),
    adding: () => trying !== null,
    refused(present) {
      const more = present.filter((i) => !out.includes(i))
      if (trying !== null) {
        // One that came up meanwhile may be the reason: the same try again without it.
        const late = more.filter((i) => !known.includes(i))
        if (late.length) { out = [...out, ...late]; doubtful.push(...late) } else addOne()
        return true
      }
      if (!search) {
        doubtful = []
        const free = more.filter((i) => i < FREE)
        search = { base: out, singles: free.length > 1 ? free : [], alone: [], all: false, end: false }
      }
      const one = search.singles.shift()
      if (one !== undefined) { search.alone.push(one); out = [...search.base, one]; return true }
      search.all = true
      const free = more.filter((i) => i < FREE), next = free.length ? free : more.slice(0, 1)
      search.end = !next.length
      out = [...out, ...next]
      return !search.end
    },
    taken(present) {
      if (trying !== null) out = out.filter((i) => i !== trying)
      known = present.filter((i) => !out.includes(i))
      if (trying !== null) return addOne()
      if (search?.all) {
        const { base, end } = search, left = out.filter((i) => !base.includes(i))
        // After the end it was no group at all. A server that lacks an older one lacks all before it.
        // These switches are a part of the permissions: they say something only once those are back.
        doubtful = end ? left.reverse() : left.some((i) => i >= FREE) ? [] : [...left.filter((i) => !SWITCHES.includes(i)), ...SWITCHES.filter((i) => left.includes(i))]
      }
      return addOne()
    }
  }
}
/** So many ids a server took for pictures before it knew several in one message; one that takes no files took no more in all. */
const OLDER_IDS = 6
/** What a server without takesMorePictures has room for, the newest first: one picture of a message, and for the files their own places, or
 *  what the pictures leave. Before the pictures go up: what is not named there is not sent there. out: what is left out for it. */
function forOlder(view: PhoneView, out: readonly number[]): PhoneView {
  const takes = asOlder({ ...view, shops: [] }, out)
  if (takes.takesMorePictures) return view
  const newest = (list: PhoneView['messages'], max: number): PhoneView['messages'] => list.slice(Math.max(0, list.length - max))
  const pictures = newest(view.messages.filter((m) => m.picture && !m.file), OLDER_IDS)
  const files = newest(view.messages.filter((m) => m.file), takes.takesFiles ? OLDER_IDS : OLDER_IDS - pictures.length)
  return { ...view, messages: view.messages.map((m) => {
    const { pictures: _pictures, ...one } = m
    if (!m.picture || pictures.includes(m) || files.includes(m)) return one
    const { picture: _picture, file, ...rest } = one
    return file ? rest : { ...rest, text: withNote(rest.text, m.video) }
  }) }
}

/** The longest wait after a 401. */
const DENIED_MAX = 5 * 60_000

export function createPhone(deps: PhoneDeps): Phone {
  let on = false, dead = false
  /** Goes up whenever what is under way must be forgotten: another key, or the switch turned off. */
  let epoch = 0
  let key: string | null = null
  let link: PhoneLink = 'off', note: string | null = null
  let lastSent: string | null = null, syncedAt = -Infinity
  let started = false
  let pollMs = POLL_MS, fails = 0, refused = false
  /** A 401 may pass (key-watch.ts looks into it), so the sync tries again, ever more rarely; anything else waits for another key or the switch. */
  let retryAt = Infinity, denied = 0
  /** dirty: something changed during the sync. asking: so did what waits for the owner. urgent: the next one must not wait at all. */
  let inFlight = false, dirty = false, asking = false, urgent = false, beganAt = -Infinity
  let cancel: (() => void) | null = null, dueAt = Infinity
  /** The request the server holds until there is something to fetch. It carries no data: what comes is fetched by the sync. */
  let held: AbortController | null = null
  let waitFails = 0, waitAfter = -Infinity
  /** The server had nobody to hold for: until this, or until the phone page is open. */
  let againAt = -Infinity, cancelAgain: (() => void) | null = null
  /** How often the server has called in a row without a new command, and how long it is not listened to for that. */
  let calls = 0, calmUntil = -Infinity
  /** When a chat, or a page of it, opened on the phone last counted as a reason to call. */
  let openedAt = -Infinity
  /** Handled ids whose answer the server has not got yet. */
  const due = new Set<string>()
  const queued = new Set<string>()
  let running: string | null = null
  /** A stop overtakes what BLUE was asked before it and has not started. */
  let stops = 0
  /** The same for „Automata mód”: how often it was switched. */
  let autos = 0
  const off = (c: PhoneCommand): boolean => c.kind === 'auto' && c.text === 'off'
  let shops: BlueShop[] = [], shopsAt = -Infinity, loadingShops = false
  /** Pictures the server has, and how often another one did not get there. */
  const uploaded = new Set<string>(), missed = new Map<string, number>()
  /** What this server gets less of, and until when that holds. */
  let sparing = createSparing(), sparedUntil = -Infinity
  /** The server's last answer said that it takes the lists of commands. */
  let slash = false
  /** …and that an edit's file has a key and a folder. */
  let files = false
  let uploading = false, noPicturesUntil = -Infinity, picturesAfter = -Infinity
  let dropUploads = new AbortController()
  const chats = createChatSender({ now: deps.now, log: deps.log })
  /** One request at a time, and one command at a time. */
  let net: Promise<void> = Promise.resolve(), work: Promise<void> = Promise.resolve()

  const url = (p: string): string => new URL(p, deps.origin).href
  function show(next: PhoneLink, why: string | null = null): void {
    if (next !== 'connected') unhold()
    if (link === next && note === why) return
    link = next
    note = why
    deps.changed()
  }
  function clear(): void {
    cancel?.()
    cancel = null
    dueAt = Infinity
  }
  function schedule(ms: number): void {
    clear()
    dueAt = deps.now() + ms
    cancel = deps.later(tick, ms)
  }
  function unhold(): void {
    held?.abort()
    held = null
    cancelAgain?.()
    cancelAgain = null
  }
  function reset(): void {
    epoch++
    unhold()
    waitFails = 0
    waitAfter = -Infinity
    againAt = -Infinity
    calls = 0
    calmUntil = -Infinity
    due.clear()
    queued.clear()
    lastSent = null
    pollMs = POLL_MS
    fails = 0
    refused = false
    denied = 0
    shops = []
    shopsAt = -Infinity
    // One still on its way must not arrive for a key or a link that is no more.
    dropUploads.abort()
    dropUploads = new AbortController()
    chats.forget()
    uploaded.clear()
    missed.clear()
    noPicturesUntil = -Infinity
    sparing = createSparing()
    slash = files = false
    picturesAfter = -Infinity
  }
  function poke(asks = false): void {
    if (!(asks ? linked() : watched())) return
    if (inFlight) { dirty = true; asking ||= asks; return }
    const ms = soon()
    if (dueAt - deps.now() > ms) schedule(ms)
  }
  const linked = (): boolean => on && !dead && link === 'connected'
  const watched = (): boolean => linked() && pollMs <= ACTIVE_MS
  /** At once, unless the last sync began less than a second ago. */
  const soon = (): number => Math.max(0, beganAt + SOON_MS - deps.now())
  /** A sync now: the server has something, or waits for an answer. */
  function hurry(): void {
    if (!linked()) return
    if (inFlight) urgent = true
    else schedule(0)
  }

  /** Begun by every sync that went well, unless one is held already. So the syncs are the clock of the pauses, and a
   *  server that calls again and again cannot make a tight loop. */
  function hold(): void {
    const token = key
    if (held || !on || dead || !token || deps.key() !== token || deps.now() < Math.max(waitAfter, calmUntil, againAt)) return
    const mine = held = new AbortController(), began = deps.now()
    void (async () => {
      const res = await deps.fetch(url('/api/blue/device/wait'), {
        method: 'POST', redirect: 'error', signal: AbortSignal.any([mine.signal, AbortSignal.timeout(WAIT_MS)]), headers: { authorization: `Bearer ${token}` }
      })
      const body: unknown = res.status === 200 ? await res.json() : null
      if (mine.signal.aborted) return
      if (res.status === 404) { held = null; waitAfter = deps.now() + NO_PICTURES_MS; return } // an older server
      // A refused key is the sync's to notice.
      if (!isObject(body) || typeof body.now !== 'boolean') throw new Error(`wait ${res.status}`)
      held = null
      waitFails = 0
      if (body.now) {
        if (++calls > 1) calmUntil = deps.now() + Math.min(BACKOFF_MAX, 1000 * 2 ** Math.min(calls, 10))
        return hurry()
      }
      calls = 0
      if (typeof body.again === 'number' && body.again > 0) {
        // Asked again on a clock of its own: this costs the computer nothing, a sync looks at every panel.
        const ms = Math.min(3600, Math.max(3, body.again)) * 1000
        againAt = deps.now() + ms
        cancelAgain?.()
        cancelAgain = deps.later(() => { againAt = -Infinity; hold() }, ms)
      }
      else if (deps.now() - began < HELD_MS) waitAfter = deps.now() + HELD_MS
      else hold()
    })().catch((err) => {
      if (mine.signal.aborted) return
      held = null
      waitAfter = deps.now() + Math.min(BACKOFF_MAX, 2500 * 2 ** Math.min(++waitFails, 10))
      deps.log('blue: phone wait', err)
    })
  }

  /** For ten minutes, and beside the sync: a list that is slow or fails holds up nothing. */
  function loadShops(token: string): void {
    if (loadingShops || deps.now() - shopsAt < SHOPS_MS) return
    loadingShops = true
    const mine = epoch
    void deps.shops(token).then((list) => {
      if (epoch !== mine) return
      shops = list
      shopsAt = deps.now()
      poke()
    }, (err) => {
      deps.log('blue: phone shops', err)
      if (epoch === mine) shopsAt = deps.now() - SHOPS_MS + 60_000
    }).finally(() => { loadingShops = false })
  }

  /** A picture is named only once the server has it; one that will not get there is replaced by a line. */
  const pictured = (view: PhoneView): Omit<PhoneState, 'shops'> => ({ ...view, messages: view.messages.map(({ file, video, ...m }) => {
    const { picture, pictures, ...rest } = m
    if (picture === undefined || file) return m
    const there = pictures?.filter((id) => uploaded.has(id)) ?? []
    // The others are never named without the first one.
    const named = uploaded.has(picture) ? { ...rest, picture, ...(there.length ? { pictures: there } : {}) } : rest
    const lost = picturesOf(m).some((id) => !uploaded.has(id) && (deps.now() < noPicturesUntil || (missed.get(id) ?? 0) >= PICTURE_TRIES))
    return lost ? { ...named, text: withNote(rest.text, video) } : named
  }), ...(view.tries ? { tries: view.tries.map(({ picture, ...card }) => picture !== undefined && uploaded.has(picture) ? { ...card, picture } : card) } : {}) })
  /** Beside the sync, so that a slow way up holds up no message and no stop. */
  function sendPictures(ids: string[], token: string): void {
    const waiting = ids.filter((id) => !uploaded.has(id) && (missed.get(id) ?? 0) < PICTURE_TRIES)
    if (uploading || !waiting.length || deps.now() < noPicturesUntil || deps.now() < picturesAfter) return
    uploading = true
    const mine = epoch, { signal } = dropUploads
    void (async () => {
      for (const id of waiting) {
        if (!on || dead || epoch !== mine || deps.key() !== token) return
        // Asked for only now: the owner may have switched something off since the state was made.
        const picture = deps.picture(token, id)
        // Counted, or a picture whose file is gone would bring a new sync every second and never its line on the phone.
        if (!picture) { missed.set(id, PICTURE_TRIES); continue }
        let status = 0
        try {
          const res = await deps.fetch(url('/api/blue/device/picture'), {
            method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(picture.video ? 3 * PICTURE_MS : PICTURE_MS)]),
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ device: deps.memory.device(), id, mime: picture.video ? 'video/mp4' : 'image/jpeg', data: picture.data, caption: picture.caption })
          })
          status = res.status
        } catch (err) { if (epoch === mine) deps.log('blue: phone picture', err) }
        if (epoch !== mine) return
        if (status === 404) { noPicturesUntil = deps.now() + NO_PICTURES_MS; break } // an older server
        if (status === 204) uploaded.add(id)
        // Too large will be too large again. Anything else (not linked yet, too many, a server fault, no network) may pass:
        // the next try waits, or the three tries are gone in three seconds of a one-minute limit.
        // An older server refuses the type of a video, today and in half a minute.
        else if (status === 413 || (status === 400 && picture.video)) missed.set(id, PICTURE_TRIES)
        else { missed.set(id, (missed.get(id) ?? 0) + 1); picturesAfter = deps.now() + PICTURE_WAIT_MS; break }
      }
      poke()
    })().catch((err) => deps.log('blue: phone picture', err)).finally(() => { uploading = false })
  }

  function failed(): number {
    fails++
    lastSent = null // what the server has now is not known
    show('offline')
    return Math.min(BACKOFF_MAX, 2500 * 2 ** Math.min(fails, 10))
  }

  /** The answer is when to ask next. */
  async function sync(): Promise<number> {
    if (!on || dead) return KEY_MS
    const token = deps.key()
    // The first key after the start changes nothing: the answers left from before stay due.
    if (token !== key) { if (key !== null) reset(); key = token }
    if (!token) { show('nokey'); return KEY_MS }
    if (refused && deps.now() < retryAt) return KEY_MS
    const mine = epoch
    const current = (): boolean => on && !dead && epoch === mine && deps.key() === token
    if (link === 'off' || link === 'nokey' || (link === 'refused' && !refused)) show('connecting')
    refused = false
    loadShops(token)
    dirty = asking = urgent = false
    const all = await deps.view(token, slash)
    if (deps.now() >= sparedUntil) sparing = createSparing()
    const left = sparing.out(), view = forOlder(all, left)
    const whole = fitState({ ...pictured(view), pairsAgain: true }, shops)
    const state = asOlder(whole, left)
    const json = JSON.stringify(state)
    if (deps.now() - syncedAt > GONE_MS) lastSent = null
    const device = { id: deps.memory.device(), name: deps.name }
    const acks = [...due].slice(0, ACKS_MAX).flatMap((id) => {
      const h = deps.memory.find(id)
      return h && h.ok !== null ? [{ id, ok: h.ok, ...(h.error ? { error: h.error } : {}) }] : []
    })
    if (!current()) return 0
    const askedAt = deps.now()

    let status: number, body: unknown
    try {
      const res = await deps.fetch(url('/api/blue/device/sync'), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ device, ...(json === lastSent ? {} : { state }), acks })
      })
      status = res.status
      body = status === 200 || status === 409 ? await res.json() : status === 403 ? await res.json().catch(() => null) : null
    } catch (err) {
      if (!current()) return 0
      deps.log('blue: phone sync', err)
      return failed()
    }
    // The answer belongs to a key or a switch that is no more.
    if (!current()) return 0
    if (status === 401 || status === 403) {
      refused = true
      retryAt = status === 401 ? deps.now() + Math.min(DENIED_MAX, 15_000 * 2 ** denied++) : Infinity
      show('refused', status === 401 ? 'A Haszno most nem fogadta el a gép kulcsát. Az app magától újrapróbálja. Ha nem jön helyre, a gépen BLUE beállításaiban válaszd az „Összekötés újra” gombot.' : (isObject(body) && cleanText(body.error, 300)) || 'Ehhez a bolt tulajdonosának módosítási jogú kulcsa kell.')
      return KEY_MS
    }
    if (status === 409 && isObject(body) && body.code === 'other_device') {
      fails = 0
      lastSent = null // the other computer's state stands there now
      chats.forget()
      pollMs = POLL_MS
      show('other')
      return BACKOFF_MAX
    }
    // An older server refuses a field it does not know: the rest must still get there.
    // An only slightly older one keeps the rest. A group that is not in this state changes nothing.
    if (status === 400) {
      const adding = sparing.adding()
      if (sparing.refused(groupsIn(whole))) {
        sparedUntil = deps.now() + NO_PICTURES_MS
        // A refused addition leaves the server with what it took before.
        if (!adding) lastSent = null
        return 0
      }
    }
    if (status !== 200 || !isObject(body) || !Array.isArray(body.commands)) return failed()
    fails = 0
    denied = 0
    lastSent = json
    syncedAt = deps.now()
    const more = sparing.taken(groupsIn(whole)), takes = body.slash === true
    // The first answer that takes the commands: they follow at once.
    const oneMore = more || (takes && !slash)
    slash = takes
    files = body.files === true
    for (const a of acks) due.delete(a.id)
    const wasOpen = pollMs <= ACTIVE_MS
    pollMs = typeof body.pollSeconds === 'number' && Number.isFinite(body.pollSeconds) ? Math.min(60, Math.max(2, body.pollSeconds)) * 1000 : POLL_MS
    if (!wasOpen && pollMs <= ACTIVE_MS) againAt = -Infinity
    show('connected')
    const sent = view.messages.flatMap((m) => m.file ? [] : picturesOf(m))
    // The server need not keep what is not named: once it has room for these, they go up again.
    if (view !== all) for (const id of all.messages.flatMap(picturesOf)) if (!sent.includes(id)) uploaded.delete(id)
    sendPictures([...sent, ...(state.tries ? view.tries ?? [] : []).flatMap((x) => x.picture ?? [])], token)
    if (Array.isArray(body.refusedTries) && body.refusedTries.length) deps.refusedTries?.(body.refusedTries.filter((id): id is string => typeof id === 'string' && UUID.test(id)))
    // Only what the phone was offered with this very state.
    const opened = chats.want(wantedChats(body.chats).filter((id) => state.panels?.some((p) => p.id === id && p.chat)), wantedBefore(body.older), {
      same: current,
      read: async (id, before) => { const chat = await deps.chat?.(token, id, before, slash) ?? null; return chat && !files ? withoutFiles(chat) : chat },
      send: async (agent, chat, signal, before) => {
        const { status } = await deps.fetch(url('/api/blue/device/chat'), {
          method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(PICTURE_MS)]),
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ device: deps.memory.device(), agent, ...(before ? { before } : {}), chat })
        })
        if (status === 204 && !before) deps.chatSent?.(agent, chat)
        return status
      }
    })
    // The server had called for it, as it does for a command. Not always believed: tabs that take each other's turn would make a loop.
    if (opened && deps.now() - openedAt >= OPENED_MS) { openedAt = deps.now(); calls = 0; calmUntil = -Infinity }
    for (const raw of (body.commands as unknown[]).slice(0, COMMANDS_MAX)) {
      const c = parseCommand(raw)
      if (c && take(c, token, askedAt)) { calls = 0; calmUntil = -Infinity }
    }
    // Else the sync that follows at once does it.
    if (!urgent && !oneMore) hold()
    return oneMore ? 0 : pollMs
  }

  function tick(): void {
    clear()
    if (!on || dead || inFlight) return
    inFlight = true
    beganAt = deps.now()
    net = net.then(sync).catch((err) => { deps.log('blue: phone', err); return POLL_MS }).then((wait) => {
      inFlight = false
      if (on && !dead) schedule(urgent && link === 'connected' ? 0 : dirty && (asking ? linked() : watched()) ? Math.min(wait, soon()) : wait)
    })
  }

  /** The server repeats a command until it has the answer; it runs once. True for one not seen before. */
  function take(c: PhoneCommand, token: string, askedAt: number): boolean {
    if (queued.has(c.id) || running === c.id) return false
    const known = deps.memory.find(c.id)
    if (known) {
      // Written down and never finished: the app stopped in the middle, and it must not run again.
      if (known.ok === null) deps.memory.remember({ id: c.id, ok: false, error: 'Az app közben leállt, ezért nem biztos, hogy BLUE megkapta. Nézd meg, és ha kell, küldd el újra.' })
      due.add(c.id) // goes with the next sync
      return false
    }
    if (c.kind === 'stop') stops++
    if (c.kind === 'auto') autos++
    const mine = epoch, seen = c.kind === 'auto' ? autos : stops
    queued.add(c.id)
    // Switching something off waits for nothing that is still being done.
    if (off(c)) { void execute(c, token, mine, seen, askedAt).catch((err) => deps.log('blue: phone command', err)); return true }
    work = work.then(() => execute(c, token, mine, seen, askedAt)).catch((err) => deps.log('blue: phone command', err))
    return true
  }

  async function execute(c: PhoneCommand, token: string, mine: number, seen: number, askedAt: number): Promise<void> {
    const same = (): boolean => on && !dead && epoch === mine && deps.key() === token
    // Fetched but not started when the switch or the key changed: dropped, and not remembered.
    if (!same()) return
    queued.delete(c.id)
    // An „on” that waited does not come after a later „off”.
    const overtaken = (): boolean => c.kind === 'auto' ? !off(c) && seen !== autos : c.kind !== 'stop' && c.kind !== 'reply' && c.kind !== 'halt' && c.kind !== 'choose' && c.kind !== 'tell' && c.kind !== 'update' && c.kind !== 'brain' && c.kind !== 'try' && !(c.kind === 'slash' && c.ask) && seen !== stops
    const late = (): boolean => deps.now() - askedAt > LATE_MS
    const tooLate = 'A gép közben nem volt elérhető, ezért az üzenet lejárt, és nem indult el.'
    const result: PhoneHandled = { id: c.id, ok: true }
    const own = off(c)
    if (!own) running = c.id
    try {
      if (own) await deps.command(c, same)
      else if (overtaken()) Object.assign(result, { ok: false, error: c.kind === 'auto' ? 'Közben újra átállítottad, ezért ez már nem számít.' : 'Utána leállítást kértél, ezért nem indult el.' })
      else if (late()) Object.assign(result, { ok: false, error: tooLate })
      else if (c.pictures === null && (c.kind === 'slash' || c.kind === 'fix')) Object.assign(result, { ok: false, error: 'Ehhez nem küldhetsz képet, ezért nem indult el. Küldd el újra kép nélkül.' })
      else if (c.pictures === null) Object.assign(result, { ok: false, error: 'A képek hibásan érkeztek a géphez, ezért az üzenet nem ment át. Küldd el újra.' })
      // A stop does no harm twice, so it does not need the note.
      else if (!deps.memory.remember({ id: c.id, ok: null }) && c.kind !== 'stop') Object.assign(result, { ok: false, error: 'A gép nem tudta feljegyezni az üzenetet, ezért nem indult el.' })
      else {
        // The server has the owner's own pictures: they are not sent back up.
        if (c.picture) for (const id of [c.id.toLowerCase(), ...c.pictures ?? []]) uploaded.add(id)
        const alive = (): boolean => same() && !overtaken() && !late()
        await deps.command(c, alive).catch((err) => {
          if (!alive() || !deps.again?.(err)) throw err
          deps.log('blue: phone command, once more', err)
          return deps.command(c, alive)
        })
      }
    } catch (err) {
      deps.log('blue: phone command', err)
      Object.assign(result, { ok: false, error: !own && late() ? tooLate : cut(deps.explain(err), 300) })
    } finally { if (!own) running = null }
    if (dead) return // it stays written down as begun
    deps.memory.remember(result)
    if (!same()) return
    due.add(c.id)
    hurry()
  }

  return {
    status: () => ({ link, note }),
    busy: () => running !== null || queued.size > 0,
    set(next) {
      if (dead) return Promise.resolve()
      if (next) {
        on = true
        if (!started) {
          started = true
          // An answer the app could not give before it was closed.
          for (const h of deps.memory.answered().slice(-ACKS_MAX)) due.add(h.id)
        }
        refused = false
        fails = 0
        if (link === 'off' || link === 'refused') show('connecting')
        schedule(0)
        return Promise.resolve()
      }
      if (!on) return Promise.resolve()
      on = false
      clear()
      reset()
      show('off')
      // After the request under way, so that it cannot bring the link back.
      net = net.then(async () => {
        const token = deps.key()
        if (!token) throw new Error('unlink without a key')
        const res = await deps.fetch(url(`/api/blue/device?id=${encodeURIComponent(deps.memory.device())}`), {
          method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { authorization: `Bearer ${token}` }
        })
        if (!res.ok) throw new Error(`unlink ${res.status}`)
      }).catch((err) => {
        deps.log('blue: phone off', err)
        if (!on) show('off', 'A haszno.com-on most nem sikerült törölni a kapcsolatot. A gép már nem fogad üzenetet, a várakozók 5 percen belül lejárnak. Ha volt ott mentett beszélgetés, legfeljebb 10 napig maradhat meg. Ha előbb törölnéd, kapcsold be, és amikor azt írja: Kapcsolódva, kapcsold ki újra.')
      })
      return net
    },
    withdraw() {
      chats.forget()
      hurry()
    },
    poke,
    resend: (id) => chats.again(id),
    watched,
    dispose() {
      dead = true
      clear()
      unhold()
      dropUploads.abort()
      chats.forget()
    }
  }
}
