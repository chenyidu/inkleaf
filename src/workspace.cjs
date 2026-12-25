const fs = require('node:fs'),
  path = require('node:path'),
  { randomUUID } = require('node:crypto'),
  { Worker } = require('node:worker_threads')
const { dialog, shell } = require('electron')
const { hash } = require('./versions.cjs')
const { load, encode } = require('./files.cjs')
function atomic(vault, p, bytes, expected, physical) {
  const tmp = p + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, bytes, {
      flag: 'wx',
      flush: true,
      mode: fs.statSync(p).mode,
    })
    if (
      !physical ||
      vault.identity(p) !== physical ||
      fs.lstatSync(p).isSymbolicLink() ||
      !fs.readFileSync(p).equals(expected)
    )
      throw Error('文件已变化 ' + p)
    const next = vault.identity(tmp)
    if (vault.identity(p) !== physical) throw Error('文件已被替换 ' + p)
    vault.replace(p, tmp, p, physical)
    return next
  } finally {
    require('./unlink.cjs')(tmp)
  }
}
module.exports = ({ win, originals, vault, roots }) => {
  const workers = new Map()
  let latest,
    undo = [],
    pending,
    custom
  const opened = (p) =>
    Array.from(originals.keys()).some(
      (s) => s.toLowerCase() === p.toLowerCase(),
    )
  function stop(channel = 'contents') {
    workers.get(channel)?.terminate()
    workers.delete(channel)
    if (channel === 'contents') latest = null
  }
  function rootFor(q) {
    if (q.scope === 'custom') {
      const dir = q.quick ? q.directory : custom
      if (!dir || (q.quick && !roots.has(dir))) throw Error('请先选择文件夹')
      return dir
    }
    if (q.scope !== 'folder' && q.scope !== 'git') return
    if (!originals.has(q.file)) throw Error('请先打开一个文件或选择文件夹')
    let dir = path.dirname(q.file)
    if (q.scope === 'git') {
      while (!fs.existsSync(path.join(dir, '.git'))) {
        if (path.dirname(dir) === dir) throw Error('未找到 Git 仓库')
        dir = path.dirname(dir)
      }
    }
    return dir
  }
  function search(q) {
    const channel = q.quick ? 'files' : 'contents'
    stop(channel)
    const root = rootFor(q)
    return new Promise((resolve, reject) => {
      const task = new Worker(path.join(__dirname, 'search-worker.cjs'), {
        workerData: { ...q, root, ignore: vault.prefs.ignore },
      })
      workers.set(channel, task)
      task.on('message', (r) => {
        if (workers.get(channel) === task) {
          if (q.quick) return resolve(r)
          latest = { ...r, id: randomUUID() }
          resolve(latest)
        }
      })
      task.on('error', reject)
      task.on('exit', () => {
        if (workers.get(channel) === task) workers.delete(channel)
        resolve(null)
      })
    })
  }
  function rollback(done) {
    const failed = [],
      restored = []
    for (const c of [...done].reverse()) {
      try {
        if (opened(c.p)) throw Error('已打开')
        const physical = atomic(vault, c.p, c.before, c.after, c.written)
        const old = undo.find((u) => u.p === c.p && u.physical === c.physical)
        if (old) old.physical = physical
        restored.push(c.p)
      } catch {
        failed.push(c.p)
      }
    }
    const summary = restored.length ? '已回滚 ' + restored.join('、') : ''
    if (failed.length) throw Error(summary + ' 请人工核对 ' + failed.join('、'))
    return summary
  }
  function commit(changes, reversing) {
    if (pending) throw Error('上次批量操作尚未完成')
    for (const item of changes) {
      if (
        opened(item.p) ||
        !item.physical ||
        vault.identity(item.p) !== item.physical ||
        !fs.readFileSync(item.p).equals(item.before)
      )
        throw Error('文件已打开或已变化，请重新搜索 ' + item.p)
    }
    const done = []
    try {
      for (const c of changes) {
        c.written = atomic(vault, c.p, c.after, c.before, c.physical)
        done.push(c)
      }
    } catch (error) {
      throw Error(error.message + ' ' + rollback(done))
    }
    const id = randomUUID()
    pending = { id, changes, reversing }
    return id
  }
  function cancelPending() {
    if (!pending) return
    const { changes } = pending
    pending = null
    try {
      rollback(changes)
    } catch (error) {
      console.warn('批量操作异常中断', error.message)
    }
  }
  win?.webContents?.on('render-process-gone', cancelPending)
  win?.webContents?.on('destroyed', cancelPending)
  return {
    directoryRoot: (scope, file) => {
      if (!['git', 'folder'].includes(scope)) throw Error('请选择目录')
      const root = rootFor({ scope, file })
      roots.add(root)
      return root
    },
    openDirectory: async (dir) => {
      if (!roots.has(dir) || !fs.statSync(dir).isDirectory())
        throw Error('无法打开目录')
      const error = await shell.openPath(dir)
      if (error) throw Error(error)
    },
    chooseFolder: async (sidebar = false) => {
      const result = await dialog.showOpenDialog(win, {
        properties: ['openDirectory'],
      })
      if (result.canceled) return
      const dir = result.filePaths[0]
      if (sidebar) roots.add(dir)
      else custom = dir
      return dir
    },
    searchFiles: search,
    stopSearch: stop,
    applyBatch: (id, picks) => {
      if (!latest || id !== latest.id) throw Error('结果已过期，请重新搜索')
      const changes = []
      for (const [i, indices] of picks) {
        const entry = latest.found[i]
        if (entry.open) continue
        const p = entry.path,
          file = load(p)
        if (
          !entry.identity ||
          vault.identity(p) !== entry.identity ||
          !file.bytes ||
          hash(file.bytes) !== entry.hash
        )
          throw Error('磁盘已变更 ' + p)
        let text = file.text.replace(/\r\n?/g, '\n')
        for (const j of indices.slice().reverse()) {
          const m = entry.matches[j]
          text = text.slice(0, m.from) + m.insert + text.slice(m.to)
        }
        changes.push({
          p,
          physical: entry.identity,
          before: file.bytes,
          after: encode(text, file).bytes,
        })
      }
      latest = null
      return commit(changes, false)
    },
    undoBatch: () => commit(undo, true),
    finishBatch(id, accept) {
      if (!pending || pending.id !== id) throw Error('无效替换批次')
      const { changes, reversing } = pending
      pending = null
      if (!accept) return rollback(changes)
      undo = reversing
        ? []
        : changes.map(({ p, before, after, written }) => ({
            p,
            physical: written,
            before: after,
            after: before,
          }))
    },
  }
}
