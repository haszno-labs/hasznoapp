// Shared contract between the agent core (ACP process, session) and the agent UI (panel, pairing, token store).
// Both sides import only from here; neither imports the other's implementation directly except through main.ts wiring.

import type { Computer } from './computer'

/** Scope of the Haszno token the agent works with. The shop's owner gets 'write', everyone else 'read'. */
export type AgentScope = 'read' | 'write'

export type AgentState =
  | 'idle' // not started yet
  | 'starting' // spawning the adapter / opening the session
  | 'ready' // waiting for a prompt
  | 'busy' // a turn is running
  | 'missing-adapter' // claude-agent-acp not found
  | 'needs-login' // adapter says "Authentication required" (-32000)
  | 'not-paired' // no Haszno token stored yet
  | 'error'

export type AgentEvent =
  | { type: 'status'; state: AgentState; message?: string }
  | { type: 'text'; role: 'agent' | 'user'; text: string; files?: string[] } // agent text arrives as streamed chunks; append them; `files`: names attached by the owner
  | { type: 'thought'; text: string } // optional reasoning chunks; the UI may collapse them
  | { type: 'tool'; id: string; title: string; status: 'pending' | 'running' | 'done' | 'failed'; input?: string; detail?: string }
  | { type: 'permission'; id: string; title: string; detail?: string } // answer with respondPermission(id, allow)
  | { type: 'turn-end'; stopReason: string }

export interface AdapterInfo {
  found: boolean
  path?: string
  version?: string
  /** The user's own Claude Code, when it is not older than the adapter's bundled one. */
  claude?: string
  /** Shown to the user with a copy button when the adapter is missing. Never run automatically. */
  installHint: string
  /** Shown when the adapter needs the user's Claude login. Never run automatically. */
  loginHint: string
}

export interface AgentSessionOptions {
  /** Absolute path of claude-agent-acp (from detectAdapter). */
  command: string
  /** Claude Code the adapter runs instead of its bundled one (AdapterInfo.claude). */
  claude?: string
  /** e.g. https://haszno.com/api/mcp */
  mcpUrl: string
  /** Haszno API token; passed ONLY inside session/new mcpServers headers, never in argv or env. */
  token: string
  scope: AgentScope
  /** Absolute path of the local `haszno` CLI; when set, its `ads mcp` server is added as `haszno-ads`. */
  adsCommand?: string
  /** Only the haszno-ads server (no Haszno HTTP server): used by the unattended weekly review. */
  adsOnly?: boolean
  /** Opens the way to the agents on this computer (computer.ts); without it the chat has only Haszno. */
  computer?: () => Promise<Computer>
  /** Private working directory for the agent process (e.g. userData/agent-workdir). */
  cwd: string
  log: (msg: string, err?: unknown) => void
}

/** Attached by the owner: a picture (base64) or a text file. */
export type AgentFile = { name: string; mime: 'image/jpeg'; data: string } | { name: string; text: string }

export interface AgentSession {
  readonly state: AgentState
  /** The conversation's id in Claude Code, once it is ready. */
  readonly id: string | undefined
  /** `resume`: the id of an earlier conversation, replayed as events. When it cannot be opened, a new one starts (see `id`). */
  start(resume?: string): Promise<void>
  /** `context` goes to the agent with the message but is not shown as the owner's words. */
  prompt(text: string, context?: string, files?: AgentFile[]): Promise<void>
  /** Deletes an earlier conversation from this computer. */
  forget(id: string): Promise<void>
  cancel(): void
  respondPermission(id: string, allow: boolean): void
  onEvent(listener: (e: AgentEvent) => void): () => void
  dispose(): void
}

/** Result of POST {appOrigin}/api/auth/desktop-pair/exchange */
export interface PairResult {
  token: string
  scope: AgentScope
  expiresAt: string | null
  shopName: string | null
  /** The scope was picked on the approval page: a read-only key like this is never raised by itself. */
  chosen?: true
}

/** Deep link the haszno.com pairing page opens: haszno://pair?code=<one-time code> */
export const PAIR_DEEPLINK_HOST = 'pair'
