const fs = require('node:fs'),
  path = require('node:path'),
  { createHash, randomUUID } = require('node:crypto')
const hash = (data) => createHash('sha256').update(data).digest('hex')
function versions(dir, storage) {
  fs.mkdirSync(dir, { recursive: true })
  const config = path.join(dir, 'settings.json')
  let prefs = {
    enabled: true,
    minutes: 5,
    days: 30,
    count: 100,
    mb: 500,
    exclude: '',
    ignore: '',
  }
  if (fs.existsSync(config))
    Object.assign(prefs, JSON.parse(fs.readFileSync(config, 'utf8')))
  const rows = new Map()
  function write(p, data) {
    const tmp = p + '.tmp'
    try {
      fs.writeFileSync(tmp, data, { flush: true })
      fs.renameSync(tmp, p)
    } finally {
      fs.rmSync(tmp, { force: true })
    }
  }
  function read(id) {
    if (!rows.has(id)) throw Error('记录已清理')
    return JSON.parse(
      storage.decryptString(fs.readFileSync(path.join(dir, id))),
    )
  }
  for (const id of fs.readdirSync(dir)) {
    const m = /^([a-f0-9]{64})-(\d+)-([a-f0-9-]+)\.(snap|recover)$/.exec(id)
    if (m)
      rows.set(id, {
        id,
        key: m[1],
        time: +m[2],
        draft: m[4] === 'recover',
        size: fs.statSync(path.join(dir, id)).size,
      })
  }
  const prior = new Set(
    [...rows.values()].filter((r) => r.draft).map((r) => r.id),
  )
  function drop(id) {
    if (rows.has(id)) {
      fs.rmSync(path.join(dir, id), { force: true })
      rows.delete(id)
    }
  }
  const key = (p) => hash(path.normalize(p).toLowerCase())
  const sorted = () => [...rows.values()].sort((a, b) => b.time - a.time)
  function cleanup() {
    let bytes = 0
    const counts = new Map()
    for (const r of sorted()) {
      if (r.draft) continue
      const n = counts.get(r.key) || 0
      if (
        n >= prefs.count ||
        Date.now() - r.time > prefs.days * 86400000 ||
        bytes + r.size > prefs.mb * 1048576
      )
        drop(r.id)
      else {
        bytes += r.size
        counts.set(r.key, n + 1)
      }
    }
  }
  function excluded(p) {
    return prefs.exclude.split(/\r?\n/).some((s) => {
      if (!s.trim()) return false
      const rel = path.relative(s.trim(), p)
      return (
        !rel ||
        (!path.isAbsolute(rel) &&
          rel !== '..' &&
          !rel.startsWith('..' + path.sep))
      )
    })
  }
  function put(p, text, reason, draft = false, language) {
    if (
      !p ||
      excluded(p) ||
      (!draft && !prefs.enabled) ||
      typeof text !== 'string'
    )
      return
    if (!storage.isEncryptionAvailable())
      throw Error('系统加密不可用，未写入本地版本')
    const k = key(p),
      old = sorted().find(
        (r) => !prior.has(r.id) && r.key === k && r.draft === draft,
      )
    if (old && !draft) {
      if (
        reason === '自动备份' &&
        Date.now() - old.time < prefs.minutes * 60000
      )
        return
      try {
        if (read(old.id).text === text) return old.id
      } catch {}
    }
    const time = Math.max(Date.now(), (old?.time || 0) + 1)
    const id =
      [k, time, randomUUID()].join('-') + (draft ? '.recover' : '.snap')
    const data = storage.encryptString(
      JSON.stringify({ p, text, reason, language }),
    )
    write(path.join(dir, id), data)
    rows.set(id, { id, key: k, time, draft, size: data.length })
    if (draft) {
      if (old) drop(old.id)
    } else cleanup()
    return id
  }
  function forget(p) {
    if (p)
      for (const r of rows.values())
        if (r.draft && !prior.has(r.id) && r.key === key(p)) drop(r.id)
  }
  cleanup()
  return {
    put,
    read,
    drop,
    forget,
    excluded,
    get prefs() {
      return prefs
    },
    configure(next) {
      if (next) {
        for (const k of ['minutes', 'days', 'count', 'mb'])
          if (!Number.isInteger(next[k]) || next[k] < 1)
            throw Error('请输入正整数')
        write(config, JSON.stringify(next))
        prefs = next
        cleanup()
      }
      return { ...prefs, bytes: sorted().reduce((n, r) => n + r.size, 0) }
    },
    list(p) {
      return sorted()
        .filter((r) => !r.draft && r.key === key(p))
        .map((r) => ({
          ...r,
          reason: (() => {
            try {
              return read(r.id).reason
            } catch {
              return '无法读取'
            }
          })(),
        }))
    },
    recover(all = false) {
      return sorted()
        .filter((r) => r.draft && (all || prior.has(r.id)))
        .map((r) => ({ ...r, ...read(r.id) }))
    },
    clear(p, before) {
      for (const r of rows.values())
        if (!r.draft && (!p || r.key === key(p)) && r.time <= before) drop(r.id)
    },
  }
}
module.exports = { versions, hash }
