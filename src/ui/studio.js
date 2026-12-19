const studio = (() => {
  const box = $('#studio')
  function guard(fn) {
    return async (e) => {
      try {
        await fn(e)
      } catch (error) {
        if (box.open) {
          let msg = box.querySelector('.issue') || el('div', box, 'issue')
          msg.textContent = error.message
        } else notice(error)
      }
    }
  }
  function panel(title) {
    hideFind()
    box.replaceChildren()

    const bar = row(box)
    el('strong', bar, 'grow', title)
    button(bar, '×', () => box.close())
    const body = el('div', box, 'stack')
    if (!box.open) box.showModal()
    return body
  }
  const row = (p) => el('div', p, 'row')
  function button(parent, title, fn, cls = '') {
    const b = el('button', parent, cls, title)
    b.onclick = guard(fn)
    return b
  }
  function input(parent, placeholder, value = '', type = 'text') {
    const n = el('input', parent)
    n.type = type
    n.placeholder = placeholder
    n.value = value
    n.setAttribute('aria-label', placeholder)
    return n
  }
  function select(parent, items) {
    const menu = el('select', parent)
    for (const [key, label] of items) menu.add(new Option(label, key))
    return menu
  }
  function check(parent, label, yes = false) {
    const l = el('label', parent)
    const n = input(l, label, '', 'checkbox')
    n.checked = yes
    l.append(label)
    return n
  }
  function track(t, changed) {
    clearTimeout(t.recoveryTimer)
    if (!changed) {
      delete t.recoveryDue
      if (t.recoveryKey) call('recovery', t.recoveryKey, null).catch(notice)
      delete t.recoveryKey
      return
    }
    // Keep a maximum interval during continuous typing, without writing IME preedit.
    t.recoveryDue ??= Date.now() + 2000
    t.recoveryTimer = setTimeout(
      () => {
        delete t.recoveryDue
        if (!tabs.includes(t) || !hasDocument(t) || t.composing || !modified(t))
          return
        if (t.path && t.recoveryKey && t.recoveryKey !== t.path)
          call('recovery', t.recoveryKey, null).catch(notice)
        t.recoveryKey =
          t.path || t.recoveryKey || crypto.randomUUID() + '-' + t.name
        const text = documentValue(t)
        call('recovery', t.recoveryKey, text, t.language).catch(notice)
        if (t.path && !cfg.auto)
          call('snapshot', t.path, text, '自动备份').catch(notice)
      },
      Math.max(0, Math.min(350, t.recoveryDue - Date.now())),
    )
  }
  async function recover(show = false) {
    const list = await call('recoveries')
    $('#versionSettings').dataset.pending = String(list.length)
    if (!show) {
      if (list.length) notice('有未恢复的编辑，请打开「设置 → 本地版本与诊断」')
      return
    }
    const p = $('#recoveryList')
    if (!p) return
    p.replaceChildren()
    for (const item of list) {
      if (
        tabs.some(
          (t) =>
            hasDocument(t) &&
            documentValue(t) === item.text &&
            t.path === item.p,
        )
      ) {
        await call('dismissRecovery', item.id)
        continue
      }
      const r = row(p)
      el(
        'span',
        r,
        'grow',
        item.p + ' · ' + new Date(item.time).toLocaleString(),
      )
      const done = async () => {
        await call('dismissRecovery', item.id)
        r.remove()
        if (!p.children.length) p.textContent = '没有待恢复的草稿'
      }
      button(r, '恢复', async () => {
        await create({
          language: item.language,
          name: '恢复 - ' + basename(item.p),
          text: item.text,
        })
        current.savedText = ''
        dirty(current)
        await done()
        $('#prefs').close()
      })
      button(r, '丢弃', () => {
        if (confirm('永久丢弃这份恢复草稿？')) return done()
      })
    }
    if (!p.children.length) p.textContent = '没有待恢复的草稿'
  }
  function validate(t, text) {
    if (
      !tabs.includes(t) ||
      !hasDocument(t) ||
      t.pages ||
      t.saving ||
      t.composing ||
      t.reloading ||
      documentValue(t) !== text
    )
      throw Error('文档状态已变化，请重试')
  }
  function edit(t, text, next) {
    validate(t, text)
    if (next === text) return
    const old = t.mode
    if (!usesSource(t) || t.reading) setMode(t, 'source', false)
    t.sourceView.replaceMatches([{ from: 0, to: text.length, insert: next }])
    if (t.mode !== old) setMode(t, old, false)
    dirty(t)
  }
  async function baselines(t) {
    const file = t.path
    let error = ''
    const [list, head, disk] = await Promise.all([
      t.pages ? [] : call('snapshots', file),
      call('gitBase', file, 'HEAD', t.page).catch((e) => {
        error = e.message.split('Error: ').pop()
      }),
      t.pages
        ? undefined
        : call('diskText', file)
            .then(normalizeText)
            .catch(() => undefined),
    ])
    const items = [
      ...(disk != null ? [['disk', '磁盘内容', false, '当前版本']] : []),
      ...list.map((r) => [
        r.id,
        new Date(r.time).toLocaleString() + ' · ' + r.reason,
        false,
        '本地历史',
      ]),
    ]
    if (head) {
      const h = head.latest
      items.push(
        [
          'HEAD',
          h
            ? '上次提交 · ' +
              h.id.slice(0, 7) +
              ' · ' +
              h.date +
              ' · ' +
              h.title
            : '上次提交 · 无此文件',
          false,
          'Git',
        ],
        ['index', '暂存区', head.conflict, 'Git'],
        ...head.history.map((v) => [
          v.id,
          v.date + ' · ' + v.id.slice(0, 7) + ' · ' + v.title,
          false,
          'Git',
        ]),
      )
    }
    const preferred =
      t.external && disk != null
        ? 'disk'
        : head
          ? 'HEAD'
          : list[0]?.id || 'disk'
    async function get(id) {
      if (id === 'disk') return disk
      if (id.endsWith('.snap'))
        return normalizeText(await call('versionText', id))
      const base =
        id === 'HEAD' ? head : await call('gitBase', file, id, t.page)
      if (!base) throw Error(error)
      if (base.missing && id !== 'HEAD') throw Error('此版本没有该文件')
      return normalizeText(base.text)
    }
    return {
      items,
      preferred,
      get,
      error:
        !head && !list.length
          ? disk != null
            ? '暂无历史版本 · 与磁盘内容一致'
            : error
          : '',
    }
  }
  function fill(menu, items) {
    menu.replaceChildren()
    let group
    for (const [key, title, disabled, label = '版本'] of items) {
      if (group?.label !== label) {
        group = el('optgroup', menu)
        group.label = label
      }
      const option = new Option(title, key)
      option.disabled = !!disabled
      group.append(option)
    }
  }
  let versionRequest = 0
  async function settingsPanel() {
    const serial = ++versionRequest
    const prefs = await call('versionOptions')
    if (serial !== versionRequest) return
    const p = $('#versionFields')
    p.replaceChildren()
    el('strong', p, '', '本地版本')
    const enabled = check(p, '自动保留本地版本', prefs.enabled)
    const fields = {}
    for (const [k, label] of Object.entries({
      minutes: '自动备份间隔（分钟）',
      days: '保留天数',
      count: '每个文件最多保留版本数',
      mb: '历史容量上限（MiB）',
    })) {
      const r = row(p)
      el('span', r, 'grow', label)
      fields[k] = input(r, label, prefs[k], 'number')
      fields[k].min = 1
    }
    for (const [k, label] of [
      ['exclude', '不创建版本及恢复草稿的文件或目录（每行一个绝对路径）'],
      ['ignore', '排除规则（每行一个，支持 .gitignore 语法）'],
    ]) {
      if (k === 'ignore') el('strong', p, '', '跨文件搜索')
      el('span', p, '', label)
      fields[k] = el('textarea', p)
      fields[k].value = prefs[k]
    }
    const r = row(p)
    p.insertBefore(r, enabled.parentElement)
    el('span', r, 'grow', '占用 ' + (prefs.bytes / 1048576).toFixed(2) + ' MiB')
    const scope = select(r, [
      ['file', '当前文件'],
      ['week', '7 天以前'],
      ['month', '30 天以前'],
      ['all', '所有历史'],
    ])
    button(r, '清理历史', async () => {
      const k = scope.value
      if (k === 'file' && !current?.path) throw Error('请选择已保存文件')
      if (confirm('确认删除所选版本？此操作不可撤销。')) {
        await call(
          'clearVersions',
          k === 'file' ? current.path : null,
          Date.now() - ({ week: 7, month: 30 }[k] || 0) * 86400000,
        )
        await settingsPanel()
      }
    })
    el('strong', p, '', '恢复与诊断')
    const extra = row(p)
    const recovery = el('div', p)
    recovery.id = 'recoveryList'
    recover(true).catch(notice)
    button(extra, '打开日志目录', () => call('diagnostics', 'logs'))
    button(extra, '导出诊断信息', async () => {
      if (await call('diagnostics', 'export')) notice('已导出诊断信息')
    })
    const report = el('pre', p)
    report.hidden = true
    button(extra, '查看诊断', async () => {
      const data = await call('metrics')
      report.hidden = false
      report.textContent =
        '标签页 ' +
        tabs.length +
        ' · 工作集 ' +
        Math.round(data.reduce((n, m) => n + m[1], 0) / 1024) +
        ' MiB\n' +
        data
          .map(([type, n]) => type + ' ' + Math.round(n / 1024) + ' MiB')
          .join('\n')
    })
    const saved = el('small', p)
    async function saveSettings() {
      if (!enabled.isConnected) return
      const next = { enabled: enabled.checked }
      for (const [key, n] of Object.entries(fields)) {
        if (n.type === 'number' && (!n.value || !n.validity.valid)) {
          n.value = prefs[key]
        }
        next[key] = n.type === 'number' ? Number(n.value) : n.value
      }
      try {
        await call('versionOptions', next)
        Object.assign(prefs, next)
        saved.textContent = '已保存'
      } catch (e) {
        saved.textContent = e.message
      }
    }
    for (const control of [enabled, ...Object.values(fields)])
      control.onchange = saveSettings
  }
  return {
    baselines,
    fill,
    settingsPanel,
    box,
    panel,
    button,
    input,
    select,
    check,
    row,
    guard,

    edit,
    validate,
    track,
    recover,
  }
})()
