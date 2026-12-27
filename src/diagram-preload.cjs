const { contextBridge, ipcRenderer } = require('electron')

// Each request has its own reply port. No editor or file APIs in this page.
contextBridge.exposeInMainWorld('onDiagram', (draw, fonts) => {
  ipcRenderer.on('fonts', (_, glyphs) => fonts(glyphs))
  ipcRenderer.on('draw', async ({ ports }, data) => {
    const port = ports[0]
    try {
      port.postMessage(await draw(data))
    } catch {
      port.postMessage(null)
    } finally {
      port.close()
    }
  })
})
