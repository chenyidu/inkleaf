const fs = require('node:fs')
const path = require('node:path')
const levels = ['DEBUG', 'INFO', 'WARN', 'ERROR']
const pattern = /^inkleaf-(\d{4}-\d{2}-\d{2})-(\d{6})\.log$/
function day(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
function reason(error) {
  if (
    [
      'ENOENT',
      'EACCES',
      'EPERM',
      'EIO',
      'EBUSY',
      'ENOSPC',
      'ETIMEDOUT',
      'ECONNRESET',
      'EEXIST',
    ].includes(error?.code)
  )
    return error.code
  const message = String(error?.message || '')
  if (/超时/.test(message)) return '超时'
  if (/已停止生成|取消/.test(message)) return '取消'
  if (/无法连接|网络/.test(message)) return '网络异常'
  if (/编码/.test(message)) return '编码异常'
  if (/冲突|已变|被替换|重叠|不唯一/.test(message)) return '冲突'
  if (/权限|授权/.test(message)) return '权限不足'
  if (/配置|安装/.test(message)) return '配置异常'
  return error instanceof TypeError ? 'TypeError' : '操作异常'
}
// Event labels are static main-process constants. No arbitrary metadata or raw errors.
function createLogs(
  root,
  { config = root, now = () => new Date(), limit = 10 * 1024 * 1024 } = {},
) {
  const dir = path.join(root, 'logs'),
    pref = path.join(config, 'log-level.txt')
  let level = 'INFO',
    date = '',
    index = 1,
    size = 0,
    timer,
    queue = [],
    failure = ''
  try {
    const v = fs.readFileSync(pref, 'utf8')
    if (levels.includes(v)) level = v
  } catch {}
  function files() {
    fs.mkdirSync(dir, { recursive: true })
    if (fs.lstatSync(dir).isSymbolicLink()) throw Error('日志目录无效')
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((f) => f.isFile() && pattern.test(f.name))
      .map((f) => f.name)
      .sort()
  }
  function rotate(d) {
    const today = day(d),
      cut = new Date(d)
    cut.setDate(cut.getDate() - 13)
    const oldest = day(cut)
    const names = files()
    for (const name of names)
      if (name.match(pattern)[1] < oldest) fs.unlinkSync(path.join(dir, name))
    const last = names.filter((n) => n.match(pattern)[1] === today).at(-1)
    index = last ? Number(last.match(pattern)[2]) : 1
    size = last ? fs.statSync(path.join(dir, last)).size : 0
    date = today
  }
  function flush() {
    clearTimeout(timer)
    timer = null
    if (!queue.length) return
    const entries = queue
    queue = []
    try {
      for (const { d, line } of entries) {
        if (day(d) !== date) rotate(d)
        const bytes = Buffer.byteLength(line)
        if (size + bytes > limit) {
          index++
          size = 0
        }
        const target = path.join(
          dir,
          'inkleaf-' + date + '-' + String(index).padStart(6, '0') + '.log',
        )
        const stat = fs.lstatSync(target, { throwIfNoEntry: false })
        if (stat && (!stat.isFile() || stat.nlink !== 1))
          throw Error('无效日志')
        fs.appendFileSync(target, line, { mode: 0o600 })
        size += bytes
      }
      failure = ''
    } catch (e) {
      date = ''
      failure = reason(e)
    }
  }
  function log(priority, label, { ms, count, error, version } = {}) {
    if (
      !levels.includes(priority) ||
      levels.indexOf(priority) < levels.indexOf(level)
    )
      return
    const d = now()
    let line = d.toISOString() + ' [' + priority + '] ' + label
    if (version && /^\d+\.\d+\.\d+$/.test(version)) line += ' v' + version
    if (Number.isSafeInteger(count)) line += ' 数量=' + count
    if (Number.isFinite(ms)) line += ' 耗时=' + Math.round(ms) + 'ms'
    if (error) line += ' 原因=' + reason(error)
    queue.push({ d, line: line + '\n' })
    if (queue.length >= 128) flush()
    else timer ??= setTimeout(flush, 180).unref()
  }
  function manage(action, value) {
    if (action === 'level') {
      if (!levels.includes(value)) throw Error('无效日志级别')
      fs.writeFileSync(pref, value)
      level = value
      log('INFO', '诊断 · 日志级别 ' + level)
    }
    flush()
    if (action === 'clear') {
      date = ''
      for (const name of files()) fs.unlinkSync(path.join(dir, name))
      failure = ''
    }
    const result = { level, failure }
    if (action === 'view') {
      const lines = []
      for (const name of files().reverse()) {
        const fd = fs.openSync(path.join(dir, name), 'r')
        try {
          const size = fs.fstatSync(fd).size,
            start = Math.max(0, size - 65536)
          const buffer = Buffer.alloc(size - start)
          fs.readSync(fd, buffer, 0, buffer.length, start)
          lines.unshift(
            ...buffer
              .toString('utf8')
              .split('\n')
              .slice(start ? 1 : 0)
              .filter(Boolean),
          )
        } finally {
          fs.closeSync(fd)
        }
        if (lines.length >= 200) break
      }
      result.text = lines.slice(-200).join('\n')
    }
    return result
  }
  try {
    rotate(now())
  } catch (e) {
    failure = reason(e)
  }
  return { log, dir, flush, manage }
}
const operations = {
  discussionCreate: '讨论稿 · 新建',
  discussionRename: '讨论稿 · 重命名',
  discussionArchive: '讨论稿 · 归档',
  read: '文件 · 打开',
  save: '文件 · 保存',
  trash: '文件 · 移到回收站',
  checkDisk: '文件 · 外部变更',
  snapshot: '版本 · 创建',
  removeBackups: '版本 · 清理备份',
  dropVersion: '版本 · 删除',
  recovery: '版本 · 恢复草稿写入',
  reviewConfig: '协作 · 配置',
  reviewBaseline: '协作 · 修改前基线',
  aiNotes: '批注 · 存储',
  diagnostics: '诊断 · 操作',
}
function invoke(log, key, args, methods) {
  let label = operations[key]
  if (!label) return methods[key](...args)
  if (key === 'save' && args[4]) label = '文件 · 自动保存'
  if (key === 'checkDisk' && args[2]) label = '文件 · 编码重开'
  if (key === 'reviewConfig') {
    const action = ['status', 'install', 'remove', 'off', 'on'].includes(
      args[0],
    )
      ? args[0]
      : 'status'
    const part = ['mcp', 'skill', 'writing'].includes(args[1])
      ? args[1].toUpperCase()
      : 'MCP + Skill'
    label =
      '协作 · ' +
      {
        status: '检查配置',
        install: '安装或更新',
        remove: '卸载',
        off: '关闭服务',
        on: '开启服务',
      }[action] +
      ' ' +
      part
  }
  return run()
  async function run() {
    const start = performance.now()
    const debug =
      key === 'aiNotes' ||
      key === 'recovery' ||
      key === 'diagnostics' ||
      (key === 'reviewConfig' && (!args[0] || args[0] === 'status'))
    if (key !== 'checkDisk') log('DEBUG', label + ' 开始')
    try {
      const value = await methods[key](...args)
      if (
        (key === 'checkDisk' && !value) ||
        key === 'snapshot' ||
        key === 'recovery'
      )
        return value
      let status = '成功',
        level = debug ? 'DEBUG' : 'INFO'
      if (
        ['read', 'save', 'trash', 'discussionArchive'].includes(key) &&
        !value
      )
        status = '未执行'
      log(level, label + ' ' + status, {
        ms: performance.now() - start,
        count: key === 'removeBackups' ? value : undefined,
      })
      return value
    } catch (error) {
      const canceled = reason(error) === '取消'
      log(canceled ? 'WARN' : 'ERROR', label + (canceled ? ' 取消' : ' 失败'), {
        error,
        ms: performance.now() - start,
      })
      throw error
    }
  }
}
module.exports = { createLogs, invoke }
