import { contextBridge, ipcRenderer } from 'electron'
import type { AgentEvent, AgentFile } from './types'
import type { AgentPanelState } from './panel-html'

contextBridge.exposeInMainWorld('hasznoAgent', {
  send: (text: string, files: AgentFile[]) => ipcRenderer.send('agent-panel:action', 'send', text, files),
  chatNew: () => ipcRenderer.send('agent-panel:action', 'chat-new'),
  chatOpen: (id: string) => ipcRenderer.send('agent-panel:action', 'chat-open', id),
  chatDelete: (id: string) => ipcRenderer.send('agent-panel:action', 'chat-delete', id),
  cancel: () => ipcRenderer.send('agent-panel:action', 'cancel'),
  permission: (id: string, allow: boolean) => ipcRenderer.send('agent-panel:action', 'permission', id, allow),
  copy: (text: string) => ipcRenderer.send('agent-panel:action', 'copy', text),
  openPairing: () => ipcRenderer.send('agent-panel:action', 'open-pairing'),
  ads: (name: string) => ipcRenderer.send('agent-panel:action', 'ads', name),
  adsExecute: () => ipcRenderer.send('agent-panel:action', 'ads-execute'),
  repos: () => ipcRenderer.send('agent-panel:action', 'repos'),
  repoAttach: (id: number) => ipcRenderer.send('agent-panel:action', 'repo-attach', id),
  repoLink: (fullName: string, accept: boolean) => ipcRenderer.send('agent-panel:action', 'repo-link', fullName, accept),
  repoRiskClose: () => ipcRenderer.send('agent-panel:action', 'repo-risk-close'),
  repoPage: () => ipcRenderer.send('agent-panel:action', 'repo-page'),
  retry: () => ipcRenderer.send('agent-panel:action', 'retry'),
  close: () => ipcRenderer.send('agent-panel:action', 'close'),
  onEvent: (cb: (event: AgentEvent) => void) => ipcRenderer.on('agent-panel:event', (_e, event) => { cb(event) }),
  onState: (cb: (state: AgentPanelState) => void) => ipcRenderer.on('agent-panel:state', (_e, state) => { cb(state) })
})
