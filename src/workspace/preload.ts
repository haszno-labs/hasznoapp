import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { WorkspaceApi } from './types'

const call = (channel: string) => async (...args: unknown[]): Promise<never> => {
  // Errors cross IPC as data: Electron would prefix a rejected handler with its own English text.
  const res = await ipcRenderer.invoke(`workspace:${channel}`, ...args) as { ok: true; value: never } | { ok: false; message: string }
  if (!res.ok) throw new Error(res.message)
  return res.value
}
const listen = (channel: string) => (listener: (...args: never[]) => void): (() => void) => {
  const fn = (_e: IpcRendererEvent, ...args: unknown[]): void => listener(...(args as never[]))
  ipcRenderer.on(`workspace:${channel}`, fn)
  return () => void ipcRenderer.removeListener(`workspace:${channel}`, fn)
}

const api: WorkspaceApi = {
  projects: { list: call('projects.list'), add: call('projects.add'), remove: call('projects.remove') },
  worktrees: {
    list: call('worktrees.list'), changes: call('worktrees.changes'),
    create: call('worktrees.create'), remove: call('worktrees.remove')
  },
  files: { list: call('files.list'), read: call('files.read'), find: call('files.find') },
  terminals: {
    list: call('terminals.list'), create: call('terminals.create'), history: call('terminals.history'), close: call('terminals.close'),
    write: (id, data) => ipcRenderer.send('workspace:terminals.write', id, data),
    resize: (id, cols, rows) => ipcRenderer.send('workspace:terminals.resize', id, cols, rows),
    onData: listen('terminals.data'), onExit: listen('terminals.exit')
  },
  artifacts: { list: call('artifacts.list'), read: call('artifacts.read'), openExternally: call('artifacts.openExternally') },
  usage: { get: call('usage.get') }
}
contextBridge.exposeInMainWorld('workspace', api)
