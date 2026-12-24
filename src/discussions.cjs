const fs = require('node:fs'),
  path = require('node:path')
const max = 8 * 1024 * 1024
function titleOf(title) {
  if (typeof title !== 'string') throw Error('请输入讨论稿标题')
  const name = title.trim().replace(/\.md$/i, '').trim()
  if (
    !name ||
    name.length > 100 ||
    /[<>:"/\\|?*\x00-\x1f]|\.$/.test(name) ||
    /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)
  )
    throw Error('标题无效，请使用 1 到 100 个合法文件名字符')
  return name
}
function markdown(text) {
  if (
    typeof text !== 'string' ||
    text.includes('\0') ||
    Buffer.byteLength(text) > max
  )
    throw Error('请使用不超过 8 MiB 的 Markdown 文本')
  return text
}
function localPath(p) {
  if (
    typeof p !== 'string' ||
    !path.isAbsolute(p) ||
    /^[\\/]{2}|[:]/.test(p.replace(/^[a-z]:/i, '')) ||
    !/\.(md|markdown)$/i.test(p)
  )
    throw Error('仅支持本地 Markdown 文件的绝对路径')
  return path.normalize(p)
}
function writeNew(p, text) {
  markdown(text)
  const fd = fs.openSync(p, 'wx', 0o600)
  let complete = false
  try {
    fs.writeFileSync(fd, text)
    fs.fsyncSync(fd)
    complete = true
  } finally {
    fs.closeSync(fd)
    if (!complete) fs.unlinkSync(p)
  }
}
module.exports = function discussions({
  app,
  win,
  dialog,
  vault,
  originals,
  track,
}) {
  const dir = path.join(app.getPath('userData'), 'discussions')
  function checkDir() {
    fs.mkdirSync(dir, { recursive: true })
    if (fs.lstatSync(dir).isSymbolicLink()) throw Error('讨论稿目录无效')
  }
  function contains(p) {
    return path.dirname(p).toLowerCase() === dir.toLowerCase()
  }
  function checked(p) {
    checkDir()
    if (
      !contains(p) ||
      !p.endsWith('.md') ||
      path.normalize(p) !== p ||
      !fs.lstatSync(p).isFile()
    )
      throw Error('讨论稿已移动或不存在')
    return p
  }
  function linkFile(p) {
    const id = vault.historyKey(p)
    if (!id || !/^[0-9a-f]{64}$/.test(id)) throw Error('无效讨论稿')
    return path.join(
      app.getPath('userData'),
      'agents',
      'discussions',
      id + '.json',
    )
  }
  function sourceOf(p) {
    try {
      return JSON.parse(fs.readFileSync(linkFile(p), 'utf8'))
    } catch {
      return null
    }
  }
  function link(p, source) {
    checked(p)
    if (
      !['codex', 'claude'].includes(source?.harness) ||
      !path.isAbsolute(source.project || '') ||
      /^[\\/]{2}/.test(source.project)
    )
      return
    const file = linkFile(p)
    const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(source.id)
      ? source.id
      : ''
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(
      file,
      JSON.stringify({ harness: source.harness, project: source.project, id }),
    )
  }
  function list() {
    checkDir()
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((f) => f.isFile() && f.name.endsWith('.md'))
      .flatMap((f) => {
        const p = path.join(dir, f.name)
        const stat = fs.statSync(p, { throwIfNoEntry: false })
        return stat
          ? [
              {
                path: p,
                title: f.name.slice(0, -3),
                time: stat.mtimeMs,
                id: f.name,
                source: sourceOf(p),
              },
            ]
          : []
      })
      .sort((a, b) => b.time - a.time)
  }
  function resolve(id) {
    const item = list().find((f) => f.id === id)
    if (!item) throw Error('请重新获取讨论稿列表')
    return checked(item.path)
  }
  function create(title, content, source) {
    checkDir()
    const name = titleOf(title),
      p = path.join(dir, name + '.md')
    if (fs.existsSync(p)) throw Error('同名讨论稿已存在，请打开原稿或更换标题')
    writeNew(p, markdown(content))
    if (source)
      try {
        link(p, source)
      } catch {
        /* A missing link must not duplicate a draft. */
      }
    return p
  }
  function unchanged(p) {
    checked(p)
    const file = originals.get(p)
    if (
      !file ||
      vault.identity(p) !== file.identity ||
      !fs.readFileSync(p).equals(file.bytes)
    )
      throw Error('讨论稿已变化，请核对后重试')
    return file
  }
  function rename(p, title) {
    const file = unchanged(p),
      next = path.join(dir, titleOf(title) + '.md')
    if (next === p) return p
    if (fs.existsSync(next)) throw Error('已有同名讨论稿')
    const history = vault.historyKey(p)
    fs.renameSync(p, next)
    try {
      vault.bindMoved(next, history)
    } catch (e) {
      fs.renameSync(next, p)
      throw e
    }
    fs.unwatchFile(p)
    originals.delete(p)
    track(next, file)
    return next
  }
  async function archive(p, text, suggested) {
    const file = unchanged(p)
    if (!markdown(text).trim()) throw Error('正式文档不能为空')
    const result = await dialog.showSaveDialog(win, {
      title: '归档为正式文档 · 保留讨论稿',
      defaultPath: suggested
        ? localPath(suggested)
        : path.join(app.getPath('documents'), path.basename(p)),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (result.canceled) return
    const target = localPath(result.filePath)
    if (contains(target) || fs.existsSync(target) || originals.has(target))
      throw Error('请在讨论稿目录外选择新的文件名，不会覆盖已有文件')
    if (file !== unchanged(p)) throw Error('讨论稿已变化')
    writeNew(target, text)
    return target
  }
  function formal(p) {
    p = localPath(p)
    if (!fs.lstatSync(p).isFile() || fs.statSync(p).size > max)
      throw Error('请选择本地 Markdown 文档')
    return p
  }
  return {
    contains,
    list,
    resolve,
    create,
    formal,
    methods: {
      discussionList: list,
      discussionLink: (p, h, id, project) =>
        link(p, { harness: h, id, project }),
      discussionCreate: create,
      discussionRename: rename,
      discussionArchive: archive,
    },
  }
}
