import type { WorkspaceApi } from '../types'

declare global {
  interface Window { workspace: WorkspaceApi }
}
export const api: WorkspaceApi = window.workspace
