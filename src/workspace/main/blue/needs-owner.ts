// What takes the owner's yes on every level and whatever switch, rule or plan would let it go: publishing, paying and spending
// credits, sending to a buyer or a supplier, deleting, orders, pushing and merging code. Pure. The Haszno side of it is reach.ts
// (every change is asked but the draft saves named there); here is the computer, and what "Csak néz" leaves.
import type { BlueMachineAsk } from '../../types'
import { isApiChange, isRead } from './reach'
import { isKnownTool, isTeamTool, isWrite, type ToolDef } from './logic'
import { fold } from './memory'

// ── Words for another agent ─────────────────────────────────────────────────

/** Within a sentence, in both orders. */
const near = (a: string, b: string, far = 60): string => `(?:${a})[^.!?\\n]{0,${far}}(?:${b})|(?:${b})[^.!?\\n]{0,${far}}(?:${a})`
const SEND = '\\b(?:kuld\\w*|kikuld\\w*|elkuld\\w*|irj\\w*|irni\\b|ird (?!at\\b)|megir\\w*|valaszol\\w*|ertesit(?:s|e(?:ni|d))\\w*|uzenj\\w*|uzenni\\b|levelezz\\w*|hivd|e-?mailez\\w*|send\\w*|reply|notify|writ(?:e|ing) (?:to|back)|(?:e-?mail|messag(?:e|ing)|text|contact|inform) (?:the|a|an|our|my|every|all|each|to))'
const PEOPLE = '\\b(?:vevo\\w*|vasarlo\\w*|ugyfel\\w*|ugyfele\\w*|beszallito\\w*|szallito\\w*|nagyker\\w*|gyarto\\w*|partner\\w*|feliratkozo\\w*|erdeklodo\\w*|customers?|clients?|buyers?|suppliers?|vendors?|wholesalers?|subscribers?|shoppers?)\\b'
const ORDER = '\\b(?:rendeles\\w*|orders?)\\b'
const LIVE = '\\b(?:eles(?:be|re|ben|en)?|production|prod|live)\\b'
/** /name as it is typed, not a path. */
const SLASHED = '(?:^|[\\s„"\'(`])/[a-z0-9][\\w.:-]*(?![\\w/])'
/** Without accents. Too wide only means one card more, so what is forbidden in a task ("ne pusholj") counts as well. A noun of a
 *  shop alone does not: "javítsd a rendelések oldalát" is plain work. */
const ASKED: readonly (readonly [string, RegExp])[] = ([
  ['kód feltöltése vagy beolvasztása', [
    '\\bpush(?!-?(?: ?ertesit| ?notif| ?uzenet|state|\\())\\w*', '\\bgit send-', '\\bmerge\\w*', '\\bmergel\\w*', 'beolvasz\\w*', 'olvas(?:sz|zd|zad|zatok)\\w* (?:be|ossze)\\b', '\\brebase\\w*[^.\\n]{0,30}\\b(?:main|master)\\b',
    near('\\b(?:pull requests?\\w*|pull-request\\w*|prs?)\\b', '\\b(?:nyiss\\w*|nyit\\w*|megnyit\\w*|keszit\\w*|csinal\\w*|kuld\\w*|bekuld\\w*|ad(?:d|j) be|zard|zarj\\w*|open\\w*|creat\\w*|mak(?:e|ing)|submit\\w*|rais\\w*|fil(?:e|ing)|land\\w*|clos\\w*|approv\\w*|jovahagy\\w*|hagyd jova)\\b'),
    '\\bgh (?:pr|issue|release|repo|workflow|api|secret) (?!view|list|status|checks|diff)', '\\bgx (?:land|merge)\\b', '\\btolts\\w* fel\\b', '\\bfeltolt\\w*(?! (?:hiba|gomb|urlap|mezo|oldal|kep))'
  ]],
  ['közzététel vagy élesítés', [
    'kozzet\\w*', 'kozze(?=[ -]?te)', '\\btedd kozze', '\\bpublish\\w*', '\\bpublikal\\w*', '\\bdeploy\\w*', '\\belesit\\w*', '\\bship (?:it|this)\\b', '\\bgo(?:es)? live\\b', '\\brelease\\w*', '\\bvercel\\b', '\\bposztol\\w*',
    near('\\b(?:rakd|tedd|told|vidd|menjen|kuldd|kirak\\w*|kitesz\\w*|kitol\\w*|put|roll\\w*|bring|migra\\w*|run|futtas\\w*)\\b', LIVE, 40), '\\b(?:adj|add|adjatok) ki\\b', '\\bkiad(?:ni|as|ast|asa)\\b', '\\bkapcsold (?:be )?eles'
  ]],
  ['fizetés vagy kreditköltés', [
    '\\b(?:ki|be|meg|elo)?fizes(?:s|d)\\w*', '\\b(?:ki|be)fizet\\w*', '\\bfizetni\\b', '\\belofizet(?:ni|es\\w* (?:indit|vegy|kot|kapcs))\\w*', '\\bvasarol\\w*', '\\bmegvasarol\\w*', '\\bvegyel\\b', '\\bvedd meg\\b', '\\bmegven\\w*', '\\bmegvesz\\w*',
    '\\b(?:el)?kolt(?:s|esd|sd|hets|eni)\\w*', '\\bkredit(?:et|bol|jet|jeib|eket)\\b', '\\bpay (?!ment|load|wall|pal)', '\\bpurchas(?:e|ing)\\b', '\\bbuy(?:ing)?\\b(?! (?:now|button|box|page))', '\\bspend\\w*', '\\btop ?up\\b', '\\bhaszno_market_', '\\bsubscribe to\\b', '\\butalj\\w*', '\\brefund (?!page|button|form)', '\\bterits\\w* vissza', '\\bvisszaterit(?:s|en|eni)\\w*'
  ]],
  ['üzenet vevőnek vagy beszállítónak', [near(SEND, PEOPLE), '\\b(?:hirlevelet|newsletter)\\b[^.!?\\n]{0,40}\\b(?:kuld|send)\\w*', '\\b(?:kuld|send)\\w*[^.!?\\n]{0,40}\\b(?:hirlevel|newsletter|kampany|campaign)\\w*']],
  ['törlés', [
    '\\b(?:ki|le)?torol\\w*', '\\b(?:ki|le)?torles\\w*', '\\bdelet\\w*', '\\brm -\\w*', '\\btruncat\\w*', '\\bdrop (?:table|database|schema|column|index|the)\\b', '\\bwip(?:e|ing)\\b', '\\bpurg(?:e|ing)\\b', '\\beras(?:e|ing)\\b', '\\bdestroy\\w*', '\\breset --hard\\b', '\\bgit clean\\b', '\\bforce[ -]push\\w*',
    '\\burits\\w* ki\\b', '\\bkiurit\\w*', '\\bdobd (?:el|ki)\\b', near('\\b(?:tavolit\\w*|eltavolit\\w*|remov\\w*)', '\\b(?:adat\\w*|tabla\\w*|sorok\\w*|fajl\\w*|mappa\\w*|ag(?:at|ak|akat)?|munkafa\\w*|termek\\w*|fiok\\w*|felhasznalo\\w*|data|tables?|rows?|records?|files?|folders?|director(?:y|ies)|branch\\w*|worktrees?|products?|accounts?|users?|backups?)\\b', 40)
  ]],
  ['rendelés', [
    '\\b(?:meg)?rendel(?:d|j|jel|jen|jek|jetek|ni)\\b', '\\bmegrendel\\w*',
    near(ORDER, '\\b(?:ad(?:d|j|jon|jal|ni) (?:fel|le)|lead(?:ni)?|felad\\w*|tovabbit\\w*|lemond\\w*|mondd le|elutasit\\w*|utasits\\w*|jovahagy\\w*|hagyd jova|teljesit\\w*|modosits\\w*|stornoz\\w*|torol\\w*|szallits\\w*|csomagol\\w*|place|placing|cancel\\w*|approv\\w*|forward\\w*|ship(?:ping)? (?:the|this|all|it)|fulfil\\w*|refund\\w*|reject\\w*)\\b', 40),
    '\\bstornoz\\w*', '\\bszamlazd\\b', '\\ballits\\w* ki [^.!?\\n]{0,30}szamla\\w*'
  ]],
  // Its name does not say what it does, and the app does not know either: it may push or publish.
  ['skill vagy perjeles parancs', ['(?:^|\\n)\\s*/[a-z0-9][\\w.:-]*(?=\\s|$)', near(SLASHED, '\\b(?:skill\\w*|slash|perjel\\w*|parancs\\w*|commands?)\\b', 40), near('\\b(?:hasznald|hasznalj\\w*|futtas\\w*|inditsd|use|using|run|invoke)\\b', '\\bskill\\w*', 60)]]
] as const).map(([what, words]) => [what, new RegExp(words.join('|'))] as const)

/** What in a task or a message always takes the owner's yes, in a Hungarian word or two; null: nothing found. A safety net, no
 *  proof: an agent of the owner has the owner's rights, so it is told the rule too (ON_ITS_OWN). */
export function needsOwner(text: string): string | null {
  const plain = fold(text)
  return ASKED.find(([, words]) => words.test(plain))?.[0] ?? null
}
export const BECAUSE = (what: string): string => ` Ez a kapcsolóid mellett is a te döntésed, mert szerepel benne: ${what}.`
export const NOT_APART = ' Ezt a kapcsolóid mellett is te döntöd el: nem külön munkafában dolgozna, ezért amit átír, azt lehet, hogy nem tudod visszavonni.'
/** Goes with a task the owner has not read before. */
export const ON_ITS_OWN = '\n\nA Haszno app szabálya ehhez a feladathoz: a tulajdonos nem olvasta el előre, ezért ezekhez külön az ő igene kell. Ne pusholj, ne nyiss és ne olvassz be pull requestet, ne tegyél közzé és ne élesíts semmit, ne fizess és ne költs kreditet, ne nyúlj rendeléshez, ne írj vevőnek vagy beszállítónak, és ne törölj olyat, ami nem hozható vissza. Ha ilyen kell, állj meg, és kérdezd meg itt.'

// ── Cards of the computer ───────────────────────────────────────────────────

/** What can be undone, or changes nothing that lasts. Anything not named here is asked always: a new kind of card too. */
const UNDOABLE: ReadonlySet<BlueMachineAsk['action']> = new Set(['start', 'interrupt', 'pause', 'close'])
/** The words the other agent would get. */
export const givenTo = (ask: Pick<BlueMachineAsk, 'action' | 'details'>): string => ask.action === 'start' ? ask.details.filter((d) => d.label === 'Név' || d.label === 'Feladat').map((d) => d.value).join('\n') : ''
/** always: this very one is asked whatever its kind (a command, a folder of the owner's own, a work tree that would go). */
export const mayGoFree = (ask: Pick<BlueMachineAsk, 'action' | 'details'>, always = false): boolean => !always && UNDOABLE.has(ask.action) && needsOwner(givenTo(ask)) === null

// ── Haszno ──────────────────────────────────────────────────────────────────

/** Market figures cost credits; reading what is left of them does not. */
const PAID_TOOL = /^haszno_market_(?!usage$)/
const PAID_PATH = /^\/api\/data(?:\/|$)/i
/** Whatever the server says of the tool: a call that may spend credits is no free look. */
export function spendsCredits(name: string, args: Record<string, unknown>): boolean {
  if (PAID_TOOL.test(name)) return true
  return (name === 'haszno_api_call' || name === 'haszno_api_read') && (typeof args.path !== 'string' || PAID_PATH.test(args.path))
}
/** Runs without a card: the server calls it a read, and nothing above says otherwise. */
export const freeLook = (tool: ToolDef, args: Record<string, unknown>): boolean => isRead(tool) && !isApiChange(tool.name, args) && !spendsCredits(tool.name, args)

// ── "Csak néz" ──────────────────────────────────────────────────────────────

/** The team's tools that change nothing: they look, speak to the owner, stop, or put something on the owner's list. */
const LOOKS = new Set([
  'look_at_page', 'check_in_browser', 'report', 'list_agents', 'read_agent', 'stop_agent', 'tell_owner', 'show_picture', 'show_video', 'show_drawing', 'show_animation', 'show_made_video',
  'look_at_owner_picture', 'read_owner_file', 'suggest', 'gather_ideas', 'read_ideas', 'remember', 'search_history', 'agent_advice', 'propose_schedule', 'find_haszno', 'use_haszno', 'finish_run'
])
/** Why a tool is closed on that level; use_haszno is let in and judged by its own tool. */
export const closedToLooking = (name: string): boolean => isTeamTool(name) ? isWrite(name) : isKnownTool(name) ? !LOOKS.has(name) : name !== 'use_haszno'
export const LOOKS_ONLY = 'Refused: the owner has set BLUE to „Csak néz”: nothing is changed, saved, started or asked for. Put what you would do on the owner\'s list with suggest, or tell them; only they can choose another level, in BLUE\'s settings at the computer.'
export const LOOKS_ONLY_PROMPT = '\n\nThe owner has set you to „Csak néz” in this run: you look, answer, draw and suggest. You start no team, save no draft and ask for no change; such tools are refused. What should be done goes on the owner\'s list with suggest.'
