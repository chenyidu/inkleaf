const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  protocol,
  net,
} = require('electron')
const fs = require('node:fs'),
  path = require('node:path'),
  { pathToFileURL } = require('node:url'),
  { randomUUID } = require('node:crypto')
const { markdown: md, resolveLink } = require('./links.cjs')
const files = (args) =>
  args.filter((p) => md(p) && fs.existsSync(p)).map((p) => path.resolve(p))
const pending = files(process.argv.slice(1))
let win,
  ready = false,
  closing = false
function deliver(paths) {
  if (!ready) pending.push(...paths)
  else win.webContents.send('open', paths)
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_, args) => deliver(files(args.slice(1))))
  app.on('open-file', (e, p) => {
    e.preventDefault()
    deliver([p])
  })
  app.whenReady().then(start)
}
const roots = new Set(),
  originals = new Map(),
  images = new Map()
const filters = [{ name: 'Markdown', extensions: ['md', 'markdown'] }]
function read(p) {
  if (!md(p)) throw Error('仅支持 .md 和 .markdown')
  const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
    fs.readFileSync(p),
  )
  originals.set(p, raw)
  return info(p, raw)
}
function info(p, raw) {
  const dir = path.dirname(p),
    id = randomUUID()
  roots.add(dir)
  images.set(id, dir)
  return { path: p, dir, id, text: raw.replace(/^\uFEFF/, '') }
}
async function save(p, text, as) {
  if (!p || as) {
    const result = await dialog.showSaveDialog(win, {
      defaultPath: p || '未命名.md',
      filters,
    })
    if (result.canceled) return
    const next = result.filePath
    if (next !== p && originals.has(next))
      throw Error('目标文件已打开，请先关闭该标签页')
    p = next
  }
  if (!md(p)) throw Error('请使用 .md 或 .markdown 后缀')
  const old = originals.get(p)
  if (
    old !== undefined &&
    (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== old)
  ) {
    if (
      dialog.showMessageBoxSync(win, {
        type: 'warning',
        message: '磁盘文件已更改或删除，仍要覆盖吗？',
        detail: p,
        buttons: ['取消', '覆盖'],
        cancelId: 0,
      }) !== 1
    )
      return
  }
  const raw =
    (old?.startsWith('\uFEFF') ? '\uFEFF' : '') +
    (old?.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text)
  const target = fs.existsSync(p) ? fs.realpathSync(p) : p
  const tmp = target + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, raw, {
      flag: 'wx',
      flush: true,
      mode: fs.statSync(target, { throwIfNoEntry: false })?.mode,
    })
    fs.renameSync(tmp, target)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
  originals.set(p, raw)
  return info(p, raw)
}
function start() {
  const state = path.join(app.getPath('userData'), 'session.json')
  protocol.handle('inkimg', (req) => {
    const url = new URL(req.url),
      dir = images.get(url.hostname),
      name = url.searchParams.get('file')
    if (
      !dir ||
      !name ||
      /[:\\]/.test(name) ||
      name.startsWith('/') ||
      !/\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i.test(name)
    )
      return new Response('', { status: 404 })
    return net.fetch(pathToFileURL(path.resolve(dir, name)).href)
  })
  win = new BrowserWindow({
    width: 1260,
    height: 850,
    minWidth: 720,
    minHeight: 480,
    frame: false,
    icon: path.join(__dirname, 'ui/icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  Menu.setApplicationMenu(null)
  const wc = win.webContents
  win.on('enter-full-screen', () => wc.send('fullscreen', true))
  win.on('leave-full-screen', () => wc.send('fullscreen', false))
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e) => e.preventDefault())
  wc.session.setPermissionRequestHandler((_, __, cb) => cb(false))
  win.on('close', (e) => {
    if (!closing && ready) {
      e.preventDefault()
      wc.send('quit')
    }
  })
  const methods = {
    gitBase: (file, revision) => {
      if (!originals.has(file)) throw Error('文件未打开')
      return require('./git.cjs')(file, revision)
    },
    init: () => {
      ready = true
      let data = {}
      try {
        data = JSON.parse(fs.readFileSync(state, 'utf8'))
      } catch {}
      return { data, paths: pending.splice(0) }
    },
    persist: (data) => {
      fs.writeFileSync(state + '.tmp', JSON.stringify(data))
      fs.renameSync(state + '.tmp', state)
    },
    choose: async () =>
      (
        await dialog.showOpenDialog(win, {
          filters,
          properties: ['openFile', 'multiSelections'],
        })
      ).filePaths,
    read,
    save,
    release: (p) => originals.delete(p),
    list: (dir) => {
      if (!roots.has(dir)) return []
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter(
          (f) => !f.name.startsWith('.') && (f.isDirectory() || md(f.name)),
        )
        .map((f) => {
          const p = path.join(dir, f.name),
            folder = f.isDirectory()
          if (folder) roots.add(p)
          return { path: p, name: f.name, folder }
        })
        .sort(
          (a, b) =>
            Number(b.folder) - Number(a.folder) ||
            a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
        )
    },
    confirm: (name) =>
      dialog.showMessageBoxSync(win, {
        message: '是否保存对「' + name + '」的修改？',
        buttons: ['保存', '不保存', '取消'],
        cancelId: 2,
      }),
    copy: (text) => require('electron').clipboard.writeText(text),
    reveal: (p) => {
      if (originals.has(p)) shell.showItemInFolder(p)
    },
    follow: async (source, href) => {
      if (source && !originals.has(source)) throw Error('来源文件已关闭')
      const dest = resolveLink(source, href)
      if (dest.web) {
        await shell.openExternal(dest.web)
        return
      }
      if (dest.external) {
        const error = await shell.openPath(dest.external)
        if (error) throw Error(error)
        return
      }
      return dest
    },
    action: (a) => {
      switch (a) {
        case 'min':
          win.minimize()
          break
        case 'max':
          win.isMaximized() ? win.unmaximize() : win.maximize()
          break
        case 'pin':
          win.setAlwaysOnTop(!win.isAlwaysOnTop())
          return win.isAlwaysOnTop()
        case 'leaveFull':
          win.setFullScreen(false)
          break
        case 'full':
          win.setFullScreen(!win.isFullScreen())
          break
        case 'close':
          win.close()
          break
        case 'exit':
          closing = true
          win.close()
          break
        case 'menu':
          Menu.buildFromTemplate(
            ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].map(
              (role) => ({ role }),
            ),
          ).popup({ window: win })
          break
      }
    },
  }
  ipcMain.handle('ink', (event, key, ...args) => {
    if (event.senderFrame !== wc.mainFrame || !Object.hasOwn(methods, key))
      throw Error('无效请求')
    return methods[key](...args)
  })
  win.loadFile(path.join(__dirname, 'ui/index.html'))
}
