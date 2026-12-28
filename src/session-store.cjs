// A draft body is immutable. Commit its reference only after verifying the
// encrypted file, and retire the previous generation after the JSON commit.
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const unlink = require('./unlink.cjs')
const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

module.exports = function sessionStore(
  root,
  storage,
  log = () => {},
  config = root,
) {
  const state = path.join(config, 'session.json')
  const directory = path.join(root, 'drafts')
  const file = (id) => {
    if (typeof id !== 'string' || !idPattern.test(id))
      throw Error('无效草稿标识')
    return path.join(directory, id + '.draft')
  }
  let committed = new Set()
  const unavailable = []
  const legacyBodies = new Map()
  let blocked = false

  function remove(id) {
    try {
      unlink(file(id))
    } catch {
      log('WARN', '草稿 · 旧副本清理失败')
    }
  }
  function read(id) {
    const body = JSON.parse(storage.decryptString(fs.readFileSync(file(id))))
    if (body.id !== id || typeof body.text !== 'string')
      throw Error('草稿校验失败')
    return body.text
  }
  function create(text, created) {
    if (typeof text !== 'string') throw Error('草稿正文无效')
    if (!storage.isEncryptionAvailable())
      throw Error('系统加密不可用，草稿未保存，请按 Ctrl+S 另存为文件')
    const id = randomUUID()
    const data = storage.encryptString(JSON.stringify({ id, text }))
    fs.mkdirSync(directory, { recursive: true })
    created.push(id)
    fs.writeFileSync(file(id), data, { flag: 'wx', flush: true, mode: 0o600 })
    if (read(id) !== text) throw Error('草稿写入校验失败')
    return id
  }
  function save(data) {
    if (blocked) {
      if (data.drafts?.length)
        throw Error('会话文件无法读取，请先将草稿另存为文件')
      // Keep an unreadable session untouched, but allow a clean exit.
      return []
    }
    const created = []
    const next = new Set()
    const tmp = state + '.tmp'
    try {
      const drafts = (data.drafts || []).map(({ text, draftId, ...meta }) => {
        if (draftId == null) draftId = create(text, created)
        else if (
          text !== undefined ||
          !committed.has(draftId) ||
          (!legacyBodies.has(draftId) && !fs.existsSync(file(draftId)))
        )
          throw Error('草稿引用失效，请另存为文件')
        if (next.has(draftId)) throw Error('重复的草稿标识')
        next.add(draftId)
        // Only retain the exact pre-upgrade body when migration failed.
        // Creating or changing any body always requires encryption.
        if (legacyBodies.has(draftId))
          return { ...meta, text: legacyBodies.get(draftId) }
        return { ...meta, draftId }
      })
      // Unreadable records must survive settings updates and normal exit.
      const output = { ...data, drafts: [...drafts, ...unavailable] }
      fs.writeFileSync(tmp, JSON.stringify(output), { flush: true })
      fs.renameSync(tmp, state)
      for (const id of committed)
        if (!next.has(id) && !legacyBodies.delete(id)) remove(id)
      committed = next
      return [...next]
    } catch (error) {
      for (const id of created) remove(id)
      try {
        unlink(tmp)
      } catch {}
      throw error
    }
  }
  function load() {
    let data
    try {
      data = JSON.parse(fs.readFileSync(state, 'utf8'))
      if (
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        (data.drafts != null && !Array.isArray(data.drafts))
      )
        throw Error()
    } catch (e) {
      if (e.code === 'ENOENT') return { data: {} }
      blocked = true
      return {
        data: {},
        warning: '无法读取会话文件，已保留原文件并暂停会话保存。',
      }
    }
    unavailable.length = 0
    committed.clear()
    legacyBodies.clear()
    const drafts = []
    let legacy = false
    for (const d of data.drafts || []) {
      if (typeof d?.text === 'string' && d.draftId == null) {
        legacy = true
        drafts.push(d)
        continue
      }
      try {
        const text = read(d.draftId)
        committed.add(d.draftId)
        drafts.push({ ...d, text })
      } catch {
        unavailable.push(d)
      }
    }
    data.drafts = drafts
    const warnings = []
    if (unavailable.length)
      warnings.push(
        '有 ' +
          unavailable.length +
          ' 份草稿无法解密或读取，已保留记录，请检查系统账户后重启。',
      )
    if (legacy) {
      try {
        const ids = save({
          ...data,
          drafts: drafts.map(({ text, ...d }) =>
            d.draftId ? d : { ...d, text },
          ),
        })
        drafts.forEach((d, i) => {
          d.draftId = ids[i]
        })
      } catch {
        for (const d of drafts) {
          if (d.draftId != null) continue
          d.draftId = randomUUID()
          committed.add(d.draftId)
          legacyBodies.set(d.draftId, d.text)
        }
        warnings.push(
          '旧草稿加密迁移失败，保留原明文。可按 Ctrl+S 另存，或重启后重试。',
        )
      }
    }
    if (warnings.length) log('WARN', '草稿 · 恢复或迁移未完成')
    return { data, warning: warnings.join(' ') }
  }
  return { load, save }
}
