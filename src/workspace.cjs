const fs = require('node:fs'),
  path = require('node:path'),
  { randomUUID } = require('node:crypto'),
  { Worker } = require('node:worker_threads')
const { dialog, shell } = require('electron')
const { hash } = require('./versions.cjs')
const { load, encode } = require('./files.cjs')
function atomic(p, bytes, expected) {
  const tmp = p + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, bytes, {
      flag: 'wx',
      flush: true,
      mode: fs.statSync(p).mode,
    })
    if (
      fs.lstatSync(p).isSymbolicLink() ||
      !fs.readFileSync(p).equals(expected)
    )
      throw Error('文件已变化 ' + p)
    fs.renameSync(tmp, p)
  } finally {
    require('./unlink.cjs')(tmp)
  }
}
module.exports = ({ win, originals, vault, roots }) => {
  const workers = new Map()
  let latest,
    undo = [],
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
  function commit(changes, reason) {
    for (const item of changes) {
      if (opened(item.p) || !fs.readFileSync(item.p).equals(item.before))
        throw Error('文件已打开或已变化，请重新搜索 ' + item.p)
      if (!vault.excluded(item.p)) vault.put(item.p, load(item.p).text, reason)
    }
    const done = []
    try {
      for (const c of changes) {
        atomic(c.p, c.after, c.before)
        done.push(c)
      }
    } catch (error) {
      const failed = []
      for (const c of done.reverse())
        try {
          atomic(c.p, c.before, c.after)
        } catch {
          failed.push(c.p)
        }
      if (failed.length)
        throw Error('回滚失败，请使用本地版本恢复 ' + failed.join('、'))
      throw error
    }
  }
  return {
    ...require('./assets.cjs')({ win, originals }),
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
        if (!file.bytes || hash(file.bytes) !== entry.hash)
          throw Error('磁盘已变更 ' + p)
        let text = file.text.replace(/\r\n?/g, '\n')
        for (const j of indices.slice().reverse()) {
          const m = entry.matches[j]
          text = text.slice(0, m.from) + m.insert + text.slice(m.to)
        }
        changes.push({ p, before: file.bytes, after: encode(text, file).bytes })
      }
      commit(changes, '全局替换前')
      undo = changes.map(({ p, before, after }) => ({
        p,
        before: after,
        after: before,
      }))
      latest = null
      return undo.map((c) => c.p)
    },
    undoBatch: () => {
      commit(undo, '撤销替换前')
      undo = []
    },
  }
}
