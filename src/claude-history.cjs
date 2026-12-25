const fs = require('node:fs/promises'),
  path = require('node:path')
const session = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.jsonl$/i
// Claude's local format is optional. Read bounded edges only; never return a transcript.
async function summary(row) {
  let fd
  try {
    fd = await fs.open(row.file, 'r')
    const { size } = await fd.stat()
    const read = async (start, len) => {
      const b = Buffer.alloc(len)
      const { bytesRead } = await fd.read(b, 0, len, start)
      return b.toString('utf8', 0, bytesRead).split('\n')
    }
    const n = 32768
    const lines = await read(0, Math.min(size, n * 2))
    if (size > n * 2) lines.push(...(await read(size - n, n)))
    let title = row.title,
      first,
      project
    for (const line of lines) {
      let obj
      try {
        obj = JSON.parse(line)
      } catch {
        continue
      }
      if (!obj || obj.isSidechain) continue
      if (obj.type === 'session_meta') project ||= obj.payload?.cwd
      if (
        obj.type === 'event_msg' &&
        obj.payload?.type === 'user_message' &&
        typeof obj.payload.message === 'string'
      )
        first ||= obj.payload.message
      project ||= typeof obj.cwd === 'string' ? obj.cwd : null
      if (obj.type === 'custom-title' && typeof obj.customTitle === 'string')
        title = obj.customTitle
      if (obj.type === 'ai-title' && !title && typeof obj.aiTitle === 'string')
        title = obj.aiTitle
      const value = obj.message?.content
      if (
        obj.type === 'user' &&
        !obj.isMeta &&
        typeof value === 'string' &&
        !value.startsWith('<')
      )
        first ||= value
    }
    if (
      typeof project !== 'string' ||
      !project ||
      !path.isAbsolute(project) ||
      /^[\\/]{2}/.test(project)
    )
      return
    return {
      id: row.id,
      project,
      title: (title || first || row.id)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140),
      time: row.time,
    }
  } catch {
    return
  } finally {
    await fd?.close()
  }
}
async function catalog(home, harness) {
  const codex = harness === 'codex'
  const root = path.join(home, codex ? 'sessions' : 'projects')
  const entries = async (dir) =>
    fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const files = []
  const names = new Map(),
    busy = new Set()

  if (codex) {
    try {
      for (const line of (
        await fs.readFile(path.join(home, 'session_index.jsonl'), 'utf8')
      ).split('\n')) {
        try {
          const item = JSON.parse(line)
          if (typeof item.thread_name === 'string')
            names.set(item.id, item.thread_name)
        } catch {}
      }
    } catch {}
  } else {
    for (const f of await entries(path.join(home, 'sessions'))) {
      if (!f.isFile() || !/^\d+\.json$/.test(f.name)) continue
      try {
        const data = JSON.parse(
          await fs.readFile(path.join(home, 'sessions', f.name), 'utf8'),
        )
        const pid = Number.parseInt(f.name)
        if (pid > 0) {
          process.kill(pid, 0)
          busy.add(data.sessionId)
        }
      } catch {}
    }
  }
  async function scan(parent, depth) {
    for (const entry of await entries(parent)) {
      if (!entry.isDirectory()) continue
      const dir = path.join(parent, entry.name)
      if (depth > 1) {
        await scan(dir, depth - 1)
        continue
      }
      for (const f of await entries(dir)) {
        const id = f.name.slice(-42, -6)
        if (!f.isFile() || !session.test(codex ? f.name.slice(-42) : f.name))
          continue
        const file = path.join(dir, f.name)
        const stat = await fs.stat(file).catch(() => null)
        if (stat)
          files.push({ file, id, title: names.get(id), time: stat.mtimeMs })
      }
    }
  }
  await scan(root, codex ? 3 : 1)
  files.sort((a, b) => b.time - a.time || a.id.localeCompare(b.id))
  return { files, busy }
}

// Keep one snapshot per open history panel. Scan summaries eight at a time
// and stop after one extra match. Changing the query cancels obsolete reads.
module.exports = function historyReader() {
  let snapshot,
    generation = 0,
    key
  return async function search(cwd, all, home, harness, options = {}) {
    const { query = '', offset = 0, refresh = false } = options
    if (
      typeof query !== 'string' ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      typeof refresh !== 'boolean'
    )
      throw Error('历史会话查询参数无效')
    const token = ++generation
    const source = JSON.stringify([home, harness])
    if (!snapshot || refresh || key !== source) {
      key = source
      snapshot = catalog(home, harness)
    }
    const { files, busy } = await snapshot
    const term = query.trim().toLowerCase()
    const words = term.split(/\s+/)
    const exact = session.test(term + '.jsonl')
    const rows = []
    let skip = offset
    const candidates = exact
      ? files.filter((f) => f.id.toLowerCase() === term)
      : files
    for (let i = 0; i < candidates.length; i += 8) {
      if (generation !== token) return
      const batch = candidates.slice(i, i + 8)
      const items = await Promise.all(batch.map((f) => (f.item ??= summary(f))))
      for (const item of items) {
        if (!item || (!all && path.relative(cwd, item.project))) continue
        if (term && !exact) {
          const text = [item.title, item.project, item.id]
            .join(' ')
            .toLowerCase()
          if (!words.every((word) => text.includes(word))) continue
        }
        if (skip) {
          skip--
          continue
        }
        if (rows.length === 50) return { rows, more: true }
        rows.push({ ...item, busy: busy.has(item.id) })
      }
    }
    if (generation === token) return { rows, more: false }
  }
}
