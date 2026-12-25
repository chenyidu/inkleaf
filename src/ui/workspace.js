let globalBusy = false,
  queueGlobal,
  stopGlobal,
  moveGlobal,
  batchUndo
const globalPanel = $('#globalPanel')
const customDirectory = findScope.querySelector('[value=custom]')
let scopeRequest = 0
const rulesButton = $('#toggleRules'),
  rulesBox = $('#findRules'),
  patterns = $('#ignorePatterns'),
  rulesStatus = $('#rulesStatus')
let rulesRequest = 0,
  rulesTimer
function closeRules() {
  rulesRequest++
  rulesBox.hidden = true
  rulesButton.setAttribute('aria-expanded', 'false')
}
rulesButton.onclick = studio.guard(async () => {
  if (!rulesBox.hidden) return closeRules()
  const id = ++rulesRequest
  const value = await call('searchIgnore')
  if (id !== rulesRequest || findBar.hidden) return
  patterns.value = value
  rulesStatus.textContent = ''
  rulesBox.hidden = false
  rulesButton.setAttribute('aria-expanded', 'true')
  patterns.focus()
})
function saveRules() {
  clearTimeout(rulesTimer)
  rulesTimer = null
  const value = patterns.value
  call('searchIgnore', value)
    .then(() => {
      if (patterns.value !== value) return
      rulesStatus.textContent = '已保存'
      if (
        !findBar.hidden &&
        ['folder', 'git', 'custom'].includes(findScope.value)
      )
        queueGlobal?.()
    })
    .catch(() => {
      rulesStatus.textContent = '保存失败'
      notice('排除规则保存失败，请重试')
    })
}
patterns.oninput = (event) => {
  clearTimeout(rulesTimer)
  rulesStatus.textContent = ''
  if (!event.isComposing) rulesTimer = setTimeout(saveRules, 250)
}
patterns.onblur = () => {
  if (rulesTimer) saveRules()
}
function resetFindScope() {
  closeRules()
  setFindScope('current')
  findFilter.value = ''
  customDirectory.hidden = true
  customDirectory.textContent = ''
  customDirectory.title = ''
}
function setFindScope(value) {
  scopeRequest++
  findScope.value = findScope.dataset.active = value
  for (const option of findScope.options) {
    if (option.value === 'folder' || option.value === 'git')
      option.disabled = !current?.path
    if (option.value === 'current') option.disabled = !hasDocument(current)
  }
  findScope.title =
    value === 'custom'
      ? customDirectory.title
      : value === 'folder'
        ? current?.dir || ''
        : findScope.selectedOptions[0].text
  const multi = multiFileFind()
  findBar.classList.toggle('global', multi)
  findFilter.hidden = globalPanel.hidden = !multi
  replaceBox.disabled = !multi && !canStartEdit(current)
  if (!multi) {
    stopGlobal?.()
    stopGlobal = queueGlobal = moveGlobal = null
    globalPanel.replaceChildren()
  }
}
function openGlobal(focusReplace = false, scope) {
  const first = globalPanel.hidden
  if (first || scope) setFindScope(scope || (current?.path ? 'folder' : 'open'))
  findBar.hidden = false
  if (first) {
    $('#matches').classList.remove('error')
    queryBox.removeAttribute('aria-invalid')
    stopFind()
    clearHits()
    searchedValue = undefined
    workspace()
  }
  if (first || scope) queueGlobal()
  const field = focusReplace && queryBox.value ? replaceBox : queryBox
  field.focus({ preventScroll: true })
  field.select()
}
// A cancelled folder picker must keep both the old results and their scope.
findScope.onchange = studio.guard(async () => {
  let value = findScope.value
  if (value === 'choose') {
    findScope.value = findScope.dataset.active || 'current'
    const request = ++scopeRequest
    const folder = await call('chooseFolder')
    if (request !== scopeRequest || !folder || findBar.hidden) return
    customDirectory.title = folder
    customDirectory.textContent = basename(folder) || folder
    customDirectory.hidden = false
    value = 'custom'
  }
  if (value === 'current') openFind(false, false)
  else openGlobal(false, value)
})
findFilter.oninput = () => queueGlobal?.()
function workspace() {
  const { button, row, check, guard } = studio
  function validate(t, text) {
    if (!t.lazy) return studio.validate(t, text)
    if (!tabs.includes(t) || t.draft !== text || t.opening)
      throw Error('草稿状态已变化，请重试')
  }
  function edit(t, text, next) {
    if (!t.lazy) return studio.edit(t, text, next)
    validate(t, text)
    t.draft = next
    schedule()
  }
  async function commitBuffers(buffers, command, ...args) {
    if (globalBusy) throw Error('批量操作正在执行')
    globalBusy = true
    const changed = []
    function check(c) {
      validate(c.t, c.text)
      if (
        c.t.path !== c.path ||
        c.t.external ||
        c.t.reading ||
        c.t.lazy?.mode === 'reading' ||
        c.t.review ||
        c.t.trashing ||
        c.t.acceptingReview
      )
        throw Error('文档状态已变化 ' + name(c.t))
    }
    try {
      buffers.forEach(check)
      const id = await call(command, ...args)
      // No await between final validation and the last buffer write.
      try {
        buffers.forEach(check)
        for (const c of buffers) {
          changed.push(c)
          edit(c.t, c.text, c.after)
          validate(c.t, c.after)
        }
      } catch (error) {
        const failed = []
        for (const c of changed.reverse()) {
          try {
            if ((c.t.lazy ? c.t.draft : documentValue(c.t)) !== c.text)
              edit(c.t, c.after, c.text)
          } catch {
            failed.push(name(c.t))
          }
        }
        const result = await call('finishBatch', id, false).catch(
          (e) => e.message,
        )
        throw Error(
          [
            error.message,
            result,
            failed.length ? '请人工核对 ' + failed.join('、') : '',
          ]
            .filter(Boolean)
            .join(' · '),
        )
      }
      await call('finishBatch', id, true)
    } finally {
      globalBusy = false
    }
  }
  const p = el('div', globalPanel, 'stack')
  const close = hideFind,
    term = queryBox
  const flag = (id) => $(id).classList.contains('on')
  const summary = row(p),
    out = el('div', p, 'results')
  let timer,
    serial = 0,
    cursor = 0,
    links = []
  const docs = new Map()
  function capture() {
    docs.clear()
    for (const t of tabs) {
      if ((!hasDocument(t) && !t.lazy) || t.pages) continue
      const path = t.path || 'draft:' + crypto.randomUUID()
      docs.set(path.toLowerCase(), {
        t,
        text: t.lazy ? t.draft : documentValue(t),
        deferred: !!(t.lazy && t.path),
        path,
        label: name(t),
      })
    }
    return Array.from(docs.values(), ({ t, ...d }) => d)
  }
  function cancel() {
    clearTimeout(timer)
    serial++
    call('stopSearch').catch(notice)
  }
  stopGlobal = cancel
  async function go(item, m) {
    const d = docs.get(item.path.toLowerCase())
    close()
    if (d && tabs.includes(d.t)) await activate(d.t)
    else await openFiles([item.path])
    if (
      !m ||
      !hasDocument(current) ||
      current.pages ||
      (d ? current !== d.t : current.path !== item.path)
    )
      return
    const t = current
    if (!usesSource(t)) setMode(t, 'source')
    if (documentValue(t).slice(m.from, m.to) !== m.before)
      return notice('内容已变化，请重新搜索')
    t.sourceView.goto(m.line)
    t.sourceView.restoreSelection({ anchor: m.from, head: m.to })
  }
  async function run() {
    if (!p.isConnected) return
    const n = ++serial
    out.replaceChildren()
    summary.replaceChildren()
    links = []
    cursor = 0
    const replace = !!replaceBox.value
    if (!term.value) {
      summary.textContent =
        '输入查找内容' + (batchUndo ? ' · 可撤销上次替换' : '')
      return
    }
    summary.textContent = '正在搜索…'
    button(summary, '取消', () => {
      cancel()
      summary.textContent = '搜索已取消'
    })
    const res = await call('searchFiles', {
      file: current?.path,
      scope: findScope.value,
      docs: capture(),
      quick: false,
      term: term.value,
      replace: replaceBox.value,
      case: flag('#matchCase'),
      word: flag('#wholeWord'),
      regex: flag('#regexp'),
      filters: findFilter.value,
    })
    if (!res || n !== serial || !p.isConnected) return
    summary.replaceChildren()
    el(
      'span',
      summary,
      'grow',
      res.found.length +
        ' 个文件' +
        ' · ' +
        res.count +
        ' 处' +
        (res.count >= 5000 ? ' · 仅前 5000 项' : '') +
        (res.skipped ? ' · 跳过 ' + res.skipped + ' 项' : ''),
    )
    if (res.skippedFiles?.length) {
      const skipped = el('details', out)
      el(
        'summary',
        skipped,
        '',
        '查看跳过原因' +
          (res.skipped > res.skippedFiles.length ? '（前 200 项）' : ''),
      )
      for (const { file, reason } of res.skippedFiles)
        el('div', skipped, '', file + ' · ' + reason)
    }
    $('#matches').textContent = res.count + ' 处'
    $('#prev').disabled = $('#next').disabled = !res.count
    cursor = -1
    const picks = []
    for (const [i, f] of res.found.entries()) {
      const group = el('details', out),
        title = el('summary', group)
      group.open = res.found.length < 10
      const all =
        replace &&
        check(title, f.relative + ' (' + f.matches.length + ')', true)
      if (!replace)
        title.textContent = f.relative + ' (' + f.matches.length + ')'
      const selected = []
      for (const [j, m] of f.matches.entries()) {
        const line = row(group)
        if (replace) {
          const c = check(line, '', true)
          selected.push(c)
          c.onchange = () => {
            all.checked = selected.every((x) => x.checked)
            all.indeterminate = !all.checked && selected.some((x) => x.checked)
          }
        }
        const b = button(
          line,
          m.line + '  ' + m.context,
          () => go(f, m),
          'grow',
        )
        links.push(b)
        if (replace) {
          el('span', b, 'minus', '  ' + m.before.slice(0, 120))
          el('span', b, 'plus', ' → ' + m.insert.slice(0, 120))
        }
      }
      if (replace)
        all.onchange = () => selected.forEach((c) => (c.checked = all.checked))
      picks[i] = selected
    }
    if (replace && res.count)
      button(
        summary,
        '替换勾选项',
        async () => {
          if (serial !== n || !p.isConnected) return
          const chosen = [],
            buffers = []
          for (const [i, checks] of picks.entries()) {
            const ids = checks.flatMap((c, j) => (c.checked ? [j] : []))
            if (!ids.length) continue
            chosen.push([i, ids])
            const f = res.found[i]
            if (!f.open) {
              const entry = docs.get(f.path.toLowerCase())
              if (entry?.t.lazy?.mode === 'reading')
                throw Error('请先退出只读模式 ' + name(entry.t))
              continue
            }
            const { t, text } = docs.get(f.path.toLowerCase())
            validate(t, text)
            if (t.external || t.reading || t.lazy?.mode === 'reading')
              throw Error('请先处理冲突或退出只读模式 ' + name(t))
            let after = text
            for (const j of [...ids].reverse()) {
              const m = f.matches[j]
              after = after.slice(0, m.from) + m.insert + after.slice(m.to)
            }
            buffers.push({ t, path: t.path, text, after })
          }
          if (
            !chosen.length ||
            !confirm(
              '确认替换 ' +
                chosen.length +
                ' 个文件中的 ' +
                chosen.reduce((s, x) => s + x[1].length, 0) +
                ' 处内容？未加载的标签页和未打开文件会直接保存到磁盘。',
            )
          )
            return
          for (const { t, text } of buffers) validate(t, text)
          if (serial !== n || !p.isConnected) return
          await commitBuffers(buffers, 'applyBatch', res.id, chosen)
          batchUndo = buffers
          close()
          notice('已替换 ' + chosen.length + ' 个文件，可在全局替换中撤销')
        },
        'primary',
      )
  }
  const queue = () => {
    links = []
    $('#matches').textContent = ''
    $('#prev').disabled = $('#next').disabled = true
    cancel()
    out.replaceChildren()
    summary.replaceChildren()
    timer = setTimeout(
      guard(async () => {
        try {
          await run()
        } catch (error) {
          if (p.isConnected)
            summary.textContent = error.message.split('Error: ').pop()
        }
      }),
      200,
    )
  }
  queueGlobal = queue
  moveGlobal = (step) => {
    if (!links.length) return
    links[cursor]?.classList.remove('active')
    cursor =
      cursor < 0
        ? step < 0
          ? links.length - 1
          : 0
        : (cursor + step + links.length) % links.length
    const link = links[cursor]
    link.closest('details').open = true
    link.classList.add('active')
    link.scrollIntoView({ block: 'nearest' })
    $('#matches').textContent = cursor + 1 + ' / ' + links.length
  }
  if (batchUndo)
    button(p, '撤销上次全局替换', async () => {
      await commitBuffers(
        batchUndo.map((c) => ({ ...c, text: c.after, after: c.text })),
        'undoBatch',
      )
      batchUndo = null
      close()
      notice('已撤销全局替换')
    })
}
// Shared shortcuts are dispatched by navigation.js
