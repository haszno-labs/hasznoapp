// The small window's own bridge: state, its changes and "open". The workspace's preload would offer far more.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { MiniApi, MiniView } from './mini-types'

const api: MiniApi = {
  state: () => ipcRenderer.invoke('blue-mini:state') as Promise<MiniView | null>,
  onState: (listener) => {
    const fn = (_e: IpcRendererEvent, view: MiniView): void => listener(view)
    ipcRenderer.on('blue-mini:changed', fn)
    return () => void ipcRenderer.removeListener('blue-mini:changed', fn)
  },
  open: () => ipcRenderer.send('blue-mini:open'),
  art: () => ipcRenderer.invoke('blue-art')
}
contextBridge.exposeInMainWorld('blueMini', api)
