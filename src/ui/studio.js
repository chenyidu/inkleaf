const studio = (() => {
  const box = $('#studio'),
    actions = []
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
  function panel(title, small = false) {
    box.replaceChildren()
    box.classList.toggle('compact', small)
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
    if (!list.length) {
      if (show) {
        box.close()
        notice('没有待恢复的草稿')
      }
      return
    }
    if (!show) {
      notice('有未恢复的编辑，请打开「文档工具 → 恢复草稿」')
      actions.unshift(['恢复草稿', () => recover(true)])
      return
    }
    const p = panel('异常退出 · 恢复为新草稿')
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
        if (!p.children.length) box.close()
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
      })
      button(r, '丢弃', () => {
        if (confirm('永久丢弃这份恢复草稿？')) return done()
      })
    }
    if (!p.children.length) box.close()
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
  async function history() {
    const t = current,
      base = documentValue(t),
      file = t.path
    const list = await call('snapshots', file)
    let disk
    try {
      disk = normalizeText(await call('diskText', file))
    } catch {}
    const items = [
      ['now', '当前正文'],
      ...(disk != null ? [['disk', '磁盘内容']] : []),
      ...list.map((r) => [
        r.id,
        new Date(r.time).toLocaleString() + ' · ' + r.reason,
      ]),
    ]
    const p = panel('本地版本 · ' + name(t))
    const tools = row(p)
    button(tools, '创建版本', async () => {
      if (!(await call('snapshot', file, base, '手动')))
        throw Error('请检查备份设置和排除路径')
      await history()
    })
    button(tools, '另存当前正文', () => {
      box.close()
      return save(t, true)
    })
    if (t.external) {
      button(tools, '使用磁盘内容', async () => {
        if (!confirm('放弃当前编辑，使用磁盘内容？')) return
        await call('snapshot', file, base, '重新加载前')
        const data = await call('checkDisk', file, t.page)
        validate(t, base)
        if (!data || data.pages || normalizeText(data.text) !== disk)
          throw Error('磁盘已变更，请重新对比')
        applyDisk(t, data)
        t.external = false
        track(t, false)
        await call('finishReload', file, t.id, true)
        showSaveState()
        box.close()
      })
      button(tools, '覆盖磁盘', () => {
        validate(t, base)
        box.close()
        return save(t)
      })
    }
    const r = row(p),
      a = select(r, items)
    a.value =
      t.external && disk != null ? 'disk' : list[0]?.id || items.at(-1)[0]
    el('span', r, '', '对比')
    const b = select(r, items),
      ops = row(p),
      out = el('div', p, 'results')
    const get = async (id) => {
      if (id === 'now') return base
      if (id === 'disk') return disk
      if (id.startsWith('git:')) {
        const version = await call('gitBase', file, id.slice(4))
        if (version.missing) throw Error('此版本没有该文件')
        return normalizeText(version.text)
      }
      return normalizeText(await call('versionText', id))
    }
    button(tools, '加入 Git 版本', async (e) => {
      const control = e.currentTarget
      const versions = await call('gitBase', file, 'HEAD')
      if (!control.isConnected) return
      const opts = [
        ...(!versions.conflict ? [['index', '暂存区']] : []),
        ...[versions.latest, ...versions.history]
          .filter(Boolean)
          .map((v) => [
            v.id,
            v.date + ' · ' + v.id.slice(0, 7) + ' · ' + v.title,
          ]),
      ]
      for (const menu of [a, b])
        for (const [id, title] of opts)
          menu.add(new Option('Git · ' + title, 'git:' + id))
      control.remove()
      if (versions.latest) {
        a.value = 'git:' + versions.latest.id
        await render()
      }
    })
    let serial = 0
    async function render() {
      const n = ++serial
      const [x, y] = await Promise.all([get(a.value), get(b.value)])
      if (n !== serial) return
      out.replaceChildren()
      ops.replaceChildren()
      async function restore(text) {
        if (!confirm('恢复到当前编辑区？自动保存开启时会写入文件。')) return
        await call('snapshot', file, base, '恢复前')
        edit(t, base, text)
        box.close()
      }
      button(ops, '恢复左侧版本', () => restore(x))
      button(ops, '左侧版本另存为', async () => {
        box.close()
        await create({ text: x, language: t.language })
        current.savedText = ''
        dirty(current)
        await save(current, true)
      })
      if (a.value.endsWith('.snap'))
        button(ops, '删除左侧版本', async () => {
          if (confirm('永久删除该本地版本？')) {
            await call('dropVersion', a.value)
            await history()
          }
        })
      if (x === y) {
        el('p', out, '', '没有差异')
        return
      }
      const delta = Diff.diffLines(x, y, { timeout: 400 })
      if (!delta) {
        el('p', out, '', '差异过多，请另存后查看')
        return
      }
      let offset = 0
      for (let i = 0; i < delta.length; i++) {
        const d = delta[i]
        if (!d.added && !d.removed) {
          offset += d.value.length
          continue
        }
        const left = d.removed ? d.value : '',
          right = d.added
            ? d.value
            : delta[i + 1]?.added
              ? delta[++i].value
              : ''
        const start = offset
        offset += right.length
        const h = row(out)
        el(
          'span',
          h,
          'grow',
          '第 ' + y.slice(0, start).split('\n').length + ' 行',
        )
        if (b.value === 'now')
          button(h, '恢复此处', () =>
            restore(y.slice(0, start) + left + y.slice(start + right.length)),
          )
        if (left) el('pre', out, 'minus', left)
        if (right) el('pre', out, 'plus', right)
      }
    }
    a.onchange = b.onchange = guard(render)
    await render()
  }
  async function settingsPanel() {
    $('#prefs').close()
    const prefs = await call('versionOptions')
    const p = panel('本地版本与诊断')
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
      ['ignore', '全局搜索排除规则（每行一个，支持 .gitignore 语法）'],
    ]) {
      el('span', p, '', label)
      fields[k] = el('textarea', p)
      fields[k].value = prefs[k]
    }
    const r = row(p)
    el('span', r, 'grow', '占用 ' + (prefs.bytes / 1048576).toFixed(2) + ' MiB')
    const scope = select(r, [
      ['file', '当前文件'],
      ['week', '7 天以前'],
      ['month', '30 天以前'],
      ['all', '所有历史'],
    ])
    button(r, '清理', async () => {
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
    button(r, '诊断', async () => {
      const data = await call('metrics')
      el(
        'pre',
        p,
        '',
        '标签页 ' +
          tabs.length +
          ' · 工作集 ' +
          Math.round(data.reduce((n, m) => n + m[1], 0) / 1024) +
          ' MiB\n' +
          data
            .map(([type, n]) => type + ' ' + Math.round(n / 1024) + ' MiB')
            .join('\n'),
      )
    })
    button(
      r,
      '保存',
      async () => {
        const next = { enabled: enabled.checked }
        for (const [k, n] of Object.entries(fields))
          next[k] = n.type === 'number' ? Number(n.value) : n.value
        await call('versionOptions', next)
        box.close()
      },
      'primary',
    )
  }
  $('#versionPrefs').onclick = guard(settingsPanel)
  $('#diskStatus').onclick = guard(history)
  actions.push(
    ['本地版本与恢复', history, (t) => t?.path && !t.pages],
    ['本地版本与诊断', settingsPanel],
  )
  let savedSelection
  function selection(t, text) {
    return savedSelection?.t === t && savedSelection.text === text
      ? savedSelection.range
      : author.selection(t, text)
  }
  $('#studioOpen').onpointerdown = () => {
    savedSelection = null
    if (!hasDocument(current) || current.pages) return
    const text = documentValue(current)
    savedSelection = {
      t: current,
      text,
      range: author.selection(current, text),
    }
  }
  box.addEventListener('close', () => {
    savedSelection = null
  })
  $('#studioOpen').onclick = () => {
    const p = panel('文档工具', true)
    const icons = {
      恢复草稿: 'FileClock',
      本地版本与恢复: 'History',
      本地版本与诊断: 'Settings2',
      快速打开: 'FolderOpen',
      全局搜索: 'Search',
      全局替换: 'ReplaceAll',
      批量调整标题层级: 'Heading',
      检查失效链接: 'Link2',
      图片资源与相对路径: 'Images',
      导出与复制: 'FileDown',
    }
    for (const [title, fn, ok] of actions) {
      if (ok && !ok(current)) continue
      const [label, shortcut] = title.split(/\s+/)
      const entry = button(p, label, fn)
      const glyph = lucide.icons[icons[label]]
      if (glyph) entry.prepend(lucide.createElement(glyph))
      if (shortcut) el('kbd', entry, '', shortcut)
    }
  }
  return {
    selection,
    box,
    panel,
    button,
    input,
    select,
    check,
    row,
    guard,
    actions,
    edit,
    validate,
    track,
    recover,
  }
})()
