const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const unlink = require('./unlink.cjs')
const hash = (data) => createHash('sha256').update(data).digest('hex')
const legacy = (p) => hash(path.normalize(p)) + '.notes'
const name = (id) => 'file-' + id + '.notes'

// A physical file can move without changing identity. Store the last known
// path inside the encrypted record, never in a plaintext catalog.
module.exports = function localNotes(dir, storage, identity) {
  fs.mkdirSync(dir, { recursive: true })
  function read(id) {
    const bytes = fs.readFileSync(path.join(dir, id))
    const data = JSON.parse(storage.decryptString(bytes))
    return { data, size: bytes.length, revision: hash(bytes) }
  }
  const stamp = require('./record-stamp.cjs')
  const index = new Map()
  let indexedBytes = 0
  function forget(id) {
    indexedBytes -= index.get(id)?.size || 0
    index.delete(id)
  }
  function indexed(id) {
    const signature = stamp(path.join(dir, id))
    const prior = index.get(id)
    if (prior?.signature === signature) return prior
    forget(id)
    const row = { ...read(id), signature }
    const budget = 16 * 1024 * 1024
    if (row.size <= budget) {
      while (indexedBytes + row.size > budget) forget(index.keys().next().value)
      indexedBytes += row.size
      index.set(id, row)
    }
    return row
  }
  function write(id, data) {
    forget(id)
    if (!storage.isEncryptionAvailable()) throw Error('无法加密保存批注')
    const file = path.join(dir, id)
    const bytes = storage.encryptString(JSON.stringify(data))
    try {
      fs.writeFileSync(file + '.tmp', bytes, { mode: 0o600, flush: true })
      fs.renameSync(file + '.tmp', file)
    } finally {
      unlink(file + '.tmp')
    }
  }
  // One encrypted intent per destination. The temporary file keeps its
  // physical identity through rename. Never replay edits to the document.
  const journal = (p) =>
    'review-' + hash(path.normalize(p).toLowerCase()) + '.sync'
  const exists = (id) => fs.existsSync(path.join(dir, id))
  const discard = (p) => unlink(path.join(dir, journal(p)))
  function prepareReview(p, old, tmp, bytes, items) {
    reconcile(p)
    if (!Array.isArray(items) || !items.length || identity(p) !== old.identity)
      throw Error('批注或文件已变化')
    const previous = name(old.identity)
    const target = identity(tmp)
    if (!target || !exists(previous) || exists(name(target)))
      throw Error('请重新核对批注')
    write(journal(p), {
      p,
      operation: require('node:crypto').randomUUID(),
      base: hash(old.bytes),
      after: hash(bytes),
      previous,
      revision: read(previous).revision,
      target,
      items,
    })
  }
  function reconcile(p) {
    const id = journal(p)
    if (!exists(id)) return
    const { data: r } = read(id)
    const current = identity(p)
    if (!current || r.p !== p) throw Error('批注同步暂停，请核对原文件')
    if (name(current) === r.previous) return discard(p)
    if (current !== r.target) {
      // A same-name replacement must never inherit the old transaction or
      // block work in its new occupant. Preserve the encrypted record.
      fs.renameSync(
        path.join(dir, id),
        path.join(dir, r.operation + '.conflict'),
      )
      return
    }
    if (hash(fs.readFileSync(p)) !== r.after)
      throw Error('文件已变化，未自动同步 Agent 批注，请核对原文件')
    const dest = name(current)
    if (
      !exists(dest) &&
      exists(r.previous) &&
      read(r.previous).revision === r.revision
    )
      fs.renameSync(path.join(dir, r.previous), path.join(dir, dest))
    const record = read(dest)
    if (record.data.operation !== r.operation) {
      if (record.revision !== r.revision)
        throw Error('批注发生变化，请核对已保存的正文')
      write(dest, { path: p, items: r.items, operation: r.operation })
    }
    discard(p)
  }
  function recoverReviews() {
    const errors = []
    for (const id of fs.readdirSync(dir)) {
      if (!/^review-[a-f0-9]{64}\.sync$/.test(id)) continue
      try {
        reconcile(read(id).data.p)
      } catch (e) {
        errors.push(e.message)
      }
    }
    return errors
  }
  function notes(p, items, expected) {
    if (typeof p !== 'string' || !path.isAbsolute(p)) throw Error('无效文档')
    reconcile(p)
    const physical = identity(p)
    if (!physical || (expected && physical !== expected))
      throw Error('文件已删除或被替换，请重新打开')
    const id = name(physical),
      file = path.join(dir, id)
    if (items === undefined) {
      if (!fs.existsSync(file)) return []
      const { data } = read(id)
      if (data.path !== p) write(id, { ...data, path: p })
      return data.items
    }
    if (!Array.isArray(items)) throw Error('无效批注')
    if (!items.length) return unlink(file)
    write(id, { path: p, items })
  }
  function replaced(previous, p) {
    if (!previous) return
    const old = path.join(dir, name(previous))
    if (!fs.existsSync(old)) return
    const next = identity(p)
    if (!next || next === previous) return
    const target = path.join(dir, name(next))
    if (fs.existsSync(target)) throw Error('目标已有批注')
    fs.renameSync(old, target)
  }
  function describe(id, active, includeItems = false, cached = false) {
    if (!/^(file-)?[a-f0-9]{64}\.notes$/.test(id)) throw Error('无效批注文件')
    const { data, size, revision } = cached ? indexed(id) : read(id)
    const old = Array.isArray(data)
    const items = old ? data : data.items
    const p = old ? (active && legacy(active) === id ? active : '') : data.path
    let status = 'legacy'
    if (!old) {
      try {
        const physical = identity(p)
        status = !physical
          ? fs.existsSync(path.parse(p).root)
            ? 'missing'
            : 'unavailable'
          : name(physical) === id
            ? 'linked'
            : 'replaced'
      } catch {
        status = 'unavailable'
      }
    }
    return {
      id,
      path: p,
      size,
      revision,
      status,
      ...(includeItems ? { items } : {}),
      count: items.length,
      replies: items.reduce((n, item) => n + (item.replies?.length || 0), 0),
    }
  }
  function catalog(active, includeItems = false, root) {
    if (includeItems) recoverReviews()
    const rows = []
    const ids = new Set(fs.readdirSync(dir))
    for (const id of index.keys()) if (!ids.has(id)) forget(id)
    for (const id of ids) {
      if (!/^(file-)?[a-f0-9]{64}\.notes$/.test(id)) continue
      try {
        if (root) {
          const stored = indexed(id).data.path
          if (stored && !inside(root, stored)) continue
        }
        const row = describe(id, active, includeItems, true)
        if (includeItems && row.path && exists(journal(row.path)))
          row.status = 'unavailable'
        rows.push(row)
      } catch {
        rows.push({
          id,
          status: 'unreadable',
          size:
            fs.statSync(path.join(dir, id), { throwIfNoEntry: false })?.size ||
            0,
        })
      }
    }
    return rows
  }
  function inspect(id, revision) {
    const row = describe(id)
    if (row.revision !== revision) throw Error('批注已变化，请刷新后重试')
    const { data } = read(id)
    return (Array.isArray(data) ? data : data.items).map(
      ({ text, visible, answer, replies }) => ({
        text: visible || text,
        answer,
        replies: replies?.map((r) => r.text),
      }),
    )
  }
  function remove(records) {
    if (!Array.isArray(records) || !records.length) throw Error('请选择批注')
    const rows = records.map(({ id, revision, status }) => {
      const row = describe(id)
      if (row.revision !== revision || row.status !== status)
        throw Error('文件或批注已变化，请刷新后重试')
      return row
    })
    for (const { id } of rows) unlink(path.join(dir, id))
    return rows.map((r) => r.path).filter(Boolean)
  }
  function attach(p, revision, expected) {
    const id = legacy(p)
    const record = read(id)
    if (
      !expected ||
      record.revision !== revision ||
      !Array.isArray(record.data)
    )
      throw Error('旧版批注已变化')
    const existing = notes(p, undefined, expected)
    notes(p, [...existing, ...record.data], expected)
    unlink(path.join(dir, id))
  }
  // Query only the encrypted note store. Never crawl document directories.
  function inside(root, p) {
    const rel = path.relative(root, p)
    return (
      !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
    )
  }
  function groups(scope, active, opened) {
    if (scope === 'current' || scope === 'opened') {
      const rows = new Map()
      for (const p of scope === 'current' ? [active] : opened) {
        if (!p) continue
        try {
          reconcile(p)
          const physical = identity(p)
          if (!physical) continue
          const id = name(physical)
          if (rows.has(id) || !exists(id)) continue
          const row = describe(id, active, true, true)
          if (
            row.status === 'linked' &&
            !path.relative(p, row.path) &&
            row.items.length
          )
            rows.set(id, row)
        } catch {} // Unavailable documents are managed in the full catalog.
      }
      return [...rows.values()]
    }
    const root = active && path.dirname(active)
    if (scope !== 'all' && !(scope === 'directory' && root)) return []
    return catalog(active, true, scope === 'directory' ? root : null).filter(
      (row) =>
        row.items?.length &&
        (scope === 'all' || (row.path && inside(root, row.path))),
    )
  }
  function target(id, revision) {
    let row = describe(id, null, true)
    if (row.path && exists(journal(row.path))) {
      reconcile(row.path)
      row = describe(id, null, true)
    }
    if (row.status !== 'linked' || (revision && row.revision !== revision))
      throw Error('文件或批注已变化，请重新读取')
    return row
  }
  function deleteSelected(requests) {
    const plans = requests.map(
      ({ id, revision, status, indices, expected }) => {
        const row = describe(id, null, true)
        if (
          row.revision !== revision ||
          row.status !== status ||
          !Array.isArray(indices) ||
          !indices.length ||
          indices.some((i, j) => {
            if (!Number.isInteger(i) || !row.items[i] || !expected?.[j])
              return true
            const { reviewId, ...saved } = row.items[i]
            const { reviewId: liveId, ...live } = expected[j]
            return (
              (reviewId && liveId !== reviewId) ||
              JSON.stringify(saved) !== JSON.stringify(live)
            )
          })
        )
          throw Error('文件或批注已变化，请刷新后重试')
        const selected = new Set(indices)
        return {
          id,
          p: row.path,
          items: row.items.filter((_, i) => !selected.has(i)),
        }
      },
    )
    for (const { id, p, items } of plans) {
      if (!items.length) unlink(path.join(dir, id))
      else write(id, id.startsWith('file-') ? { path: p, items } : items)
    }
  }
  return {
    prepareReview,
    reconcile,
    recoverReviews,
    notes,
    replaced,
    catalog,
    remove,
    attach,
    inspect,
    groups,
    target,
    deleteSelected,
  }
}
