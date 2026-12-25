function claudePanel() {
  const panel = $('#claudePanel'),
    toggle = $('#aiToggle'),
    harness = $('#ccHarness'),
    box = $('#ccTerminal'),
    folder = $('#ccFolder'),
    status = $('#ccStatus'),
    link = $('#ccLink'),
    grip = $('#claudeGrip'),
    query = $('#ccQuery'),
    list = $('#ccList'),
    scope = $('#ccScope'),
    go = $('#ccGo'),
    service = $('#ccService')
  let linkedId, binding, pendingQuery
  let term,
    fit,
    active = false,
    loading = false,
    linked = false,
    info,
    file,
    mode = '',
    items = [],
    index = -1,
    serial = 0,
    scan = 0
  const known = (s) => ['已安装', '已复用', '可更新'].includes(s)
  const chosen = () => items[index]
  const sessionId = () =>
    chosen()?.id ||
    (/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(query.value.trim())
      ? query.value.trim()
      : '')
  function hide() {
    panel.classList.remove('expanded')
    panel.hidden = true
    toggle.classList.remove('on')
    toggle.setAttribute('aria-expanded', 'false')
  }
  function resize() {
    if (!panel.hidden && active && box.clientHeight > 40) fit.fit()
  }
  new ResizeObserver(resize).observe(box)
  grip.onpointerdown = (e) => grip.setPointerCapture(e.pointerId)
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId))
      document.body.style.setProperty(
        '--aiPreferred',
        Math.max(316, innerWidth - e.clientX) + 'px',
      )
  }
  grip.onpointerup = () => {
    cfg.claudeWidth = panel.offsetWidth
    schedule()
  }
  function show() {
    if (!panel.hidden) {
      term?.focus()
      return
    }
    toggle.classList.remove('attention')
    panel.hidden = false
    toggle.classList.add('on')
    toggle.setAttribute('aria-expanded', 'true')
    document.body.style.setProperty(
      '--aiPreferred',
      (cfg.claudeWidth || 560) + 'px',
    )
    if (active) {
      resize()
      term.focus()
      return
    }
    if (!harness.dataset.ready) {
      harness.value = cfg.harness === 'codex' ? 'codex' : 'claude'
      harness.dataset.ready = '1'
      call('claudeInfo', current?.path, harness.value).then((x) => {
        if (x.dsh) {
          const opt = new Option('DSH · 未适配', 'dsh')
          opt.disabled = true
          harness.add(opt)
        }
      })
    }
    home()
  }
  function state(on) {
    active = on
    $('#ccTools').hidden = !on
    if (!on) panel.classList.remove('expanded', 'attention')
    harness.disabled = on
    toggle.classList.toggle('live', on)
    $('#ccHome').hidden = on || !!mode
    $('#ccLaunch').hidden = $('#ccBack').hidden = on || !mode
    for (const elem of [box, $('#ccStop'), $('#ccCopies'), $('#ccLive')])
      elem.hidden = !on
  }
  function home() {
    mode = ''
    linkedId = null
    binding = null
    $('#ccBind').hidden = true
    info = null
    serial++
    scan++
    state(false)
    status.textContent = ''
    list.replaceChildren()
    items = []
    index = -1
    query.value = ''
  }
  toggle.onmousedown = (e) => e.preventDefault()
  toggle.onclick = () => (panel.hidden ? show() : hide())
  $('#ccHide').onclick = hide
  desktop.onFull((on) => {
    if (on) hide()
  })
  $('#ccBack').onclick = $('#ccCancel').onclick = home
  harness.onchange = () => {
    cfg.harness = harness.value
    schedule()
    if (mode) enter(mode, null, binding)
  }
  $('#ccNew').onclick = () => enter('new')
  $('#ccResume').onclick = () => enter('resume')
  $('#ccSetup').onclick = () => settings('reviewSettings')
  $('#prefs').addEventListener('close', () => {
    if (mode && !active && !panel.hidden) options()
  })
  async function options() {
    const id = ++serial,
      h = harness.value,
      row = chosen()
    go.disabled = true
    info = null
    try {
      const x = await call('claudeInfo', file, h, sessionId())
      if (serial !== id) return
      info = x
      folder.textContent = folder.title = x.folder
      const dir = $('#ccSearchDir')
      dir.textContent = dir.title = x.cwd
      dir.hidden = scope.value !== 'project'
      $('#ccDirText').textContent =
        mode === 'new'
          ? '工作目录'
          : row && row.project !== x.folder
            ? '替代目录'
            : sessionId()
              ? '启动目录'
              : '原生列表目录'
      $('#ccDir').hidden =
        mode === 'resume' &&
        (!row ? scope.value === 'project' : row.project === x.folder)
      if (mode === 'resume' && row && row.project === x.folder)
        go.title = '在原目录恢复 · ' + x.folder
      else go.title = ''
      const labels = { mcp: 'MCP', skill: '审阅 Skill', writing: '写作 Skill' }
      const missing = x.missing.map((k) => labels[k])
      const parts = Object.keys(labels)
      const available = parts
        .filter((k) => known(x.state[k]))
        .map((k) => labels[k])
      const updates = parts
        .filter((k) => x.state[k] === '可更新')
        .map((k) => labels[k])
      const installed = known(x.state.mcp)
      const conflict = parts.some((k) => x.state[k] === '同名冲突')
      const failed =
        x.state.ready === false ||
        parts.some((k) => !x.state[k] || x.state[k] === '检查失败')
      const allow =
        x.found && !conflict && !failed && !x.conflict && missing.length > 0
      const complete =
        installed && known(x.state.skill) && known(x.state.writing)
      $('#ccLinkLabel').hidden = !allow
      $('#ccLinkLabel span').textContent = allow
        ? '临时加载 InkLeaf ' + (available.length ? missing.join('、') : '插件')
        : ''
      link.checked = !!allow && cfg.claudeTemp !== false
      $('#ccServiceLabel').hidden = x.enabled || !installed
      service.checked = !x.enabled && installed && cfg[h + 'Service'] !== false
      folder.disabled = !!row && row.project === x.folder
      const notes = []
      if (conflict) notes.push('InkLeaf 插件存在同名冲突，请在设置中检查。')
      else if (failed || x.conflict)
        notes.push('无法确认 InkLeaf 插件状态，请在设置中重新检测。')
      else {
        if (complete) notes.push('已安装 InkLeaf 插件。')
        else if (available.length)
          notes.push(
            '已安装 InkLeaf ' + available.join('、') + '，建议安装完整插件。',
          )
        else notes.push('可在设置中安装 InkLeaf 插件。')
        if (installed)
          notes.push(
            x.enabled ? '本地协作服务已开启。' : '本地协作服务已关闭。',
          )
        if (updates.length) notes.push(updates.join('、') + ' 可更新。')
      }
      $('#ccAccess').hidden = !allow && (x.enabled || !installed)
      $('#ccNote').textContent = notes.join(' ')
      $('#ccSetup').hidden = complete && !x.conflict && !updates.length
      $('#ccBind').disabled = !row
      $('#ccNative').hidden = mode !== 'resume' || !sessionId()
      go.textContent =
        mode === 'new' ? '启动会话' : sessionId() ? '恢复会话' : '打开原生列表'
      const missingSource =
        !!linkedId && query.value === linkedId && row?.id !== linkedId
      status.textContent = missingSource
        ? '未找到原会话，请检查目录或手动选择。'
        : !x.found
          ? '未找到客户端，请检查安装。'
          : row?.busy
            ? '该会话可能正在运行，请先在原窗口结束。'
            : row && row.project !== x.folder && !row.relocated
              ? '原目录不可用，请重新选择工作目录。'
              : ''
      go.disabled =
        missingSource ||
        !x.found ||
        !!row?.busy ||
        (row && row.project !== x.folder && !row.relocated)
    } catch (e) {
      status.textContent = e.message
    }
  }
  link.onchange = () => {
    cfg.claudeTemp = link.checked
    schedule()
  }
  service.onchange = () => {
    cfg[harness.value + 'Service'] = service.checked
    schedule()
  }
  async function enter(next, source, draft) {
    home()
    binding = draft
    $('#ccBind').hidden = !draft
    file = current?.path
    mode = next
    state(false)
    $('#ccTitle').textContent = mode === 'new' ? '新建会话' : '恢复会话'
    $('#ccHistory').hidden = mode !== 'resume'
    if (mode === 'resume') {
      scope.value = cfg[harness.value + 'Scope'] === 'all' ? 'all' : 'project'
      if (source) {
        scope.value = 'all'
        linkedId = source.id
        query.value = source.id || source.project
      }
      query.focus()
      await refresh()
    } else options()
  }
  $('#ccSearchDir').onclick = async () => {
    if (await call('claudeFolder', file, harness.value)) refresh()
  }
  folder.onclick = async () => {
    if (await call('claudeFolder', file, harness.value)) {
      if (chosen() && chosen().project !== info?.folder)
        chosen().relocated = true
      else if (mode === 'resume') return refresh()
      options()
    }
  }
  function select(i) {
    index = i
    ;[...list.querySelectorAll('.ccRecord')].forEach((b, n) =>
      b.setAttribute('aria-selected', n === index),
    )
    list.querySelectorAll('.ccRecord')[i]?.scrollIntoView({ block: 'nearest' })
    return options()
  }
  function renderRows(offset) {
    let group = [...list.querySelectorAll('.ccGroup')].at(-1)?.textContent
    const date = new Date()
    const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
    for (let i = offset; i < items.length; i++) {
      const x = items[i]
      const t = new Date(x.time),
        age =
          (day - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) /
          86400000
      const label =
        age <= 0 ? '今天' : age === 1 ? '昨天' : age < 7 ? '最近七天' : '更早'
      if (group !== label) {
        group = label
        el('div', list, 'ccGroup', label)
      }
      const r = el('div', list, 'ccRecord')
      r.setAttribute('role', 'option')
      const b = el('button', r)
      el('strong', b, '', x.title)
      el('small', b, '', x.project).title = x.project
      el('small', b, '', x.id.slice(0, 8) + '…').title = x.id
      el(
        'small',
        b,
        '',
        new Date(x.time).toLocaleString() + (x.busy ? ' · 使用中' : ''),
      )
      b.onclick = () => select(i)
      b.ondblclick = async () => {
        await select(i)
        if (chosen() === x && !go.disabled) go.click()
      }
      const c = el('button', r, '', '复制 ID')
      c.onclick = async () => {
        await call('copy', x.id)
        notice('已复制会话 ID')
      }
    }
    if (!items.length)
      el(
        'p',
        list,
        '',
        sessionId()
          ? '可按完整 ID 恢复。'
          : '未找到会话，可调整搜索范围或打开原生列表。',
      )
  }
  async function refresh({ append = false, reload = true } = {}) {
    const token = ++scan
    const offset = append ? items.length : 0
    const more = $('#ccMore')
    more.disabled = true
    if (!append) {
      serial++
      index = -1
      items = []
      $('#ccPages').hidden = true
      $('#ccSearchDir').hidden = scope.value !== 'project'
      $('#ccDir').hidden = true
      list.textContent = '正在读取历史…'
      go.disabled = true
      info = null
    }
    try {
      const result = await call(
        'claudeHistory',
        file,
        scope.value === 'all',
        harness.value,
        { query: query.value, offset, refresh: reload },
      )
      if (token !== scan || !result) return
      items.push(...result.rows)
      if (!append) list.replaceChildren()
      renderRows(offset)
      $('#ccPages').hidden = !items.length
      $('#ccRange').textContent = result.more
        ? '已显示 ' + items.length + ' 条'
        : '共 ' + items.length + ' 条'
      more.hidden = !result.more
      if (!append) await select(items.length ? 0 : -1)
    } catch {
      if (token !== scan) return
      if (append) notice('加载历史会话失败，请重试')
      else {
        list.textContent = '读取失败，请刷新或打开原生列表。'
        await select(-1)
      }
    } finally {
      if (token === scan) more.disabled = false
    }
  }
  $('#ccMore').onclick = () => refresh({ append: true, reload: false })
  scope.onchange = () => {
    cfg[harness.value + 'Scope'] = scope.value
    schedule()
    refresh()
  }
  $('#ccRefresh').onclick = () => refresh()
  $('#ccExpand').onclick = () => {
    panel.classList.toggle('expanded')
    term?.focus()
  }
  for (const [key, delta] of [
    ['Plus', 1],
    ['Minus', -1],
  ])
    $('#cc' + key).onclick = () => {
      if (!term) return
      cfg.terminalSize = Math.min(
        28,
        Math.max(10, term.options.fontSize + delta),
      )
      term.options.fontSize = cfg.terminalSize
      resize()
      schedule()
      term.focus()
    }
  query.oninput = () => {
    pendingQuery = refresh({ reload: false })
  }
  $('#ccHistory').onkeydown = async (e) => {
    if (e.isComposing) return
    if (['ArrowDown', 'ArrowUp'].includes(e.key) && items.length) {
      e.preventDefault()
      select(
        Math.max(
          0,
          Math.min(items.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)),
        ),
      )
    } else if (e.key === 'Enter' && e.target === query) {
      e.preventDefault()
      const token = scan
      await pendingQuery
      if (token !== scan || mode !== 'resume') return
      const id = sessionId()
      if (!id) return
      if (!info) await options()
      if (id === sessionId() && mode === 'resume') go.click()
    }
  }
  function ended(msg) {
    term?.dispose()
    term = fit = null
    box.replaceChildren()
    home()
    status.textContent = msg
  }
  desktop.onClaude((kind, s) => {
    if (kind === 'data') term?.write(s)
    else if (kind === 'connected') {
      $('#ccLive').textContent = 'MCP 已连接'
      $('#ccLive').title = '已收到当前终端的 MCP 请求'
    } else ended('会话已结束' + (s == null ? '' : ' · 退出码 ' + s))
  })
  function script(name) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script')
      el.src = '../vendor/' + name + '.js'
      el.onload = resolve
      el.onerror = () => reject(Error('无法加载终端组件'))
      document.head.append(el)
    })
  }
  async function start(resume) {
    if (
      !info ||
      loading ||
      active ||
      (linkedId && query.value === linkedId && chosen()?.id !== linkedId)
    )
      return
    loading = true
    $('#ccBack').disabled = true
    try {
      const sid = sessionId()
      const h = harness.value
      const plan = info
      const temp = link.checked
      const keep = service.checked
      harness.disabled = true
      $('#ccLaunch').inert = true
      status.textContent = '正在启动客户端…'
      if (!window.Terminal) await script('xterm')
      if (!window.FitAddon) await script('addon-fit')
      term = new Terminal({
        fontSize: cfg.terminalSize || 14,
        fontFamily: 'Consolas, "Microsoft YaHei", monospace',
        cursorBlink: true,
        scrollback: 4000,
        theme: { background: '#16191f' },
      })
      fit = new FitAddon.FitAddon()
      term.loadAddon(fit)
      linked = h === 'claude' && temp
      state(true)
      term.open(box)
      fit.fit()
      term.onBell(() => {
        if (panel.hidden) {
          toggle.classList.add('attention')
          notice('AI 终端有新提醒')
        }
      })
      term.onData((s) => call('claudeInput', s))
      term.onResize(({ cols, rows }) => call('claudeResize', cols, rows))
      term.attachCustomKeyEventHandler((e) => {
        if (e.ctrlKey && e.key === 'c' && term.hasSelection()) {
          if (e.type === 'keydown')
            navigator.clipboard.writeText(term.getSelection())
          return false
        }
        return true
      })

      const enabled =
        (linked && plan.missing.includes('mcp')) ||
        ((plan.enabled || keep) && known(plan.state.mcp))
      $('#ccLive').textContent = enabled ? 'MCP 待连接' : '普通会话'
      $('#ccLive').title = plan.folder
      $('#ccReview').hidden = !(known(plan.state.skill) || linked)
      $('#ccWriting').hidden = !(known(plan.state.writing) || linked)
      await call(
        'claudeStart',
        file,
        plan.folder,
        resume,
        linked,
        term.cols,
        term.rows,
        resume ? sid : '',
        h,
        keep,
        plan.missing,
      )
      status.textContent = ''
      term?.focus()
    } catch (e) {
      ended(e.message)
    } finally {
      loading = false
      $('#ccBack').disabled = false
      $('#ccLaunch').inert = false
    }
  }
  $('#ccNative').onclick = async () => {
    query.value = ''
    await select(-1)
    if (!go.disabled) go.click()
  }
  $('#ccBind').onclick = async () => {
    const x = chosen()
    if (!binding || !x) return
    try {
      await call('discussionLink', binding, harness.value, x.id, x.project)
    } catch (e) {
      return notice(e.message)
    }
    binding = null
    $('#ccBind').hidden = true
    notice('已关联会话')
    renderNav()
  }
  go.onclick = () => start(mode === 'resume')
  $('#ccStop').onclick = () => {
    if (confirm('结束当前会话？正在运行的任务将中断。')) call('claudeStop')
  }
  return {
    show,
    resume(source) {
      show()
      if (active || loading) return notice('请先结束当前终端会话')
      if (!['codex', 'claude'].includes(source.harness)) return
      harness.value = source.harness
      enter('resume', source)
    },
    link(p) {
      show()
      if (active || loading) return notice('请先结束当前终端会话')
      enter('resume', null, p)
    },
    focus: () => term?.focus(),
    command(name) {
      const kind = name === 'review' ? 'skill' : 'writing'
      return (
        ((harness.dataset.ready ? harness.value : cfg.harness) === 'codex'
          ? '$inkleaf-'
          : linked && info?.missing.includes(kind)
            ? '/inkleaf:'
            : '/inkleaf-') + name
      )
    },
  }
}
