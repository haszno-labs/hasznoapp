import type { WorkspaceMainContext, WorktreeLookup } from '../types'

export function installRepos(_main: WorkspaceMainContext, _deps: { hasRunningTerminal(worktreeId: string): boolean }): WorktreeLookup {
  throw new Error('not implemented')
}
