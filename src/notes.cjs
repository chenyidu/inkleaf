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
  function write(id, data) {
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
  function notes(p, items, expected) {
    if (typeof p !== 'string' || !path.isAbsolute(p)) throw Error('无效文档')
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
  function describe(id, active) {
    if (!/^(file-)?[a-f0-9]{64}\.notes$/.test(id)) throw Error('无效批注文件')
    const { data, size, revision } = read(id)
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
      count: items.length,
      replies: items.reduce((n, item) => n + (item.replies?.length || 0), 0),
    }
  }
  function catalog(active) {
    const rows = []
    for (const id of fs.readdirSync(dir)) {
      if (!/^(file-)?[a-f0-9]{64}\.notes$/.test(id)) continue
      try {
        rows.push(describe(id, active))
      } catch {
        rows.push({
          id,
          status: 'unreadable',
          size: fs.statSync(path.join(dir, id)).size,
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
  return { notes, replaced, catalog, remove, attach, inspect }
}
