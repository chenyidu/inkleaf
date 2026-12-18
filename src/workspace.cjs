const fs = require('node:fs'),
  path = require('node:path'),
  { randomUUID } = require('node:crypto'),
  { Worker } = require('node:worker_threads')
const { dialog } = require('electron')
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
    fs.rmSync(tmp, { force: true })
  }
}
module.exports = ({ win, originals, vault }) => {
  let worker,
    latest,
    undo = [],
    custom
  const opened = (p) =>
    Array.from(originals.keys()).some(
      (s) => s.toLowerCase() === p.toLowerCase(),
    )
  function stop() {
    worker?.terminate()
    worker = null
    latest = null
  }
  function search(q) {
    stop()
    let root
    if (q.scope === 'custom') {
      root = custom
      if (!root) throw Error('请先选择文件夹')
    }
    if (['folder', 'git'].includes(q.scope)) {
      if (!originals.has(q.file)) throw Error('请先打开一个文件或选择文件夹')
      root = path.dirname(q.file)
      if (q.scope === 'git')
        while (!fs.existsSync(path.join(root, '.git'))) {
          if (path.dirname(root) === root) throw Error('未找到 Git 仓库')
          root = path.dirname(root)
        }
    }
    return new Promise((resolve, reject) => {
      const task = (worker = new Worker(
        path.join(__dirname, 'search-worker.cjs'),
        { workerData: { ...q, root, ignore: vault.prefs.ignore } },
      ))
      task.on('message', (r) => {
        if (worker === task) {
          latest = { ...r, id: randomUUID() }
          resolve(latest)
        }
      })
      task.on('error', reject)
      task.on('exit', () => {
        if (worker === task) worker = null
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
    chooseFolder: async () => {
      const result = await dialog.showOpenDialog(win, {
        properties: ['openDirectory'],
      })
      if (!result.canceled) return (custom = result.filePaths[0])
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
