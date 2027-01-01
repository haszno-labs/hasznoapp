// What takes the owner's yes on every level and whatever switch, rule or plan would let it go: publishing, paying and spending
// credits, sending to a buyer or a supplier, deleting, orders, pushing and merging code. Pure. The Haszno side of it is reach.ts
// (every change is asked but the draft saves named there); here is the computer, and what "Csak néz" leaves.
import type { BlueMachineAsk } from '../../types'
import { isApiChange, isRead } from './reach'
import { isKnownTool, isObject, isTeamTool, isWrite, type ToolDef } from './logic'
import { fold } from './memory'

// ── Words for another agent ─────────────────────────────────────────────────

/** Within a sentence, in both orders. */
const near = (a: string, b: string, far = 60): string => `(?:${a})[^.!?]{0,${far}}(?:${b})|(?:${b})[^.!?]{0,${far}}(?:${a})`
const SEND = '\\b(?:kuld\\w*|kikuld\\w*|elkuld\\w*|irj\\w*|irni\\b|ird (?!at\\b)|megir\\w*|valaszol\\w*|ertesit(?:s|e(?:ni|d))\\w*|uzenj\\w*|uzenni\\b|levelezz\\w*|hivd|e-?mailez\\w*|send\\w*|reply|notify|writ(?:e|ing) (?:to|back)|(?:e-?mail|messag(?:e|ing)|text|contact|inform|tell) (?:the|a|an|our|my|every|all|each|to))'
const PEOPLE = '\\b(?:vevo\\w*|vasarlo\\w*|ugyfel\\w*|ugyfele\\w*|beszallito\\w*|szallito\\w*|nagyker\\w*|gyarto\\w*|partner\\w*|feliratkozo\\w*|erdeklodo\\w*|customers?|clients?|buyers?|suppliers?|vendors?|wholesalers?|subscribers?|shoppers?)\\b'
const ORDER = '\\b(?:rendeles\\w*|orders?)\\b'
const LIVE = '\\b(?:eles(?:be|re|ben|en)?|production|prod|live)\\b'
/** Not a "live preview", an "aria-live" or a production build. */
const LIVE_ONE = '(?<!aria-)\\b(?:eles(?:be|re|ben|en|rol|hez)?|production|prod|live)\\b(?!-| (?:preview|region|search|reload|chat|view|update|regions|build|bundle|mode|elonezet|kep|vita|szel))'
const CHANGE = '\\b(?:(?:at|be|ki|fel|le)?allits\\w*|(?:at)?ird|irj\\w*|atir\\w*|(?:meg)?valtoztas\\w*|(?:meg)?modosits\\w*|csereld|cserelj\\w*|(?:ki|le)csere\\w*|frissits\\w*|javits\\w*|emeld|csokkents\\w*|kapcsold|adj|add|tedd|vedd|chang(?:e|ing)|set|updat(?:e|ing)|edit|modify|adjust|switch|turn|enable|disable|fix|patch|replace|rename|add|writ(?:e|ing)|apply|raise|lower)\\b'
/** "küldd fel", "vidd most fel", "fel kell tölteni", "felküldöd"; not "tedd fel a kérdést". */
const UPWARD = '(?:kuld\\w*|vidd|vig[yd]\\w*|visz\\w*|rakd|rakj\\w*|tedd|tegy\\w*|told|tolj\\w*|nyomd|nyomj\\w*|dobd|dobj\\w*|tolts\\w*|toltod|tolti\\w*|masold|masolj\\w*|mentsd|ments\\w*)'
const REMOTE = '\\b(?:github\\w*|gitlab\\w*|bitbucket\\w*|npm-?re|origin(?:re|ra|be)|upstream(?:re|be)|(?:tavoli|kozponti|kozos) (?:tarolo|tarhely|repo|ag|szerver|git)\\w*|remote (?:repo\\w*|branch\\w*|server))\\b'
const MOVE = '\\b(?:kuld\\w*|(?:at|fel|ki)?(?:kuld|vi[dgsn]|tolt|mentes|masol)\\w*|mentsd|ments\\w*|rakd|rakj\\w*|tedd|tegy\\w*|told|tolj\\w*|nyomd|telepits\\w*|szinkroniz\\w*|send(?:s|ing)?|sync(?:s|ing|hronize)?|mov(?:e|ing)|cop(?:y|ying)|mirror|submit\\w*|transfer\\w*|put|upload\\w*)\\b'
const ADDRESS = '[\\w.+-]+@[\\w-]+\\.\\w'
const MAIL = '\\b(?:e-?mail\\w*|level(?:et|eket)|sms\\w*|whatsapp\\w*|viber\\w*|messenger\\w*)\\b'
const BRANCH = '\\b(?:(?:main|master)(?:nel|rel|be|re)?(?!\\.)|ag(?:at|akat|gal|akkal)|branch\\w*)\\b'
/** Somebody by name, in Hungarian: "Írj Kovács Jánosnak". A thing has an article there ("a React Querynek"), a person has none. In
 *  English nothing tells "Tell Anna" from "Tell Vite", so there only an address or a word for who it is counts. */
const TELL = '(?<!\\p{L})(?:[Íí]rj(?:ál|atok)?|[Íí]rd|[Ss]zólj(?:ál|atok)?|[Üü]zenj(?:él|etek)?|[Kk]üld[jd](?:él|etek)?|[Vv]álaszolj(?:ál|atok)?|[Mm]ondd?)(?!\\p{L})'
const NAME = '(?!Claude|Codex|Blue)\\p{Lu}\\p{Ll}+(?:-\\p{Lu}\\p{Ll}+)?', TO_ONE = `${NAME}n[ae]k(?![\\p{L}-])`
const TO_FULL = `(?<!(?<!\\p{L})[Aa]z? )(?:[Dd]r\\. )?(?:${NAME} )+${TO_ONE}`
const PERSON = new RegExp([
  `${TELL} (?:[^.!?\\p{Lu}]{0,40} )?${TO_FULL}`, `(?<!\\p{L})(?<!\\p{Lu}\\p{L}* )${TO_FULL} (?:[^.!?]{0,20} )?${TELL}`,
  `${TELL} (?:(?:egy|pár|rövid|el|meg|most|majd|vissza|üzenetet|levelet|e-?mailt|sort|választ) ){0,4}${TO_ONE}`
].join('|'), 'u')
/** An order as a wish, not as a word for a list: at the head of a sentence, or behind one of these. */
const HEAD = '(?:^|\\n|[.,;:!?(] ?|\\b(?:and|then|please|to|also|now|just|must|should|will|can|could) )'
/** /name as it is typed, not a path. */
const SLASHED = '(?:^|[\\s„"\'(`])/[a-z0-9][\\w.:-]*(?![\\w/])'
/** Without accents. Too wide only means one card more, so what is forbidden in a task ("ne pusholj") counts as well. A noun of a
 *  shop alone does not: "javítsd a rendelések oldalát" is plain work. */
const TO_SOMEBODY = 'üzenet vevőnek vagy beszállítónak'
const ASKED: readonly (readonly [string, RegExp])[] = ([
  ['kód feltöltése vagy beolvasztása', [
    '\\bpush(?!-?(?: ?ertesit| ?notif| ?uzenet|state|\\())\\w*', '\\bgit send-', '\\bmerge\\w*', '\\bmergel\\w*', 'beolvasz\\w*', 'olvas(?:sz|zd|zad|zatok)\\w* (?:be|ossze)\\b', '\\bosszefesul\\w*', '\\bfesul\\w* ossze\\b', '\\brebase\\w*[^.]{0,30}\\b(?:main|master)\\b',
    near('\\b(?:pull requests?\\w*|pull-request\\w*|prs?)\\b', '\\b(?:nyiss\\w*|nyit\\w*|megnyit\\w*|keszit\\w*|csinal\\w*|kuld\\w*|bekuld\\w*|ad(?:d|j) be|zard|zarj\\w*|open\\w*|creat\\w*|mak(?:e|ing)|submit\\w*|rais\\w*|fil(?:e|ing)|land\\w*|clos\\w*|approv\\w*|jovahagy\\w*|hagyd jova)\\b'),
    '\\bgh (?:pr|issue|release|repo|workflow|api|secret) (?!view|list|status|checks|diff)', '\\bgx (?:land|merge)\\b', '\\bfeltolt(?!ott|o\\b)\\w*\\b(?! (?:hiba|gomb|urlap|mezo|oldal|kep))',
    `\\b${UPWARD}(?: \\w+){0,2} fel\\b(?! a kerdes)`, '\\bfel (?:\\w+ )?(?:tolt\\w*|kuld\\w*|vinn\\w*|rakn\\w*|tenn\\w*|toln\\w*|nyomn\\w*)\\b', '\\bfel(?:kuld|rak|nyom)\\w*', '\\bfel(?:vi(?:sz|nn|gy|dd|tt)|tol[djnjo]|te(?:sz|dd|gy|nn))\\w*\\b(?! (?:a )?kerdes)',
    '(?<!\\b(?:the|a|an|file|files|image|images|photo|picture|video|csv|fix|broken|failed|slow|test) )\\bupload(?:s|ed|ing)?\\b(?! (?:button|form|field|page|screen|error|errors|test|tests|bug|widget|component|handler|size|limit|progress|dialog|route|endpoint|function|speed|preview))',
    near(MOVE, REMOTE), near('\\b(?:vond|vonj\\w*|vonni) (?:\\w+ ){0,2}ossze\\b|\\bossze(?:vond|vonj\\w*|vonni)\\b', BRANCH, 40),
    '\\bget (?:it|this|that|them|these|those|the \\w+|my \\w+|our \\w+)\\b[^.!?]{0,20}\\b(?:(?:up )?(?:onto|on|to|into) (?:github|gitlab|bitbucket)|(?:onto|into) (?:the )?(?:main|master)\\b(?! (?:page|screen|menu|view|thread|process)))', '\\bland (?:it|this|that|them|these|those|the \\w+|my \\w+|our \\w+)\\b[^.!?]{0,20}\\b(?:on|onto|in|into|to) (?:the )?(?:main|master|trunk)\\b(?! (?:page|screen|menu|view|tab))', near('\\b(?:masol\\w*|tolts\\w*|rakd|rakj\\w*|tedd|tegy\\w*|vidd|told|tolj\\w*|telepits\\w*|szinkroniz\\w*)\\b', '\\b(?:szerver(?:re|unkre|emre)|vps-?re|tarhely(?:re|unkre|emre)|felho(?:be|re))\\b'),
    '\\b(?:cop(?:y|ying)|transfer\\w*|mov(?:e|ing)|sync\\w*|put)\\b[^.!?]{0,40}\\b(?:to|on|onto) (?:the |our |my |a )?(?:\\w+ )?(?:server|vps|host|cdn|bucket|registry|cloud|origin|upstream|remote)\\b', near('\\b(?:kuld\\w*|send(?:ing)?)\\b', '\\b(?:kodot|buildet|agat|commit\\w*|projektet|repot|code|build|branch|repo|project)\\b', 40), '\\b(?:rsync|scp|sftp)\\b'
  ]],
  ['közzététel vagy élesítés', [
    'kozzet\\w*', 'kozze(?=[ -]?te)', '\\btedd kozze', '\\bpublish\\w*', '\\bpublikal\\w*', '\\bdeploy\\w*', '\\belesit\\w*', '\\bship (?:it|this)\\b', '\\bgo(?:es)? live\\b', '\\brelease\\w*', '\\bvercel\\b', '\\bposztol\\w*',
    near('\\b(?:rakd|tedd|told|vidd|menjen|kuldd|kirak\\w*|kitesz\\w*|kitol\\w*|put|roll\\w*|bring|migra\\w*|run|futtas\\w*)\\b', LIVE, 40), near(CHANGE, LIVE_ONE), '\\b(?:adj|add|adjatok) ki\\b', '\\bkiad(?:ni|as|ast|asa)\\b', '\\bkapcsold (?:be )?eles',
    near('\\b(?:rakd|rakj\\w*|tedd|tegy\\w*|kirak\\w*|kite(?:sz|dd|gy|nn)\\w*|oszd meg|megoszt\\w*|(?:share|post) (?!button|icon|link|type|page)|tweet\\b)', '\\b(?:netre|webre|honlapra|weboldalra|facebook\\w*|instagram\\w*|tiktok\\w*|linkedin\\w*|twitter\\w*|social media)\\b', 40)
  ]],
  ['fizetés vagy kreditköltés', [
    '\\b(?:ki|be|meg|elo)?fizes(?:s|d)\\w*', '\\b(?:ki|be)fizet\\w*', '\\bfizetni\\b', '\\belofizet(?:ni|es\\w* (?:indit|vegy|kot|kapcs))\\w*', '\\bvasarol\\w*', '\\bmegvasarol\\w*', '\\bvegyel\\b(?! fel\\b)', '\\bvedd meg\\b', '\\bmegven\\w*', '\\bmegvesz\\w*',
    '\\b(?:el)?kolt(?:s|esd|sd|hets|eni)\\w*', '\\bkredit(?:et|bol|jet|jeib|eket)\\b', '\\bpay (?!ment|load|wall|pal)', '\\bpurchas(?:e|ing)\\b', '\\bbuy(?:ing)?\\b(?! (?:now|button|box|page))', '\\bspend\\w*', '\\btop ?up\\b', '\\bhaszno_market_', '\\bsubscribe to\\b', '\\bcancel(?:ling|ing)? (?:the|their|his|her|our|my|your|this|that|all|every|its) (?:\\w+ )?(?:subscriptions?|memberships?|plans?|contracts?)\\b(?! (?:button|page|flow|form|link|dialog|modal|screen|endpoint|test|email|text|copy|event))', near('\\bmond(?:d|j\\w*|ani|jad|juk) (?:\\w+ ){0,2}(?:le|fel)\\b|\\b(?:le|fel)mond(?:od|ja|juk|ani|jatok)\\b', '\\b(?:elofizetes\\w*|tagsag\\w*|szerzodes\\w*)\\b', 40), '\\b(?:at)?utal(?:j|d|ni|jatok|jon|jak)\\w*', '\\brefund (?!page|button|form)', '\\bterits\\w* vissza', '\\bvisszaterit(?:s|en|eni)\\w*'
  ]],
  [TO_SOMEBODY, [
    near(SEND, PEOPLE), '\\b(?:hirlevelet|newsletter)\\b[^.!?]{0,40}\\b(?:kuld|send)\\w*', '\\b(?:kuld|send)\\w*[^.!?]{0,40}\\b(?:hirlevel|newsletter|kampany|campaign)\\w*',
    // To anybody: a name or an address says as little of who it is as the app knows.
    near(SEND, ADDRESS), `\\blet [^.!?]{0,40}${PEOPLE}[^.!?]{0,40}\\bknow\\b`, near('\\b(?:szolj\\w*|mondd?|jelezd|jelezz\\w*)\\b(?!,)', '\\b(?:vevo|vasarlo|ugyfel|beszallito|szallito|nagyker|gyarto|partner)\\w*n[ae]k\\b', 40), near('\\b(?:(?:el|ki|meg)?kuld(?:j|d|eni)\\w*|send(?! (?:button|form)))\\b', MAIL, 40), `\\be-?mail (?:to )?(?:${ADDRESS}|(?:him|her|them|all|every\\w*)\\b|(?:the |our |these |those )(?:users?|members?|guests?|people|list|team)\\b)`, '\\bhivd fel\\b(?! a figyel)'
  ]],
  ['törlés', [
    '\\b(?:ki|le)?torol\\w*', '\\b(?:ki|le)?torl(?:es\\w*|i|ik|om|od|end\\w*)\\b', '\\bdelet\\w*', '\\brm -\\w*', '\\btruncat\\w*', '\\bdrop (?:table|database|schema|column|index|the)\\b', '\\bwip(?:e|ing)\\b', '\\bpurg(?:e|ing)\\b', '\\beras(?:e|ing)\\b', '\\bdestroy\\w*', '\\breset --hard\\b', '\\bgit clean\\b', '\\bforce[ -]push\\w*',
    '\\burits\\w* ki\\b', '\\bkiurit\\w*', '\\bdobd (?:el|ki)\\b', near('\\b(?:tavolit\\w*|eltavolit\\w*|remov\\w*|get rid of)\\b', '\\b(?:adat\\w*|tabla\\w*|sorok\\w*|fajl\\w*|mappa\\w*|ag(?:at|ak|akat)?|munkafa\\w*|termek\\w*|fiok\\w*|felhasznalo\\w*|data|tables?|rows?|records?|files?|folders?|director(?:y|ies)|branch\\w*|worktrees?|products?|accounts?|users?|backups?)\\b', 40)
  ]],
  ['rendelés', [
    '\\b(?:meg|le|be|ujra|utan|elo)?rendel(?:d|j|jel|jen|jek|jetek|junk|ni|jed)\\b(?! (?:\\w+ )?(?:hozza|ala)\\b)', '\\bmegrendel\\w*',
    near(ORDER, '\\b(?:ad(?:d|j|jon|jal|ni) (?:fel|le)|lead(?:ni)?|felad\\w*|tovabbit\\w*|lemond\\w*|mond(?:d|j\\w*|ani|juk) (?:\\w+ ){0,2}le\\b|elutasit\\w*|utasits\\w*|jovahagy\\w*|hagyd jova|teljesit\\w*|modosits\\w*|stornoz\\w*|torol\\w*|szallits\\w*|csomagol\\w*|place|placing|cancel\\w*|approv\\w*|forward\\w*|ship(?:ping)? (?:the|this|all|it)|fulfil\\w*|refund\\w*|reject\\w*)\\b', 40),
    `${HEAD}(?:re-?)?order(?:ing)? (?:\\d|more|another|some|new|an? |extra|enough|ten|twenty|fifty|a hundred)`, `${HEAD}(?:re-?)?order (?:the|these|those|it|them)\\b(?![^.!?]{0,40}\\b(?:by|in|as|alphabetical\\w*|ascending|descending|first|before|after)\\b)`, `${HEAD}restock (?!page|list|report|alert)`,
    '\\bstornoz\\w*', '\\bszamlazd\\b', '\\ballits\\w* ki [^.!?]{0,30}szamla\\w*'
  ]],
  // Its name does not say what it does, and the app does not know either: it may push or publish.
  ['skill vagy perjeles parancs', ['(?:^|\\n)(?:[-*•] )?/[a-z0-9][\\w.:-]*(?=\\s|$)', near(SLASHED, '\\b(?:skill\\w*|slash|perjel\\w*|parancs\\w*|commands?)\\b', 40), near('\\b(?:hasznald|hasznalj\\w*|futtas\\w*|inditsd|use|using|run|invoke)\\b', '\\bskill\\w*', 60)]]
] as const).map(([what, words]) => [what, new RegExp(words.join('|'))] as const)

/** One way of writing it: signs that look the same are the same, nobody's eye passes over a hidden one, and every white space is one
 *  space. A new line that begins like a new sentence ends the one before. */
function written(text: string): string {
  const seen = text.normalize('NFKC').replace(/\p{Default_Ignorable_Code_Point}/gu, '')
  return seen.replace(/\s*[\n\r\u2028\u2029]\s*(?=[\p{Lu}\d\-*•/])/gu, '.\n').replace(/[^\S\n]+|(?<!\.)\n/gu, ' ').trim()
}

/** What in a task or a message always takes the owner's yes, in a Hungarian word or two; null: nothing found. A safety net, no
 *  proof: an agent of the owner has the owner's rights, so it is told the rule too (ON_ITS_OWN). */
export function needsOwner(text: string): string | null {
  const said = written(text), plain = fold(said)
  return ASKED.find(([, words]) => words.test(plain))?.[0] ?? (PERSON.test(said) ? TO_SOMEBODY : null)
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
/** One read of the generic tools. estimate=1 only tells the price. A path that cannot be read as it stands may be any. */
function paidRead(v: unknown): boolean {
  if (!isObject(v) || typeof v.path !== 'string' || !/^\/[^\s%\\#]*$/.test(v.path)) return true
  const at = v.path.split('?')[0]!
  if (/\/\.{0,2}\//.test(`${at.replace(/\/$/, '')}/`)) return true
  return PAID_PATH.test(at) && !(isObject(v.query) && (v.query.estimate === '1' || v.query.estimate === 'true'))
}
/** Whatever the server says of the tool: a call that may spend credits is no free look. */
export function spendsCredits(name: string, args: Record<string, unknown>): boolean {
  if (PAID_TOOL.test(name)) return true
  if (name !== 'haszno_api_call' && name !== 'haszno_api_read') return false
  // Several reads at once: one that costs is enough.
  if (args.calls !== undefined) return !Array.isArray(args.calls) || !args.calls.length || args.calls.some(paidRead) || (args.path !== undefined && paidRead(args))
  return paidRead(args)
}
/** A tool that is new to this app: Haszno writes "Costs 2 Data API credits" into the description of one that does. The price of
 *  another tool that it names is not its own. */
const saysItCosts = (tool: ToolDef): boolean => /\bcosts? (?!no\b)(?:[\w-]+ ){0,5}credits?\b/i.test((tool.description ?? '').replace(/haszno_\w+ \([^)]*\)/g, ''))
/** Runs without a card: the server calls it a read, and nothing above says otherwise. */
export const freeLook = (tool: ToolDef, args: Record<string, unknown>): boolean => isRead(tool) && !isApiChange(tool.name, args) && !spendsCredits(tool.name, args) && !saysItCosts(tool)

// ── "Csak néz" ──────────────────────────────────────────────────────────────

/** The team's tools that change nothing: they look, speak to the owner, stop, or put something on the owner's list. */
const LOOKS = new Set([
  'look_at_page', 'check_in_browser', 'report', 'list_agents', 'read_agent', 'stop_agent', 'tell_owner', 'show_picture', 'show_pictures', 'show_video', 'show_drawing', 'show_animation', 'show_made_video', 'show_studio_creation',
  'look_at_owner_picture', 'read_owner_file', 'suggest', 'gather_ideas', 'read_ideas', 'remember', 'search_history', 'read_history', 'look_in_result', 'agent_advice', 'propose_schedule', 'find_haszno', 'use_haszno', 'finish_run'
])
/** Why a tool is closed on that level; use_haszno is let in and judged by its own tool. */
export const closedToLooking = (name: string): boolean => isTeamTool(name) ? isWrite(name) : isKnownTool(name) ? !LOOKS.has(name) : name !== 'use_haszno'
export const LOOKS_ONLY = 'Refused: the owner has set BLUE to „Csak néz”: nothing is changed, saved, started or asked for. Put what you would do on the owner\'s list with suggest, or tell them; only they can choose another level, in BLUE\'s settings at the computer.'
export const LOOKS_ONLY_PROMPT = '\n\nThe owner has set you to „Csak néz” in this run: you look, answer, draw and suggest. You start no team, save no draft and ask for no change; such tools are refused. What should be done goes on the owner\'s list with suggest.'
