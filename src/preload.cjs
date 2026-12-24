const { contextBridge, ipcRenderer, webUtils } = require('electron')
contextBridge.exposeInMainWorld('desktop', {
  call: (key, ...args) => ipcRenderer.invoke('ink', key, ...args),
  onInvisibles: (cb) =>
    ipcRenderer.on('invisibles', (_, checked) => cb(checked)),
  onClaude: (cb) => ipcRenderer.on('claudeOutput', (_, ...args) => cb(...args)),
  onReview: (cb) =>
    ipcRenderer.on('reviewRequest', (_, ...args) => cb(...args)),
  onFull: (cb) => ipcRenderer.on('fullscreen', (_, active) => cb(active)),
  onChange: (cb) => ipcRenderer.on('changed', (_, path) => cb(path)),
  onOpen: (cb) => ipcRenderer.on('open', (_, paths) => cb(paths)),
  onUpdate: (cb) => ipcRenderer.on('update', (_, value) => cb(value)),
  onQuit: (cb) => ipcRenderer.on('quit', () => cb()),
  path: (file) => webUtils.getPathForFile(file),
})
