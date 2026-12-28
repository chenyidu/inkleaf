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
  let interval = 300000
  function backupPolicy(options) {
    interval = options.enabled ? options.minutes * 60000 : 0
    for (const t of tabs) {
      const scheduled = t.backupTimer
      clearTimeout(scheduled)
      delete t.backupTimer
      if (scheduled || t.dirty) scheduleBackup(t)
    }
  }
  function scheduleBackup(t) {
    if (!t.path || !interval || t.backupTimer || t.pages) return
    const path = t.path
    t.backupTimer = setTimeout(
      function run() {
        delete t.backupTimer
        if (!tabs.includes(t) || !hasDocument(t) || t.path !== path) return
        if (t.composing || pendingRestore(t) || t.reloading || t.saving) {
          t.backupTimer = setTimeout(run, 2000)
          return
        }
        call('snapshot', path, documentValue(t)).catch(notice)
      },
      Math.min(interval, 2147483647),
    )
  }
  function track(t, changed) {
    if (changed) scheduleBackup(t)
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
      },
      Math.max(0, Math.min(350, t.recoveryDue - Date.now())),
    )
  }
  async function recover(show = false) {
    const list = await call('recoveries')
    $('#versionSettings').dataset.pending = String(list.length)
    if (!show) {
      if (list.length) notice('有未恢复的编辑，请打开「设置 → 本地备份」')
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
        call('restored', true).catch(() => {})
        $('#prefs').close()
      })
      button(r, '丢弃', async () => {
        if (await confirmRemoval('永久丢弃这份恢复草稿？')) return done()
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
  function versionTime(time) {
    const d = new Date(time),
      pad = (n) => String(n).padStart(2, '0')
    return (
      (d.getFullYear() === new Date().getFullYear()
        ? ''
        : d.getFullYear() + '-') +
      pad(d.getMonth() + 1) +
      '-' +
      pad(d.getDate()) +
      ' ' +
      pad(d.getHours()) +
      ':' +
      pad(d.getMinutes())
    )
  }
  function appendHistory(items, list, commits) {
    const history = list.map((r) => ({
      ...r,
      source:
        r.description === 'Agent 修改前'
          ? 'Agent 基线'
          : r.manual
            ? '手动创建'
            : '自动备份',
    }))
    history.push(...commits)
    for (const r of history.sort((a, b) => b.time - a.time)) {
      const when = versionTime(r.time)
      items.push([
        r.id,
        [when, r.source, r.description].filter(Boolean).join(' · '),
        r.same || r.unavailable || r.paged,
        r.source,
        { ...r, when },
      ])
    }
  }
  async function baselines(t, live) {
    const file = t.path
    let error = ''
    const [list, head, disk] = await Promise.all([
      call('snapshots', file, t.pages ? undefined : live),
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
      ...(disk != null && disk !== live
        ? [
            [
              'disk',
              t.external || disk !== t.savedText
                ? '外部修改版本'
                : '上次保存版本',
              false,
              '文档',
            ],
          ]
        : []),
    ]
    const history = []
    if (head) {
      if (head.stagedChange) items.push(['index', '暂存版本', false, 'Git'])
      for (const v of head.missing
        ? head.history
        : [head.latest, ...head.history]) {
        if (v)
          history.push({
            id: v === head.latest ? 'HEAD' : v.id,
            commit: v.id,
            time: Date.parse(v.date),
            source: 'Git',
            description: v.id.slice(0, 7) + ' · ' + v.title,
          })
      }
    }
    appendHistory(items, t.pages ? list.filter((r) => r.paged) : list, history)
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
    return { items, get, error }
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
  function confirmRemoval(message, action = '确认删除') {
    const dialog = $('#confirmRemoval')
    dialog.querySelector('h3').textContent = action
    dialog.querySelector('[value="remove"]').textContent = action
    dialog.returnValue = ''
    dialog.querySelector('p').textContent = message
    return new Promise((resolve) => {
      dialog.onclose = () => resolve(dialog.returnValue === 'remove')
      dialog.showModal()
    })
  }
  const sizeOf = (n) =>
    n < 1024
      ? n + ' B'
      : n < 1048576
        ? (n / 1024).toFixed(1) + ' KiB'
        : (n / 1048576).toFixed(2) + ' MiB'
  function spaceUsage(node, prefs) {
    node.replaceChildren()
    const chart = el('div', node, 'spaceChart')
    for (const [key, label] of Object.entries({
      auto: '自动备份',
      manual: '手动版本',
      draft: '恢复草稿',
    })) {
      const [count, bytes] = prefs.usage[key]
      const piece = el('i', chart)
      piece.style.flexGrow = bytes / (prefs.bytes || 1)
      el(
        'small',
        node,
        '',
        label +
          ' ' +
          count +
          ' 份 · ' +
          sizeOf(bytes) +
          (key === 'auto' ? ' / ' + prefs.mb + ' MiB' : ''),
      )
    }
  }
  function backupPicker(parent, bar, usage, chart) {
    const picker = el('div', parent, 'backupPicker')
    bar.after(picker)
    picker.hidden = true
    const open = button(bar, '清理备份', async () => {
      picker.hidden = !picker.hidden
      open.setAttribute('aria-expanded', String(!picker.hidden))
      if (picker.hidden) return
      collapsed.clear()
      records.clear()
      selected.clear()
      render()
      open.disabled = true
      try {
        let cursor
        do {
          const { items, next } = await call('backupPage', cursor)
          if (!picker.isConnected || !$('#prefs').open) return
          for (const item of items) records.set(item.id, item)
          cursor = next
          summary.textContent = '正在读取 ' + records.size + ' 份备份…'
        } while (cursor)
        render()
      } catch (e) {
        summary.textContent = e.message
      } finally {
        open.disabled = false
      }
    })
    open.setAttribute('aria-expanded', 'false')
    const filters = row(picker),
      search = input(filters, '搜索文件名或路径', '', 'search')
    const file = check(filters, '当前文件')
    file.disabled = !current?.path
    const type = select(filters, [
      ['all', '全部类型'],
      ['auto', '自动备份'],
      ['manual', '手动备份'],
    ])
    type.ariaLabel = '备份类型'
    const age = select(filters, [
      ['0', '全部时间'],
      ['7', '7 天以前'],
      ['30', '30 天以前'],
      ['90', '90 天以前'],
      ['range', '指定日期'],
    ])
    age.ariaLabel = '备份时间'
    const sort = select(filters, [
      ['time', '最近备份'],
      ['size', '占用空间'],
      ['count', '版本数量'],
      ['name', '文件名'],
    ])
    sort.ariaLabel = '文件排序'
    const dates = row(picker),
      from = input(dates, '起始日期', '', 'date')
    el('span', dates, '', '至')
    const to = input(dates, '截止日期', '', 'date')
    const controls = row(picker),
      summary = el('span', controls, 'grow')
    const records = new Map(),
      selected = new Set()
    const locked = (id) => tabs.some((t) => t.batch?.revision === id)
    let matches = [],
      limit = 50
    const all = button(controls, '全选匹配项', () => {
      if (all.textContent === '取消全选') selected.clear()
      else
        for (const item of matches) if (!locked(item.id)) selected.add(item.id)
      render()
    })
    const remove = button(
      controls,
      '删除所选',
      async () => {
        const ids = [...selected]
        if (!ids.length) return
        const manual = ids.filter((id) => records.get(id).manual).length
        const detail =
          ids.length === 1
            ? '「' + basename(records.get(ids[0]).p) + '」的'
            : ''
        if (
          !(await confirmRemoval(
            '将永久删除' +
              detail +
              ids.length +
              ' 份备份（手动 ' +
              manual +
              ' 份，自动 ' +
              (ids.length - manual) +
              ' 份）。此操作无法撤销。',
          ))
        )
          return
        if (!picker.isConnected || ids.some(locked)) return
        try {
          remove.disabled = true
          const count = await call('removeBackups', ids)
          for (const id of ids) records.delete(id)
          selected.clear()
          render()
          summary.textContent =
            '已删除 ' + count + ' 份 · ' + summary.textContent
          const fresh = await call('versionOptions')
          usage.textContent = '占用 ' + sizeOf(fresh.bytes)
          spaceUsage(chart, fresh)
          for (const tab of tabs) {
            const r = tab.review
            if (r?.options.some(([key]) => ids.includes(key)))
              await loadReview(tab, r.revision)
          }
        } catch (e) {
          summary.textContent = e.message
        }
      },
      'danger',
    )
    const list = el('div', picker, 'backupRows')
    const more = button(picker, '加载更多', () => {
      limit += 50
      render()
    })
    function update() {
      const n = matches.filter((x) => !locked(x.id)).length
      all.disabled = !n
      all.textContent = n && selected.size === n ? '取消全选' : '全选匹配项'
      summary.textContent =
        matches.length +
        ' 份 · 已选 ' +
        selected.size +
        ' 份' +
        (selected.size
          ? ' · 预计释放 ' +
            sizeOf([...selected].reduce((s, id) => s + records.get(id).size, 0))
          : '')
      remove.disabled = !selected.size
    }
    const collapsed = new Map()
    function render() {
      dates.hidden = age.value !== 'range'
      const start =
        !dates.hidden && from.value
          ? new Date(from.value + 'T00:00:00').getTime()
          : 0
      const end = dates.hidden
        ? Date.now() - Number(age.value) * 86400000
        : to.value
          ? new Date(to.value + 'T23:59:59.999').getTime()
          : Infinity
      const term = search.value.trim().toLowerCase()
      matches = [...records.values()].filter(
        (x) =>
          x.time >= start &&
          x.time <= end &&
          (type.value === 'all' || x.manual === (type.value === 'manual')) &&
          (!file.checked ||
            x.p.toLowerCase() === current.path?.toLowerCase()) &&
          x.p.toLowerCase().includes(term),
      )
      list.replaceChildren()
      const groups = new Map()
      for (const item of matches) {
        const key = item.p + item.state
        if (!groups.has(key))
          groups.set(key, {
            key,
            name: item.p,
            time: item.time,
            size: 0,
            count: 0,
            rows: [],
          })
        const g = groups.get(key)
        g.rows.push(item)
        g.size += item.size
        g.count++
      }
      const sorted = [...groups.values()].sort((a, b) =>
        sort.value === 'name'
          ? a.name.localeCompare(b.name)
          : b[sort.value] - a[sort.value],
      )
      for (const g of sorted.slice(0, limit)) {
        const group = el('details', list)
        group.open =
          collapsed.get(g.key) ?? (sorted.length <= 3 || !!term || file.checked)
        group.ontoggle = () => {
          if (!group.isConnected) return
          collapsed.set(g.key, group.open)
        }
        const head = el('summary', group)
        const first = g.rows[0]
        head.textContent = [
          basename(g.name),
          first.state,
          g.count + ' 份',
          sizeOf(g.size),
          versionTime(g.time),
        ].join(' · ')
        head.title = g.name
        const info = el('div', group, 'row')
        el('small', info, 'grow', g.name).title = g.name
        if (first.state === '正常') {
          const toggle = button(
            info,
            first.auto ? '暂停自动备份' : '允许自动备份',
            async () => {
              const yes = await call('backupFile', g.name, !first.auto)
              for (const rec of records.values())
                if (rec.p === g.name) rec.auto = yes
              toggle.textContent = yes ? '暂停自动备份' : '允许自动备份'
              if (current.path === g.name) $('#currentAutoBackup').checked = yes
            },
          )
        }
        for (const item of g.rows) {
          const { id, p, description, time, manual, size } = item
          const label = el('label', group)
          const box = input(label, basename(p), '', 'checkbox')
          box.disabled = locked(id)
          box.checked = selected.has(id)
          box.onchange = () => {
            if (box.checked) selected.add(id)
            else selected.delete(id)
            update()
          }
          const name = el(
            'span',
            label,
            '',
            basename(p) + (description ? ' · ' + description : ''),
          )
          el('small', name, '', p)
          el(
            'time',
            label,
            '',
            (manual ? '手动' : '自动') +
              ' · ' +
              new Date(time).toLocaleString() +
              ' · ' +
              Math.ceil(size / 1024) +
              ' KB',
          )
          label.title = box.disabled ? '请先完成此版本的恢复操作' : p
        }
      }
      if (!matches.length)
        list.textContent =
          start > end ? '起始日期不能晚于截止日期' : '没有匹配的备份'
      more.hidden = limit >= sorted.length
      update()
    }
    for (const control of [type, age, from, to, search, file, sort])
      control.oninput = () => {
        selected.clear()
        limit = 50
        list.scrollTop = 0
        render()
      }
  }
  async function settingsPanel() {
    const serial = ++versionRequest
    const prefs = await call('versionOptions')
    if (serial !== versionRequest) return
    const p = $('#versionFields')
    p.replaceChildren()
    const enabled = check(
      p,
      '自动备份（手动版本不受自动清理限制）',
      prefs.enabled,
    )
    const fields = {}
    for (const [k, label] of Object.entries({
      minutes: '自动备份间隔（分钟）',
      days: '保留天数',
      count: '每个文件最多保留自动备份数',
      mb: '自动备份容量上限（MiB）',
    })) {
      const r = row(p)
      el('span', r, 'grow', label)
      fields[k] = input(r, label, prefs[k], 'number')
      fields[k].min = 1
    }
    const label = '不创建版本及恢复草稿的文件或目录（每行一个绝对路径）'
    el('span', p, '', label)
    fields.exclude = el('textarea', p)
    fields.exclude.setAttribute('aria-label', label)
    fields.exclude.value = prefs.exclude
    const r = row(p)
    p.insertBefore(r, enabled.parentElement)
    const usage = el('span', r, 'grow', '占用 ' + sizeOf(prefs.bytes))
    const chart = el('div', p, 'spaceUsage')
    spaceUsage(chart, prefs)
    r.before(chart)
    backupPicker(p, r, usage, chart)
    if (current.path) {
      const path = current.path
      const allow = check(
        p,
        '允许自动备份当前文件 · ' + basename(path),
        await call('backupFile', path),
      )
      allow.id = 'currentAutoBackup'
      allow.onchange = guard(async () => {
        allow.checked = await call('backupFile', path, allow.checked)
        if (r.querySelector('button').ariaExpanded === 'true')
          r.querySelector('button').click()
      })
    }
    el('strong', p, '', '异常退出恢复')
    const diagnostics = $('#diagnosticFields')
    diagnostics.replaceChildren()
    const cache = row(diagnostics)
    const cacheSize = el('span', cache, 'grow', '缓存占用计算中…')
    const clear = button(cache, '清理缓存', async () => {
      clear.disabled = true
      try {
        reflectCache(await call('cacheSettings', 'clear'))
        notice('已清理网页缓存，使用中的缓存将在下次启动时清理')
      } finally {
        clear.disabled = false
      }
    })
    const cacheHelp = el('small', diagnostics)
    function reflectCache({ bytes, pending }) {
      const size =
        bytes >= 1048576
          ? (bytes / 1048576).toFixed(1) + ' MiB'
          : Math.ceil(bytes / 1024) + ' KiB'
      cacheSize.textContent = '缓存占用 ' + size
      cacheHelp.textContent = pending
        ? '使用中的缓存将在下次启动时清理。'
        : '仅清理可重新生成的缓存，保留文档、批注、会话和本地版本。'
    }
    clear.disabled = true
    call('cacheSettings', 'status')
      .then(reflectCache)
      .catch(() => {
        cacheSize.textContent = '无法读取缓存占用'
      })
      .finally(() => {
        clear.disabled = false
      })
    const extra = row(diagnostics)
    const recovery = el('div', p)
    recovery.id = 'recoveryList'
    recover(true).catch(notice)
    button(extra, '打开日志目录', () => settingsAction('diagnostics', 'logs'))
    button(extra, '导出诊断信息', async () => {
      if (await settingsAction('diagnostics', 'export'))
        notice('已导出诊断信息')
    })
    const report = el('pre', diagnostics)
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
    const tools = row(diagnostics)
    const level = select(
      el('label', tools, '', '日志级别'),
      ['DEBUG', 'INFO', 'WARN', 'ERROR'].map((v) => [v, v]),
    )
    level.setAttribute('aria-label', '日志级别')
    const tail = el('pre', diagnostics, 'logTail')
    tail.hidden = true
    const hint = el('small', diagnostics)
    function reflect(state) {
      level.value = state.level
      hint.textContent = state.failure
        ? '日志写入失败 · ' + state.failure
        : '保留最近 14 天，每个文件最多 10 MB。仅记录操作和结果。'
    }
    level.onchange = guard(async () => {
      try {
        reflect(await call('logSettings', 'level', level.value))
      } catch (e) {
        reflect(await call('logSettings', 'status'))
        throw e
      }
    })
    async function showLogs() {
      const state = await call('logSettings', 'view')
      reflect(state)
      tail.textContent = state.text || '暂无日志'
      tail.hidden = false
      tail.scrollTop = tail.scrollHeight
      view.textContent = '刷新日志'
      hide.hidden = false
    }
    const view = button(tools, '查看日志', showLogs)
    const hide = button(tools, '收起', () => {
      tail.hidden = hide.hidden = true
      view.textContent = '查看日志'
    })
    hide.hidden = true
    button(tools, '清理日志', async () => {
      if (
        !(await confirmRemoval(
          '删除 InkLeaf 的全部运行日志？不会清理文档、备份或批注。',
          '清理日志',
        ))
      )
        return
      reflect(await call('logSettings', 'clear'))
      if (!tail.hidden) await showLogs()
      notice('已清理运行日志')
    })
    reflect(await call('logSettings', 'status'))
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
        spaceUsage(chart, await call('versionOptions', next))
        backupPolicy(next)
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
    appendHistory,
    versionTime,
    confirmRemoval,
    backupPolicy,
    scheduleBackup,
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
