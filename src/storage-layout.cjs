const fs = require('node:fs')
const path = require('node:path')

// Shared with the uninstaller. Everything else, especially Local State,
// cookies, dictionaries and arbitrary partitions, is persistent.
const cacheNames = [
  'Cache',
  'Code Cache',
  'GPUCache',
  'GPUPersistentCache',
  'GrShaderCache',
  'ShaderCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
]
const webAI = ['ai-yuanbao', 'ai-qianwen', 'ai-deepseek', 'ai-doubao']
const runtimeNames = [
  'Local State',
  'Preferences',
  'Network',
  'Local Storage',
  'Session Storage',
  'Dictionaries',
  'Partitions',
  'blob_storage',
  'Shared Dictionary',
  'DIPS',
  'DIPS-wal',
  'DIPS-shm',
  'declarative_performance_observer.db',
  'declarative_performance_observer.db-journal',
  'Crashpad',
  'WebStorage',
  'IndexedDB',
  'Service Worker',
  'WebStorageQuota',
  'SharedStorage',
  '.updaterId',
]
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false })
function folder(dir) {
  if (!stat(dir)) fs.mkdirSync(dir, { recursive: true })
  if (!stat(dir).isDirectory())
    throw Error('资料目录不是普通目录，请检查 ' + dir)
  return dir
}
function ownedCache(cache, account) {
  if (!cache || !account || !stat(cache)?.isDirectory()) return false
  const file = path.join(cache, '.inkleaf-cache')
  return (
    stat(file)?.isFile() &&
    fs.readFileSync(file, 'utf16le').toLowerCase() ===
      ('InkLeafCache/1|' + account).toLowerCase()
  )
}
function ordinary(dir) {
  if (!stat(dir)?.isDirectory()) return false
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .every(
      (entry) =>
        entry.isFile() ||
        (entry.isDirectory() && ordinary(path.join(dir, entry.name))),
    )
}
function prepare(root, { installed = false, cache, account } = {}) {
  const runtime = folder(path.join(root, 'runtime'))
  const config = folder(path.join(root, 'config'))
  const moves = [
    ...[
      'session.json',
      'session.json.tmp',
      'log-level.txt',
      'ai-history',
      'ai.json',
      'review-enabled',
    ].map((f) => [f, config, f]),
    ...runtimeNames.map((f) => [f, runtime, f]),
    ['ai-notes', root, 'annotations'],
  ]
    .map(([from, parent, to]) => [path.join(root, from), path.join(parent, to)])
    .filter(([from]) => stat(from))
  // Preflight all moves. Each same-volume rename is resumable on next launch.
  for (const [from, to] of moves) {
    if (stat(from).isSymbolicLink() || stat(to))
      throw Error('资料迁移冲突，原件已保留。请检查 ' + from + ' 和 ' + to)
  }
  for (const [from, to] of moves) fs.renameSync(from, to)
  const warnings = []
  function discard(dir) {
    try {
      if (!stat(dir)) return
      if (!ordinary(dir)) throw Error('special directory')
      fs.rmSync(dir, { recursive: true })
    } catch {
      warnings.push(path.basename(dir))
    }
  }
  const partitions = path.join(runtime, 'Partitions')
  if (installed && stat(partitions)?.isDirectory()) {
    for (const name of webAI) discard(path.join(partitions, name))
    if (!fs.readdirSync(partitions).length) fs.rmdirSync(partitions)
  }
  const requestedCache = cache
  const separate = ownedCache(cache, account)
  if (!separate) cache = runtime
  const clear = path.join(runtime, '.clear-cache')
  const queued = stat(clear)?.isFile()
  const beforeClear = warnings.length
  const dirs = []
  for (const name of cacheNames) {
    const link = path.join(runtime, name)
    const destination = path.join(cache, name)
    const old = path.join(root, name)
    if (installed) discard(old)
    let dir = link
    if (stat(link)?.isSymbolicLink()) {
      const expected = requestedCache && path.join(requestedCache, name)
      if (
        !expected ||
        path.resolve(fs.readlinkSync(link)).toLowerCase() !==
          path.resolve(expected).toLowerCase()
      )
        throw Error('缓存链接指向未知目录，请检查 ' + link)
      // Users can remove an individual cache or its parent while the app is closed.
      if (!separate) fs.unlinkSync(link)
      else dir = folder(destination)
    } else if (separate) {
      if (stat(link)) discard(link)
      if (!stat(link)) {
        folder(destination)
        try {
          fs.symlinkSync(destination, link, 'junction')
          dir = destination
        } catch {
          warnings.push(name)
        }
      }
    }
    if (queued && stat(dir)?.isDirectory()) {
      try {
        if (!ordinary(dir)) throw Error('special cache')
        for (const leaf of fs.readdirSync(dir))
          fs.rmSync(path.join(dir, leaf), { recursive: true })
      } catch {
        warnings.push(name)
      }
    }
    dirs.push(dir)
  }
  if (queued && warnings.length === beforeClear) fs.unlinkSync(clear)
  return {
    root,
    config,
    runtime,
    cache,
    warnings,
    dirs,
    queueClear() {
      if (stat(clear)?.isFile()) return
      fs.writeFileSync(clear, '1', { flag: 'wx' })
    },
    async usage() {
      let bytes = 0
      async function count(dir) {
        try {
          const info = await fs.promises.lstat(dir)
          if (info.isFile()) bytes += info.size
          if (info.isDirectory())
            for (const child of await fs.promises.readdir(dir))
              await count(path.join(dir, child))
        } catch (e) {
          if (e.code !== 'ENOENT') throw e
        }
      }
      for (const dir of dirs) await count(dir)
      return { bytes, pending: !!stat(clear) }
    },
  }
}
module.exports = { prepare, folder, cacheNames }
