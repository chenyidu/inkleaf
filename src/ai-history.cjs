const { app, safeStorage } = require('electron')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')

// Index legacy per-model folders without rewriting encrypted records.
function history() {
  const root = path.join(app.getPath('userData'), 'ai-history')
  const dir = path.join(root, 'shared')
  const locations = new Map()
  const memory = new Map()
  const titles = new Map()
  function file(id) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id))
      throw Error('无效会话')
    return path.join(locations.get(id) || dir, id + '.chat')
  }
  async function read(id) {
    if (memory.has(id)) return memory.get(id)
    const bytes = await fs.readFile(file(id))
    return JSON.parse(safeStorage.decryptString(bytes))
  }
  async function list() {
    const ids = new Set(memory.keys())
    const folders = await fs
      .readdir(root, { withFileTypes: true })
      .catch((e) => {
        if (e.code !== 'ENOENT') throw e
        return []
      })
    locations.clear()
    for (const folder of folders) {
      if (!folder.isDirectory() || !/^([a-f0-9]{64}|shared)$/.test(folder.name))
        continue
      const base = path.join(root, folder.name)
      for (const name of await fs.readdir(base)) {
        if (!/^[a-f0-9-]{36}\.chat$/.test(name)) continue
        const id = name.slice(0, -5)
        ids.add(id)
        if (!locations.has(id) || folder.name === 'shared')
          locations.set(id, base)
      }
    }
    for (const id of ids) {
      if (titles.has(id)) continue
      try {
        titles.set(id, summary(await read(id)))
      } catch {
        titles.set(id, { id, title: '无法读取的会话', time: 0 })
      }
    }
    return [...ids].map((id) => titles.get(id)).sort((a, b) => b.time - a.time)
  }
  function summary({ id, time, turns, pinned, name }) {
    return {
      id,
      time,
      pinned,
      title: name || turns[0].prompt.split('\n')[0].slice(0, 36),
    }
  }
  async function save(id, turns, meta) {
    const prior = id ? await read(id) : {}
    const chat = {
      id: id || randomUUID(),
      time: meta ? prior.time : Date.now(),
      turns,
      name: prior.name,
      pinned: prior.pinned,
      ...meta,
    }
    const entry = summary(chat)
    titles.set(chat.id, entry)
    const target = file(chat.id)
    try {
      const bytes = safeStorage.encryptString(JSON.stringify(chat))
      await fs.mkdir(dir, { recursive: true })
      await fs.writeFile(target + '.tmp', bytes, { mode: 0o600 })
      await fs.rename(target + '.tmp', target)
      memory.delete(chat.id)
    } catch {
      memory.set(chat.id, chat)
      await fs.rm(target + '.tmp', { force: true }).catch(() => {})
      entry.temporary = true
    }
    return entry
  }
  async function remove(id) {
    await fs.rm(file(id), { force: true })
    memory.delete(id)
    titles.delete(id)
  }
  async function edit(id, name, pinned) {
    const chat = await read(id)
    return save(id, chat.turns, {
      name: name.trim().slice(0, 100),
      pinned: !!pinned,
    })
  }
  return { list, read, save, remove, edit }
}

// Keep @ labels in local history, expand them only in the provider payload.
function userContent({ prompt, instruction }) {
  if (!instruction) return prompt
  return [instruction.trimEnd(), prompt.replace(/^@\S+\s*/, '')]
    .filter(Boolean)
    .join('\n\n')
}
function messages(turns, prompt) {
  const result = [{ role: 'user', content: prompt }]
  let remaining = 200000 - prompt.length
  for (const turn of turns.slice(-10).reverse()) {
    const content = userContent(turn)
    remaining -= content.length + turn.answer.length
    if (remaining < 0) break
    result.unshift(
      { role: 'user', content },
      { role: 'assistant', content: turn.answer },
    )
  }
  return result
}
module.exports = { history, messages, userContent }
