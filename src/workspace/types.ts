// Contract between the workspace window (renderer), its preload and the main process. No runtime imports.
// Layout and behaviour are adapted from Orca (https://github.com/stablyai/orca, MIT, Copyright (c) 2026 Lovecast Inc.).
//
// Ids are opaque to the renderer. The main process resolves worktreeId → folder itself and never accepts an absolute
// path from the renderer; relative paths must stay inside the worktree (symlinks resolved).

import type { AgentBrand, AgentLoginState, BlueCommand, BluePull } from '../blue-code/shared/protocol'
export type { AgentBrand, AgentLoginState, BlueCommand, BluePull } from '../blue-code/shared/protocol'
import type { FileDiff } from '../blue-code/shared/diff-parse'
export type { FileDiff, DiffHunk, DiffLine } from '../blue-code/shared/diff-parse'
import type { BlueApprovals } from './approvals'
import type { CreditState } from './credits'
import type { Brain } from './brain'
import type { BlueLevel } from './levels'
import type { BlueSpent, RunSpent } from './spent'
import type { Look } from './look'

/** BLUE's pictures that are drawn somewhere (features/blue-design.ts). */
export type BluePicture = 'logo-64' | 'logo-128' | 'robot-96'
/** Only the live ones, as data: URIs; what is missing here is drawn from the bundled file. */
export type LivePictures = Partial<Record<BluePicture, string>>
export interface Project { id: string; name: string; path: string }
/** What Claude Code still asks the owner about (main/consents.ts): yes or no only, nothing of the account. */
export interface ClaudeConsents { signedIn: boolean; folders: { projectId: string; name: string; trusted: boolean }[] }
/** A GitHub repository ("owner/name") linked to the owner's webshops in Haszno; `here`: already on this computer. */
export interface HasznoRepo { fullName: string; here: boolean }
export interface HasznoRepos {
  state: 'ok' | 'signed-out' | 'not-owner' | 'failed'
  /** How many are linked in Haszno, the ones on the list included. */
  linked?: number
  repos: HasznoRepo[]
}

export interface Worktree {
  id: string
  projectId: string
  /** Branch name, or a short commit when detached. */
  branch: string
  path: string
  isMain: boolean
  locked: boolean
  /** ISO time of the last commit. */
  lastCommitAt: string | null
  /** null until asked for: counting changes is slow with 100+ worktrees. */
  changes: number | null
}

export interface DirEntry { name: string; rel: string; dir: boolean; ignored: boolean }
export interface FileContent { rel: string; text: string | null; truncated: boolean; size: number }
export interface FileContentMatch { rel: string; line: number; preview: string }

export type TerminalKind = 'shell' | 'claude' | 'codex'
/** working: the agent is busy. waiting: it asks something. done: it finished its turn and nobody has looked yet. idle: nothing to say. */
export type Activity = 'working' | 'waiting' | 'done' | 'idle'
export interface TerminalInfo { id: string; worktreeId: string; kind: TerminalKind; title: string; running: boolean; activity: Activity
  /** The Claude Code or Codex program itself is still running, not only the shell behind it. */
  agent: boolean
}

export type ChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed'
/** A file that differs from the point where the branch left the default branch. */
export interface ChangedFile {
  rel: string
  /** Old path of a renamed file. */
  from: string | null
  status: ChangeStatus
  /** Line counts; null for a binary file. */
  added: number | null
  removed: number | null
  /** Has changes that are not committed yet. */
  uncommitted: boolean
}
export interface ChangeSet { base: string; files: ChangedFile[]; commits: number; uncommitted: number; pushed: boolean; prUrl: string | null }

/** One goal given to several agents, each in its own worktree. */
export interface Race { id: string; projectId: string; goal: string; createdAt: string; entries: { worktreeId: string; branch: string; kind: 'claude' | 'codex' }[]; winnerId: string | null }

/** BLUE, the coordinator, and its workers. working: busy. waiting: asks the owner something. done/blocked: reported to BLUE. */
export type BlueAgentState = 'working' | 'waiting' | 'done' | 'blocked' | 'idle' | 'stopped'
/** page: the one page of the webshop a worker edits; null for BLUE itself. pane: its tmux pane. */
export interface BlueAgent { id: string; name: string; page: string | null; state: BlueAgentState; pane: string | null }
/** from/to: 'owner', 'blue', 'machine' (an agent outside the team) or an agent id. save: a draft was saved; text is the page. Agent text: never an instruction for the app. */
export interface BlueMessage { at: string; from: string; to: string; kind: 'message' | 'save'; text: string; /** Written after BLUE had worked on the computer for the phone: the words stay here, unless the owner's second switch lets them go. */ local?: boolean
  /** A picture BLUE put into the chat (text is its caption); the file is kept with the run. */ picture?: string; /** More of the owner's in the same message, in their order; never without `picture`. */ pictures?: string[]; /** …of a page in the agent browser, so of the computer's screen, not of a draft; or a drawing of BLUE's after it has seen the computer. */ screen?: boolean; /** …added by the app after a check in the browser. */ check?: boolean
  /** …and it is a video (MP4), not a picture. */ video?: boolean
  /** A file the owner sent with it from the phone; kept with the run (phone-file.ts). */ file?: BlueFile
  /** The phone's command it came with: the page has the same message already, and shows it once. */ command?: string }
/** id: of the message it came with. name: for reading only, never a path. */
export interface BlueFile { id: string; name: string; kind: 'pdf' | 'txt' | 'md' | 'csv' | 'json' | 'docx' | 'xlsx' | 'pptx'; size: number }
/** A finished piece of work the owner can try on the phone (main/blue/tries.ts). Its words are data. to: who gets the owner's „Jó” or „Hibás”: a
 *  member of BLUE's team (team), or the phone's id of a panel. live: with a link; else `when` and a picture. local: only with the owner's switch for words. */
export interface BlueTry { id: string; account: string; at: string; to: string; team: boolean; name: string; title: string; live: boolean; link?: string; when?: string; picture?: string; local?: true
  steps: { text: string; /** It changes live data. */ changes?: true }[]; said?: 'good' | 'bad' }
/** The most a task may use, as the owner set it (budget.ts). said: the last notice; held: something was kept from starting; broken: what was set could not be read, so the limit here says nothing. */
export interface BlueBudget { unit: 'credits' | 'tokens'; limit: number; said?: 80 | 100; held?: true; broken?: true }
export interface BlueBudgetOffer { unit: BlueBudget['unit']; about: string; estimate: string }
/** ask: it is used up, and the owner has to raise it or stop. */
export interface BlueBudgetView { unit: BlueBudget['unit']; limit: number; about: string; line: string; ask: boolean; broken?: true }
export interface BlueRun { id: string; goal: string; createdAt: string; state: 'running' | 'finished' | 'stopped'; /** A webshop built in Haszno. null: the account's default one, or none at all when there is a store. */ shop: string | null; /** The connected store the owner chose; then there is no shop and no draft. */ store?: BlueStore; /** The owner has said that it is about none of their shops: no shop, no store, no draft. */ noShop?: true; summary: string | null; agents: BlueAgent[]; messages: BlueMessage[]
  /** What it was begun with; its whole team keeps to it. Missing: a run of an older app. */
  brain?: Brain
  /** The further Claude account it has changed to (other-account.ts); missing: the one the app runs with. */
  claude?: string
  /** BLUE was started on Haszno credits, not with the owner's own Claude. */
  credits?: true
  budget?: BlueBudget
  /** Only looks and suggests; the app refuses every change. */
  survey: boolean
  /** No machine tools: nobody watches a survey, and a suggestion's words are BLUE's own. */
  shopOnly: boolean
  /** BLUE has looked at the owner's other agents; from then on the team may use no new outside address. */
  sawMachine: boolean
  /** BLUE has read shop data beside the webshop's design (customers, orders, messages); the same address rule applies. */
  sawShopData?: boolean
  /** The draft before the team began and when it was done; null when Haszno did not tell. */
  draft: { slug: string; webshopId: number; before: number; after: number | null; undone: boolean; /** Of a scheduled run: the owner saved too, between the two, so going back takes that along. */ mixed?: true } | null
  /** A message from the owner's phone has entered it: from then on nothing outside the webshop happens without the owner at the computer. */
  phone?: boolean
  /** BLUE has worked on the computer after a phone message: what it writes from then on is not sent to the phone, unless `machinePhoneWords` is on. */
  keptHere?: boolean
  /** The goal is the owner's own words, not another agent's or a suggestion's; only then may it go to the phone. */
  ownWords?: boolean
  /** A message that was not the owner's own has entered it, such as one of another agent: „Automata mód” lets nothing go any more. */
  strangers?: true
  /** It began with „Javítás BLUE-val”: the goal is a to-do of Haszno's. open: the app waits for the pull request of its agent. */
  fix?: 'open' | 'over'
  /** The pull requests it worked on, the newest last; asked only while the phone may see them. */
  pulls?: BluePull[]
  /** The agents that worked on it, oldest first; for the phone (tasks.ts). */
  tasks?: BlueTask[]
  /** What came in while BLUE was at work and it may not have read yet, as it was typed to it; at in milliseconds. */
  unread?: { at: number; text: string }[]
  /** The AI videos asked for in it, or shown from Haszno's list (made-video.ts); for the app alone. */
  videos?: BlueMadeVideo[]
  /** The same for the pictures and videos of the Haszno Stúdió (made-studio.ts). */
  studio?: BlueMadeVideo[]
  /** Next messages BLUE offers; a click puts one into the message box, the owner sends it. */
  prompts?: string[]
  /** Which key the run belongs to, as a hash; a run saved before this has none. */
  account?: string
  /** false until a tool has shown BLUE anything that others wrote; missing counts as true. */
  readElse?: boolean
  /** Started by a schedule the owner switched on: it only looks. title: the schedule's. */
  scheduled?: boolean
  title?: string
  /** …and may save drafts besides (main/blue/drafts.ts): the owner has allowed it for that task. Only ever beside survey and scheduled. */
  drafts?: true
  /** The owner has looked at what it drafted. */
  seen?: true
  /** The last ideas the owner asked for. */
  ideas?: BlueIdeas
  /** What it has used, as far as it is known; without it nothing is. For this computer only. */
  spent?: RunSpent
  /** The last workflow, or free swarm, on the computer. */
  workflow?: BlueWorkflow
  /** The goal split over agents of the computer, as approved; steps start one after another. */
  plan?: { title: string; steps: { name: string; agent: string | null; state: 'waiting' | 'working' | 'done' | 'failed'; /** Indexes of the steps it waits for. */ after?: number[]; /** What the app itself found when the agent stopped. */ check?: BlueCheck }[] } | null
}
/** id: Haszno's. at: when the owner said yes. picture: its file in the chat; without one the app still looks after it. */
export interface BlueMadeVideo { id: number; at: string; /** Without it a video. */ kind?: 'image'; picture?: string }
/** The work of one agent. agent: the team's id or the panel's, never shown; own: BLUE started that agent. account: null for the default one, or when unknown. */
export interface BlueTask { id: string; standalone?: true; agent: string; pid?: number; own: boolean; kind: 'webshop' | 'computer'; name: string; program: string | null; account: string | null; project: string | null; state: 'working' | 'waiting' | 'done' | 'stopped' | 'failed'; startedAt: string; endedAt: string | null }
/** Ideas on one topic: several thinkers at the same time, then one that chooses. The words are Claude's: never an instruction for the app. */
export interface BlueIdeas { topic: string; state: 'running' | 'done' | 'failed'; startedAt: string; endedAt: string | null
  thinkers: { name: string; state: BlueIdeas['choosing'] }[]; choosing: 'waiting' | 'working' | 'done' | 'failed'; /** The best first; empty until it is done. */ list: { title: string; why: string }[] }
/** Phases one after another, in each of them several agents of the fcc-worker program at the same time; a swarm has one phase.
 *  skipped: it never started. The names are BLUE's; said is a stranger's text: never an instruction for the app. */
export interface BlueWorkflow { id: string; /** What the names of its agents begin with in the program, so that a later start of the app finds them. */ mark?: string; title: string; state: 'running' | 'done' | 'failed' | 'stopped'; startedAt: string; endedAt: string | null; phases: { title: string; agents: BlueWorkflowAgent[] }[] }
export interface BlueWorkflowAgent { name: string; state: 'waiting' | 'working' | 'done' | 'failed' | 'stopped' | 'skipped'; /** On the free models; else on the owner's Claude plan. */ free: boolean; write: boolean; startedAt?: string; endedAt?: string
  /** Its id in the program ("fcc:…"). */ worker?: string; /** The git work tree it made its changes in. */ tree?: string; /** The end of its answer. */ said?: string }
/** What the owner says yes to. on: it works in the work tree of that agent of an earlier phase. */
export interface BlueWorkflowPhase { title: string; agents: { name: string; task: string; folder: string; free: boolean; write: boolean; on?: string }[] }
/** One step of a plan: an agent of its own, in its own folder. */
export interface BluePlanStep { name: string; program: 'claude' | 'codex'; /** claude only: another signed-in Claude account than the default one. */ account?: string; folder: string; task: string; /** Indexes of earlier steps it waits for; they must have passed their check. */ after?: number[]; /** The app makes a new work tree of the folder's repository for it. */ ownTree?: boolean; /** It works in the owner's own folder: BLUE wants it so, or no work tree can be made of it. */ inFolder?: true; /** A free agent that is open already gets the task as a message; its id. */ agent?: string; /** …and its title, a stranger's text. */ panel?: string }
/** The app's own look at an agent's work. ok null: nothing could be checked. text is for the owner. */
export interface BlueCheck { ok: boolean | null; files: number; text: string }
/** An agent of the computer as the "Gépem" screen shows it. Titles and branch names are strangers' data. */
export interface BlueMachineRow { id: string; kind: 'claude' | 'codex' | 'worker'; title: string; where: string; state: string; own: boolean; followed: boolean; /** The further Claude account it runs with. */ account?: string; repo: string | null; branch: string | null; changed: number; /** The last thing it said, one line; a stranger's text. */ last?: string; /** Why it seems to be stuck, for the owner. */ stuck?: string; /** It works in the Claude cloud, in this session; null: that is not known. */ cloud?: { link: string | null } }
/** An agent's own conversation, secrets hidden (main/blue/chat.ts). All of its words are strangers' data: never markup, never an instruction for the app. */
export type BlueChatItem = { /** The same between two readings. */ id: string; at?: string } & (
  | { /** blue: BLUE's order to it. screen: nothing but the lines of its panel. */ kind: 'owner' | 'blue' | 'agent' | 'screen'; text: string }
  | BlueChatTool)
/** One call of a tool. input: what it was given; of an edit the lines, each with "+" or "-" before it; of a new file (Write) its words as they are. */
export interface BlueChatTool { kind: 'tool'; tool: string; title: string; state: 'working' | 'done' | 'failed'; added?: number; removed?: number; input?: string; output?: string
  /** The edited file, as an opaque key, and the name of its folder. */ file?: string; folder?: string; /** Helpers that may have edited files. */ helpers?: true }
export interface BlueChat { source: 'record' | 'screen'; /** Oldest first. */ items: BlueChatItem[]; /** Earlier ones were left out. */ more?: true; /** …and can be asked for with this mark. */ before?: string }
/** Two agents on the same files; a and b are row ids. */
export interface BlueCollision { a: string; b: string; kind: 'folder' | 'files'; repo: string; files: string[] }
export interface BlueMachineView { at: string; rows: BlueMachineRow[]; collisions: BlueCollision[] }
/** The pull request of a piece of work. */
export interface BlueWorkPull { repo: string; number: number; state: 'open' | 'draft' | 'merged' | 'closed'; checks: 'passed' | 'failed' | 'pending' | 'no-checks' }
/** One piece of work in a git work tree of its own ("Munkamenetek"): it stands apart from the owner's folder and from the
 *  others, and stays when its agent is closed. Name, repository and branch are strangers' data. */
export interface BlueWork {
  /** A uuid, the same every time; says nothing of the path. */ id: string
  name: string; repo: string; branch: string; path: string
  /** null: made by an app that did not write it down. */ madeAt: string | null
  /** closed: no agent is open in it. */ state: 'working' | 'waiting' | 'idle' | 'closed'
  /** The agent open in it, as in BlueMachineRow.id. */ agent: string | null
  /** Said when GitHub could not be asked, so it began at an older main. */ oldStart?: string
  /** false: git has not answered yet, so the numbers say nothing. */ looked: boolean
  /** Against the commit it began at, or the main brought in since; committed or not. */ added: number; removed: number; files: number
  /** Files that are in no commit yet. */ uncommitted: number
  pull: BlueWorkPull | null
}
/** How a project of the owner stands in git, as the phone gets it: never its folder. branch null: none is checked out. ahead, behind:
 *  against the upstream as last fetched; null without one. */
export interface BlueRepo { name: string; /** owner/name on github.com */ repo?: string; branch: string | null; uncommitted: number; ahead: number | null; behind: number | null; unfinished?: 'merge' | 'rebase' | 'cherry-pick' | 'revert' }
/** projects: where the owner may start a new one; id goes back with workStart. */
export interface BlueWorkView { at: string; works: BlueWork[]; projects: { id: string; name: string }[] }
/** One task for two agents ("Két ügynök, egy feladat", main/blue/race.ts). The card before the start, and how the two stand. */
export interface BlueRaceCard { id: string; task: string; project: string; kinds: ['claude' | 'codex', 'claude' | 'codex']; text: string }
export interface BlueRaceSide {
  id: 'a' | 'b'; kind: 'claude' | 'codex'; branch: string | null
  state: 'starting' | 'working' | 'waiting' | 'stuck' | 'done' | 'failed' | 'deleted'; /** Why, when there is more to say. */ text: string
  /** null: git has not answered yet. */ files: number | null; added: number | null; removed: number | null
  check: BlueCheck | null
  /** null: there is no test result. stale: it changed files after that test. */ test: { ok: boolean; command: string; stale?: true } | null
  /** null: not known. */ ms: number | null; tokens: { input: number; output: number; cache: number } | null
  /** The owner can choose it now. */ offered: boolean
}
export interface BlueRace { id: string; at: string; task: string; name: string; repo: string; /** The commit both began at. */ base: string; sides: [BlueRaceSide, BlueRaceSide]; winner: 'a' | 'b' | null; /** BLUE's word; it chooses nothing. */ advice: { side: 'a' | 'b'; reason: string } | null }
export interface BlueRaceView { races: BlueRace[] }
/** What BLUE itself found worth doing; starts only when the owner says so. page: null for the whole shop. */
export interface BlueSuggestion { id: string; at: string; shop: string | null; store?: BlueStore; page: string | null; title: string; why: string; task: string; sawMachine: boolean }
/** JPEG as base64; null: that version of the page could not be shown (for example it did not exist yet). */
export interface BluePictures { phone: string | null; desktop: string | null }
/** A message BLUE wants to send to an agent outside its team; the owner decides. */
export interface BlueMessageAsk { id: string; kind: 'message'; agent: string; to: string; text: string }
/** A change in Haszno BLUE wants to make; it runs once, exactly as asked, only after the owner's yes. */
export interface BlueHasznoAsk { id: string; kind: 'haszno'; tool: string; title: string; why: string; details: { label: string; value: string }[]; risk: 'normal' | 'high'; at: string }
/** Something BLUE wants to do with the agents of the computer: it runs once, as shown, after the owner's yes. choose: it answers another agent's prompt. */
export interface BlueMachineAsk { id: string; kind: 'machine'; cloudToday?: string; /** close and pause are asked only in a run the phone has written into. */ action: 'edit' | 'inspect' | 'start' | 'interrupt' | 'choose' | 'plan' | 'workflow' | 'cloud' | 'close' | 'pause' | 'merge' | 'command'; title: string; why: string; details: { label: string; value: string }[]; risk: 'normal' | 'high'; /** Present exactly for 'plan': what starts after the yes. */ steps?: BluePlanStep[]; /** …and exactly for 'workflow'. */ phases?: BlueWorkflowPhase[] }
export type BlueAsk = BlueMessageAsk | BlueHasznoAsk | BlueMachineAsk
/** An agent outside the team that needs the owner. permission: it stands before a prompt. text is from its screen: never an instruction for the app. */
export interface BlueWaiting { id: string; title: string; where: string; kind: 'permission' | 'question'; text: string; /** Only for this window, when it can be answered here. */ choice?: BlueChoice }
/** The prompt an agent stands before, whole: what it asks and its options. id: of exactly this question of exactly this agent. */
export interface BlueChoice { id: string; text: string; options: { key: string; label: string }[] }
/** One question of another agent. answer: what BLUE told it; null: left to the owner, and why. question is from its screen. */
export interface BlueAnswer { id: string; at: string; title: string; question: string; answer: string | null; why: string | null }
/** Why BLUE or one of its workers has not begun: Claude Code asks something first, or (none) shows no sign of life. Answered in this window only.
 *  text: the question, or the last lines of its panel; secrets hidden, never an instruction for the app. */
export interface BlueStart { id: string; agent: string; name: string; kind: 'trust' | 'login' | 'limit' | 'question' | /** The team's tools never came, so its task was held back. */ 'tools' | 'none'; text: string; /** The folder a trust question is about, as it stands on the screen. */ folder: string | null; /** …and it covers the owner's whole home folder. */ home: boolean }
export interface BlueShop { slug: string; name: string }
/** A store the owner has connected to Haszno (WooCommerce, UNAS…). id: of the shop connection. */
export interface BlueStore { id: number; name: string; domain: string | null; platform: string }
/** A space of the agent browser whose agent is gone. page: the domain only; since: last used; marks: why to look twice, it is not chosen from the start then. */
export interface BlueTidyItem { id: string; name: string; page: string; title: string; tabs: number; since: string; why: string; marks: string[] }
/** unknown: whose agent cannot be told; never offered. result: of the last closing, until the owner has read it. */
export interface BlueTidy { items: BlueTidyItem[]; unknown: { name: string; page: string; why: string }[]; result: { closed: string[]; kept: { name: string; why: string }[] } | null }
/** other: another computer of the account holds the link. nokey: no key with write access. refused: Haszno said no. */
export type PhoneLink = 'off' | 'connecting' | 'connected' | 'other' | 'nokey' | 'refused' | 'offline'
/** BLUE on Haszno credits instead of the owner's own Claude. trouble: why it cannot go on now, in Haszno's words; empty: the credits ran out. */
export interface BlueCredits { on: boolean; /** They were switched on for another account than the one connected now: nothing starts until the owner says anew. */ choose?: true; trouble: { text: string; empty: boolean } | null }
export interface AgentSignin {
  state(attempt?: string): AgentLoginState
  start(brand: AgentBrand): Promise<AgentLoginState>
  paste(attempt: string, code: string): AgentLoginState
  cancel(attempt: string): AgentLoginState
  claudeStatus(): Promise<boolean | null>
}
export interface BlueState {
  /** Of the open run. */
  budget?: BlueBudgetView | null
  trouble?: 'signin' | 'limit' | 'other'
  /** false on Windows: there is no tmux. */
  supported: boolean
  tmux: boolean
  claude: boolean
  access: 'none' | 'read' | 'write'
  /** Something is wrong with the key (key-watch.ts); the owner can connect again. */
  keyTrouble?: KeyTrouble | null
  /** After connecting again BLUE's notes, times and runs are not found: nobody knows whose the old key was. */
  keyForgets?: boolean
  /** Missing: an older app. */
  credits?: BlueCredits
  /** Which key is active, as a hash: another one means other webshops. Null without a key. */
  account: string | null
  starting: boolean
  run: BlueRun | null
  past: BlueRun[]
  /** Which Claude BLUE and its web team start with, and how hard they think. */
  brain: Brain
  /** „Csak néz”: BLUE changes, saves, starts and asks for nothing (levels.ts). */
  looksOnly: boolean
  /** The owner lets BLUE see and lead the other agents on this computer. */
  machine: boolean
  /** …and start, stop and message them without asking the owner each time (never answering their prompts). */
  machineFree: boolean
  /** …and start agents with the owner's other signed-in Claude accounts, without a question about the account. On only for the key it was switched on with. */
  machineAccounts: boolean
  /** The owner's switch: …also after a message from their phone. On only for the key it was switched on with. */
  machinePhone: boolean
  /** …and the phone may show what BLUE writes after it has worked on the computer, and pictures of the agent browser. On only while machinePhone is, and for the same key. */
  machinePhoneWords: boolean
  /** …and the phone may answer the other agents' permission prompts. On only while machinePhoneWords is, and for the same key. */
  machinePhonePicks: boolean
  /** BLUE answers the other agents' questions by the owner's goals; what only the owner may decide goes to them, on the phone too. */
  machineAnswers: boolean
  /** BLUE sees the plain terminals too and may ask to run a command; the owner allows each one, but for what machineAuto lets go. */
  machineTerminal: boolean
  /** „Automata mód”: what the app has checked whole and found nothing of the owner's in goes without a card, after a phone message too. */
  machineAuto: boolean
  /** The owner's own words on what they are after; for those answers. */
  goals: string
  /** Goals from a settings file; used for nothing until the owner has read and accepted them. '' = none. */
  goalsLoaded: string
  /** The last answers BLUE gave, and what it left to the owner; the newest last. */
  answers: BlueAnswer[]
  asks: BlueAsk[]
  /** Agents of the team that could not begin. */
  starts: BlueStart[]
  /** Browser spaces that may be closed; null when there is nothing to say. */
  tidy: BlueTidy | null
  suggestions: BlueSuggestion[]
  /** BLUE looks the shop over once a day by itself. */
  daily: boolean
  /** The owner's "reachable from the phone" switch and how it stands. */
  phone: { on: boolean; link: PhoneLink; note: string | null; address: string }
  /** For the owner's own terminal. */
  attachCommand: string
  /** What BLUE keeps between conversations; 'proposed' waits for the owner's yes. */
  memories: BlueMemory[]
  /** Narrow things BLUE may do without asking, each accepted by the owner's own click. */
  rules: BlueRule[]
  /** Which project a website is made from, as the owner confirmed it (main/blue/fix.ts). */
  sites?: BlueSite[]
  proofs?: BlueProof[]
  /** The owner said yes three times to the same narrow thing: may it stop asking? */
  offers: BlueRuleOffer[]
  schedules: BlueSchedule[]
  /** The owner's own ones; the ready ones are in the window. */
  recipes: BlueRecipe[]
  /** The morning summary; null when there is nothing new or the owner has put it away. */
  digest: BlueDigest | null
  /** What holds back new agents right now, for the owner; null when nothing does. */
  limit: string | null
  /** The small window on top of the screen. */
  mini: boolean
  /** „Ne aludjon el a gép, amíg BLUE dolgozik”. */
  awake: boolean
  /** How full BLUE's conversation is, in percent of what fits in before it is summarized, and whether that is happening now. Null while there is nothing to say. */
  context?: { used: number; compacting: boolean } | null
}
export interface BlueMemory { id: string; at: string; kind: 'preference' | 'project' | 'decision'; text: string; project: string | null; state: 'kept' | 'proposed'; /** A repository's note: its origin, the file it speaks of, and whether that file was gone. */ repo?: string; file?: string; stale?: true }
export interface BlueRule { id: string; action: 'start' | 'message' | 'interrupt'; program: 'claude' | 'codex'; folder: string; /** start: in a work tree of its own; without it, in the folder itself. */ ownTree?: true; used: number; until: string }
/** The test the owner allowed for a project. project: the git folder its work trees share. */
export interface BlueProof { project: string; folder: string; command: string }
export interface BlueSite { domain: string; name: string; folder: string; /** owner/name on github.com */ repo: string }
export interface BlueRuleOffer { id: string; action: BlueRule['action']; program: BlueRule['program']; folder: string; ownTree?: true }
/** days: 0 is Sunday. by 'blue': its own proposal, off until the owner turns it on. */
export interface BlueSchedule { id: string; title: string; task: string; shop: string | null; days: number[]; time: string; on: boolean; by: 'owner' | 'blue'; lastAt: string | null; /** „Vázlatot is készíthet”: the owner's yes to this text and webshop. */ drafts: boolean; /** From a settings file: its runs count as having read strangers' words. */ loaded?: true }
/** drafts: true is a yes for exactly the text and webshop beside it. */
export interface BlueScheduleInput { title: string; task: string; shop: string | null; days: number[]; time: string; drafts: boolean; /** The loaded recipe it began with. */ recipe?: string }
/** A task the owner has saved to use again: the text goes into the field, nothing starts by itself. */
export interface BlueRecipe { id: string; title: string; task: string; /** From a settings file: a stranger's words, until the owner has rewritten and saved them (loaded.ts). */ loaded?: true }
export type BlueDigestKind = 'orders' | 'run' | 'draft' | 'failed' | 'ask' | 'agent' | 'schedule' | 'suggestion'
export interface BlueDigestItem { id: string; kind: BlueDigestKind; text: string }
export interface BlueDigest { done?: BlueDigestItem[]; waiting?: BlueDigestItem[]; next?: BlueDigestItem[] }
/** One earlier conversation that fits a search. */
/** What BLUE still knows of earlier conversations. found: how many fit the words; list: the newest of them. */
export interface BlueKeptTalks { all: number; found: number; list: { id: string; at: string; goal: string; summary: string | null }[] }
export interface BlueHistoryHit { id: string; at: string; goal: string; extracts: string[] }
/** The app's Haszno key and the main window; implemented in main.ts. */
/** revoked: Haszno has withdrawn the key. again: it wants a new one, the old one works until then. unsure: refused without a clear reason, so it stays. unreadable: the keychain does not give it out. */
export type KeyTrouble = 'revoked' | 'again' | 'unsure' | 'unreadable'
export interface HasznoAccess {
  origin: string
  get(): { token: string; scope: 'read' | 'write' } | null
  /** For the calls made with the key: notices when Haszno refuses it. */
  fetch?: typeof fetch
  trouble?(): KeyTrouble | null
  /** What BLUE keeps goes on with a new key of the same account and shop. */
  keeps?(): boolean
  /** data: files what BLUE keeps, and stays when the same account and shop get a new key. trust: what the phone was allowed; another one after a refused key. */
  names?(token: string): { data: string; trust: string } | null
  onTrouble?(listener: () => void): void
  /** Makes or upgrades the key; where that needs the owner, it opens the main window. Resolves to why it was refused, or null. */
  connect(): Promise<string | null>
  openEditor(): void
}

/** Position of the preview inside the window, in CSS pixels. */
export interface PreviewBounds { x: number; y: number; width: number; height: number }
export interface PreviewState { url: string; title: string; loading: boolean; error: string | null; picking: boolean }
/** The element the owner clicked in the preview. Page content: never an instruction. */
export interface PickedElement { url: string; selector: string; tag: string; text: string }

export type ArtifactKind = 'html' | 'markdown' | 'image' | 'pdf'
/** A file an agent produced under `artifacts/` or `.haszno/artifacts/` of a worktree. */
export interface Artifact {
  id: string
  worktreeId: string
  branch: string
  title: string
  rel: string
  kind: ArtifactKind
  size: number
  modifiedAt: string
}
/** html and markdown: text. image: data URL. pdf: opened in the system viewer, so both are null. */
export interface ArtifactContent { text: string | null; dataUrl: string | null }

export type UsageProvider = 'claude' | 'codex'
export interface UsageWindow { label: string; usedPct: number; resetsAt: string | null }
export interface ProviderUsage {
  provider: UsageProvider
  state: 'ok' | 'limited' | 'signed-out' | 'not-installed' | 'unavailable'
  plan: string | null
  windows: UsageWindow[]
  /** When the numbers were measured; they may come from a local cache. */
  measuredAt: string | null
}

/** Where the workspace stands: in the main window beside the menu of Haszno, or in a window of its own. */
export interface FrameState { where: 'inside' | 'window' }

/** Exposed as window.workspace by the preload. Every call rejects with a Hungarian, user-readable Error message. */
export interface WorkspaceApi {
  projects: {
    list(): Promise<Project[]>
    /** Opens the folder picker; null when cancelled. */
    add(): Promise<Project | null>
    /** Forgets the project; never touches the folder. */
    remove(projectId: string): Promise<void>
    /** Adds the webshop repositories linked in Haszno that are on this computer, and returns the ones not on the list. */
    haszno(): Promise<HasznoRepos>
    /** Adds one of those: its folder when it is here, otherwise after downloading it. */
    addHaszno(fullName: string): Promise<void>
    /** Opens the page of Haszno where a repository is linked. */
    linkHaszno(): Promise<void>
  }
  worktrees: {
    list(projectId: string): Promise<Worktree[]>
    changes(worktreeId: string): Promise<number>
    /** New branch from the default branch, in a sibling folder `<repo>-worktrees/<slug>`. */
    create(projectId: string, name: string): Promise<Worktree>
    /** Refuses the main worktree, a locked one, one with a running terminal, and (without force) one with changes. Keeps the branch. */
    remove(worktreeId: string, force: boolean): Promise<void>
  }
  files: {
    list(worktreeId: string, rel: string): Promise<DirEntry[]>
    read(worktreeId: string, rel: string): Promise<FileContent>
    /** File names matching the query, max 100. */
    find(worktreeId: string, query: string): Promise<string[]>
    searchContents(worktreeId: string, query: string): Promise<FileContentMatch[]>
  }
  terminals: {
    list(): Promise<TerminalInfo[]>
    /** prompt: the first message of a claude or codex terminal. */
    create(input: { worktreeId: string; kind: TerminalKind; cols: number; rows: number; prompt?: string }): Promise<TerminalInfo>
    /** The owner is looking at it: done becomes idle. */
    seen(id: string): void
    onActivity(listener: (id: string, activity: Activity, agent: boolean) => void): () => void
    /** Recent output, to repaint a terminal after its view was closed. */
    history(id: string): Promise<string>
    write(id: string, data: string): void
    resize(id: string, cols: number, rows: number): void
    /** Ends the process and forgets the terminal. */
    close(id: string): Promise<void>
    onData(listener: (id: string, data: string) => void): () => void
    onExit(listener: (id: string, exitCode: number) => void): () => void
  }
  changes: {
    get(worktreeId: string): Promise<ChangeSet>
    diff(worktreeId: string, rel: string): Promise<FileDiff>
    commit(worktreeId: string, message: string): Promise<void>
    /** Throws away the uncommitted changes of one file. */
    discard(worktreeId: string, rel: string): Promise<void>
    /** Pushes the branch and opens a pull request with the GitHub CLI; returns its address. */
    openPr(worktreeId: string, title: string): Promise<string>
  }
  races: {
    list(projectId: string): Promise<Race[]>
    /** Creates one worktree per kind and starts the agents with the goal. */
    start(projectId: string, goal: string, kinds: ('claude' | 'codex')[]): Promise<Race>
    /** null: undo the choice. */
    choose(raceId: string, worktreeId: string | null): Promise<void>
    /** Forgets the race; the worktrees stay. */
    forget(raceId: string): Promise<void>
  }
  preview: {
    /** Only http(s) addresses of this computer. */
    open(url: string): Promise<void>
    place(bounds: PreviewBounds | null): void
    reload(): void
    pick(on: boolean): void
    close(): void
    onState(listener: (state: PreviewState) => void): () => void
    onPicked(listener: (element: PickedElement) => void): () => void
  }
  artifacts: {
    /** Newest first, over all worktrees of the project. */
    list(projectId: string): Promise<Artifact[]>
    read(artifactId: string): Promise<ArtifactContent>
    openExternally(artifactId: string): Promise<void>
  }
  usage: { get(refresh: boolean): Promise<ProviderUsage[]> }
  credits: {
    /** null: nobody is signed in in the main window, or they may not see the shop's credits. */
    get(refresh: boolean): Promise<CreditState | null>
    /** Shows the credit page in the main window. */
    open(): Promise<void>
    /** other: another account signed in, and what was read is not its. Otherwise it may be another shop's now: ask again. */
    onChange(listener: (other: boolean) => void): () => void
  }
  blue: {
    state(): Promise<BlueState>
    signinState(attempt?: string): Promise<AgentLoginState>
    signin(): Promise<AgentLoginState>
    signinCode(attempt: string, code: string): Promise<AgentLoginState>
    signinCancel(attempt: string): Promise<AgentLoginState>
    onState(listener: (state: BlueState) => void): () => void
    shops(): Promise<BlueShop[]>
    /** The connected stores; empty when Haszno does not tell. */
    stores(): Promise<BlueStore[]>
    /** recipe: the own recipe that was put into the field, also when its words were changed since. loaded: it was one from a settings
     *  file then, also when it has been deleted or rewritten since. */
    start(goal: string, shop: string | null, recipe?: string | null, loaded?: boolean, /** The id of a connected store; shop is null then. */ store?: number | null, budget?: Pick<BlueBudget, 'unit' | 'limit'> | null): Promise<void>
    budgetOffer(store: boolean): Promise<BlueBudgetOffer[]>
    /** The owner's new limit for the open run. */
    budgetRaise(limit: number): Promise<void>
    say(text: string): Promise<void>
    /** Ends every panel; saved draft changes stay. */
    stop(): Promise<void>
    /** Ends the workflow that runs now; BLUE goes on. */
    stopWorkflow(): Promise<void>
    /** Brings an agent's panel to the front, alone when zoom is set. */
    show(agentId: string, zoom: boolean): Promise<void>
    /** The terminal that shows the tmux session. */
    terminal(): Promise<TerminalInfo>
    connect(): Promise<void>
    openEditor(): Promise<void>
    /** Lets BLUE see and lead the other agents on this computer, or stops it. */
    machine(on: boolean, free: boolean): Promise<void>
    /** One of the three ready levels (levels.ts). Null: it is set. With an id it gives BLUE more than now: levelYes, with the owner's second yes, sets it. Both from this window only. */
    level(level: BlueLevel): Promise<{ id: string } | null>
    levelYes(id: string): Promise<void>
    /** Everything the owner was asked, the newest first; for this window only, as is what the runs of the last days have used. */
    approvals(): Promise<BlueApprovals>
    approvalsClear(): Promise<void>
    spent(): Promise<BlueSpent>
    /** „Másik Claude-fiókodat is használhatja kérdezés nélkül”: for the active key, only while the whole-computer switch is on, and only from this window. */
    machineAccounts(on: boolean): Promise<void>
    /** Haszno credits (true) or the owner's own Claude. Only from this window; rejects with Haszno's sentence when there is no key. */
    credits(on: boolean): Promise<void>
    /** „Válaszol az ügynökök kérdéseire”; only while the whole-computer switch is on. */
    machineAnswers(on: boolean): Promise<void>
    /** „Terminált is használhat”; only while the whole-computer switch is on, and only from this window. */
    machineTerminal(on: boolean): Promise<void>
    /** „Automata mód”; only while the whole-computer switch is on. */
    machineAuto(on: boolean): Promise<void>
    goals(text: string): Promise<void>
    /** The answer to goalsLoaded, as it was shown: yes makes it the goals, no throws it away. */
    goalsAnswer(text: string, yes: boolean): Promise<void>
    /** „Telefonról is irányíthatja a gépet”: for the active key, and only from this window. */
    machinePhone(on: boolean): Promise<void>
    /** „A telefonon BLUE válaszai is olvashatók”: only while the one above is on, and only from this window. */
    machinePhoneWords(on: boolean): Promise<void>
    /** „Telefonról engedélyt is adhatok”: only while the two above are on, and only from this window. */
    machinePhonePicks(on: boolean): Promise<void>
    /** Lets the owner's phone talk to BLUE through haszno.com, or ends that. */
    phone(on: boolean): Promise<void>
    /** The owner's answer to a BlueAsk. */
    answer(id: string, yes: boolean, cloudToday?: boolean): Promise<void>
    /** The owner's yes to the browser spaces they marked; each is looked at once more before it closes. */
    tidyClose(ids: string[]): Promise<void>
    /** …their no: these are not proposed again for a day. */
    tidyDismiss(ids: string[]): Promise<void>
    tidySeen(): Promise<void>
    /** The owner's click on a BlueStart. trust: says yes to Claude Code's question; retry: starts the agent anew; stop: ends it (BLUE: the whole run). */
    startAnswer(id: string, what: 'trust' | 'retry' | 'stop'): Promise<void>
    /** Empty while the whole-computer switch is off. */
    waiting(): Promise<BlueWaiting[]>
    showWaiting(id: string): Promise<void>
    /** A look at all agents now. This and the next seven reject while the whole-computer switch is off. */
    machineView(): Promise<BlueMachineView>
    /** The last lines of one, secrets hidden. */
    machineRead(id: string): Promise<string>
    /** Its conversation, or what stands before that mark; of a worker of a swarm there is only machineRead. */
    machineChat(id: string, before?: string): Promise<BlueChat>
    /** The owner's own words, sent as they are. queued: the panel is busy, it is tried again. */
    machineSay(id: string, text: string): Promise<'sent' | 'queued'>
    /** What can be run with a slash: in the panel of that agent, or null for BLUE's own box. */
    commands(agent: string | null): Promise<BlueCommand[]>
    machineInterrupt(id: string): Promise<void>
    /** The prompt that agent stands before; null when it has none, or when not all of it can be read for certain. */
    machineChoice(id: string): Promise<BlueChoice | null>
    /** The owner's click on one option of the BlueChoice with this id; refused when something else stands there by now. */
    machineChoose(id: string, key: string, choice: string): Promise<void>
    /** Brings the panel to the owner's terminal. */
    machineShow(id: string): Promise<void>
    /** The pieces of work that have a work tree of their own, the newest first. This and the next three reject while the whole-computer switch is off. */
    workView(): Promise<BlueWorkView>
    /** In how many an agent is at work: for a number that is always on the screen, so git is asked nothing. */
    workCount(): Promise<number>
    /** The owner's own start: a new work tree of the project, and an agent in it with this task. */
    workStart(o: { project: string; task: string; kind: 'claude' | 'codex' }): Promise<void>
    /** A new agent in the work tree of a closed one, with this task. */
    workContinue(id: string, task: string): Promise<void>
    /** Removes the work tree only when nothing in it would be lost; the branch stays. text is for the owner. lost: only the ignored
     *  files in names keep it. Handed back it goes with them, as long as they are still the same. */
    workRemove(id: string, lost?: string): Promise<{ removed: boolean; text: string; lost?: string; names?: string[] }>
    /** Two agents on one task. These reject while the whole-computer switch is off. racePlan makes nothing yet: raceStart is the yes to its card. */
    raceView(): Promise<BlueRaceView>
    racePlan(o: { project: string; task: string }): Promise<BlueRaceCard>
    raceStart(card: string): Promise<void>
    raceChoose(race: string, side: 'a' | 'b'): Promise<void>
    /** Without seen nothing goes: names says what would be lost, and seen handed back is the yes to exactly that. */
    raceRemove(race: string, side: 'a' | 'b', seen?: string): Promise<{ removed: boolean; text: string; seen?: string; names?: string[] }>
    raceForget(race: string): Promise<void>
    /** BLUE looks the shop over and suggests; nothing is changed. */
    survey(shop: string | null): Promise<void>
    daily(on: boolean, shop: string | null): Promise<void>
    /** Starts a suggestion, or drops it. */
    suggestion(id: string, take: boolean): Promise<void>
    /** The top of a page before and after a run. */
    pictures(runId: string, page: string): Promise<{ before: BluePictures; after: BluePictures }>
    /** A picture BLUE put into the chat: JPEG as base64, a video as MP4. */
    picture(runId: string, id: string): Promise<string>
    /** Puts the draft back to where it was before the run. */
    undo(runId: string): Promise<void>
    /** The owner's own actions; none of them is a tool of BLUE or reachable from the phone. */
    memoryAccept(id: string): Promise<void>
    memoryEdit(id: string, text: string): Promise<void>
    memoryRemove(id: string): Promise<void>
    ruleAnswer(offerId: string, yes: boolean): Promise<void>
    ruleRemove(id: string): Promise<void>
    siteRemove(domain: string): Promise<void>
    proofRemove(project: string): Promise<void>
    scheduleAdd(input: BlueScheduleInput): Promise<void>
    scheduleEdit(id: string, input: BlueScheduleInput): Promise<void>
    scheduleTurn(id: string, on: boolean): Promise<void>
    scheduleRemove(id: string): Promise<void>
    recipeAdd(recipe: { title: string; task: string; /** The words of the loaded recipe that was put into the field before. */ from?: string }): Promise<void>
    recipeRename(id: string, title: string): Promise<void>
    recipeEdit(id: string, recipe: { title: string; task: string }): Promise<void>
    recipeRemove(id: string): Promise<void>
    digestSeen(): Promise<void>
    /** Finds earlier conversations: "mit csináltunk múlt héten a kosárral". */
    history(query: string): Promise<BlueHistoryHit[]>
    talks(query: string): Promise<BlueKeptTalks>
    /** BLUE forgets that conversation for good. */
    talkRemove(id: string): Promise<void>
    mini(on: boolean): Promise<void>
    awake(on: boolean): Promise<void>
    /** From the next start on. */
    brain(brain: Brain): Promise<void>
    /** null: ready; otherwise what is missing, for the owner. */
    voiceStatus(): Promise<string | null>
    /** WAV, 16 kHz mono, at most 60 s. The text is only for the composer. */
    transcribe(wav: Uint8Array): Promise<string>
    /** A short text to read aloud. */
    speakable(text: string): Promise<string>
  }
  /** Theme and text size, kept by the app. get answers at once, for the first render. */
  look: { get(): Look | null; set(look: Look): Promise<void>; onChange(listener: (look: Look) => void): () => void }
  /** Opens „Mi hiányzik?”, a window of the app. */
  needs(): Promise<void>
  /** BLUE's live pictures (features/blue-design.ts). */
  art(): Promise<LivePictures>
  /** null: Claude's settings cannot be read. */
  consents(): Promise<ClaudeConsents | null>
  /** The app asks for a page of this window. */
  onPage(listener: (page: 'blue') => void): () => void
  /** The page itself goes over, with everything open in it: it is not loaded again. */
  frame: {
    /** Answers at once: the first drawing already needs it. */
    get(): FrameState
    onChange(listener: (state: FrameState) => void): () => void
    detach(): Promise<void>
    attach(): Promise<void>
  }
}

/** What each main-process module gets. */
export interface WorkspaceMainContext {
  userDataDir: string
  /** Registers `workspace:<channel>`; only the workspace window may call it. */
  handle(channel: string, fn: (...args: unknown[]) => unknown): void
  /** Fire-and-forget messages from the renderer. */
  on(channel: string, fn: (...args: unknown[]) => void): void
  send(channel: string, ...args: unknown[]): void
  /** Folder picker owned by the workspace window. */
  pickFolder(): Promise<string | null>
  openPath(absolutePath: string): Promise<void>
  /** Moves a file to the system trash. */
  trash(absolutePath: string): Promise<void>
  /** A system notification, only while the window is not in front; clicking it brings the window back. */
  /** away: also while the window is closed; a click opens it. */
  notify(title: string, body: string, away?: boolean): void
  log(message: string, err?: unknown): void
}
/** Implemented by main/repos.ts, used by the other main modules. */
export interface WorktreeLookup {
  /** Absolute folder; throws when unknown. */
  worktreePath(worktreeId: string): string
  listWorktrees(projectId: string): Promise<Worktree[]>
  /** Throws when rel leaves the worktree. */
  resolveInside(worktreeId: string, rel: string): Promise<string>
  worktree(worktreeId: string): Worktree
  createWorktree(projectId: string, name: string): Promise<Worktree>
  /** The branch new work starts from: origin's default branch, main, master or HEAD. */
  baseRef(projectId: string): Promise<string>
}
