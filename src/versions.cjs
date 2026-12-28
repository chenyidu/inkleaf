const fs = require('node:fs'),
  path = require('node:path'),
  { createHash, randomUUID } = require('node:crypto')
const paged = require('./paged-version.cjs')
const hash = (data) => createHash('sha256').update(data).digest('hex')
function identity(p) {
  const stat = fs.statSync(p, { bigint: true, throwIfNoEntry: false })
  if (stat) return hash([stat.dev, stat.ino, stat.birthtimeNs].join(':'))
}
function versions(dir, storage, onReplace, log = () => {}) {
  fs.mkdirSync(dir, { recursive: true })
  const config = path.join(dir, 'settings.json')
  const defaults = {
    enabled: true,
    minutes: 5,
    days: 30,
    count: 100,
    mb: 500,
    exclude: '',
    ignore: '',
    paused: [],
  }
  let prefs = { ...defaults }
  if (fs.existsSync(config))
    Object.assign(prefs, JSON.parse(fs.readFileSync(config, 'utf8')))
  const rows = new Map()
  const stamp = require('./record-stamp.cjs')
  const summaries = new Map()
  const summaryFile = (id) => path.join(dir, id + '.info')
  const digest = (text) => hash(text.replace(/\r\n?/g, '\n'))
  function remember(id, { p, text, description }, signature) {
    const summary = { id, p, description, digest: digest(text), signature }
    summaries.set(id, summary)
    try {
      write(summaryFile(id), storage.encryptString(JSON.stringify(summary)))
    } catch {
      log('WARN', '版本 · 摘要将按需重建')
    }
    return summary
  }
  function summary(id) {
    if (rows.get(id)?.paged) {
      const { p, description, digest } = paged.metadata(
        path.join(dir, id),
        storage,
      )
      return { p, description, digest }
    }
    const signature = stamp(path.join(dir, id))
    let record = summaries.get(id)
    if (record?.signature === signature) return record
    try {
      record = JSON.parse(
        storage.decryptString(fs.readFileSync(summaryFile(id))),
      )
      if (
        record.id === id &&
        record.signature === signature &&
        typeof record.digest === 'string'
      ) {
        summaries.set(id, record)
        return record
      }
    } catch {} // Older snapshots and disposable indices are rebuilt below.
    return remember(id, read(id), signature)
  }
  function indexSnapshot(id, record) {
    try {
      remember(id, record, stamp(path.join(dir, id)))
    } catch {
      summaries.delete(id)
    }
  }
  function write(p, data) {
    const tmp = p + '.tmp'
    try {
      fs.writeFileSync(tmp, data, { flush: true })
      fs.renameSync(tmp, p)
    } finally {
      require('./unlink.cjs')(tmp)
    }
  }
  function read(id) {
    if (!rows.has(id)) throw Error('记录已清理')
    if (rows.get(id).paged) throw Error('大文件版本请另存副本后查看')
    return JSON.parse(
      storage.decryptString(fs.readFileSync(path.join(dir, id))),
    )
  }
  for (const id of fs.readdirSync(dir)) {
    const m =
      /^([a-f0-9]{64})-(\d+)-([a-f0-9-]+)([mup]?)\.(snap|recover)$/.exec(id)
    if (m)
      rows.set(id, {
        id,
        key: m[1],
        time: +m[2],
        manual: m[4] === 'm' || m[4] === 'p',
        paged: m[4] === 'p',
        legacy: !m[4],
        draft: m[5] === 'recover',
        size: fs.statSync(path.join(dir, id)).size,
      })
  }
  const prior = new Set(
    [...rows.values()].filter((r) => r.draft).map((r) => r.id),
  )
  function drop(id) {
    if (rows.has(id)) {
      require('./unlink.cjs')(path.join(dir, id))
      rows.delete(id)
      summaries.delete(id)
      if (id.endsWith('.snap')) require('./unlink.cjs')(summaryFile(id))
    }
  }
  const key = (p) => hash(path.normalize(p).toLowerCase())
  // A path may be reused. Keep the stable history key across our own
  // atomic replacements, but never infer continuity from equal file bytes.
  function bind(p, identity, history) {
    write(
      path.join(dir, key(p) + '.ref'),
      JSON.stringify({ identity, history }),
    )
  }
  function historyKey(p, physical = identity(p)) {
    if (!physical) return
    const name = key(p),
      ref = path.join(dir, name + '.ref')
    if (fs.existsSync(ref)) {
      try {
        const bound = JSON.parse(fs.readFileSync(ref, 'utf8'))
        if (bound.identity === physical) return bound.history
      } catch (e) {
        console.warn(e.message)
      }
    } else if (hasHistory(name)) {
      // Pre-upgrade snapshots only recorded the path. Bind them once.
      try {
        bind(p, physical, name)
      } catch (e) {
        console.warn(e.message)
        return hash(name + physical)
      }
      return name
    }
    return hash(name + physical)
  }
  function hasHistory(k) {
    if (!k) return false
    for (const r of rows.values()) if (!r.draft && r.key === k) return true
    return false
  }
  function replace(p, tmp, target, expectedIdentity) {
    const previous = identity(p)
    const history = historyKey(p, previous)
    fs.renameSync(tmp, target)
    let preserved =
      !!previous &&
      (expectedIdentity === undefined || expectedIdentity === previous)
    if (preserved) {
      try {
        onReplace?.(previous, p)
      } catch (error) {
        preserved = false
        console.warn('无法关联本地批注', error.message)
      }
    }
    if (hasHistory(history)) {
      try {
        bind(p, identity(p), history)
      } catch (error) {
        console.warn('无法关联本地版本', error.message)
      }
    }
    return preserved
  }
  function detach(p) {
    // Also mark path-only history as detached after confirmed deletion.
    const name = key(p)
    if (hasHistory(name) || fs.existsSync(path.join(dir, name + '.ref')))
      bind(p, null, null)
  }
  const sorted = () => [...rows.values()].sort((a, b) => b.time - a.time)
  function cleanup() {
    const before = rows.size
    let bytes = 0
    const counts = new Map(),
      buckets = new Set()
    for (const r of sorted()) {
      if (r.draft || r.manual) continue
      const age = (Date.now() - r.time) / 3600000
      const span = r.legacy || age < 1 ? 0 : age < 24 ? 0.5 : age < 168 ? 4 : 24
      const bucket =
        span && [r.key, span, Math.floor(r.time / (span * 3600000))].join(':')
      if (bucket && buckets.has(bucket)) {
        drop(r.id)
        continue
      }
      if (bucket) buckets.add(bucket)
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
    if (rows.size < before)
      log('INFO', '版本 · 自动清理', { count: before - rows.size })
  }
  function backupStatus(p, history) {
    try {
      if (historyKey(p) === history) return '正常'
      if (fs.existsSync(path.join(dir, history + '.moved'))) {
        const to = storage.decryptString(
          fs.readFileSync(path.join(dir, history + '.moved')),
        )
        if (historyKey(to) === history) return '已移动'
      }
      return identity(p)
        ? '同名新文件'
        : fs.existsSync(path.parse(p).root)
          ? '原路径缺失'
          : '无法确认'
    } catch {
      return '无法确认'
    }
  }
  function usage() {
    const result = { auto: [0, 0], manual: [0, 0], draft: [0, 0] }
    for (const r of rows.values()) {
      const group = result[r.draft ? 'draft' : r.manual ? 'manual' : 'auto']
      group[0]++
      group[1] += r.size
    }
    return result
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
  function latest(k, draft) {
    return sorted().find(
      (r) => !prior.has(r.id) && r.key === k && r.draft === draft,
    )
  }
  // The Skill prepares one version per file. Verify the encrypted full text
  // again just before saving, even when the summary still matches.
  function reviewBaseline(p, text, expected) {
    if (!p || excluded(p)) throw Error('文件位于排除范围，无法创建版本')
    const k = historyKey(p)
    if (!k) throw Error('文件已删除，请先保存')
    let row = latest(k, false)
    if (expected !== undefined && (!row?.manual || row.id !== expected))
      throw Error('修改前版本已删除或变化，请重新审阅')
    let record = row?.manual && !row.paged ? read(row.id) : null
    const reused = record?.text === text
    if (!reused) {
      if (expected !== undefined)
        throw Error('修改前版本与当前正文不符，请重新审阅')
      const id = put(p, text, 'Agent 修改前')
      row = rows.get(id)
      record = read(id)
    }
    if (row.key !== k || record.text !== text) throw Error('无法验证修改前版本')
    return {
      baselineId: row.id,
      verified: true,
      reused,
      time: row.time,
      source: record.description === 'Agent 修改前' ? 'Agent 基线' : '手动创建',
    }
  }
  function put(p, text, description = null, draft = false, language) {
    const manual = !draft && description !== null
    if (!p || excluded(p) || typeof text !== 'string') {
      if (manual) throw Error('文件位于排除范围，无法创建版本')
      return
    }
    if (!draft && !manual && (!prefs.enabled || prefs.paused.includes(key(p))))
      return
    if (!storage.isEncryptionAvailable())
      throw Error('系统加密不可用，未写入本地版本')
    const k = draft ? key(p) : historyKey(p)
    if (!k) {
      if (manual) throw Error('文件已删除，请先保存')
      return
    }
    const old = latest(k, draft)
    let replace = draft && old
    if (old && !draft) {
      let priorData
      try {
        priorData = read(old.id)
      } catch {
        priorData = {}
      }
      if (priorData.text === text) {
        if (!manual) return old.id
        description = description.trim() || priorData.description || ''
        replace = old
      }
    }
    const time = Math.max(Date.now(), (old?.time || 0) + 1)
    const id =
      [k, time, randomUUID()].join('-') +
      (draft ? '.recover' : manual ? 'm.snap' : 'u.snap')
    const data = storage.encryptString(
      JSON.stringify({
        p,
        text,
        description: manual ? description.trim() : undefined,
        language,
      }),
    )
    write(path.join(dir, id), data)
    rows.set(id, { id, key: k, time, draft, manual, size: data.length })
    if (!draft)
      indexSnapshot(id, {
        p,
        text,
        description: manual ? description.trim() : undefined,
      })
    if (replace) drop(replace.id)
    if (!draft) {
      log('INFO', manual ? '版本 · 创建或更新手动版本' : '版本 · 自动备份')
      cleanup()
    } else log('DEBUG', '版本 · 写入恢复草稿')
    return id
  }
  const packing = new Set()
  async function putPaged(p, file, description, active) {
    if (excluded(p)) throw Error('文件位于排除范围，无法创建版本')
    if (!storage.isEncryptionAvailable())
      throw Error('系统加密不可用，未写入本地版本')
    const k = historyKey(p)
    if (!k || identity(p) !== file.identity || stamp(p) !== file.stamp)
      throw Error('文件已变更，请先核对外部修改')
    if (packing.has(k)) throw Error('正在创建此文件的版本')
    const tmp = path.join(dir, randomUUID() + '.snap.tmp')
    packing.add(k)
    try {
      const data = await paged.pack(p, tmp, file.size)
      const old = latest(k, false)
      let same
      if (old?.paged) {
        try {
          const meta = summary(old.id)
          if (meta.digest === data.digest) same = meta
        } catch {} // Keep unreadable history for explicit cleanup.
      }
      const time = Math.max(Date.now(), (old?.time || 0) + 1)
      const id = [k, time, randomUUID()].join('-') + 'p.snap'
      paged.seal(tmp, storage, {
        ...data,
        p,
        description: description.trim() || same?.description || '',
      })
      if (
        !active() ||
        excluded(p) ||
        stamp(p) !== file.stamp ||
        historyKey(p) !== k
      )
        throw Error('文件或备份设置已变化，未创建版本')
      const size = fs.statSync(tmp).size
      fs.renameSync(tmp, path.join(dir, id))
      rows.set(id, {
        id,
        key: k,
        time,
        draft: false,
        manual: true,
        paged: true,
        size,
      })
      if (same) drop(old.id)
      log('INFO', '版本 · 创建或更新大文件版本')
      return id
    } finally {
      packing.delete(k)
      require('./unlink.cjs')(tmp)
    }
  }
  function copyPaged(id, target) {
    if (!rows.get(id)?.paged) throw Error('大文件版本不存在')
    return paged.copy(path.join(dir, id), target, storage)
  }
  function describe(id, description) {
    const row = rows.get(id)
    if (!row || row.draft) throw Error('版本不存在')
    const { p, text } = read(id)
    const data = storage.encryptString(
      JSON.stringify({ p, text, description: description.trim() }),
    )
    const next = row.manual ? id : id.replace(/u?\.snap$/, 'm.snap')
    write(path.join(dir, next), data)
    indexSnapshot(next, { p, text, description: description.trim() })
    if (next !== id) drop(id)
    rows.set(next, { ...row, id: next, manual: true, size: data.length })
    return next
  }
  function forget(p) {
    if (p)
      for (const r of rows.values())
        if (r.draft && !prior.has(r.id) && r.key === key(p)) drop(r.id)
  }
  cleanup()
  return {
    identity,
    historyKey,
    bindMoved(p, history) {
      bind(p, identity(p), history)
      if (hasHistory(history) && storage.isEncryptionAvailable())
        write(path.join(dir, history + '.moved'), storage.encryptString(p))
    },
    autoFile(p, enabled) {
      const hash = key(p)
      if (typeof enabled === 'boolean') {
        const paused = new Set(prefs.paused)
        if (enabled) paused.delete(hash)
        else paused.add(hash)
        const next = { ...prefs, paused: [...paused] }
        write(config, JSON.stringify(next))
        prefs = next
      }
      return !prefs.paused.includes(hash)
    },
    replace,
    detach,
    put,
    putPaged,
    copyPaged,
    readPagedPath(id) {
      if (!rows.get(id)?.paged) throw Error('大文件版本不存在')
      return summary(id).p
    },
    reviewBaseline,
    describe,
    read,
    drop,
    forget,
    excluded,
    get prefs() {
      return prefs
    },
    reset() {
      write(config, JSON.stringify(defaults))
      prefs = { ...defaults }
      return prefs
    },
    searchIgnore(value) {
      if (typeof value === 'string' && value !== prefs.ignore) {
        const next = { ...prefs, ignore: value }
        write(config, JSON.stringify(next))
        prefs = next
      }
      return prefs.ignore
    },
    configure(next) {
      if (next) {
        for (const k of ['minutes', 'days', 'count', 'mb'])
          if (!Number.isInteger(next[k]) || next[k] < 1)
            throw Error('请输入正整数')
        next = {
          ...next,
          paused: prefs.paused,
          ignore: next.ignore ?? prefs.ignore,
        }
        delete next.bytes
        delete next.usage
        write(config, JSON.stringify(next))
        prefs = next
        cleanup()
      }
      return {
        ...prefs,
        usage: usage(),
        bytes: sorted().reduce((n, r) => n + r.size, 0),
      }
    },
    // Only decrypt a bounded page on demand. Never send backup bodies to the picker.
    backupPage(before) {
      const records = sorted().filter((r) => !r.draft)
      const start = before ? records.findIndex((r) => r.id === before) + 1 : 0
      const page = records.slice(start, start + 50)
      const status = new Map()
      const items = page.map(({ id, time, size, manual, key: history }) => {
        try {
          const { p, description } = summary(id)
          const group = history + p
          if (!status.has(group)) status.set(group, backupStatus(p, history))
          return {
            id,
            time,
            size,
            manual,
            p,
            description,
            state: status.get(group),
            auto: !prefs.paused.includes(key(p)),
          }
        } catch {
          return { id, time, size, manual, p: '无法读取路径' }
        }
      })
      return {
        items,
        next: start + page.length < records.length ? page.at(-1).id : null,
      }
    },
    removeBackups(ids) {
      if (!Array.isArray(ids)) throw Error('请选择要删除的备份')
      const selected = [...new Set(ids)]
      if (
        selected.some(
          (id) => !rows.has(id) || rows.get(id).draft || !id.endsWith('.snap'),
        )
      )
        throw Error('备份已变化，请重新打开清理列表')
      for (const id of selected) drop(id)
      return selected.length
    },
    async list(p, live) {
      const fileKey = historyKey(p)
      const current = live === undefined ? undefined : digest(live)
      const result = []
      let start = performance.now()
      for (const row of sorted()) {
        if (row.draft || row.key !== fileKey) continue
        if (performance.now() - start >= 8) {
          await new Promise((resolve) => setImmediate(resolve))
          start = performance.now()
        }
        if (!rows.has(row.id)) continue
        try {
          const meta = summary(row.id)
          result.push({
            ...row,
            description: meta.description,
            same: !row.paged && current === meta.digest,
          })
        } catch {
          result.push({ ...row, unavailable: true })
        }
      }
      if (fileKey !== historyKey(p))
        throw Error('文件已变化，请重新打开版本列表')
      return result.filter((row) => rows.has(row.id))
    },
    recover(all = false) {
      return sorted()
        .filter((r) => r.draft && (all || prior.has(r.id)))
        .map((r) => ({ ...r, ...read(r.id) }))
    },
  }
}
module.exports = { versions, hash, identity }
