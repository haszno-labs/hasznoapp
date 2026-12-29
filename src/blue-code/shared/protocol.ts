import type { Brain } from './brain'

export interface ControlStatus {
  /** waiting: BLUE needs the owner. stopped: its panel is gone. */
  state: 'none' | 'running' | 'waiting' | 'finished' | 'stopped'
  shop: string | null
  summary: string | null
  agents: { name: string; page: string | null; state: string }[]
  /** BLUE's last message to the owner; may be a question. */
  lastToOwner: string | null
  /** Of the plan under way. */
  steps?: { name: string; state: string }[]
}
/** What BLUE Code shows (src/blue-code): the conversation of the run, what was done in it, and the agents of the computer. */
export interface CodeScreen {
  /** BLUE's last turn ended with an error, and it has been told nothing since. signin: Claude Code is signed out, limit: the plan is used up. Missing: nothing is wrong, or an older app. */
  trouble?: 'signin' | 'limit' | 'other'

  /** Opaque turn marker, not permission. Used to reject stale terminal continuations. */
  turnKey?: string
  edits?: { files: number; added: number; removed: number }
  run: string | null
  state: ControlStatus['state']
  shop: string | null
  /** me: typed by the owner in the app or on the phone. passed: came through this socket from whichever program, or its words are not for here. */
  messages: { at: string; from: 'me' | 'passed' | 'blue' | 'app'; text: string }[]
  steps: { at: string; from: string; tool: string; state: 'working' | 'done' | 'refused' | 'failed'; input?: string; output?: string }[]
  /** id: tmux:<server>:%<panel>, or null for one of BLUE's own team. */
  agents: { id: string | null; name: string; project: string | null; state: 'working' | 'waiting' | 'idle' }[]
  /** What waits for the owner's yes, in a line each. It cannot be given here. */
  asks: string[]
  context: { used: number; /** Of the window; missing: nothing tells it. */ max?: number } | null
  /** Who works in this run and what each has used. Missing: an app from before this, or it is still being read. */
  swarm?: CodeSwarm
  /** What is left of the Claude plan BLUE works with; missing where the app does not know it. */
  limits?: { label: string; left: number; resetsAt: string | null }[]
  /** Next messages BLUE offers (prompts.ts), while nothing else waits for the owner. Never after shop data: they are BLUE's words. */
  prompts?: string[]
  /** What BLUE thinks with. now: in the run there is; missing where nobody wrote it down. next: what the next one is started with. */
  brain?: { now?: Brain; next: Brain }
  /** It works on Haszno credits, not with the owner's own Claude. */
  credits?: true
}
/** A conversation that is over. first: its first message, as `messages` has it. */
export interface CodePast { projects?: string[]; id: string; at: string; state: 'finished' | 'stopped'; shop: string | null; first: string; count: number }
/** Tokens as Claude counts them (src/workspace/spent.ts): input is what was read anew, the rest of what went in came from the cache or went into it. */
export interface CodeUsed { input: number; output: number; cacheRead: number; cacheWrite: number; /** Calls of the model; missing: not told. */ calls?: number }
export interface CodeWorker {
  /** The same at every look. */ key: string
  name: string; project: string | null
  /** The key of the one it helps; null for BLUE. */ under: string | null
  /** Its place in `agents`, from 1. */ row?: number
  state: 'working' | 'waiting' | 'idle' | 'queued' | 'done' | 'stopped' | 'failed'
  /** The name of the tool it is in now. */ tool?: string
  /** How many times it has called one. */ tools?: number
  since?: string; ended?: string
  /** Of earlier work in the same run, in ms: comes to what since and ended tell. */ before?: number
  /** Its own, without its helpers. null: nothing tells it, which is not 0. */ used: CodeUsed | null
  context?: { used: number; max?: number }
}
export interface CodeSwarm {
  /** BLUE first, and each after the one it helps. */ workers: CodeWorker[]
  /** Of the whole run. */ total: CodeUsed | null
  /** Of it BLUE and its own team: what the app shows as the use of the run (spent.ts). */ team: CodeUsed | null
  /** How many of them have figures nobody knows. */ missing: number
  /** Some of what was used before the app was started again is not known: the sums are "at least". */ part?: true
  /** Too many for `workers`: how many were left out, and what they used. */ more?: { count: number; used: CodeUsed | null }
  /** Since the last message to BLUE. last: when the newest of its answers was written. */ turn: { since: string; last: string | null; used: CodeUsed | null; credits: number; unsaid: number; part?: true }
  /** Haszno credits of the run, as in RunSpent. */ credits: number; unsaid: number
}
/** What tmux says where only a socket is left, or not even that, or a server without a session. */
export const NO_SERVER = /no server running on |error connecting to .*\((?:No such file or directory|Connection refused)\)|no current target/
export interface PanelPlace { server: string; pane: string }
export function placeOf(id: string | null): PanelPlace | null {
  const m = /^tmux:([\w.-]{1,80}):(%\d{1,9})$/.exec(id ?? '')
  return m && m[1] !== '.' && m[1] !== '..' ? { server: m[1]!, pane: m[2]! } : null
}

/** A pull request of a run, as GitHub last told; the title is a stranger's text. */
export interface BluePull { /** owner/name */ repo: string; number: number; title: string; state: 'open' | 'draft' | 'merged' | 'closed'; additions: number; deletions: number; files: number }
/** What the owner can run with a slash. from: a skill, a command file, the program's own, or a recipe of BLUE's. */
export interface BlueCommand { /** Without the slash. */ name: string; /** One line. */ what?: string; /** For the arguments. */ hint?: string; from: 'skill' | 'command' | 'program' | 'recipe' }

/** The sign-in to an agent, carried out by the app (/signin on the socket). */
export type AgentBrand = 'claude' | 'console' | 'codex'
export interface AgentLoginState {
  phase: 'idle' | 'opening' | 'waiting' | 'checking' | 'done' | 'failed'
  brand?: AgentBrand
  url?: string
  message?: string
  claude?: { found: boolean; signedIn: boolean }
  codex?: { found: boolean; signedIn: boolean }
}
