const fs = require('node:fs'),
  path = require('node:path')
const { locate } = require('./review-config.cjs')
const { randomUUID } = require('node:crypto')
module.exports = ({ app, root, win, wc, dialog, originals, reviews, log }) => {
  const config = reviews.config,
    dir = root ?? app.getPath('userData')
  const saved = path.join(dir, 'agents', 'folders.json')
  const harnesses = ['claude', 'codex']
  let active,
    starting = false
  const choices = {},
    history = new Map()
  const readHistory = require('./claude-history.cjs')()
  let inspecting
  function codexStatus() {
    return (inspecting ??= config.inspect('codex').finally(() => {
      inspecting = null
    }))
  }
  let last = {}
  try {
    last = JSON.parse(fs.readFileSync(saved, 'utf8')) || {}
  } catch {}
  function send(...args) {
    if (!wc.isDestroyed()) wc.send('claudeOutput', ...args)
  }
  function finish(p, code) {
    if (!p || active !== p) return
    active = null
    reviews.release()
    send('exit', code)
    log('INFO', '终端 · 会话结束')
  }
  function stop() {
    const p = active
    if (p && !p.stopping) {
      p.stopping = true
      // Keep the session occupied until ConPTY exits. An immediate resume
      // otherwise sees the previous CLI process as a live session.
      if (p.connected) p.send(['stop'])
      setTimeout(() => {
        if (p.exitCode === null) p.kill()
      }, 3000).unref()
    }
  }
  wc.on('destroyed', stop)
  wc.on('render-process-gone', stop)
  function valid(d) {
    return (
      typeof d === 'string' &&
      path.isAbsolute(d) &&
      !/^[/\\]{2}/.test(d) &&
      fs.statSync(d, { throwIfNoEntry: false })?.isDirectory()
    )
  }
  function cwd(file, h) {
    if (!harnesses.includes(h)) throw Error('未知客户端')
    if (valid(choices[h])) return choices[h]
    if (
      originals.has(file) &&
      path.dirname(file) !== path.join(dir, 'discussions')
    ) {
      const base = path.dirname(file)
      if (valid(base)) {
        let d = base
        while (path.dirname(d) !== d) {
          if (fs.existsSync(path.join(d, '.git'))) return d
          d = path.dirname(d)
        }
        return base
      }
    }
    return valid(last[h]) ? last[h] : app.getPath('home')
  }
  function selected(file, h, sid) {
    const item = history.get(h)?.get(sid)
    return item && valid(item.project) ? item.project : cwd(file, h)
  }
  return {
    async claudeHistory(file, all, h = 'claude', options = {}) {
      const result = await readHistory(
        cwd(file, h),
        all === true,
        config.files[h].home,
        h,
        options,
      )
      if (!result) return
      const visible =
        options.offset && history.has(h) ? history.get(h) : new Map()
      for (const row of result.rows) visible.set(row.id, row)
      history.set(h, visible)
      return result
    },
    async claudeInfo(file, h = 'claude', sid = '') {
      const folder = selected(file, h, sid)
      const { cli } = config.files[h]
      const state =
        h === 'claude'
          ? config.session(folder, false)
          : { state: await codexStatus(), missing: [] }
      return {
        cwd: cwd(file, h),
        folder,
        found: !!cli,
        ...state,
        enabled: reviews.available(),
        dsh: fs.existsSync(
          path.join(
            process.env.LOCALAPPDATA,
            'Programs/DeepSeek Harness/DeepSeek Harness.exe',
          ),
        ),
      }
    },
    async claudeFolder(file, h = 'claude') {
      if (active || starting) return
      const r = await dialog.showOpenDialog(win, {
        properties: ['openDirectory'],
        defaultPath: cwd(file, h),
        title: '选择工作目录',
      })
      if (r.canceled) return
      choices[h] = r.filePaths[0]
      return choices[h]
    },
    async claudeStart(
      file,
      folder,
      resume,
      link,
      cols,
      rows,
      sessionId,
      h,
      temporaryService,
      expected,
    ) {
      if (
        active ||
        starting ||
        !harnesses.includes(h) ||
        folder !== selected(file, h, resume ? sessionId : '') ||
        !valid(folder)
      )
        throw Error('请重新确认工作目录')
      if (resume && history.get(h)?.get(sessionId)?.busy)
        throw Error('会话正在使用，请先结束并刷新')
      if (
        sessionId &&
        !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(sessionId)
      )
        throw Error('请填写完整会话 ID')
      const exe = config.files[h].cli,
        node = locate('node')
      if (!exe) throw Error('未找到客户端，请安装后重启 InkLeaf')
      if (!node) throw Error('请安装 Node.js 20 或更高版本')
      const plan =
        h === 'claude'
          ? config.session(folder, link === true)
          : { args: [], temp: [] }
      if (link && JSON.stringify(expected) !== JSON.stringify(plan.temp))
        throw Error('配置已变化，请重新检查本次加载内容')
      const args = plan.args
      const sourceId = resume ? sessionId : h === 'claude' ? randomUUID() : ''
      if (!resume && h === 'claude') args.push('--session-id', sourceId)
      if (resume)
        args.unshift(
          h === 'codex' ? 'resume' : '--resume',
          ...(sessionId ? [sessionId] : []),
        )
      starting = true
      try {
        const lease =
          plan.temp.includes('mcp') || temporaryService || reviews.available()
        const id = lease
          ? await reviews.acquire(h, plan.temp, {
              project: folder,
              id: sourceId,
            })
          : randomUUID()
        if (wc.isDestroyed()) throw Error('窗口已关闭')
        const p = require('node:child_process').fork(
          path.join(
            app.isPackaged ? process.resourcesPath : __dirname,
            'pty-host.cjs',
          ),
          [app.isPackaged ? 'packaged' : 'dev'],
          {
            execPath: node,
            execArgv: [],
            windowsHide: true,
            env: { ...process.env, INKLEAF_SESSION_ID: id },
            stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
          },
        )
        active = p
        p.on('message', (s) => {
          if (active === p) send('data', s)
        })
        p.on('exit', (code) => finish(p, p.stopping ? null : code))
        p.on('error', () => finish(p, 1))
        p.send(['start', exe, args, folder, dimension(cols), dimension(rows)])
        last[h] = folder
        delete choices[h]
        try {
          fs.writeFileSync(saved, JSON.stringify(last))
        } catch {
          log('WARN', '终端 · 目录记忆失败')
        }
        log('INFO', '终端 · ' + h + (resume ? ' 恢复会话' : ' 新建会话'))
      } catch (e) {
        if (active) stop()
        else reviews.release()
        throw e
      } finally {
        starting = false
      }
    },
    claudeResize(c, r) {
      if (active?.connected) active.send(['resize', dimension(c), dimension(r)])
    },
    claudeInput(s) {
      if (typeof s === 'string' && s.length <= 262144 && active?.connected)
        active.send(['write', s])
    },
    claudeStop: stop,
  }
}
function dimension(n) {
  return Number.isInteger(n) && n > 0 && n <= 1000 ? n : 40
}
