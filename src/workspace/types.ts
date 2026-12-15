// Contract between the workspace window (renderer), its preload and the main process. No runtime imports.
// Layout and behaviour are adapted from Orca (https://github.com/stablyai/orca, MIT, Copyright (c) 2026 Lovecast Inc.).
//
// Ids are opaque to the renderer. The main process resolves worktreeId → folder itself and never accepts an absolute
// path from the renderer; relative paths must stay inside the worktree (symlinks resolved).

export interface Project { id: string; name: string; path: string }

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

export type TerminalKind = 'shell' | 'claude' | 'codex'
export interface TerminalInfo { id: string; worktreeId: string; kind: TerminalKind; title: string; running: boolean }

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

/** Exposed as window.workspace by the preload. Every call rejects with a Hungarian, user-readable Error message. */
export interface WorkspaceApi {
  projects: {
    list(): Promise<Project[]>
    /** Opens the folder picker; null when cancelled. */
    add(): Promise<Project | null>
    /** Forgets the project; never touches the folder. */
    remove(projectId: string): Promise<void>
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
  }
  terminals: {
    list(): Promise<TerminalInfo[]>
    create(input: { worktreeId: string; kind: TerminalKind; cols: number; rows: number }): Promise<TerminalInfo>
    /** Recent output, to repaint a terminal after its view was closed. */
    history(id: string): Promise<string>
    write(id: string, data: string): void
    resize(id: string, cols: number, rows: number): void
    /** Ends the process and forgets the terminal. */
    close(id: string): Promise<void>
    onData(listener: (id: string, data: string) => void): () => void
    onExit(listener: (id: string, exitCode: number) => void): () => void
  }
  artifacts: {
    /** Newest first, over all worktrees of the project. */
    list(projectId: string): Promise<Artifact[]>
    read(artifactId: string): Promise<ArtifactContent>
    openExternally(artifactId: string): Promise<void>
  }
  usage: { get(refresh: boolean): Promise<ProviderUsage[]> }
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
  log(message: string, err?: unknown): void
}
/** Implemented by main/repos.ts, used by the other main modules. */
export interface WorktreeLookup {
  /** Absolute folder; throws when unknown. */
  worktreePath(worktreeId: string): string
  listWorktrees(projectId: string): Promise<Worktree[]>
  /** Throws when rel leaves the worktree. */
  resolveInside(worktreeId: string, rel: string): Promise<string>
}
