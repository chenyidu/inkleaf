// Only request the contents of a file when its row is expanded.
;(() => {
  const prefs = $('#prefs'),
    root = $('#noteFields')
  const statuses = {
    linked: '已关联',
    missing: '文件不存在',
    replaced: '同路径已换文件',
    legacy: '旧版待关联',
    unavailable: '暂时无法访问',
    unreadable: '无法解密',
  }
  const lost = (r) => r.status === 'missing' || r.status === 'replaced'
  const sum = (rows, key) => rows.reduce((n, r) => n + (r[key] || 0), 0)
  function size(n) {
    if (n < 1024) return n + ' B'
    return n < 1048576
      ? (n / 1024).toFixed(1) + ' KB'
      : (n / 1048576).toFixed(1) + ' MB'
  }
  function summary(rows) {
    return (
      rows.length +
      ' 份记录 · ' +
      sum(rows, 'count') +
      ' 条批注 · ' +
      sum(rows, 'replies') +
      ' 条回复'
    )
  }
  const { button, input, check, row, select, confirmRemoval } = studio
  function build() {
    root.replaceChildren()
    let rows = [],
      visible = [],
      request = 0
    const selected = new Set()
    const info = el('div', root, 'noteSummary')
    const box = el('div', root, 'backupPicker')
    const bar = row(box)
    const search = input(bar, '搜索文件名或路径', '', 'search')
    const type = select(bar, [
      ['all', '全部文件'],
      ['linked', '已关联'],
      ['lost', '关联失效'],
      ['legacy', '旧版待关联'],
      ['other', '无法访问或解密'],
    ])
    type.setAttribute('aria-label', '批注关联状态')
    button(bar, '刷新', refresh)
    const controls = row(box)
    const all = check(controls, '全选')
    const lostButton = button(
      controls,
      '清理失效批注',
      () => remove(visible.filter(lost)),
      'cleanLost',
    )
    const del = button(
      controls,
      '删除所选',
      () => remove([...selected]),
      'danger',
    )
    const list = el('div', box, 'backupRows')
    const help = el('small', box, 'noteHelp')
    search.oninput = type.onchange = render
    all.onchange = () => {
      selected.clear()
      for (const r of visible) if (all.checked && r.revision) selected.add(r)
      for (const field of list.querySelectorAll('input'))
        field.checked = all.checked && !field.disabled
      sync()
    }
    function sync() {
      const count = visible.filter((r) => r.revision).length
      all.disabled = !count
      all.checked = count > 0 && selected.size === count
      all.indeterminate = selected.size > 0 && !all.checked
      del.disabled = !selected.size
      del.textContent = selected.size
        ? '删除所选 (' + selected.size + ')'
        : '删除所选'
      lostButton.disabled = !visible.some(lost)
    }
    async function remove(entries) {
      if (!entries.length) return
      if (
        !(await confirmRemoval(
          '永久删除以下本地批注及高亮？' +
            summary(entries) +
            '。不删除原文件，操作无法撤销。\n' +
            entries
              .slice(0, 4)
              .map((r) => r.path || '旧版记录 ' + r.id.slice(0, 8))
              .join('\n') +
            (entries.length > 4 ? '\n…' : ''),
        ))
      )
        return
      try {
        const paths = await call(
          'removeNotes',
          entries.map(({ id, revision, status }) => ({ id, revision, status })),
        )
        readingNotes.invalidate(paths)
      } finally {
        await refresh()
      }
    }
    async function refresh() {
      const seq = ++request
      const records = await call('noteCatalog', current?.path)
      if (seq !== request || !info.isConnected) return
      rows = records.sort((a, b) =>
        (a.path || '').localeCompare(b.path || '', 'zh-CN'),
      )
      info.textContent =
        rows.filter((r) => r.status === 'linked').length +
        ' 个关联文件 · ' +
        sum(rows, 'count') +
        ' 条批注 · ' +
        sum(rows, 'replies') +
        ' 条回复 · ' +
        size(sum(rows, 'size'))
      help.textContent =
        '失效包括文件不存在或同路径已换文件。移走的原文件重新打开后可找回批注，清理后无法恢复。' +
        (rows.some((r) => r.status === 'legacy')
          ? '旧版批注仅记录路径，请打开原路径文件后核对并关联。'
          : '')
      render()
    }
    function render() {
      selected.clear()
      const term = search.value.trim().toLowerCase()
      visible = rows.filter(
        (r) =>
          (r.path || r.id).toLowerCase().includes(term) &&
          (type.value === 'all' ||
            type.value === r.status ||
            (type.value === 'lost' && lost(r)) ||
            (type.value === 'other' &&
              ['unavailable', 'unreadable'].includes(r.status))),
      )
      list.replaceChildren()
      if (!visible.length)
        el('small', list, '', rows.length ? '没有匹配的记录' : '暂无本地批注')
      for (const r of visible) {
        const line = el('div', list, 'noteFileRow')
        const field = el('input', line)
        field.type = 'checkbox'
        field.disabled = !r.revision
        const title = r.path
          ? basename(r.path)
          : r.status === 'unreadable'
            ? '无法读取的记录'
            : '旧版记录 ' + r.id.slice(0, 8)
        field.setAttribute('aria-label', '选择 ' + title)
        field.onchange = () => {
          if (field.checked) selected.add(r)
          else selected.delete(r)
          sync()
        }
        const details = el('details', line)
        const header = el('summary', details)
        el('span', header, '', title)
        el(
          'small',
          header,
          '',
          statuses[r.status] +
            ' · ' +
            (r.count ?? '—') +
            ' 条批注 · ' +
            size(r.size),
        )
        if (r.path) el('small', header, '', r.path).title = r.path
        const content = el('div', details, 'noteFileContents')
        details.ontoggle = studio.guard(async () => {
          if (!details.open || content.hasChildNodes() || !r.revision) return
          const entries = await call('inspectNotes', r.id, r.revision)
          for (const item of entries) {
            const block = el('div', content)
            el('strong', block, '', item.text || '全文审阅')
            el('div', block, '', item.answer || '仅高亮')
            for (const reply of item.replies || [])
              el('div', block, '', '回复 · ' + reply)
          }
        })
        if (r.status === 'legacy' && r.path)
          button(
            line,
            '关联',
            async () => {
              if (
                !(await confirmRemoval(
                  '旧版无法校验原文件身份。确认这些批注属于当前文件？\n' +
                    r.path,
                  '确认关联',
                ))
              )
                return
              await call('attachNotes', r.path, r.revision)
              readingNotes.invalidate([r.path])
              await refresh()
            },
            'attachNotes',
          )
      }
      sync()
    }
    sync()
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      observer.disconnect()
      refresh().catch((e) => (info.textContent = e.message))
    })
    observer.observe(root)
    prefs.addEventListener('close', () => observer.disconnect(), { once: true })
  }
  prefs.addEventListener('settingsopen', build)
})()
