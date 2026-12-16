import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('localDocument', {
  load: () => ipcRenderer.invoke('local-document:load')
})
