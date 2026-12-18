const { contextBridge, ipcRenderer, webUtils } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  call: (key, ...args) => ipcRenderer.invoke('ink', key, ...args),
  onInvisibles: (cb) =>
    ipcRenderer.on('invisibles', (_, checked) => cb(checked)),
  onAI: (cb) => ipcRenderer.on('aiEvent', (_, id, text) => cb(id, text)),
  onAIAction: (cb) => ipcRenderer.on('aiAction', (_, label) => cb(label)),
  onFull: (cb) => ipcRenderer.on('fullscreen', (_, active) => cb(active)),
  onChange: (cb) => ipcRenderer.on('changed', (_, path) => cb(path)),
  onOpen: (cb) => ipcRenderer.on('open', (_, paths) => cb(paths)),
  onUpdate: (cb) => ipcRenderer.on('update', (_, value) => cb(value)),
  onQuit: (cb) => ipcRenderer.on('quit', () => cb()),
  path: (file) => webUtils.getPathForFile(file),
})
