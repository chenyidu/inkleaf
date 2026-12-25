const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const fs = require('node:fs')
const path = require('node:path')
const { decodeHistory } = require('./files.cjs')
const run = promisify(execFile)
const hash = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/

// Never search the opened document's folder for an executable.
function gitExecutable() {
  const dirs = (process.env.PATH || '').split(path.delimiter)
  if (process.platform === 'win32') {
    for (const base of [
      process.env.ProgramFiles,
      process.env.LOCALAPPDATA &&
        path.join(process.env.LOCALAPPDATA, 'Programs'),
    ]) {
      if (base) dirs.push(path.join(base, 'Git', 'cmd'))
    }
  }
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue
    const candidate = path.join(
      dir,
      process.platform === 'win32' ? 'git.exe' : 'git',
    )
    if (fs.existsSync(candidate)) return candidate
  }
  throw Error('未找到 Git，请安装 Git 并重启 InkLeaf。')
}
async function compareBase(file, revision, page) {
  if (!['HEAD', 'index'].includes(revision) && !hash.test(revision))
    throw Error('无效的 Git 版本')
  const cwd = path.dirname(file),
    name = path.basename(file),
    exe = gitExecutable()
  const git = gitRunner(cwd, exe)
  const [staged, ref] = await Promise.all([
    git('ls-files', '--stage', '-z', '--', name),
    git('rev-parse', '--revs-only', 'HEAD'),
  ])
  const index = staged.match(/^\d+ ([a-f0-9]+) 0\t/)
  const head = ref.trim()
  async function blobAt(id) {
    if (!hash.test(id)) return null
    const entry = await git('ls-tree', '-z', id, '--', name)
    return entry.match(/^\d+ blob ([a-f0-9]+)\t/)?.[1]
  }
  const committed = await blobAt(head)
  if (!staged && !committed) throw Error('该文件尚未由 Git 跟踪。')
  const conflict = !!staged && !index
  if (revision === 'index' && conflict)
    throw Error('文件有未解决的合并冲突，暂存区没有单一版本。')
  const oid =
    revision === 'index'
      ? index?.[1]
      : revision === 'HEAD'
        ? committed
        : await blobAt(revision)
  // Read the immutable blob and history at the resolved commit together.
  const [bytes, log] = await Promise.all([
    oid ? git('cat-file', 'blob', oid) : null,
    hash.test(head) && revision === 'HEAD'
      ? git(
          'log',
          '-20',
          '--no-show-signature',
          '--format=%H%x09%aI%x09%s',
          head,
          '--',
          name,
        )
      : '',
  ])
  const text = bytes ? decodeHistory(bytes, page) : ''
  const history = []
  if (log) {
    for (const line of log.split('\n')) {
      const [id, date, ...title] = line.split('\t')
      if (hash.test(id))
        history.push({ id, date, title: title.join(' ').slice(0, 100) })
    }
  }
  const latest = history.shift()
  return {
    head,
    latest,
    history,
    conflict,
    stagedChange: !!index && index[1] !== committed,
    missing: !oid,
    text,
  }
}
module.exports = compareBase

function gitRunner(cwd, exe) {
  const env = {
    ...process.env,
    LC_ALL: 'C',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    GIT_NO_LAZY_FETCH: '1',
  }
  for (const key of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
  ])
    delete env[key]
  async function git(...args) {
    try {
      const { stdout } = await run(
        exe,
        [
          '--no-pager',
          '--literal-pathspecs',
          '-c',
          'core.fsmonitor=false',
          ...args,
        ],
        {
          env,
          cwd,
          windowsHide: true,
          timeout: 10000,
          maxBuffer: 16 * 1024 * 1024,
          encoding: 'buffer',
        },
      )
      if (args[0] === 'cat-file') return stdout
      return new TextDecoder('utf-8', { fatal: true }).decode(stdout)
    } catch (e) {
      const detail = e.stderr?.toString() || ''
      if (detail.includes('not a git repository'))
        throw Error('当前文件不在 Git 仓库中。')
      if (detail.includes('dubious ownership'))
        throw Error('Git 不信任该仓库的所有者，无法读取版本。')
      if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
        throw Error('Git 返回的内容超过 16 MB。')
      if (e.code === 'ERR_ENCODING_INVALID_ENCODED_DATA')
        throw Error('历史文件不是有效的 UTF-8 文本。')
      throw Error(
        e.killed
          ? '读取 Git 超时，请重试。'
          : detail.split('\n')[0] || '无法读取本地 Git 仓库。',
      )
    }
  }

  return git
}
// One status query per directory batch. Only return labels for displayed paths.
module.exports.changes = async function changes(folder, files) {
  if (!path.isAbsolute(folder) || !Array.isArray(files) || !files.length)
    return []
  const git = gitRunner(folder, gitExecutable())
  const prefix = (await git('rev-parse', '--show-prefix')).replace(/\r?\n$/, '')
  const wants = new Set(files.map((p) => path.resolve(p).toLowerCase()))
  const args = []
  let size = 0
  const result = []
  async function scan() {
    if (!args.length) return
    const raw = await git(
      'status',
      '--porcelain=v1',
      '-z',
      '--no-renames',
      '--untracked-files=all',
      '--',
      ...args,
    )
    for (const entry of raw.split('\0')) {
      if (!entry) continue
      if (!entry.slice(3).startsWith(prefix)) continue
      const key = path
        .resolve(folder, entry.slice(3 + prefix.length))
        .toLowerCase()
      if (wants.has(key)) result.push([key, entry.slice(0, 2)])
    }
    args.length = 0
    size = 0
  }
  for (const p of files) {
    const rel = path.relative(folder, p)
    if (!rel || path.isAbsolute(rel) || rel.startsWith('..' + path.sep))
      continue
    if (size + rel.length > 22000) await scan()
    args.push(rel)
    size += rel.length + 3
  }
  await scan()
  return result
}
