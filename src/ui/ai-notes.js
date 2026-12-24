let readingNotes
// Keep offsets in both projections. Repeated quotes need their surrounding
// text to disambiguate them after an edit or a mode change.
function noteIndex(body) {
  const nodes = []
  let text = ''
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (
      !node.length ||
      node.parentElement.closest(
        'svg,.katex,.vditor-wysiwyg__preview:not(:has(pre code))',
      )
    )
      continue
    if (
      node.parentElement.closest(
        '.vditor-wysiwyg__block > pre:not(.vditor-wysiwyg__preview)',
      ) &&
      !node.parentElement.checkVisibility()
    )
      continue
    nodes.push({ start: text.length, node })
    text += node.data
  }
  function range(at, length) {
    const a = nodes.findLast((x) => x.start <= at)
    const b = nodes.findLast((x) => x.start < at + length)
    const r = document.createRange()
    r.setStart(a.node, at - a.start)
    r.setEnd(b.node, at + length - b.start)
    return r
  }
  return { text, nodes, range }
}
function noteContext(text, at, length) {
  if (at < 0) return
  const quote = text.slice(at, at + length)
  return {
    at,
    repeated: text.indexOf(quote) !== text.lastIndexOf(quote),
    left: text.slice(Math.max(0, at - 32), at),
    right: text.slice(at + length, at + length + 32),
  }
}
function findQuote(text, needle, context) {
  if (!needle) return -1
  const first = text.indexOf(needle)
  if (first < 0 || (!context?.repeated && first === text.lastIndexOf(needle)))
    return first
  if (!context) return -1
  const { at, left, right } = context
  const surrounded = left + needle + right
  const match = text.indexOf(surrounded)
  if (match >= 0 && match === text.lastIndexOf(surrounded))
    return match + left.length
  if (
    at >= 0 &&
    text.slice(at - left.length, at + needle.length + right.length) ===
      surrounded
  )
    return at
  // Across Markdown projections, nearby paragraph separators can differ.
  const nearby = left.slice(-3) + needle + right.slice(0, 2)
  const short = text.indexOf(nearby)
  if (short >= 0 && short === text.lastIndexOf(nearby))
    return short + Math.min(left.length, 3)
  return -1
}
function noteSelection(target) {
  const t = current
  if (!hasDocument(t) || t.pages || t.review) return
  const source = documentValue(t)
  const sel = getSelection()
  let text, visible, origin, visual
  if (
    t.body &&
    t.mode !== 'source' &&
    !sel.isCollapsed &&
    t.body.contains(sel.anchorNode) &&
    t.body.contains(sel.focusNode) &&
    (!target || t.body.contains(target))
  ) {
    const r = sel.getRangeAt(0)
    const index = noteIndex(t.body)
    let at = -1
    visible = ''
    for (const { node, start } of index.nodes) {
      if (!r.intersectsNode(node)) continue
      const from = node === r.startContainer ? r.startOffset : 0
      const to = node === r.endContainer ? r.endOffset : node.length
      if (to <= from) continue
      if (at < 0) at = start + from
      visible += node.data.slice(from, to)
    }
    if (!visible.trim()) return
    visual = noteContext(index.text, at, visible.length)
    text = aiRangeMarkdown(t, r, source) || visible
    let offset = findQuote(source, text, visual)
    // Rendered paragraphs lose the Markdown separators around a repeated quote.
    if (
      offset < 0 &&
      r.startContainer === r.endContainer &&
      r.startContainer.nodeType === Node.TEXT_NODE &&
      text === visible
    ) {
      const node = r.startContainer.data
      const start = source.indexOf(node)
      if (
        start >= 0 &&
        start === source.lastIndexOf(node) &&
        source.startsWith(text, start + r.startOffset)
      )
        offset = start + r.startOffset
    }
    origin = noteContext(source, offset, text.length)
  } else if (usesSource(t) && (!target || t.sourceBox.contains(target))) {
    const { from, to } = t.sourceView.selection()
    text = source.slice(from, to)
    if (!text.trim()) return
    origin = noteContext(source, from, text.length)
  } else return
  return {
    t,
    path: t.path,
    noteEpoch: t.noteEpoch,
    item: { manual: true, answer: '', text, visible, origin, visual },
  }
}
function noteKind(item) {
  if (item.decision) return 'Agent 提问'
  return item.manual
    ? item.answer
      ? '阅读批注'
      : '仅高亮'
    : item.text
      ? 'AI 批注'
      : '全文审阅'
}
// Only store the quote, its offset and the answer. Never modify editor DOM.
function aiNotes() {
  const rail = el('div', $('#work'), 'aiNoteRail')
  const card = el('div', document.body, 'aiNoteCard aiMarkdown')
  card.hidden = true
  const preview = el('div', document.body, 'notePeek')
  preview.hidden = true
  let opened, frame
  const cursor = new WeakMap()
  let ordered = []
  function updateCounter(t) {
    const all = rail.querySelector('.aiNoteAll')
    if (!all) return
    const i = ordered.findIndex((m) => m.item === cursor.get(t))
    all.textContent = '批注 ' + (i < 0 ? '' : i + 1 + '/') + ordered.length
  }
  function visit(t, items, m) {
    if (!m || current !== t) return
    cursor.set(t, m.item)
    updateCounter(t)
    readingLayout.jump(t, m.anchor, () => {
      if (
        current !== t ||
        t.review ||
        cursor.get(t) !== m.item ||
        !items.includes(m.item)
      )
        return
      m.jump?.()
      close()
      show(m.item, t, items)
    })
  }
  function stepNote(t, items, list, step) {
    const i = list.findIndex((m) => m.item === cursor.get(t))
    const start = i < 0 && step < 0 ? 0 : i
    visit(t, items, list[(start + step + list.length) % list.length])
  }
  const filters = new WeakMap()
  const filterNames = ['全部', '待处理', '待确认', '已解决', '仅高亮']
  function matches(item, filter) {
    if (filter === '全部') return true
    if (filter === '仅高亮')
      return item.manual && !item.answer && !item.replies?.length
    return reviewStatus(item) === filter
  }
  function followRow(t, items) {
    if (t !== current || panel !== 4 || !cfg.show) return
    const item = cursor.get(t)
    if (
      item &&
      items.includes(item) &&
      !matches(item, filters.get(t) || '全部')
    ) {
      filters.delete(t)
      checked.clear()
      sidebar(t, items)
    }
    const n = ordered.findIndex((m) => m.item === item)
    const row = section.querySelector('.noteEntry[data-index="' + n + '"]')
    const previous = section.querySelector('.noteEntry[aria-current]')
    if (previous !== row) previous?.removeAttribute('aria-current')
    if (!row) return
    row.setAttribute('aria-current', 'true')
    const top = section
      .querySelector('.noteHeader')
      .getBoundingClientRect().bottom
    const bottom = section.getBoundingClientRect().bottom
    const rect = row.getBoundingClientRect()
    if (rect.top < top || rect.height > bottom - top)
      section.scrollTop += rect.top - top
    else if (rect.bottom > bottom) section.scrollTop += rect.bottom - bottom
  }
  function openList(t, items) {
    if (current !== t) return
    close()
    if (document.body.classList.contains('fullscreen')) $('#leaveFull').click()
    if (!$('#claudePanel').hidden && matchMedia('(max-width: 960px)').matches)
      $('#ccHide').click()
    if (!cfg.show) $('#side').click()
    if (panel !== 4) {
      panel = 4
      renderNav()
    }
    if (filters.has(t) && (!cursor.get(t) || !items.includes(cursor.get(t)))) {
      filters.delete(t)
      checked.clear()
    }
    sidebar(t, items)
    followRow(t, items)
  }
  function navigation(t, items) {
    ordered = [...markers].sort((a, b) => a.offset - b.offset)
    const bar = el('div', rail, 'noteNav')
    for (const [step, label] of [
      [-1, '上一条批注'],
      [0, '打开左侧批注列表'],
      [1, '下一条批注'],
    ]) {
      const b = el(
        'button',
        bar,
        step ? 'noteArrow' : 'aiNoteAll',
        step < 0 ? '‹' : step > 0 ? '›' : '',
      )
      b.title = label
      b.setAttribute('aria-label', label)
      b.onclick = () =>
        step ? stepNote(t, items, ordered, step) : openList(t, items)
    }
    updateCounter(t)
  }
  async function load(t) {
    if (!t || t.home || t.lazy || t.pages) return
    if (
      !t.aiNotes ||
      t.aiNotesPath !== t.path ||
      t.aiNotesIdentity !== t.noteIdentity
    ) {
      // On the first save, merge temporary annotations into the destination.
      // A later Save As must not copy another file's private notes.
      const draft = !t.aiNotesPath && t.aiNotes
      t.aiNotesPath = t.path
      t.aiNotesIdentity = t.noteIdentity
      t.aiNotes = t.path
        ? call('aiNotes', t.path, undefined, t.noteIdentity)
        : Promise.resolve([])
      if (draft && t.path) {
        const { path, noteIdentity } = t
        t.aiNotes = Promise.all([t.aiNotes, draft]).then(
          async ([items, pending]) => {
            if (pending.length) {
              items.push(...pending)
              await save({ path, noteIdentity }, items)
            }
            return items
          },
        )
      }
    }
    const items = await t.aiNotes
    if (t === current) schedule()
    return items
  }
  function close() {
    preview.hidden = true
    card.hidden = true
    opened = null
    card.replaceChildren()
  }
  async function save(t, items) {
    try {
      if (t.path) await call('aiNotes', t.path, items, t.noteIdentity)
      else notice('草稿批注暂存在本页签，保存文件后保留。')
    } catch (e) {
      notice('批注仅在本次会话中保留：' + e.message)
    }
  }
  function show(item, t, items) {
    const marker = markers.find((m) => m.item === item)
    if (!marker) return
    cursor.set(t, item)
    updateCounter(t)
    const group = marker.group
    const unread = group
      .flatMap(({ item }) => item.replies || [])
      .filter((r) => r.codex && r.unread)
    if (unread.length) {
      for (const r of unread) delete r.unread
      save(t, items)
      updateBadge(items)
      sidebar(t, items)
    }
    followRow(t, items)
    if (opened === item) return close()
    preview.hidden = true
    opened = item
    card.replaceChildren()
    const head = el('div', card, 'aiRow')
    const multi = group.length > 1
    const first = group[0].item
    const title = multi
      ? '此处批注' + ' · ' + group.length
      : noteKind(first) + (first.text && !group[0].locate ? ' · 未定位' : '')
    el('strong', head, '', title)
    el('button', head, '', '收起').onclick = close
    const body = el('div', card, 'aiNoteBody')
    for (const [i, m] of group.entries()) {
      if (m.item.text && group[i - 1]?.key !== m.key)
        el('blockquote', body, '', m.item.visible || m.item.text)
      const record = el('div', body, 'noteRecord')
      if (m.item === item && multi) record.classList.add('activeNote')
      if (multi) {
        const label = el('div', record, 'noteKind')
        label.append(
          noteKind(m.item) + (m.item.text && !m.locate ? ' · 未定位' : ''),
        )
      }
      renderRecord(record, m.item, t, items)
    }
    card.hidden = false
    place()
    const target = body.querySelector('.activeNote')
    if (target)
      body.scrollTop +=
        target.getBoundingClientRect().top -
        body.getBoundingClientRect().top -
        6
  }
  function confirmRemoval(selected) {
    const replies = selected.reduce(
      (n, item) => n + (item.replies?.length || 0),
      0,
    )
    const extra = replies ? '将同时删除 ' + replies + ' 条回复。' : ''
    return confirm(
      '删除选中的 ' +
        selected.length +
        ' 条批注及对应高亮？' +
        extra +
        '此操作无法撤销。',
    )
  }
  attachReview(load, reviewRefresh)
  function reviewRefresh(t, items) {
    if (t !== current) return
    if (opened) {
      const key = opened
      close()
      show(key, t, items)
    }
    schedule()
  }
  function renderRecord(body, item, t, items) {
    el('div', body, 'noteText', item.answer)
    const thread = el('div', body, 'noteReplies')
    const path = t.path,
      cache = t.aiNotes
    function paintReplies() {
      thread.replaceChildren()
      const replies = item.replies || []
      if (!replies.length) return
      el('small', thread, '', replies.length + ' 条回复')
      for (const [index, reply] of replies.entries()) {
        const row = el('div', thread, 'noteReply')
        const bar = el('div', row, 'aiRow')
        el(
          'time',
          bar,
          '',
          new Date(reply.time).toLocaleString('zh-CN', {
            dateStyle: 'short',
            timeStyle: 'short',
          }),
        )
        if (reply.codex) el('strong', bar, '', 'Agent')
        else el('button', bar, '', '编辑').onclick = () => compose(reply)
        el('button', bar, '', '删除').onclick = () => {
          if (!confirm('删除这条回复？此操作无法撤销。')) return
          replies.splice(index, 1)
          if (item.manual) reopenNote(item)
          refresh()
        }
        el('div', row, 'noteText', reply.text)
        if (reply.codex)
          proposal(
            row,
            t,
            item,
            reply,
            items,
            () =>
              tabs.includes(t) &&
              t.path === path &&
              cache === t.aiNotes &&
              items.includes(item),
            () => {
              save(t, items)
              reviewRefresh(t, items)
            },
          )
      }
    }
    function refresh(focusIndex) {
      paintReplies()
      place()
      if (focusIndex != null)
        thread
          .querySelectorAll('.noteReply')
          [focusIndex]?.scrollIntoView({ block: 'nearest' })
      if (t === current) sidebar(t, items)
      save(t, items)
    }
    function compose(reply) {
      noteDialog({
        title: reply ? '编辑回复' : '回复批注',
        context: item.answer || item.visible || item.text,
        value: reply?.text || '',
        submitLabel: reply ? '保存回复' : '添加回复',
        commit(text) {
          if (
            t !== current ||
            t.path !== path ||
            cache !== t.aiNotes ||
            !items.includes(item)
          )
            return notice('原批注已变更，请重新打开。')
          if (item.manual) reopenNote(item)
          const replies = (item.replies ??= [])
          if (reply) {
            reply.text = text
          } else replies.push({ text, time: Date.now() })
          refresh(reply ? replies.indexOf(reply) : replies.length - 1)
        },
      })
    }
    paintReplies()
    const actions = el('div', body, 'aiRow noteActions')
    el('button', actions, '', '回复').onclick = () => compose()
    if (item.manual) {
      if (reviewStatus(item)) {
        const button = el(
          'button',
          actions,
          '',
          item.resolved ? '重新打开' : '标记解决',
        )
        button.onclick = () => {
          if (item.resolved) reopenNote(item)
          else {
            item.resolved = true
            for (const r of item.replies || [])
              if (r.edits?.length && !r.status) r.status = '已关闭'
          }
          save(t, items)
          reviewRefresh(t, items)
        }
        if (['已回复', '待确认'].includes(reviewStatus(item)))
          el('button', actions, '', '重新审阅').onclick = () => {
            reopenNote(item)
            save(t, items)
            reviewRefresh(t, items)
          }
      }
      el('button', actions, '', '编辑').onclick = () =>
        edit(item, async (answer) => {
          if (t.path !== path || cache !== t.aiNotes)
            return notice('原批注已变更，请重新打开。')
          reopenNote(item)
          item.answer = answer
          await save(t, items)
          schedule()
        })
    } else {
      el('button', actions, '', '复制内容').onclick = () =>
        call('copy', item.answer)
    }
    el('button', actions, '', '删除').onclick = async (e) => {
      if (item.replies?.length) {
        if (!confirmRemoval([item])) return
      } else if (e.currentTarget.textContent === '删除') {
        e.currentTarget.textContent = '确认删除'
        return
      }
      close()
      checked.delete(item)
      items.splice(items.indexOf(item), 1)
      await save(t, items)
      schedule()
    }
  }
  function place() {
    const marker = markers.find((m) => m.item === opened)?.group[0].button
    const anchor =
      marker && !marker.hidden ? marker : rail.querySelector('.aiNoteAll')
    if (anchor) placeBeside(card, anchor)
  }
  function placeBeside(popup, button) {
    const box = $('#work').getBoundingClientRect()
    const anchor = button.getBoundingClientRect()
    const viewport = rail.getBoundingClientRect()
    popup.style.maxHeight = Math.max(100, viewport.height - 46) + 'px'
    popup.style.maxWidth = Math.min(360, box.width - 50) + 'px'
    if (popup === card) popup.style.width = popup.style.maxWidth
    const width = popup.offsetWidth,
      height = popup.offsetHeight
    const room = anchor.right + width + 14 <= box.right
    const left = room ? anchor.right + 8 : anchor.left - width - 8
    const top = room
      ? anchor.top
      : anchor.bottom + height + 14 <= box.bottom
        ? anchor.bottom + 6
        : anchor.top - height - 6
    popup.style.left = Math.max(box.left + 6, left) + 'px'
    popup.style.top =
      Math.max(viewport.top + 34, Math.min(top, viewport.bottom - height - 6)) +
      'px'
  }
  function create(snap = noteSelection(), highlight = false) {
    if (!snap) return notice('请先在正文中选中文字')
    const { t, item, path } = snap
    if (highlight) return commit('')
    edit(item, commit)
    async function commit(answer) {
      try {
        const items = await load(t)
        if (
          !items ||
          !tabs.includes(t) ||
          t.path !== path ||
          t.noteEpoch !== snap.noteEpoch
        )
          return notice('文档已关闭或路径已改变')
        item.answer = answer
        item.updated = Date.now()
        items.push(item)
        await save(t, items)
        if (t === current) {
          if (usesSource(t))
            t.sourceView.restoreSelection({
              anchor: t.sourceView.selection().to,
              head: t.sourceView.selection().to,
            })
          getSelection().removeAllRanges()
          schedule()
        }
      } catch (e) {
        notice(e.message)
      }
    }
  }
  function edit(item, commit) {
    close()
    noteDialog({
      title: '阅读批注',
      context: item.visible || item.text,
      value: item.answer,
      commit,
    })
  }
  function noteDialog({ title, context, value, submitLabel, commit }) {
    const dialog = el('dialog', document.body, 'noteEditor')
    dialog.setAttribute('aria-label', title)
    el('strong', dialog, '', title)
    el('blockquote', dialog, '', context)
    const field = el('textarea', dialog)
    field.value = value
    field.placeholder = submitLabel ? '写下回复…' : '写下想法，留空仅高亮'
    field.setAttribute('aria-label', submitLabel ? '回复内容' : '批注内容')
    const actions = el('div', dialog, 'aiRow')
    el('button', actions, '', '取消').onclick = () => dialog.close()
    const submit = el('button', actions, 'primary')
    field.oninput = () => {
      submit.textContent =
        submitLabel || (field.value.trim() ? '保存批注' : '仅高亮')
      submit.disabled = !!submitLabel && !field.value.trim()
    }
    field.oninput()
    submit.onclick = () => {
      dialog.close()
      commit(field.value.trim())
    }
    field.onkeydown = (e) => {
      if (!e.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey))
        submit.click()
    }
    dialog.onclose = () => dialog.remove()
    dialog.showModal()
    field.focus()
  }
  const checked = new Set()
  function list() {
    if (panel !== 4) return
    checked.clear()
    section.replaceChildren()
    const t = current
    if (!hasDocument(t) || t.pages || t.review) {
      el(
        'p',
        section,
        '',
        t.pages
          ? '分页文件不支持批注'
          : t.review
            ? '退出版本对比后查看批注'
            : '请先打开文档',
      )
      return
    }
    el('p', section, '', '选中文字，右键添加批注或仅高亮')
    load(t).catch((e) => notice(e.message))
  }
  function bulkControls(parent, t, items, subset) {
    const selected = checked
    const tools = el('div', parent, 'noteTools')
    const label = el('label', tools)
    const all = el('input', label)
    all.type = 'checkbox'
    label.append('全选')
    const remove = el('button', tools)
    const copy = el('button', tools, '', '复制审阅指令')
    const pending = () =>
      [...selected].filter(
        (n) => items.includes(n) && reviewStatus(n) === '待处理',
      )
    copy.onclick = async () => {
      const picked = pending()
      if (!picked.length || t !== current) return
      const ids = picked.map((item) => (item.reviewId ??= crypto.randomUUID()))
      if (!t.path) return notice('请先保存文档')
      try {
        await call('aiNotes', t.path, items, t.noteIdentity)
      } catch (e) {
        return notice(e.message)
      }
      if (t !== current) return
      await call(
        'copy',
        window.inkAgent.command('review') +
          ' 仅处理以下待处理批注 ID，若不匹配请停止。' +
          ids.join('、'),
      )
      notice('已复制 ' + ids.length + ' 条待处理批注的审阅指令')
    }
    const inputs = []
    function update() {
      const count = selected.size
      all.checked = count === subset.length
      all.indeterminate = count > 0 && !all.checked
      copy.disabled = !pending().length
      remove.disabled = !count
      remove.textContent = count ? '批量删除 (' + count + ')' : '批量删除'
    }
    all.onchange = () => {
      for (const [i, input] of inputs.entries()) {
        input.checked = all.checked
        if (all.checked) selected.add(subset[i])
        else selected.delete(subset[i])
      }
      update()
    }
    remove.onclick = async () => {
      if (!selected.size || t !== current || !confirmRemoval([...selected]))
        return
      remove.disabled = true
      close()
      for (let i = items.length - 1; i >= 0; i--)
        if (selected.has(items[i])) {
          items.splice(i, 1)
        }
      selected.clear()
      schedule()
      await save(t, items)
    }
    update()
    return (wrapper, item, i) => {
      const input = el('input', wrapper)
      input.type = 'checkbox'
      input.checked = selected.has(item)
      input.setAttribute('aria-label', '选择第 ' + (i + 1) + ' 条批注')
      inputs.push(input)
      input.onchange = () => {
        if (input.checked) selected.add(item)
        else selected.delete(item)
        update()
      }
    }
  }
  function updateBadge(items) {
    const badge = $('nav button[title="批注"]')
    if (badge) {
      const count = items.filter((n) => reviewStatus(n) === '待处理').length
      if (count) badge.dataset.pending = String(count)
      else delete badge.dataset.pending
      badge.classList.toggle(
        'unreadNotes',
        items.some((n) => n.replies?.some((r) => r.unread)),
      )
    }
  }
  function sidebar(t, items) {
    if (panel !== 4 || t !== current || !items.length) return
    const scroll = section.scrollTop
    section.replaceChildren()
    const filter = filters.get(t) || '全部'
    const header = el('div', section, 'noteHeader')
    const select = el('select', header, 'noteFilter')
    select.setAttribute('aria-label', '筛选批注')
    for (const name of filterNames) {
      const count = ordered.filter((m) => matches(m.item, name)).length
      select.add(new Option(name + ' (' + count + ')', name))
    }
    select.value = filter
    select.onchange = () => {
      filters.set(t, select.value)
      checked.clear()
      close()
      section.scrollTop = 0
      sidebar(t, items)
      section.querySelector('.noteFilter')?.focus({ preventScroll: true })
    }
    const visible = ordered.filter((m) => matches(m.item, filter))
    const shown = new Set(visible.map((m) => m.item))
    for (const item of checked) if (!shown.has(item)) checked.delete(item)
    const pending = visible.filter((m) => reviewStatus(m.item) === '待处理')
    if (pending.length) {
      const bar = el('div', header, 'noteSteps')
      el('span', bar, '', '待处理 ' + pending.length)
      for (const [label, step] of [
        ['上一个', -1],
        ['下一个', 1],
      ]) {
        el('button', bar, '', label).onclick = () =>
          stepNote(t, items, pending, step)
      }
    }
    if (!visible.length) {
      el('p', section, '', '暂无符合条件的批注')
      return
    }
    const check = bulkControls(
      header,
      t,
      items,
      visible.map((m) => m.item),
    )
    for (const [i, m] of ordered.entries()) {
      const { item, locate } = m
      if (!shown.has(item)) continue
      const wrapper = el('div', section, 'noteRow')
      check(wrapper, item, i)
      const row = el('button', wrapper, 'noteEntry')
      row.dataset.index = i
      if (cursor.get(t) === item) row.setAttribute('aria-current', 'true')
      if (item.replies?.some((r) => r.codex && r.unread))
        el('strong', row, 'unreadReply', '新回复')
      el(
        'small',
        row,
        '',
        i +
          1 +
          ' · ' +
          noteKind(item) +
          (reviewStatus(item) ? ' · ' + reviewStatus(item) : '') +
          (item.replies?.length
            ? ' · ' + item.replies.length + ' 条回复'
            : '') +
          (!locate && item.text ? ' · 未定位' : ''),
      )
      if (item.text) el('span', row, '', item.visible || item.text)
      if (item.answer) el('div', row, '', item.answer)
      row.onclick = () => visit(t, items, m)
    }
    section.scrollTop = scroll
  }
  let markers = []
  async function draw() {
    const t = current
    preview.hidden = true
    rail.replaceChildren()
    ordered = []
    markers = []
    CSS.highlights.delete('readingNotes')
    if (!hasDocument(t) || t.review || t.pages || !t.aiNotes) return
    const pending = t.aiNotes
    const items = await pending.catch(() => [])
    if (current !== t || t.review || pending !== t.aiNotes) return
    resize.disconnect()
    resize.observe($('#work'))
    if (items.length)
      resize.observe(t.language || t.mode === 'source' ? t.sourceBox : t.body)
    const source = usesSource(t) ? t.sourceView : null
    const ranges = []
    const marks = new Highlight()
    const index =
      items.length && t.body && t.mode !== 'source' ? noteIndex(t.body) : null
    const text = source && items.length ? source.text() : ''
    const groups = new Map()
    for (const item of items) {
      let locate,
        anchor,
        jump,
        offset = Infinity,
        key = item
      if (item.text && source) {
        const from =
          !item.manual && item.at >= 0 && text.startsWith(item.text, item.at)
            ? item.at
            : findQuote(text, item.text, item.origin || item.visual)
        if (from >= 0) {
          offset = from
          key = 'source:' + from + ':' + item.text.length
          if (item.manual) ranges.push({ from, to: from + item.text.length })
          locate = () => source.rangeBox(from, from)
          jump = () => source.revealNote(from)
        }
      }
      if (item.text && index) {
        const needle = (item.visible || item.text).replace(/\n\n/g, '')
        const at = findQuote(index.text, needle, item.visual || item.origin)
        if (at >= 0) {
          const range = index.range(at, needle.length)
          if (item.manual) marks.add(range)
          if (!locate || t.mode === 'split') {
            if (!Number.isFinite(offset)) offset = at
            key = 'body:' + at + ':' + needle.length
            anchor = range
            locate = () => range.getClientRects()[0]
            jump = () => {
              if (!locate()) expandChapters(t)
              const rect = locate()
              if (rect)
                t.body.scrollTop +=
                  rect.top -
                  t.body.getBoundingClientRect().top -
                  t.body.clientHeight / 3
            }
          }
        }
      }
      // Group by resolved range, never by the quote alone.
      const group = groups.get(key) || []
      groups.set(key, group)
      const marker = {
        item,
        offset,
        locate,
        jump,
        anchor,
        key,
        group,
        exact: group,
      }
      markers.push(marker)
      group.push(marker)
      if (group.length > 1) continue
      const button = (marker.button = el('button', rail, 'aiNoteMark'))
      button.classList.toggle('manual', !!item.manual)
      button.onclick = () => show(item, t, items)
      button.onpointerenter = () => {
        if (!opened) {
          preview.textContent = marker.group
            .map(({ item }) => item.answer || item.visible || item.text)
            .join('\n')
          preview.hidden = false
          placeBeside(preview, button)
        }
      }
      button.onpointerleave = () => (preview.hidden = true)
    }
    if (items.length) navigation(t, items)
    if (marks.size) CSS.highlights.set('readingNotes', marks)
    if (source && (ranges.length || t.hasNoteMarks)) {
      source.markNotes(ranges)
      t.hasNoteMarks = !!ranges.length
    }
    updateBadge(items)
    if (items.length) sidebar(t, items)
    else if (panel === 4 && section.querySelector('.noteHeader')) {
      filters.delete(t)
      list()
    }
    layout()
  }
  function layout() {
    readingLayout.measure(current, 'notes', measureNotes)
  }
  function measureNotes() {
    if (!markers.length) return
    const body =
      current.language || current.mode === 'source'
        ? current.sourceBox
        : current.body
    if (!body) return
    const box = $('#work').getBoundingClientRect()
    const viewport = body.getBoundingClientRect()
    // The instant editor's toolbar lives inside #work. Other toolbars sit above it.
    const left = annotationLeft(box, viewport)
    const hidden = []
    // Keep exact ranges independent. Only combine their badges while the
    // lines are too close to display two buttons without overlap.
    const visible = []
    for (const m of markers) {
      m.group = m.exact
      if (!m.button) continue
      const outer =
        current.readLayout &&
        m.anchor &&
        readingLayout.block(current, m.anchor)?.getBoundingClientRect()
      const rect =
        outer && (outer.bottom < viewport.top || outer.top > viewport.bottom)
          ? null
          : m.locate?.()
      const y = rect?.top - viewport.top
      if (!rect || y < 34 || y > viewport.height - 24) hidden.push(m.button)
      else visible.push({ m, y })
    }
    return () => {
      preview.hidden = true
      rail.style.top = viewport.top - box.top + 'px'
      rail.style.left = left + 'px'
      for (const b of hidden) b.hidden = true
      visible.sort((a, b) => a.y - b.y)
      for (let i = 0; i < visible.length; ) {
        const { m, y } = visible[i++]
        const group = [...m.exact]
        while (i < visible.length && visible[i].y - y < 24) {
          const next = visible[i++].m
          next.button.hidden = true
          group.push(...next.exact)
        }
        for (const entry of group) entry.group = group
        const button = m.button
        button.hidden = false
        button.style.top = y + 'px'
        if (button.textContent !== String(group.length)) {
          button.textContent = String(group.length)
          button.setAttribute('aria-label', '此处 ' + group.length + ' 条批注')
        }
        button.classList.toggle(
          'manual',
          group.some((entry) => entry.item.manual),
        )
      }
      if (opened) place()
    }
  }
  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(draw)
  }
  let active, mode
  function sync() {
    if (
      active === current &&
      mode === current?.mode &&
      current?.aiNotesPath === current?.path &&
      current?.aiNotesIdentity === current?.noteIdentity
    ) {
      schedule()
      return
    }
    active = current
    checked.clear()
    ordered = []
    const badge = $('nav button[title="批注"]')
    if (badge) {
      delete badge.dataset.pending
      badge.classList.remove('unreadNotes')
    }
    mode = current?.mode
    close()
    rail.replaceChildren()
    markers = []
    CSS.highlights.delete('readingNotes')
    load(current).catch((e) => notice('批注读取失败：' + e.message))
  }
  window.addEventListener('document-mode', sync)
  document.addEventListener(
    'scroll',
    (e) => {
      if (current?.pane?.contains(e.target)) layout()
    },
    true,
  )
  const resize = new ResizeObserver(layout)
  resize.observe($('#work'))
  let timer
  function changed(t) {
    if (t !== current || !markers.length) return
    clearTimeout(timer)
    timer = setTimeout(schedule, 300)
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && opened && !$('dialog[open]')) close()
  })
  function invalidate(paths) {
    for (const t of tabs) {
      if (!t.path || !paths.includes(t.path)) continue
      delete t.aiNotes
      delete t.aiNotesPath
      if (t === current) {
        sync()
        if (panel === 4) list()
      }
    }
  }
  return { selection: noteSelection, create, list, changed, invalidate }
}
