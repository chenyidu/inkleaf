const path = require('node:path')
const { WebContentsView, MessageChannelMain } = require('electron')

// Mermaid measures labels with live SVG layout. Keep those synchronous reads
// out of the editor's large DOM and out of its input/scroll event loop.
module.exports = function diagrams(owner) {
  let view,
    idle,
    lastRequest = 0,
    burst = 0
  function trimDiagrams() {
    if (idle) dispose()
  }
  function dispose() {
    clearTimeout(idle)
    idle = null
    const wc = view?.webContents
    view = null
    if (wc && !wc.isDestroyed()) wc.close()
  }
  owner.once('destroyed', dispose)
  owner.on('render-process-gone', dispose)
  function start() {
    clearTimeout(idle)
    idle = null
    if (!view) {
      view = new WebContentsView({
        webPreferences: {
          preload: path.join(__dirname, 'diagram-preload.cjs'),
          sandbox: true,
          // Detached pages are never foregrounded. Keep timers responsive
          // while measuring; the idle timer destroys the whole view.
          backgroundThrottling: false,
          contextIsolation: true,
          nodeIntegration: false,
          partition: 'ink-diagrams',
        },
      })
      const instance = view
      const wc = instance.webContents
      wc.once('destroyed', () => {
        if (view === instance) {
          clearTimeout(idle)
          view = null
        }
      })
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      wc.on('will-navigate', (e) => e.preventDefault())
      wc.session.setPermissionRequestHandler((_, __, done) => done(false))
      view.ready = wc.loadFile(path.join(__dirname, 'ui/diagram-layout.html'))
    }
    return view
  }
  function releaseLater(worker) {
    if (worker !== view) return
    clearTimeout(idle)
    // A single preview is common. Retain the worker longer during a burst.
    idle = setTimeout(dispose, burst >= 4 ? 30000 : burst >= 2 ? 16000 : 7000)
  }
  function warmDiagrams(glyphs) {
    if (!view) {
      const worker = start()
      releaseLater(worker)
      worker.ready.catch(() => {
        if (worker === view) dispose()
      })
    }
    if (typeof glyphs !== 'string' || !glyphs || glyphs.length > 768) return
    const worker = view
    worker.ready
      .then(() => {
        if (worker === view) worker.webContents.send('fonts', glyphs)
      })
      .catch(() => {})
  }
  async function layoutDiagram(text, dark) {
    const now = Date.now()
    burst = now - lastRequest < 12000 ? burst + 1 : 1
    lastRequest = now
    const worker = start()
    const { port1, port2 } = new MessageChannelMain()
    let timeout
    try {
      return await new Promise((resolve, reject) => {
        timeout = setTimeout(() => reject(Error('图表排版超时')), 15000)
        port1.once('message', ({ data }) => resolve(data))
        port1.once('close', () => reject(Error('图表排版已停止')))
        port1.start()
        worker.ready
          .then(() => {
            worker.webContents.setZoomFactor(owner.getZoomFactor())
            worker.webContents.postMessage('draw', { text, dark }, [port2])
          })
          .catch(reject)
      })
    } catch (error) {
      if (view === worker) dispose()
      throw error
    } finally {
      clearTimeout(timeout)
      port1.close()
      releaseLater(worker)
    }
  }
  return { warmDiagrams, layoutDiagram, trimDiagrams }
}
