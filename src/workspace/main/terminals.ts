import type { WorkspaceMainContext, WorktreeLookup } from '../types'

export function installTerminals(_main: WorkspaceMainContext, _lookup: () => WorktreeLookup): {
  hasRunning(worktreeId: string): boolean
  dispose(): void
} {
  return { hasRunning: () => false, dispose: () => undefined }
}
