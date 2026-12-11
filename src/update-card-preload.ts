import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('hasznoCard', {
  onStatus: (cb: (status: unknown) => void) => {
    ipcRenderer.on('update-card:status', (_e, status) => cb(status))
  },
  resize: (height: number) => ipcRenderer.send('update-card:resize', height),
  action: (name: string) => ipcRenderer.send('update-card:action', name)
})
