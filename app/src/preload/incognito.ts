import { contextBridge, ipcRenderer } from 'electron'

export type IncognitoNavState = {
  url: string
  title: string
  canGoBack: boolean
  canGoForward: boolean
  isLoading: boolean
  isSecure: boolean
}

contextBridge.exposeInMainWorld('incognitoAPI', {
  navigate: (input: string) => ipcRenderer.send('incognito:navigate', input),
  goBack: () => ipcRenderer.send('incognito:back'),
  goForward: () => ipcRenderer.send('incognito:forward'),
  reload: (force = false) => ipcRenderer.send('incognito:reload', force),
  newWindow: () => ipcRenderer.send('incognito:new-window'),
  onState: (callback: (state: IncognitoNavState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: IncognitoNavState) =>
      callback(state)
    ipcRenderer.on('incognito:state', listener)
    return () => ipcRenderer.removeListener('incognito:state', listener)
  },
  onFocusAddress: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('incognito:focus-address', listener)
    return () => ipcRenderer.removeListener('incognito:focus-address', listener)
  }
})
