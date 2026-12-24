const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os')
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
module.exports = async function history(
  cwd,
  all,
  home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'),
  harness = 'claude',
) {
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
  files.sort((a, b) => b.time - a.time)
  const rows = []
  for (let i = 0; i < files.length && rows.length < 300; i += 8) {
    for (const item of await Promise.all(files.slice(i, i + 8).map(summary))) {
      if (item && (all || !path.relative(cwd, item.project))) rows.push(item)
    }
  }
  return rows.slice(0, 300).map((row) => ({ ...row, busy: busy.has(row.id) }))
}
