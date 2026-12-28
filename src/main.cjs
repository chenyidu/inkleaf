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
const {
  language,
  supported,
  fileKind,
  filters,
  load,
  encode,
  lineStyle,
  readPage,
} = require('./files.cjs')
const { resolveLink } = require('./links.cjs')
const files = (args) =>
  args
    .filter((p) => {
      if (p.startsWith('-')) return false
      try {
        return fs.statSync(p, { throwIfNoEntry: false })?.isFile()
      } catch {
        return false
      }
    })
    .map((p) => path.resolve(p))
const pending = files(process.argv.slice(1))
let vault, localNotes, logs
const log = (...args) => logs?.log(...args)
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
const account = app.getPath('userData')
const appDir = path.dirname(process.execPath)
const installedProfile =
  process.platform === 'win32' &&
  app.isPackaged &&
  !process.argv.some((arg) => /^--user-data-dir(?:=|$)/i.test(arg))
const root = installedProfile
  ? require('./profile.cjs')(appDir, account, process.argv)
  : account
const storage = require('./storage-layout.cjs')
const runtime = storage.folder(path.join(root, 'runtime'))
app.setPath('userData', runtime)
app.setPath('sessionData', runtime)
let layout
if (!app.requestSingleInstanceLock()) app.quit()
else {
  try {
    const local = path.join(appDir, 'data')
    const adjacent =
      installedProfile &&
      fs.existsSync(local) &&
      fs.realpathSync.native(root) === fs.realpathSync.native(local)
    layout = storage.prepare(root, {
      installed: installedProfile,
      cache: adjacent ? path.join(appDir, 'cache') : undefined,
      account,
    })
  } catch (error) {
    dialog.showErrorBox('无法迁移 InkLeaf 资料', error.message)
    app.exit(1)
  }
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
async function read(p, page, restore = false) {
  const kind = fileKind(p)
  const reveal = async () => {
    if (restore) return
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      message: '无法作为文本打开',
      detail: p,
      buttons: ['取消', '在资源管理器中显示'],
      defaultId: 0,
      cancelId: 0,
    })
    if (response === 1) shell.showItemInFolder(p)
  }
  if (kind !== 'text') {
    if (restore) return
    if (!fs.statSync(p).isFile()) throw Error('请选择普通文件')
    if (kind === 'reveal' || fileKind(fs.realpathSync(p)) !== 'external')
      return reveal()
    const error = await shell.openPath(p)
    if (error) return reveal()
    return
  }
  let file
  try {
    file = load(p, page)
  } catch (error) {
    if (error.code === 'BINARY') return reveal()
    if (
      restore ||
      !['AMBIGUOUS_ENCODING', 'ERR_ENCODING_INVALID_ENCODED_DATA'].includes(
        error.code,
      )
    )
      throw error
    const buttons = [
      '取消',
      'GB18030',
      'UTF-16LE',
      'UTF-16BE',
      'UTF-8',
      '在资源管理器中显示',
    ]
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      message: '无法确认文件编码，请选择读取方式',
      detail: p + '\n只有能够无损解码的文件才会打开。',
      buttons,
      defaultId: 0,
      cancelId: 0,
    })
    if (response === 5) {
      shell.showItemInFolder(p)
      return
    }
    if (!response) return
    file = load(p, page, undefined, buttons[response])
  }
  track(p, file)
  return info(p, file)
}
// Watch the path so atomic replacements and delete/recreate cycles are seen.
function track(p, file) {
  file.identity = vault.identity(p)
  vault.historyKey(p, file.identity)
  if (!originals.has(p)) {
    fs.watchFile(p, { interval: 400, persistent: false }, () => {
      if (originals.has(p) && !win.isDestroyed())
        win.webContents.send('changed', p)
    })
  }
  originals.set(p, file)
}
function checkDisk(p, page, reopen) {
  const old = originals.get(p)
  if (!old) throw Error('文件未打开')
  if (reopen && old.pages) throw Error('大文件分页只读')
  const override = reopen === 'auto' ? undefined : reopen || old.override
  const physical = vault.identity(p)
  const file = load(
    p,
    page,
    reopen || physical !== old.identity ? undefined : old.bytes,
    override,
  )
  if (reopen && file.pages) throw Error('大文件分页只读')
  if (!file) return
  // Keep the save conflict baseline until the editor accepts the change.
  file.identity = physical
  const data = info(p, file, old.id)
  old.candidate = file
  return data
}
function finishReload(p, id, accepted) {
  const old = originals.get(p)
  if (!old?.candidate || old.id !== id) return
  log(
    accepted ? 'INFO' : 'WARN',
    accepted ? '文件 · 已加载磁盘内容' : '文件 · 未接受外部变更',
  )
  if (accepted) {
    originals.set(p, old.candidate)
  }
  delete old.candidate
}
function info(p, file, id = randomUUID()) {
  const dir = path.dirname(p)
  if (file.pages) file.stamp = require('./record-stamp.cjs')(p)
  file.id = id
  roots.add(dir)
  images.set(id, dir)
  return {
    path: p,
    dir,
    id,
    noteIdentity: file.identity,
    encodingOverride: !!file.override,
    text: file.text,
    language: file.pages ? language(p) || 'plain' : language(p),
    encoding: file.encoding + (file.bom === 3 ? ' BOM' : ''),
    eol: file.preferredEol || lineStyle(file.text),
    pages: file.pages,
    page: file.page,
  }
}
async function save(
  p,
  text,
  as,
  extension,
  automatic,
  targetEol,
  targetEncoding,
  detached,
  reviewItems,
) {
  const source = detached ?? originals.get(p)
  if (p && !source) throw Error('文件未打开')
  if (source?.pages) throw Error('大文件分页只读')
  if (!p || as) {
    const suffix =
      typeof extension === 'string' &&
      /^[a-z]+$/.test(extension) &&
      supported('file.' + extension)
        ? extension
        : 'md'
    const result = await dialog.showSaveDialog(win, {
      defaultPath: p || '未命名.' + suffix,
      filters,
    })
    if (result.canceled) return
    const next = result.filePath
    if (
      next !== p &&
      [...originals.keys()].some(
        (open) => open.toLowerCase() === next.toLowerCase(),
      )
    )
      throw Error('目标文件已打开，请先关闭该标签页')
    p = next
  }
  if (!supported(p)) throw Error('请选择文本文件名，不能覆盖附件或可执行文件')
  const old = detached ?? originals.get(p)
  if (!old && fs.existsSync(p)) {
    if (!supported(fs.realpathSync(p)) || load(p).pages)
      throw Error('无法覆盖非文本文件或分页文件')
  }
  if (
    old !== undefined &&
    (!fs.existsSync(p) ||
      vault.identity(p) !== old.identity ||
      !fs.readFileSync(p).equals(old.bytes))
  ) {
    log('WARN', '文件 · 磁盘保存冲突')
    if (automatic) return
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
  if (old) localNotes.reconcile(p)
  const file = encode(text, source, targetEol, targetEncoding)
  const target = fs.existsSync(p) ? fs.realpathSync(p) : p
  let notesPreserved,
    reviewPending = false
  const tmp = target + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, file.bytes, {
      flag: 'wx',
      flush: true,
      mode: fs.statSync(target, { throwIfNoEntry: false })?.mode,
    })
    if (
      old &&
      automatic &&
      (vault.identity(p) !== old.identity ||
        !fs.readFileSync(target).equals(old.bytes))
    ) {
      log('WARN', '文件 · 写入前检测到外部变更')
      return
    }
    if (reviewItems) {
      if (!automatic || as || !old) throw Error('无效的审阅保存')
      localNotes.prepareReview(p, old, tmp, file.bytes, reviewItems)
      if (
        vault.identity(p) !== old.identity ||
        !fs.readFileSync(target).equals(old.bytes)
      ) {
        throw Error('文件已变更，请重新审阅')
      }
    }
    notesPreserved = vault.replace(p, tmp, target, old?.identity ?? null)
    if (reviewItems) {
      try {
        localNotes.reconcile(p)
        notesPreserved = true
      } catch {
        reviewPending = true
        log('WARN', '审阅 · 正文已保存，批注同步待重试')
      }
    }
    vault.forget(p)
  } finally {
    require('./unlink.cjs')(tmp)
  }
  if (detached)
    return { noteIdentity: vault.identity(p), notesPreserved, reviewPending }
  track(p, file)
  return { ...info(p, file), notesPreserved, reviewPending }
}
function localImage(src) {
  const url = new URL(src)
  const dir = images.get(url.hostname),
    name = url.searchParams.get('file')
  if (
    url.protocol !== 'inkimg:' ||
    !dir ||
    !name ||
    /[:\\]/.test(name.replace(/^[a-z]:\//i, '')) ||
    name.startsWith('/') ||
    !/\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i.test(name)
  )
    return
  return path.resolve(dir, name)
}
function start() {
  logs = require('./logs.cjs').createLogs(root, { config: layout.config })
  if (layout.warnings.length)
    log('WARN', '缓存 · 部分目录未能清理', { count: layout.warnings.length })
  log('INFO', '应用 · 启动', { version: app.getVersion() })
  app.once('quit', () => {
    log('INFO', '应用 · 退出')
    logs.flush()
  })
  process.on('uncaughtExceptionMonitor', (error) => {
    log('ERROR', '应用 · 未捕获异常', { error })
    logs.flush()
  })
  app.on('child-process-gone', (_, info) => {
    if (info.reason !== 'clean-exit') log('ERROR', '应用 · 子进程异常退出')
  })
  const sessionStore = require('./session-store.cjs')(
    root,
    require('electron').safeStorage,
    log,
    layout.config,
  )
  protocol.handle('inkimg', (req) => {
    const file = localImage(req.url)
    if (!file) return new Response('', { status: 404 })
    return net.fetch(pathToFileURL(file).href)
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
  const { updates, makeUpdater, releases } = require('./updates.cjs')
  const installed =
    app.isPackaged &&
    !process.argv.some((arg) => arg.startsWith('--user-data-dir='))
  let phase
  const updater = updates(
    app.getVersion(),
    (status) => {
      if (phase !== status.phase) {
        phase = status.phase
        const event = {
          checking: '开始检查',
          current: '已是最新',
          available: '发现更新',
          downloading: '开始下载',
          ready: '下载并校验完成',
          error: '检查、下载或安装失败',
        }[phase]
        if (event) log(phase === 'error' ? 'ERROR' : 'INFO', '更新 · ' + event)
      }
      if (!wc.isDestroyed()) wc.send('update', status)
    },
    installed ? makeUpdater() : null,
  )
  vault = require('./versions.cjs').versions(
    path.join(root, 'versions'),
    require('electron').safeStorage,
    (previous, p) => localNotes.replaced(previous, p),
    log,
  )
  localNotes = require('./notes.cjs')(
    path.join(root, 'annotations'),
    require('electron').safeStorage,
    vault.identity,
  )
  for (const message of localNotes.recoverReviews())
    log('WARN', '审阅 · 批注同步暂停', { message })
  const sessionPaths = new Set()
  const pasteDirs = new Set()
  const discussions = require('./discussions.cjs')({
    root,
    app,
    win,
    dialog,
    vault,
    originals,
    track,
  })
  const reviews = require('./codex-review.cjs').service({
    root,
    configDir: layout.config,
    discussions,
    app,
    log,
    wc,
    originals,
    vault,
  })
  wc.on('render-process-gone', () => log('ERROR', '应用 · 渲染进程退出'))
  wc.on('unresponsive', () => log('WARN', '应用 · 窗口未响应'))
  wc.on('destroyed', reviews.close)
  wc.on('render-process-gone', reviews.close)
  const methods = {
    ...require('./diagrams.cjs')(wc),
    ...reviews.methods,
    ...require('./claude.cjs')({
      root,
      app,
      win,
      wc,
      dialog,
      originals,
      reviews,
      log,
    }),
    ...discussions.methods,
    ...require('./assets.cjs')({ win, originals, pasteDirs }),
    ...require('./workspace.cjs')({ win, originals, vault, roots }),
    defaultVersionOptions: () => vault.reset(),
    versionOptions: (next) => vault.configure(next),
    searchIgnore: (value) => vault.searchIgnore(value),
    logSettings: logs.manage,
    cacheSettings: async (action) => {
      if (action === 'clear') {
        layout.queueClear()
        await wc.session.clearCache()
        log('INFO', '缓存 · 清理')
      }
      return layout.usage()
    },
    restored: (draft) =>
      log('INFO', draft ? '版本 · 恢复草稿' : '版本 · 应用恢复'),
    diagnostics: async (action) => {
      logs.flush()
      const dir = logs.dir
      fs.mkdirSync(dir, { recursive: true })
      if (action === 'logs') {
        const error = await shell.openPath(dir)
        if (error) throw Error(error)
        return
      }
      if (action !== 'export') return
      const result = await dialog.showSaveDialog(win, {
        defaultPath: 'InkLeaf-diagnostics.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      })
      if (result.canceled) return
      const data = {
        time: new Date(),
        version: app.getVersion(),
        electron: process.versions.electron,
        system: process.platform + ' ' + process.arch,
        processes: app.getAppMetrics().map(({ type, memory }) => ({
          type,
          workingSetKiB: memory.workingSetSize,
        })),
      }
      fs.writeFileSync(result.filePath, JSON.stringify(data, null, 2))
      return true
    },
    metrics: () =>
      app.getAppMetrics().map((m) => [m.type, m.memory.workingSetSize]),
    snapshotSaved: (p, id, description) => {
      const file = originals.get(p)
      if (!file || file.id !== id || (!file.pages && !file.bytes))
        throw Error('文件状态已变化，请重新创建版本')
      if (file.pages)
        return vault.putPaged(
          p,
          file,
          description,
          () => originals.get(p) === file,
        )
      if (
        vault.identity(p) !== file.identity ||
        load(p, 0, file.bytes, file.override)
      )
        throw Error('文件已变更，请先核对外部修改')
      return vault.put(p, file.text.replace(/\r\n?/g, '\n'), description)
    },
    copyPagedVersion: async (id) => {
      const { name, dir, ext } = path.parse(vault.readPagedPath(id))
      const result = await dialog.showSaveDialog(win, {
        title: '另存大文件版本副本（请选择新文件名）',
        defaultPath: path.join(dir, name + '-副本' + ext),
      })
      if (result.canceled || !result.filePath) return false
      await vault.copyPaged(id, result.filePath)
      return true
    },
    snapshots: (p, live) => vault.list(p, live),
    snapshot: (p, text, description) => {
      if (originals.get(p)?.identity !== vault.identity(p)) {
        if (description != null) throw Error('文件已被替换，请先核对外部修改')
        return
      }
      return vault.put(p, text, description)
    },
    describeVersion: (id, description) => vault.describe(id, description),
    versionText: (id) => vault.read(id).text,
    dropVersion: (id) => {
      if (id.endsWith('.snap')) vault.drop(id)
    },
    backupFile: (p, enabled) => vault.autoFile(p, enabled),
    backupPage: (before) => vault.backupPage(before),
    removeBackups: (ids) => vault.removeBackups(ids),
    diskText: (p) => {
      if (!originals.has(p)) throw Error('文件未打开')
      return load(p, 0, undefined, originals.get(p).override).text
    },
    recovery: (p, text, lang) =>
      text == null ? vault.forget(p) : vault.put(p, text, null, true, lang),
    recoveries: (all) => vault.recover(all),
    dismissRecovery: (id) => {
      if (id.endsWith('.recover')) vault.drop(id)
    },
    retryReview(p) {
      if (!originals.has(p)) throw Error('文档已关闭')
      localNotes.reconcile(p)
    },
    aiNotes: localNotes.notes,
    noteGroups: localNotes.groups,
    checkNoteTarget: (id, revision) => localNotes.target(id, revision).path,
    deleteSelectedNotes: localNotes.deleteSelected,
    acceptNotes: (id, revision, indices) => {
      const row = localNotes.target(id, revision)
      if (!revision || !indices.length) throw Error('请刷新批注')
      for (const index of indices) {
        const item = row.items[index]
        if (!item?.acceptance) throw Error('批注已变化，请刷新后重试')
        const reply = item.replies.find(
          (r) => r.change?.round === item.acceptance,
        )
        if (!reply) throw Error('批注缺少修改记录')
        reply.change.outcome = '已验收'
        delete item.acceptance
        item.updated = Date.now()
      }
      localNotes.notes(row.path, row.items, id.slice(5, -6))
    },
    reviewTarget: async (id, revision, update) => {
      const row = localNotes.target(id, revision)
      const physical = vault.identity(row.path)
      if (!physical || id !== 'file-' + physical + '.notes')
        throw Error('文件已被替换')
      const file = load(
        row.path,
        0,
        undefined,
        originals.get(row.path)?.override,
      )
      if (file.pages || vault.identity(row.path) !== physical)
        throw Error('文件已变化或不支持审阅')
      const doc = file.text.replace(/\r\n?/g, '\n')
      if (update) {
        if (update.doc !== doc || !revision)
          throw Error('正文已变化，请重新读取')
        const identity = physical
        if (update.prepareOnly || update.next !== undefined) {
          if (originals.has(row.path)) throw Error('文件已打开，请重新读取')
          file.identity = physical
          const baseline = vault.reviewBaseline(
            row.path,
            doc,
            update.baselineId,
          )
          if (update.prepareOnly) return baseline
          const saved = await save(
            row.path,
            update.next,
            false,
            null,
            true,
            undefined,
            undefined,
            file,
            update.items,
          )
          if (!saved) throw Error('文件已变化，未保存')
          if (saved.reviewPending)
            throw Error('正文已保存，批注同步失败。重新读取时仅重试同步批注')
          return baseline
        }
        localNotes.notes(row.path, update.items, identity)
        return true
      }
      return {
        path: row.path,
        noteIdentity: physical,
        items: row.items,
        revision: row.revision,
        doc,
        detached: true,
      }
    },
    noteCatalog: (p) => localNotes.catalog(originals.has(p) ? p : null),
    inspectNotes: localNotes.inspect,
    removeNotes: localNotes.remove,
    attachNotes: (p, revision) =>
      localNotes.attach(p, revision, originals.get(p)?.identity),
    updateSettings: updater.configure,
    update: (action) => {
      if (action === 'notes') return shell.openExternal(releases)
      if (action === 'check' || action === 'download')
        return updater.run(action)
    },
    gitChanges: require('./git.cjs').changes,
    gitBase: (file, revision, page) => {
      const opened = originals.get(file)
      if (!opened) throw Error('文件未打开')
      if (
        opened.pages &&
        (!Number.isInteger(page) || page < 0 || page >= opened.pages)
      )
        throw Error('无效页码')
      return require('./git.cjs')(
        file,
        revision,
        opened.pages ? page : undefined,
      )
    },
    sessionText: (p) => {
      if (!sessionPaths.has(p)) throw Error('文件不在会话中')
      const file = load(p)
      if (file.pages) throw Error('分页文件无法引用')
      return { text: file.text, language: language(p) }
    },
    init: () => {
      ready = true
      const { data, warning } = sessionStore.load()
      if (data?.cfg?.restore !== false && Array.isArray(data?.session))
        for (const item of data.session)
          if (item) sessionPaths.add(item.path || item)
      const saved = data?.cfg?.pasteFolder
      if (typeof saved === 'string' && path.isAbsolute(saved))
        pasteDirs.add(saved)
      return { data, warning, paths: pending.splice(0) }
    },
    invalidPaths: async (paths) =>
      (
        await Promise.all(
          paths.slice(0, 150).map(async (p) => {
            try {
              return (await fs.promises.stat(p)).isFile() ? null : p
            } catch (e) {
              return ['ENOENT', 'ENOTDIR'].includes(e.code) ? p : null
            }
          }),
        )
      ).filter(Boolean),
    persist: (data) => {
      const folder = data?.cfg?.pasteFolder
      if (
        typeof folder === 'string' &&
        path.isAbsolute(folder) &&
        !pasteDirs.has(folder)
      )
        throw Error('请通过选择目录设置图片保存位置')
      return sessionStore.save(data)
    },
    async exportCommands(items) {
      const result = await dialog.showSaveDialog(win, {
        defaultPath: 'InkLeaf-commands.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      })
      if (!result.canceled)
        await fs.promises.writeFile(
          result.filePath,
          JSON.stringify(items, null, 2),
        )
    },
    choose: async () =>
      (
        await dialog.showOpenDialog(win, {
          filters,
          properties: ['openFile', 'multiSelections'],
        })
      ).filePaths,
    read,
    readPage: (p, index) => {
      const file = originals.get(p)
      if (!file?.pages) throw Error('未打开分页文件')
      return readPage(p, file, index)
    },
    save: (p, text, as, extension, automatic, eol, encoding, reviewItems) =>
      save(
        p,
        text,
        as,
        extension,
        automatic,
        eol,
        encoding,
        undefined,
        reviewItems,
      ),
    async followRename(p, id, open) {
      const file = originals.get(p)
      if (
        !file?.identity ||
        file.id !== id ||
        fs.existsSync(p) ||
        !Array.isArray(open)
      )
        return
      const directory = path.dirname(p)
      const entries = await fs.promises.readdir(directory, {
        withFileTypes: true,
      })
      if (entries.length > 3000) return
      const ext = path.extname(p).toLowerCase()
      let found
      for (const entry of entries) {
        if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== ext)
          continue
        const candidate = path.join(directory, entry.name)
        const stat = await fs.promises
          .lstat(candidate, { bigint: true })
          .catch(() => null)
        if (
          !stat?.isFile() ||
          stat.nlink !== 1n ||
          vault.identity(candidate) !== file.identity
        )
          continue
        if (found) return
        found = candidate
      }
      if (
        !found ||
        originals.get(p) !== file ||
        file.id !== id ||
        fs.existsSync(p) ||
        originals.has(found) ||
        open.some((f) => f?.toLowerCase() === found.toLowerCase()) ||
        !fs.lstatSync(found).isFile() ||
        vault.identity(found) !== file.identity
      )
        return
      vault.bindMoved(found, vault.historyKey(p, file.identity))
      fs.unwatchFile(p)
      originals.delete(p)
      track(found, file)
      try {
        localNotes.notes(found, undefined, file.identity)
      } catch {
        /* Keep encrypted notes for later access. */
      }
      return found
    },
    checkDisk,
    finishReload,
    memoryPressure: () => {
      const os = require('node:os')
      return os.freemem() < Math.min(os.totalmem() * 0.1, 1.5 * 1024 ** 3)
    },
    release: (p, idle = false) => {
      const entry = originals.get(p)
      if (idle && entry) sessionPaths.add(p)
      if (entry) images.delete(entry.id)
      if (originals.delete(p)) fs.unwatchFile(p)
    },
    list: (dir) => {
      if (!roots.has(dir)) return []
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((f) => (f.isDirectory() ? !f.name.startsWith('.') : f.isFile()))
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
    trash: async (p, id, dirty) => {
      const opened = originals.get(p)
      if (!opened || opened.id !== id) throw Error('文件已关闭或切换')
      const confirmed = dialog.showMessageBoxSync(win, {
        type: 'warning',
        message: '将「' + path.basename(p) + '」移到回收站？',
        detail:
          p +
          (dirty ? '\n\n未保存的编辑将丢失。需要保留时请取消并先另存。' : ''),
        buttons: ['取消', '移到回收站'],
        cancelId: 0,
        defaultId: 0,
      })
      if (confirmed !== 1) return false
      if (originals.get(p) !== opened || !fs.lstatSync(p).isFile())
        throw Error('只能删除当前打开的普通文件')
      await shell.trashItem(p)
      try {
        vault.detach(p)
      } catch (e) {
        console.warn(e.message)
      }
      return true
    },
    confirm: (name) =>
      dialog.showMessageBoxSync(win, {
        message: '是否保存对「' + name + '」的修改？',
        buttons: ['保存', '不保存', '取消'],
        cancelId: 2,
      }),
    imageInfo: (src, reveal) => {
      const file = localImage(src)
      if (!file || !fs.statSync(file, { throwIfNoEntry: false })?.isFile())
        return
      if (reveal) shell.showItemInFolder(file)
      return fs.statSync(file).size
    },
    async saveContent({ src, rect, copy, text, type }) {
      let data, ext
      const file = src && localImage(src)
      if (type === 'original' && file) {
        ext = path.extname(file).slice(1)
      } else if (rect) {
        let image
        if (file) image = require('electron').nativeImage.createFromPath(file)
        if (!image || image.isEmpty()) image = await wc.capturePage(rect)
        if (copy) {
          require('electron').clipboard.writeImage(image)
          return true
        }
        data = image.toPNG()
        ext = 'png'
      } else {
        if (!['csv', 'txt', 'md', 'tex', 'mmd'].includes(type))
          throw Error('不支持的导出格式')
        data = (type === 'csv' ? '\ufeff' : '') + text
        ext = type
      }
      const result = await dialog.showSaveDialog(win, {
        defaultPath:
          file && type === 'original' ? path.basename(file) : '内容.' + ext,
      })
      if (result.canceled || !result.filePath) return false
      if (type === 'original' && file)
        fs.copyFileSync(file, result.filePath, fs.constants.COPYFILE_EXCL)
      else fs.writeFileSync(result.filePath, data, { flag: 'wx' })
      shell.showItemInFolder(result.filePath)
      return true
    },
    copy: (text) => require('electron').clipboard.writeText(text),
    reveal: (p) => {
      if (originals.has(p) || sessionPaths.has(p)) shell.showItemInFolder(p)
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
    action: async (a, invisibles, readOnly, context = {}) => {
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
        case 'restart':
        case 'exit':
          if (await updater.install(a === 'restart')) {
            log('INFO', '更新 · 已启动安装程序')
            logs.flush()
            closing = true
            return
          }
          if (a === 'restart') {
            throw Error('更新尚未就绪或校验失败，请重新检查更新')
          }
          closing = true
          win.close()
          break
        case 'menu': {
          const items = [
            { role: 'cut', label: '剪切' },
            { role: 'copy', label: '复制' },
            { role: 'paste', label: '粘贴' },
            { role: 'selectAll', label: '全选' },
          ].filter(
            ({ role }) => !readOnly || role === 'copy' || role === 'selectAll',
          )
          if (typeof invisibles === 'boolean')
            items.push(
              { type: 'separator' },
              {
                label: '显示不可见字符',
                type: 'checkbox',
                checked: invisibles,
                click: (item) => wc.send('invisibles', item.checked),
              },
            )
          return new Promise((resolve) => {
            const command = (label, key) => ({
              label,
              click: () => resolve(key),
            })
            const separator = { type: 'separator' }
            if (typeof invisibles === 'boolean') {
              if (!readOnly)
                items.unshift(
                  command('撤销', 'undo'),
                  command('重做', 'redo'),
                  separator,
                )
              if (context.exportable) {
                items.push(separator)
                if (context.link)
                  items.unshift(
                    command('打开链接', 'openLink'),
                    command('复制链接地址', 'copyLink'),
                    separator,
                  )
                else if (context.table)
                  items.unshift(command('复制表格', 'copyTable'), separator)
                if (context.image) {
                  items.push(
                    command('打开图片', 'openImage'),
                    command('在文件资源管理器中显示', 'showImage'),
                  )
                  if (!readOnly) {
                    items.push(command('更换图片', 'changeImage'))
                    if (context.absolute)
                      items.push(command('转换为相对路径', 'relativeImage'))
                  }
                  items.push(separator)
                }
                if (context.md)
                  items.push(
                    command('检查失效链接', 'links'),
                    command('管理图片', 'images'),
                  )
              }
            }
            if (context.annotate)
              items.push(
                separator,
                command('添加批注', 'annotate'),
                command('仅高亮', 'highlight'),
              )
            if (context.conflict)
              items.push(
                separator,
                command('覆盖外部修改…', 'keepMine'),
                command('另存当前正文…', 'saveMine'),
              )
            Menu.buildFromTemplate(items).popup({
              window: win,
              callback: () => setImmediate(() => resolve(null)),
            })
          })
        }
      }
    },
  }
  ipcMain.handle('ink', (event, key, ...args) => {
    if (event.senderFrame !== wc.mainFrame || !Object.hasOwn(methods, key))
      throw Error('无效请求')
    return require('./logs.cjs').invoke(log, key, args, methods)
  })
  win.loadFile(path.join(__dirname, 'ui/index.html'))
}
