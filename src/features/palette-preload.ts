import { contextBridge, ipcRenderer } from 'electron'

// Only list/run/close — the palette page can do nothing else.
contextBridge.exposeInMainWorld('hasznoPalette', {
  search: (query: string): Promise<unknown> => ipcRenderer.invoke('palette:search', query),
  run: (id: string) => ipcRenderer.send('palette:run', id),
  close: () => ipcRenderer.send('palette:close'),
  onOpen: (cb: () => void) => {
    ipcRenderer.on('palette:open', () => cb())
  }
})
