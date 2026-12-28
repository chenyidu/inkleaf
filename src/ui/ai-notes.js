let readingNotes
// Keep offsets in both projections. Repeated quotes need their surrounding
// text to disambiguate them after an edit or a mode change.
const noteProjections = new WeakMap()
function noteIndex(body) {
  const cached = noteProjections.get(body)
  if (cached && !cached.observer.takeRecords().length) return cached.index
  cached?.observer.disconnect()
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
    const a = nodeAtOffset(nodes, at),
      b = nodeAtOffset(nodes, at + length - 1)
    const r = document.createRange()
    r.setStart(a.node, at - a.start)
    r.setEnd(b.node, at + length - b.start)
    return r
  }
  const index = { text, nodes, range }
  if (nodes.length >= 64) {
    const observer = new MutationObserver(() => {
      observer.disconnect()
      if (noteProjections.get(body)?.observer === observer)
        noteProjections.delete(body)
    })
    observer.observe(body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['hidden', 'class', 'style'],
    })
    noteProjections.set(body, { index, observer })
  }
  return index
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
// Reuse verified locations only for the same projection and quote context.
const quoteMaps = new WeakMap()
function quoteLookup(owner, text) {
  let prior = quoteMaps.get(owner)
  if (prior?.text !== text) {
    prior = { text, offsets: new WeakMap() }
    quoteMaps.set(owner, prior)
  }
  return (item, needle, context) => {
    const cached = prior.offsets.get(item)
    if (
      cached &&
      cached.needle === needle &&
      cached.at === context?.at &&
      cached.left === context?.left &&
      cached.right === context?.right &&
      cached.repeated === context?.repeated
    )
      return cached.offset
    const offset = findQuote(text, needle, context)
    prior.offsets.set(item, { ...context, needle, offset })
    return offset
  }
}
function findQuote(text, needle, context) {
  if (!needle) return -1
  // The old offset is safe only with the entire stored context, never
  // with an arbitrary first occurrence of a repeated substring.
  if (
    context?.at >= 0 &&
    typeof context.left === 'string' &&
    typeof context.right === 'string' &&
    context.at >= context.left.length &&
    text.startsWith(
      context.left + needle + context.right,
      context.at - context.left.length,
    )
  )
    return context.at
  const first = text.indexOf(needle)
  if (first < 0 || (!context?.repeated && first === text.lastIndexOf(needle)))
    return first
  if (!context) return -1
  const { left, right } = context
  const surrounded = left + needle + right
  const match = text.indexOf(surrounded)
  if (match >= 0 && match === text.lastIndexOf(surrounded))
    return match + left.length
  // Across Markdown projections, nearby paragraph separators can differ.
  const nearby = left.slice(-3) + needle + right.slice(0, 2)
  const short = text.indexOf(nearby)
  if (short >= 0 && short === text.lastIndexOf(nearby))
    return short + Math.min(left.length, 3)
  return -1
}
// Compare panes are detached from the live editor. Version IDs like HEAD,
// index and disk can move, so bind historical notes to the actual content.
const noteDigests = new WeakMap()
function revisionId(review, side) {
  const key = side === 'view' ? review.view : review.revision
  return review.options.find(([id]) => id === key)?.[4]?.commit || key
}
function revisionDigest(review, side) {
  let hashes = noteDigests.get(review)
  if (!hashes) noteDigests.set(review, (hashes = {}))
  const text = side === 'view' ? review.viewText : review.text
  return (hashes[side] ??= crypto.subtle
    .digest('SHA-256', new TextEncoder().encode(text))
    .then((buffer) =>
      Array.from(new Uint8Array(buffer), (x) =>
        x.toString(16).padStart(2, '0'),
      ).join(''),
    ))
}
function notePane(t) {
  const r = t.review
  if (r?.split) return { viewport: $('#reviewSurface .pairRows') }
  const overlay = r && !$('#reviewSurface').hidden
  const body = overlay ? r.body : t.mode !== 'source' ? t.body : null
  const source = overlay ? r.source : usesSource(t) ? t.sourceView : null
  const box = overlay ? $('#reviewSurface .sourceBox') : t.sourceBox
  return { body, source, box, viewport: body || box }
}
// A DOM range across split rows also includes cells from the other side.
// Reconstruct the quote from the selected column's original source instead.
function splitSelection(range, target, r) {
  function endpoint(node, offset) {
    const pre = (node.nodeType === 3 ? node.parentElement : node)?.closest(
      '#reviewSurface pre[data-side]',
    )
    if (!pre) return
    const prefix = document.createRange()
    prefix.selectNodeContents(pre)
    prefix.setEnd(node, offset)
    return {
      side: pre.dataset.side,
      at: Number(pre.dataset.from) + prefix.toString().length,
    }
  }
  const a = endpoint(range.startContainer, range.startOffset)
  const b = endpoint(range.endContainer, range.endOffset)
  if (
    !a ||
    !b ||
    a.side !== b.side ||
    a.at >= b.at ||
    (target && !target.closest('#reviewSurface .pairRows'))
  )
    return
  const source = a.side === 'view' ? r.viewText : r.text
  const text = source.slice(a.at, b.at)
  if (!text.trim()) return
  return { text, origin: noteContext(source, a.at, text.length), side: a.side }
}
function splitNoteRanges(cells, from, to) {
  const result = []
  let startCell = 0,
    endCell = cells.length
  while (startCell + 1 < endCell) {
    const mid = (startCell + endCell) >>> 1
    if (Number(cells[mid].dataset.from) <= from) startCell = mid
    else endCell = mid
  }
  for (let i = startCell; i < cells.length; i++) {
    const pre = cells[i]
    const start = Number(pre.dataset.from)
    if (start >= to) break
    const end = start + pre.textContent.length
    const a = Math.max(from, start),
      b = Math.min(to, end)
    if (b > a) result.push(noteIndex(pre).range(a - start, b - a))
  }
  return result
}
function noteSelection(target) {
  const t = current
  const review = t?.review
  if (
    !hasDocument(t) ||
    t.pages ||
    review?.busy ||
    (review && review.viewText == null)
  )
    return
  const { body, source: editor, box } = notePane(t)
  const source = review?.viewText ?? documentValue(t)
  const sel = getSelection()
  let text,
    visible,
    origin,
    visual,
    side = 'view'
  if (review?.split) {
    if (!sel.rangeCount || sel.isCollapsed) return
    const picked = splitSelection(sel.getRangeAt(0), target, review)
    if (!picked) return
    ;({ text, origin, side } = picked)
  } else if (
    body &&
    !sel.isCollapsed &&
    body.contains(sel.anchorNode) &&
    body.contains(sel.focusNode) &&
    (!target || body.contains(target))
  ) {
    const r = sel.getRangeAt(0)
    const index = noteIndex(body)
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
    text =
      aiRangeMarkdown(
        body === t.body ? t : { body, editor: t.editor, mode: 'reading' },
        r,
        source,
      ) || visible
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
  } else if (editor && (!target || box.contains(target))) {
    const { from, to } = editor.selection()
    text = source.slice(from, to)
    if (!text.trim()) return
    origin = noteContext(source, from, text.length)
  } else return
  return {
    t,
    path: t.path,
    noteEpoch: t.noteEpoch,
    review,
    side,
    split: review?.split,
    item: { manual: true, answer: '', text, visible, origin, visual },
  }
}
function noteKind(item) {
  if (item.version)
    return (
      (item.answer ? '阅读批注' : '仅高亮') +
      ' · 历史版本 · ' +
      item.version.label
    )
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
  let pairedWith = new Map(),
    visibleBadges = []
  let opened,
    frame,
    generation = 0
  const outlines = el('div', $('#work'), 'noteOutlines')
  outlines.setAttribute('aria-hidden', 'true')
  let highlighted = []
  function emphasize(items) {
    highlighted = items
    outlines.replaceChildren()
    if (!items.length || !current) return
    const pane = notePane(current)
    if (!pane.viewport) return
    const area = $('#work').getBoundingClientRect()
    const seen = new Set()
    for (const m of markers) {
      if (!items.includes(m.item) || seen.has(m.key)) continue
      seen.add(m.key)
      const paint = (rects, clip) => {
        for (const rect of rects) {
          const x = Math.max(rect.left, clip.left),
            y = Math.max(rect.top, clip.top)
          const width = Math.min(rect.right, clip.right) - x,
            height = Math.min(rect.bottom, clip.bottom) - y
          if (width <= 0 || height <= 0) continue
          const frame = el('i', outlines)
          Object.assign(frame.style, {
            left: x - area.left + 'px',
            top: y - area.top + 'px',
            width: width + 'px',
            height: height + 'px',
          })
        }
      }
      if (m.fragments?.length) {
        const clip = pane.viewport.getBoundingClientRect()
        for (const r of m.fragments) paint(r.getClientRects(), clip)
      }
      if (m.code && pane.source)
        paint(
          pane.source.noteRects(m.code.from, m.code.to),
          pane.source.scroll.getBoundingClientRect(),
        )
    }
  }
  const markedEditors = new WeakSet()
  const cursor = new WeakMap()
  let ordered = []
  function updateCounter(t) {
    const all = rail.querySelector('.aiNoteAll')
    if (!all) return
    const i = ordered.findIndex((m) => m.item === cursor.get(t))
    all.textContent = '批注 ' + (i < 0 ? '' : i + 1 + '/') + ordered.length
  }
  function visit(t, items, m, fromList = false) {
    if (!m || current !== t) return
    cursor.set(t, m.item)
    updateCounter(t)
    readingLayout.jump(t, m.anchor, () => {
      if (
        current !== t ||
        !markers.includes(m) ||
        cursor.get(t) !== m.item ||
        !items.includes(m.item)
      )
        return
      navigating()
      m.jump?.()
      close()
      show(m.item, t, items, false, fromList)
      dismissLater(3500)
    })
  }
  function stepNote(t, items, list, step) {
    const { source, body, viewport } = notePane(t)
    const scroller = body ? viewport : source?.scroll || viewport
    const next = adjacentStop(
      t,
      scroller,
      list.map((m) => m.item),
      step,
      (_, i) => {
        const m = list[i]
        return (
          m.locate?.()?.top ??
          (m.code && source
            ? source.scroll.getBoundingClientRect().top +
              source.heightAt(m.code.from) -
              source.scroll.scrollTop
            : Infinity)
        )
      },
    )
    visit(t, items, list[next])
  }
  const filters = new WeakMap()
  const filterNames = [
    '全部',
    '待处理',
    '已回复',
    '待决策',
    '已解决',
    '待修改',
    '待验收',
    '已完成',
    '仅高亮',
  ]
  const filterTitle = (name) =>
    ({ 待处理: '待回复', 已回复: '讨论中', 已解决: '已解决（全部）' })[name] ||
    name
  function showProgress(header, items) {
    const discussions = items.filter((item) => reviewStatus(item))
    if (!discussions.length) return
    const done = discussions.filter((n) => reviewPhase(n) === '已完成').length
    const waiting = discussions.filter((n) => n.acceptance).length
    const line = el('div', header, 'reviewProgress')
    el('small', line, '', '已完成 ' + done + ' / ' + discussions.length)
    if (waiting) el('small', line, '', '待验收 ' + waiting)
    const meter = el('progress', line)
    meter.max = discussions.length
    meter.value = done
  }
  const matches = noteMatch
  function followRow(t, items, reveal = true) {
    if (t !== current || panel !== 4 || !cfg.show || scope() !== 'current')
      return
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
    const missing = row.closest('.missingNotes')
    if (missing) missing.open = true
    row.setAttribute('aria-current', 'true')
    if (!reveal) return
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
    browsing = undefined
    cfg.noteScope = 'current'
    search = ''
    const field = section.querySelector('.noteSearch')
    if (field) field.value = ''
    schedule()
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
    orderedButtons = ordered.filter((m) => m.button)
    shownButtons.clear()
    if (t.review?.split) {
      const rows = new Map(
        [...notePane(t).viewport.children].map((row, i) => [row, i]),
      )
      const rank = (m) =>
        rows.get(m.anchor.startContainer.parentElement.closest('.pairRow'))
      orderedButtons.sort((a, b) => rank(a) - rank(b))
    }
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
    if (t === current) scheduleNotes()
    return items
  }
  const replyDrafts = new WeakMap()
  let dismissTimer, navigationFrame
  function navigating() {
    // A jump can also trigger a second scroll after CodeMirror measures the target.
    cancelAnimationFrame(navigationFrame)
    navigationFrame = requestAnimationFrame(() => {
      navigationFrame = requestAnimationFrame(() => {
        navigationFrame = 0
      })
    })
  }
  function dismissLater(delay = 320) {
    clearTimeout(dismissTimer)
    dismissTimer = setTimeout(() => {
      if (
        !card.matches(':hover') &&
        !$('.noteEditor[open]') &&
        !card.querySelector('.replyComposer:focus-within')
      )
        close()
    }, delay)
  }
  card.onpointerenter = () => clearTimeout(dismissTimer)
  card.onpointerleave = () => dismissLater()
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (
        opened &&
        !card.contains(e.target) &&
        !e.target.closest('.aiNoteMark,dialog')
      )
        close()
    },
    true,
  )
  function close() {
    clearTimeout(dismissTimer)
    card.hidden = true
    rail.querySelector('.active')?.classList.remove('active')
    opened = null
    emphasize([])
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
  function show(item, t, items, whole = false, fromList = false) {
    const marker = markers.find((m) => m.item === item)
    if (!marker || $('.noteEditor[open]')) return
    clearTimeout(dismissTimer)
    if (opened === item)
      return emphasize(whole ? marker.group.map((m) => m.item) : [item])
    cursor.set(t, item)
    const pane = notePane(t)
    rememberStop(
      t,
      pane.body ? pane.viewport : pane.source?.scroll || pane.viewport,
      item,
      !!marker.code,
    )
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
    followRow(t, items, !fromList)
    closeNote()
    opened = item
    card.replaceChildren()
    const head = el('div', card, 'aiRow')
    const multi = group.length > 1
    const first = group[0].item
    const title = multi
      ? '此处批注' + ' · ' + group.length
      : noteKind(first) + (first.text && !group[0].locate ? ' · 未定位' : '')
    el('strong', head, '', title)
    const body = el('div', card, 'aiNoteBody')
    for (const [i, m] of group.entries()) {
      if (m.item.text && !m.locate)
        el('blockquote', body, '', m.item.visible || m.item.text)
      const record = el('div', body, 'noteRecord')
      if (m.item === item && multi) record.classList.add('activeNote')
      record.onpointerenter = () => {
        emphasize([m.item])
        if (multi)
          for (const child of body.querySelectorAll('.noteRecord'))
            child.classList.toggle('activeNote', child === record)
      }
      if (multi) {
        const label = el('div', record, 'noteKind')
        label.append(
          noteKind(m.item) + (m.item.text && !m.locate ? ' · 未定位' : ''),
        )
      }
      renderRecord(record, m.item, t, items, !m.locate)
    }
    card.hidden = false
    emphasize(whole ? group.map((m) => m.item) : [item])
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
    if (t !== current) {
      if (panel === 4 && scope() !== 'current') crossList()
      return
    }
    if (opened) {
      const key = opened
      close()
      show(key, t, items)
    }
    scheduleNotes()
  }
  async function acceptChanges(t, items, chosen, group) {
    if (
      !chosen.length ||
      t?.acceptingReview ||
      chosen.some((n) => !n.acceptance || !items.includes(n))
    )
      throw Error('批注已变化，请刷新后重试')
    if (
      chosen.length > 1 &&
      !confirm('确认验收这 ' + chosen.length + ' 条修改？正文将保持不变。')
    )
      return
    const patches = new Map()
    for (const n of chosen) {
      const replies = n.replies.map((r) =>
        r.change?.round === n.acceptance
          ? { ...r, change: { ...r.change, outcome: '已验收' } }
          : r,
      )
      patches.set(n, { replies, acceptance: undefined, updated: Date.now() })
    }
    const next = items.map((n) =>
      patches.has(n) ? { ...n, ...patches.get(n) } : n,
    )
    if (t) {
      if (
        !tabs.includes(t) ||
        (await t.aiNotes) !== items ||
        t.aiNotesIdentity !== t.noteIdentity
      )
        throw Error('文件已变化，请重新读取')
      await call('aiNotes', t.path, next, t.noteIdentity)
    } else {
      await call(
        'acceptNotes',
        group.id,
        group.revision,
        chosen.map((n) => items.indexOf(n)),
      )
      invalidate([group.path])
    }
    for (const [n, patch] of patches) Object.assign(n, patch)
    close()
    scheduleNotes()
    list()
    notice('已验收 ' + chosen.length + ' 条修改')
  }
  function acceptanceTools(parent, t, items, shown, group) {
    const pending = shown.filter((n) => n.acceptance)
    if (!pending.length) return
    const bar = el('div', parent, 'aiRow acceptanceTools')
    const rounds = new Map(
      pending.map((n) => [
        n.acceptance,
        n.replies.find((r) => r.change?.round === n.acceptance)?.time,
      ]),
    )
    const menu = studio.select(bar, [
      ['all', '全部轮次'],
      ...[...rounds]
        .sort((a, b) => b[1] - a[1])
        .map(([id, time], i) => [
          id,
          studio.versionTime(time) +
            ':' +
            String(new Date(time).getSeconds()).padStart(2, '0') +
            ' · ' +
            id.slice(0, 4),
        ]),
    ])
    menu.ariaLabel = '验收轮次'
    const subset = () =>
      pending.filter((n) => menu.value === 'all' || n.acceptance === menu.value)
    const btn = studio.button(bar, '验收', () =>
      acceptChanges(t, items, subset(), group),
    )
    menu.onchange = () => {
      btn.textContent = '验收 ' + subset().length + ' 条'
    }
    menu.onchange()
  }
  function renderRecord(body, item, t, items, lost) {
    if (item.resolved) el('small', body, '', reviewPhase(item))
    if (item.linkedFrom)
      el('small', body, '', '来自 ' + item.linkedFrom.version.label).title =
        item.linkedFrom.text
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
        else el('button', bar, '', '编辑').onclick = () => compose(reply, row)
        el('button', bar, '', '删除').onclick = () => {
          if (!confirm('删除这条回复？此操作无法撤销。')) return
          replies.splice(index, 1)
          if (item.manual) reopenNote(item)
          refresh()
        }
        if (reply.topic) el('small', row, '', '关联方案 · ' + reply.topic)
        el('div', row, 'noteText', reply.text)
        if (reply.change) {
          const detail = el('details', row, 'acceptedDiff')
          el(
            'summary',
            detail,
            '',
            '查看修改 · ' + (reply.change.outcome || '待验收'),
          )
          for (const edit of reply.change.edits) {
            el('pre', detail, 'before', '− ' + (edit.before || '（空）'))
            el('pre', detail, 'after', '+ ' + (edit.after || '（删除）'))
          }
          detail.ontoggle = () => {
            if (detail.open) place()
          }
        }
      }
    }
    function refresh() {
      if (item.manual) {
        save(t, items)
        reviewRefresh(t, items)
        return
      }
      paintReplies()
      place()
      if (t === current) sidebar(t, items)
      save(t, items)
    }
    function compose(reply, row) {
      const key = reply || item
      const existing = card.querySelector('.replyComposer')
      existing?.remove()
      const form = el('div', row || body, 'replyComposer')
      if (!row) actions.before(form)
      const field = el('textarea', form)
      field.rows = 3
      field.placeholder = '写下回复…'
      field.setAttribute('aria-label', reply ? '编辑回复' : '回复内容')
      field.value = replyDrafts.get(key) ?? reply?.text ?? ''
      const bar = el('div', form, 'aiRow')
      el('small', bar, '', 'Ctrl+Enter 发送')
      const cancel = el('button', bar, '', '取消')
      const submit = el('button', bar, 'primary', reply ? '保存回复' : '发送')
      submit.disabled = !field.value.trim()
      field.oninput = () => {
        submit.disabled = !field.value.trim()
        replyDrafts.set(key, field.value)
      }
      cancel.onclick = () => {
        replyDrafts.delete(key)
        form.remove()
        place()
        dismissLater()
      }
      submit.onclick = () => {
        const text = field.value.trim()
        if (!text) return
        if (
          t !== current ||
          t.path !== path ||
          cache !== t.aiNotes ||
          !items.includes(item) ||
          (reply && !item.replies?.includes(reply))
        )
          return notice('原批注已变更，请重新打开。')
        replyDrafts.delete(key)
        form.remove()
        if (item.manual) reopenNote(item)
        const replies = (item.replies ??= [])
        if (reply) reply.text = text
        else replies.push({ text, time: Date.now() })
        const index = reply ? replies.indexOf(reply) : replies.length - 1
        const recordIndex = [...card.querySelectorAll('.noteRecord')].indexOf(
          body,
        )
        refresh()
        card
          .querySelectorAll('.noteRecord')
          [recordIndex]?.querySelectorAll('.noteReply')
          [index]?.scrollIntoView({ block: 'nearest', container: 'nearest' })
        dismissLater(3500)
      }
      form.onkeydown = (e) => {
        e.stopPropagation()
        if (e.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          cancel.click()
        }
        if (
          e.target === field &&
          e.key === 'Enter' &&
          (e.ctrlKey || e.metaKey)
        ) {
          e.preventDefault()
          submit.click()
        }
      }
      clearTimeout(dismissTimer)
      place()
      form.scrollIntoView({ block: 'nearest', container: 'nearest' })
      field.focus({ preventScroll: true })
      field.setSelectionRange(field.value.length, field.value.length)
    }
    paintReplies()
    const actions = el('div', body, 'aiRow noteActions')
    const onlyHighlight = noteMatch(item, '仅高亮')
    if (item.acceptance) {
      studio.button(
        actions,
        '验收通过',
        () => acceptChanges(t, items, [item]),
        'primary',
      )
      studio.button(actions, '重新讨论', () => compose())
    }
    if (!onlyHighlight && !item.acceptance)
      el('button', actions, '', '回复').onclick = () => compose()
    if (item.text) {
      el('button', actions, '', '复制原文').onclick = () =>
        call('copy', item.text)
      if (item.manual && item.version) {
        const link = el('button', actions, '', '关联到当前正文')
        link.disabled = !!pendingRestore(t) || !!t.review?.busy
        link.title = link.disabled
          ? '请先完成对比恢复或等待加载'
          : '退出对比后选择正文，确认后保留讨论并重新打开批注'
        link.onclick = studio.guard(async () => {
          if (
            t !== current ||
            pendingRestore(t) ||
            !(await endReview(t)) ||
            t !== current
          )
            return
          relink(t, items, item)
        })
      } else if (lost && item.manual && !t.review)
        el('button', actions, '', '重新定位').onclick = () =>
          relink(t, items, item)
    }
    if (item.manual) {
      if (reviewStatus(item)) {
        const button = el(
          'button',
          actions,
          '',
          item.resolved ? '重新打开' : '标记为已解决',
        )
        if (!item.resolved)
          button.title =
            '下次调用审阅 Skill 时，Agent 将按讨论结论直接修改，修改前会创建基线'
        button.onclick = () => {
          if (item.resolved) reopenNote(item)
          else {
            item.resolved = true
            item.awaitingChange = true
            item.updated = Date.now()
            for (const r of item.replies || [])
              if (r.edits?.length && !r.status) r.status = '已关闭'
          }
          save(t, items)
          reviewRefresh(t, items)
        }
        if (reviewStatus(item) === '已回复')
          el('button', actions, '', '重新审阅').onclick = () => {
            reopenNote(item)
            save(t, items)
            reviewRefresh(t, items)
          }
      }
      el('button', actions, '', onlyHighlight ? '添加批注' : '编辑').onclick =
        () =>
          edit(item, async (answer) => {
            if (t.path !== path || cache !== t.aiNotes)
              return notice('原批注已变更，请重新打开。')
            reopenNote(item)
            item.reviewId ??= crypto.randomUUID()
            item.answer = answer
            await save(t, items)
            scheduleNotes()
          })
    } else {
      el('button', actions, '', '复制内容').onclick = () =>
        call('copy', item.answer)
    }
    el('button', actions, '', onlyHighlight ? '取消高亮' : '删除').onclick =
      async (e) => {
        if (item.replies?.length) {
          if (!confirmRemoval([item])) return
        } else if (e.currentTarget.textContent !== '确认删除') {
          e.currentTarget.textContent = '确认删除'
          return
        }
        close()
        checked.delete(item)
        items.splice(items.indexOf(item), 1)
        await save(t, items)
        scheduleNotes()
      }
  }
  let relinking
  function cancelRelink() {
    relinking?.remove()
    relinking = null
  }
  function relink(t, items, item) {
    close()
    cancelRelink()
    const path = t.path,
      cache = t.aiNotes
    const bar = (relinking = el('div', document.body, 'noteRelink'))
    el(
      'span',
      bar,
      '',
      item.version
        ? '选择当前原文，确认后保留讨论并撤回待执行状态'
        : '在正文中重新选择文字',
    )
    const confirm = el('button', bar, '', '确认关联')
    confirm.onpointerdown = (e) => e.preventDefault()
    confirm.onclick = studio.guard(async () => {
      if (
        current !== t ||
        t.review ||
        path !== t.path ||
        cache !== t.aiNotes ||
        !items.includes(item)
      )
        return cancelRelink()
      const snap = noteSelection()
      if (!snap) return notice('请先在正文中选择新的关联文字')
      const { text, visual, visible, origin } = snap.item
      const index = items.indexOf(item)
      const replacement = {
        ...item,
        text,
        visual,
        visible,
        origin,
        updated: Date.now(),
      }
      if (item.version)
        replacement.linkedFrom = { version: item.version, text: item.text }
      delete replacement.version
      if (replacement.resolved) reopenNote(replacement)
      const copy = items.slice()
      copy[index] = replacement
      if (path) await call('aiNotes', path, copy, t.noteIdentity)
      Object.assign(item, replacement)
      delete item.version
      delete item.awaitingChange
      cancelRelink()
      cursor.set(t, item)
      scheduleNotes()
      notice('已重新关联批注')
    })
    el('button', bar, '', '取消').onclick = cancelRelink
  }
  function place() {
    const currentMark = markers.find((m) => m.item === opened)
    if (opened && !currentMark?.locate) {
      const area = $('#work').getBoundingClientRect()
      const row = section.querySelector('.noteEntry[aria-current=true]')
      const y = row?.getBoundingClientRect().top || area.top + 40
      const grip = $('#widthGrip').getBoundingClientRect()
      const available = (grip.width ? grip.left : area.right) - area.left - 20
      card.style.width = card.style.maxWidth =
        Math.max(1, Math.min(360, available)) + 'px'
      card.style.maxHeight = Math.max(90, area.height - 54) + 'px'
      card.style.left = area.left + 8 + 'px'
      card.style.top =
        Math.max(
          area.top + 36,
          Math.min(area.bottom - card.offsetHeight - 8, y),
        ) + 'px'
      return
    }
    const marker = currentMark?.group[0].button
    const anchor =
      marker && !marker.hidden ? marker : rail.querySelector('.aiNoteAll')
    if (anchor) {
      rail.querySelector('.active')?.classList.remove('active')
      if (anchor === marker) marker.classList.add('active')
      const paired = pairedWith.get(anchor)
      if (paired && !paired.hidden && paired.isConnected && !margin.hidden)
        placeReviewPopup(card, paired)
      else placeBeside(card, anchor)
    }
  }
  function placeBeside(popup, button) {
    const box = $('#work').getBoundingClientRect()
    const anchor = button.getBoundingClientRect()
    const viewport = rail.getBoundingClientRect()
    const grip = $('#widthGrip').getBoundingClientRect()
    const outer = Math.max(anchor.right, grip.width ? grip.right : 0) + 8
    const room = outer + 360 + 8 <= box.right
    const inner = anchor.left - (margin.hidden ? 8 : badgePitch + 8)
    popup.style.width = popup.style.maxWidth =
      Math.max(
        0,
        Math.min(360, room ? box.right - outer - 8 : inner - box.left - 8),
      ) + 'px'
    popup.style.left =
      (room ? outer : Math.max(box.left + 8, inner - popup.offsetWidth)) + 'px'
    popup.style.top =
      viewport.top +
      annotationTop(popup, viewport, anchor, room ? 6 : 36) +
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
        const { review, side } = snap
        if (review && (side === 'base' || review.view !== 'latest'))
          item.version = {
            id: revisionId(review, side),
            label: side === 'base' ? review.label : review.viewLabel,
            digest: await revisionDigest(review, side),
          }
        if (
          (review || t.review) &&
          (t !== current ||
            t.review !== review ||
            review?.busy ||
            review?.split !== snap.split)
        )
          return notice('对比版本已变化，请重新选择')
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
          const { source } = notePane(t)
          if (source) {
            const head = source.selection().to
            source.restoreSelection({ anchor: head, head })
          }
          getSelection().removeAllRanges()
          scheduleNotes()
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
  function noteDialog({ title, context, value, commit }) {
    const dialog = el('dialog', document.body, 'noteEditor')
    dialog.setAttribute('aria-label', title)
    el('strong', dialog, '', title)
    el('blockquote', dialog, '', context)
    const field = el('textarea', dialog)
    field.value = value
    field.placeholder = '写下想法，留空仅高亮'
    field.setAttribute('aria-label', '批注内容')
    const actions = el('div', dialog, 'aiRow')
    el('button', actions, '', '取消').onclick = () => dialog.close()
    const submit = el('button', actions, 'primary')
    field.oninput = () => {
      submit.textContent = field.value.trim() ? '保存批注' : '仅高亮'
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
    dialog.onclose = () => {
      dialog.remove()
      if (opened) dismissLater(3500)
    }
    dialog.showModal()
    field.focus()
  }
  let search = '',
    request = 0
  // A sidebar jump changes the editor, not the list being browsed.
  let browsing
  const collapsed = new Set()
  const scope = () =>
    Object.hasOwn(noteScopes, cfg.noteScope) ? cfg.noteScope : 'current'
  // Keep the input attached during async refreshes, including while the
  // user has selected a query for replacement or is composing with an IME.
  function scopeControls(render) {
    let header = section.querySelector('.noteHeader')
    if (!header) {
      section.replaceChildren()
      header = el('div', section, 'noteHeader')
      const menu = el('select', header, 'noteScope')
      menu.setAttribute('aria-label', '批注范围')
      for (const [id, label] of Object.entries(noteScopes))
        menu.add(new Option(label, id))
      menu.onchange = () => {
        browsing = undefined
        cfg.noteScope = menu.value
        schedule()
        close()
        list()
      }
      const field = el('input', header, 'noteSearch')
      field.type = 'search'
      field.placeholder = '搜索批注、原文或文件名'
      field.value = search
      field.oncompositionend = () => field.oninput()
    }
    const menu = header.querySelector('.noteScope')
    menu.querySelector('[value="directory"]').disabled = !current.path
    menu.value = scope()
    const field = header.querySelector('.noteSearch')
    while (header.nextSibling) header.nextSibling.remove()
    while (field.nextSibling) field.nextSibling.remove()
    field.oninput = (event) => {
      if (event?.isComposing) return
      search = field.value
      checked.clear()
      section.scrollTop = 0
      render()
    }
    return header
  }
  async function jumpToNote(item, t, items) {
    if (t !== current) return
    let marker = markers.find((m) => m.item === item)
    if (!marker?.locate && item.version && !pendingRestore(t)) {
      const versions = await studio.baselines(t, documentValue(t))
      if (t !== current || pendingRestore(t)) return
      const option = versions.items.find(
        ([key, , disabled, , meta]) =>
          !disabled && (meta?.commit || key) === item.version.id,
      )
      if (
        option &&
        (await revisionDigest(
          { viewText: await versions.get(option[0]) },
          'view',
        )) === item.version.digest &&
        t === current &&
        !pendingRestore(t)
      ) {
        if (!t.review) await compare('none', option[0])
        else await loadReview(t, 'none', option[0])
        if (t !== current) return
        await draw()
        marker = markers.find((m) => m.item === item)
      }
    }
    if (
      !marker?.locate &&
      !item.version &&
      t.review?.view &&
      t.review.view !== 'latest' &&
      !pendingRestore(t)
    ) {
      await loadReview(t, 'none', 'latest')
      if (t !== current) return
      await draw()
      marker = markers.find((m) => m.item === item)
    }
    visit(t, items, marker, true)
  }
  async function crossList() {
    const token = ++request,
      t = current,
      mode = scope()
    const valid = () =>
      token === request && current === t && panel === 4 && mode === scope()
    if (!section.querySelector('.noteScope')) scopeControls(list)
    try {
      const context = browsing
      const origin = context?.origin ?? t
      const groups = await noteGroups(mode, context?.directoryFile)
      if (!valid()) return
      if (mode !== 'directory') {
        for (const tab of tabs) {
          if (!tab.path && tab.aiNotes && !tab.home) {
            const items = await tab.aiNotes
            if (items?.length)
              groups.push({
                live: tab,
                id: tab.id,
                path: name(tab),
                status: 'draft',
                items,
              })
          }
        }
      }
      if (!valid()) return
      for (const g of groups) {
        g.time = g.items.reduce(
          (time, n) => Math.max(time, n.updated || n.time || 0),
          0,
        )
        g.active =
          g.live === t ||
          (!g.live && g.path === t.path && g.status === 'linked')
      }
      groups.sort(
        (a, b) =>
          (context?.order.get(a.id) ?? Infinity) -
            (context?.order.get(b.id) ?? Infinity) ||
          Number(b.active) - Number(a.active) ||
          b.time - a.time,
      )
      const selected = new Set()
      function render() {
        selected.clear()
        if (!valid()) return
        const scroll = section.scrollTop
        const header = scopeControls(render)
        const filter = filters.get(origin) || '全部'
        const select = el('select', header, 'noteFilter')
        select.setAttribute('aria-label', '筛选批注')
        const term = search.trim().toLowerCase()
        const entries = groups
          .flatMap((g) => g.items.map((item, index) => ({ g, item, index })))
          .filter(({ g, item }) => noteSearch(item, g.path, term))
        showProgress(
          header,
          entries.map((e) => e.item),
        )
        for (const f of filterNames)
          select.add(
            new Option(
              filterTitle(f) +
                ' (' +
                entries.filter((e) => matches(e.item, f)).length +
                ')',
              f,
            ),
          )
        select.value = filter
        select.onchange = () => {
          filters.set(origin, select.value)
          selected.clear()
          render()
        }
        const visible = entries.filter((e) => matches(e.item, filter))
        if (!visible.length) {
          el(
            'p',
            section,
            '',
            mode === 'directory' && !t.path
              ? '请先打开已保存的文档'
              : '暂无符合条件的批注',
          )
        } else {
          const mapped = new Map()
          for (const e of visible) {
            if (!mapped.has(e.g)) mapped.set(e.g, [])
            mapped.get(e.g).push(e)
          }
          const { check, fileCheck } = bulkControls(
            header,
            t,
            visible.map((e) => e.item),
            visible.map((e) => e.item),
            mapped,
            selected,
          )
          for (const [g, rows] of mapped) {
            const details = el('details', section, 'noteGroup')
            details.open = !collapsed.has(g.id)
            details.ontoggle = () => {
              if (details.isConnected)
                details.open ? collapsed.delete(g.id) : collapsed.add(g.id)
            }
            const available = ['linked', 'draft'].includes(g.status)
            const awaiting = rows.filter((e) =>
              matches(e.item, '待 Agent 处理'),
            ).length
            const summary = el(
              'summary',
              details,
              '',
              basename(g.path || '旧版批注') +
                ' · ' +
                rows.length +
                (awaiting && filter !== '待修改'
                  ? ' · 待修改 ' + awaiting
                  : '') +
                (available ? '' : ' · 文件不可用'),
            )
            summary.title = g.path
            fileCheck(summary, rows, g.path || '旧版批注')
            if (g.status === 'linked')
              acceptanceTools(
                details,
                g.live,
                g.items,
                rows.map((e) => e.item),
                g,
              )
            for (const { item, index } of rows) {
              const row = entry(
                details,
                item,
                index,
                check,
                g.active && cursor.get(t) === item,
                false,
              )
              row.onclick = studio.guard(async () => {
                if (!available) {
                  close()
                  opened = item
                  card.replaceChildren()
                  const header = el('div', card, 'aiRow')
                  el('strong', header, '', '文件不可用')
                  const body = el('div', card, 'aiNoteBody')
                  el('blockquote', body, '', item.visible || item.text)
                  if (item.answer) el('div', body, 'noteText', item.answer)
                  for (const r of item.replies || [])
                    el('div', body, 'noteReply', r.text)
                  card.hidden = false
                  place()
                  dismissLater(3500)
                  return
                }
                if (g.status !== 'draft')
                  await call('checkNoteTarget', g.id, g.revision)
                if (!valid()) return
                browsing = {
                  origin,
                  directoryFile: context?.directoryFile ?? t.path,
                  order: new Map(groups.map((group, i) => [group.id, i])),
                  target: g.status === 'draft' ? g.live : g.path,
                }
                if (g.status === 'draft') {
                  if (!tabs.includes(g.live)) throw Error('草稿已关闭')
                  await activate(g.live)
                } else {
                  if (g.live !== current) await openFiles([g.path])
                  if (current !== noteTab(g.id))
                    throw Error('文件身份已改变，请刷新批注')
                }
                const tab = current,
                  items = await load(tab)
                if (tab !== current || !items) return
                const target = items[index]
                if (
                  !target ||
                  target.text !== item.text ||
                  target.answer !== item.answer
                )
                  throw Error('批注已变化，请刷新')
                cursor.set(tab, target)
                await draw()
                await jumpToNote(target, tab, items)
              })
            }
          }
        }
        section.scrollTop = scroll
      }
      render()
    } catch (e) {
      if (valid()) notice(e.message)
    }
  }
  const checked = new Set()
  function list(fromNavigation = false) {
    if (panel !== 4) return
    checked.clear()
    if (
      browsing &&
      section.querySelector('.noteScope') &&
      (browsing.target === current || browsing.target === current.path)
    ) {
      if (scope() !== 'current') return crossList()
      if (
        fromNavigation === true &&
        browsing.rows &&
        hasDocument(current) &&
        !current.pages
      )
        return scheduleNotes()
    }
    browsing = undefined
    section.scrollTop = 0
    const t = current
    scopeControls(list)
    if (scope() !== 'current') return crossList()
    if (!hasDocument(t) || t.pages) {
      el('p', section, '', t.pages ? '分页文件不支持批注' : '请先打开文档')
      return
    }
    el('p', section, '', '选中文字，右键添加批注或仅高亮')
    load(t).catch((e) => notice(e.message))
  }
  function bulkControls(parent, t, items, subset, groups, selected = checked) {
    const tools = el('div', parent, 'noteTools')
    const label = el('label', tools)
    const all = el('input', label)
    all.type = 'checkbox'
    label.append('全选')
    const remove = el('button', tools)
    const inputs = new Map()
    const files = new Map()
    function syncCheck(input, count, total) {
      input.checked = count === total
      input.indeterminate = count > 0 && count < total
    }
    function update() {
      const count = selected.size
      syncCheck(all, count, subset.length)
      for (const [input, items] of files) {
        const n = items.reduce(
          (sum, item) => sum + Number(selected.has(item)),
          0,
        )
        syncCheck(input, n, items.length)
      }
      remove.disabled = !count
      remove.textContent = count ? '批量删除 (' + count + ')' : '批量删除'
    }
    function selectItems(items, on) {
      for (const item of items) {
        inputs.get(item).checked = on
        if (on) selected.add(item)
        else selected.delete(item)
      }
      update()
    }
    all.onchange = () => selectItems(subset, all.checked)
    function fileCheck(summary, rows, title) {
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.title = '全选此文件的批注'
      input.setAttribute('aria-label', '全选 ' + title + ' 的批注')
      input.onclick = (e) => e.stopPropagation()
      const items = rows.map((row) => row.item)
      input.onchange = () => selectItems(items, input.checked)
      files.set(input, items)
      summary.prepend(input)
    }
    remove.onclick = async () => {
      if (groups) {
        const changes = [...groups]
          .map(([g, rows]) => ({
            g,
            indices: rows
              .filter((e) => selected.has(e.item))
              .map((e) => e.index),
          }))
          .filter((c) => c.indices.length)
        if (
          !changes.length ||
          t !== current ||
          !confirm(
            '删除 ' +
              changes.length +
              ' 个文件中的 ' +
              selected.size +
              ' 条批注及其全部回复？此操作无法撤销。',
          )
        )
          return
        remove.disabled = true
        try {
          close()
          await call(
            'deleteSelectedNotes',
            changes
              .filter((c) => c.g.status !== 'draft')
              .map(({ g, indices }) => ({
                id: g.id,
                status: g.status,
                revision: g.revision,
                expected: indices.map((i) => g.items[i]),
                indices,
              })),
          )
          for (const { g } of changes) {
            if (g.live) {
              for (let i = g.items.length - 1; i >= 0; i--)
                if (selected.has(g.items[i])) g.items.splice(i, 1)
            } else if (g.status === 'linked') invalidate([g.path])
          }
          selected.clear()
          scheduleNotes()
          list()
        } catch (e) {
          notice(e.message)
          list()
        }
        return
      }
      if (!selected.size || t !== current || !confirmRemoval([...selected]))
        return
      remove.disabled = true
      close()
      for (let i = items.length - 1; i >= 0; i--)
        if (selected.has(items[i])) {
          items.splice(i, 1)
        }
      selected.clear()
      scheduleNotes()
      await save(t, items)
    }
    update()
    function check(wrapper, item, i) {
      const input = el('input', wrapper)
      input.type = 'checkbox'
      input.checked = selected.has(item)
      input.setAttribute('aria-label', '选择第 ' + (i + 1) + ' 条批注')
      inputs.set(item, input)
      input.onchange = () => {
        if (input.checked) selected.add(item)
        else selected.delete(item)
        update()
      }
    }
    return { check, fileCheck }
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
    if (scope() !== 'current') return crossList()
    const scroll = section.scrollTop
    const filter = filters.get(t) || '全部'
    const header = scopeControls(() => sidebar(t, items))
    const searched = ordered.filter((m) =>
      noteSearch(m.item, t.path, search.trim().toLowerCase()),
    )
    const select = el('select', header, 'noteFilter')
    select.setAttribute('aria-label', '筛选批注')
    showProgress(
      header,
      searched.map((m) => m.item),
    )
    for (const name of filterNames) {
      const count = searched.filter((m) => matches(m.item, name)).length
      select.add(new Option(filterTitle(name) + ' (' + count + ')', name))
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
    const visible = searched.filter((m) => matches(m.item, filter))
    acceptanceTools(
      header,
      t,
      items,
      visible.map((m) => m.item),
    )
    const shown = new Set(visible.map((m) => m.item))
    for (const item of checked) if (!shown.has(item)) checked.delete(item)
    const pending = visible.filter((m) => reviewStatus(m.item) === '待处理')
    if (pending.length) {
      const bar = el('div', header, 'noteSteps')
      el('span', bar, '', '待回复 ' + pending.length)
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
    const { check } = bulkControls(
      header,
      t,
      items,
      visible.map((m) => m.item),
    )
    let missing
    const rows = Array.from(ordered.entries())
    const ranks = browsing?.target === t && browsing.rows
    if (ranks)
      rows.sort(
        (a, b) =>
          (ranks.get(a[1].item) ?? Infinity) -
          (ranks.get(b[1].item) ?? Infinity),
      )
    for (const [i, m] of rows) {
      const { item, locate } = m
      if (!shown.has(item)) continue
      const lost =
        !locate &&
        item.text &&
        !item.version &&
        (!t.review || t.review.view === 'latest')
      if (lost && !missing) {
        missing = el('details', section, 'noteGroup missingNotes')
        missing.open = true
        el(
          'summary',
          missing,
          '',
          '未定位 · ' +
            visible.filter((m) => m.item.text && !m.locate && !m.item.version)
              .length,
        )
      }
      const row = entry(
        lost ? missing : section,
        item,
        i,
        check,
        cursor.get(t) === item,
        lost,
      )
      row.onclick = studio.guard(() => {
        if (!ranks && (item.version || t.review))
          browsing = {
            target: t,
            rows: new Map(rows.map(([, m], i) => [m.item, i])),
          }
        return jumpToNote(item, t, items)
      })
    }
    section.scrollTop = scroll
  }
  function entry(parent, item, i, check, active, lost) {
    const wrapper = el('div', parent, 'noteRow')
    check(wrapper, item, i)
    const row = el('button', wrapper, 'noteEntry')
    row.dataset.index = i
    if (active) row.setAttribute('aria-current', 'true')
    const status = lost ? '未定位' : reviewStatus(item) || noteKind(item)
    row.dataset.status = status
    const glyph =
      {
        未定位: 'Unlink',
        已解决: 'CircleCheck',
        待决策: 'CircleHelp',
        已回复: 'MessagesSquare',
        仅高亮: 'Highlighter',
      }[status] || 'MessageSquare'
    row.append(
      lucide.createElement(lucide.icons[glyph] || lucide.icons.MessageSquare),
    )
    const text = (item.visible || item.text || '全文批注')
      .replace(/\s+/g, ' ')
      .trim()
    const label = Array.from(text.slice(0, 80)).slice(0, 24).join('')
    el(
      'span',
      row,
      'noteQuote',
      label + (text.length > label.length ? '…' : ''),
    )
    const phase = reviewPhase(item)
    if (['待修改', '待验收'].includes(phase)) el('small', row, 'phase', phase)
    row.title = [lost ? status : phase, item.version?.label]
      .filter(Boolean)
      .join(' · ')
    row.setAttribute('aria-label', row.title + ' · ' + label)
    if (item.replies?.some((r) => r.codex && r.unread))
      el('i', row, 'unreadReply').title = '新回复'
    if (item.replies?.length)
      el('small', row, 'replyCount', String(item.replies.length)).title =
        '回复数'
    row.onpointerenter = () => emphasize([item])
    row.onpointerleave = () => emphasize(opened ? [opened] : [])
    return row
  }
  let markers = [],
    orderedButtons = [],
    shownButtons = new Set()
  async function draw() {
    const t = current
    visibleBadges = []
    alignBadges()
    rail.replaceChildren()
    ordered = []
    markers = []
    orderedButtons = []
    shownButtons.clear()
    CSS.highlights.delete('resolvedNotes')
    CSS.highlights.delete('readingNotes')
    const serial = ++generation,
      review = t?.review
    if (!hasDocument(t) || review?.busy || t.pages || !t.aiNotes) return
    const pending = t.aiNotes
    const items = await pending.catch(() => [])
    let viewDigest, baseDigest
    if (review?.viewText != null && items.some((item) => item.version)) {
      if (review.view !== 'latest')
        viewDigest = await revisionDigest(review, 'view')
      if (review.split) baseDigest = await revisionDigest(review, 'base')
    }
    if (
      serial !== generation ||
      current !== t ||
      t.review !== review ||
      pending !== t.aiNotes
    )
      return
    const { body, source, viewport } = notePane(t)
    if (!viewport) return
    resize.disconnect()
    resize.observe($('#work'))
    if (items.length) resize.observe(viewport)
    const cells =
      review?.split && items.length
        ? {
            view: viewport.querySelectorAll('pre[data-side="view"]'),
            base: viewport.querySelectorAll('pre[data-side="base"]'),
          }
        : null
    const ranges = []
    const marks = new Highlight(),
      resolvedMarks = new Highlight()
    const index = items.length && body ? noteIndex(body) : null
    const text = source && items.length ? source.text() : ''
    const projected = index && quoteLookup(index, index.text)
    const rawQuote = source && quoteLookup(source, text)
    const splitQuotes = cells && {
      view: quoteLookup(cells.view[0] || review, review.viewText),
      base: quoteLookup(cells.base[0] || cells, review.text),
    }
    const groups = new Map()
    const viewId = viewDigest && revisionId(review, 'view'),
      baseId = baseDigest && revisionId(review, 'base')
    for (const item of items) {
      let locate,
        fragments,
        code,
        anchor,
        jump,
        offset = Infinity,
        key = item
      const side = item.version
        ? viewDigest &&
          item.version.id === viewId &&
          item.version.digest === viewDigest
          ? 'view'
          : baseDigest &&
              item.version.id === baseId &&
              item.version.digest === baseDigest
            ? 'base'
            : null
        : !review || review.view === 'latest'
          ? 'view'
          : null
      const paint = item.resolved ? resolvedMarks : marks
      function bindRange(range) {
        anchor = range
        locate = () => range.getClientRects()[0]
        jump = () => {
          if (body === t.body && body && !locate()) expandChapters(t)
          const rect = locate()
          if (rect)
            viewport.scrollTop +=
              rect.top -
              viewport.getBoundingClientRect().top -
              viewport.clientHeight / 3
        }
      }
      if (item.text && side && cells) {
        const from = splitQuotes[side](
          item,
          item.text,
          item.origin || item.visual,
        )
        if (from >= 0) {
          fragments = splitNoteRanges(
            cells[side],
            from,
            from + item.text.length,
          )
          if (fragments.length) {
            offset = from
            key = side + ':' + from + ':' + item.text.length
            bindRange(fragments[0])
            if (item.manual)
              for (const fragment of fragments) paint.add(fragment)
          }
        }
      }
      if (item.text && side && source) {
        const from =
          !item.manual && item.at >= 0 && text.startsWith(item.text, item.at)
            ? item.at
            : rawQuote(item, item.text, item.origin || item.visual)
        if (from >= 0) {
          offset = from
          key = 'source:' + from + ':' + item.text.length
          code = { from, to: from + item.text.length, resolved: item.resolved }
          if (item.manual) ranges.push(code)
          locate = () => source.rangeBox(from, from)
          jump = () => source.revealNote(from)
        }
      }
      if (item.text && side && index) {
        const needle = (item.visible || item.text).replace(/\n\n/g, '')
        const at = projected(item, needle, item.visual || item.origin)
        if (at >= 0) {
          const range = index.range(at, needle.length)
          fragments = [range]
          if (item.manual) paint.add(range)
          if (!locate || t.mode === 'split') {
            if (!Number.isFinite(offset)) offset = at
            key = 'body:' + at + ':' + needle.length
            bindRange(range)
          }
        }
      }
      // Group by resolved range, never by the quote alone.
      const group = groups.get(key) || []
      groups.set(key, group)
      const marker = {
        item,
        fragments,
        code,
        side,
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
      if (group.length > 1 || !locate) continue
      const button = (marker.button = el('button', rail, 'aiNoteMark'))
      button.hidden = true
      button.classList.toggle('manual', !!item.manual)
      // Allow crossing the adjacent lane to reach a difference popup.
      let hoverTimer
      button.onclick = () => show(item, t, items, true)
      button.onpointerenter = () => {
        if (card.querySelector('.replyComposer:focus-within')) return
        if (!displayed) return show(item, t, items, true)
        hoverTimer = setTimeout(
          () => {
            if (button.isConnected && button.matches(':hover'))
              show(item, t, items, true)
          },
          pairedWith.has(button) ? 100 : 160,
        )
      }
      button.onpointerleave = () => {
        clearTimeout(hoverTimer)
        if (opened) dismissLater()
      }
    }
    if (items.length) navigation(t, items)
    if (marks.size) CSS.highlights.set('readingNotes', marks)
    if (resolvedMarks.size) CSS.highlights.set('resolvedNotes', resolvedMarks)
    if (source && (ranges.length || markedEditors.has(source))) {
      source.markNotes(ranges)
      if (ranges.length) markedEditors.add(source)
      else markedEditors.delete(source)
    }
    updateBadge(items)
    if (items.length) sidebar(t, items)
    else if (panel === 4 && section.querySelector('.noteTools')) {
      filters.delete(t)
      list()
    }
    layout()
  }
  function layout() {
    if (current?.review) return scheduleLayout()
    readingLayout.measure(current, 'notes', measureNotes)
  }
  // Compare original screen coordinates, never the position snapped on the last frame.
  function alignBadges() {
    const diffs = current?.review?.visibleBadges || []
    const next = new Map()
    let i = 0
    for (const [index, row] of visibleBadges.entries()) {
      if (!row.button.isConnected || row.button.hidden) continue
      while (i < diffs.length && diffs[i].y < row.y - 11) i++
      const diff = diffs[i]
      let top = row.y
      if (
        diff &&
        diff.y >= row.origin + 32 &&
        Math.abs(diff.y - row.y) <= 11 &&
        diff.y - (visibleBadges[index - 1]?.aligned ?? -Infinity) >= 23 &&
        (visibleBadges[index + 1]?.y ?? Infinity) - diff.y >= 23
      ) {
        top = diff.y
        next.set(row.button, diff.button)
        i++
      }
      row.aligned = top
      row.button.style.top = top - row.origin + 'px'
    }
    for (const [button, diff] of pairedWith)
      if (next.get(button) !== diff) diff.classList.remove('paired')
    for (const [button, diff] of next)
      if (pairedWith.get(button) !== diff) diff.classList.add('paired')
    pairedWith = next
    if (opened) place()
  }
  function measureNotes() {
    if (!markers.length) return
    const { viewport: body, source } = notePane(current)
    if (!body) return
    const box = $('#work').getBoundingClientRect()
    const viewport = body.getBoundingClientRect()
    // The instant editor's toolbar lives inside #work. Other toolbars sit above it.
    const left = annotationLeft(box, viewport)
    const split = current.review?.split
    const candidates = anchorWindow(orderedButtons, viewport, (m) => {
      if (m.anchor) {
        const block = split
          ? m.anchor.startContainer.parentElement.closest('.pairRow')
          : readingLayout.block(current, m.anchor)
        return (block || m.anchor).getBoundingClientRect()
      }
      if (m.code && source) {
        const top =
          viewport.top + source.heightAt(m.code.from) - source.scroll.scrollTop
        return { top, bottom: top + 40, height: 40 }
      }
    })
    // Keep exact ranges independent. Only combine their badges while the
    // lines are too close to display two buttons without overlap.
    const visible = []
    for (const m of candidates) {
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
      if (rect && y >= 0 && y <= viewport.height - 24)
        visible.push({ m, y: split ? y : Math.max(34, y) })
    }
    return () => {
      visibleBadges = []
      rail.style.top = viewport.top - box.top + 'px'
      rail.style.left = left + 'px'
      const nextButtons = new Set()
      visible.sort((a, b) =>
        a.m.side === b.m.side ? a.y - b.y : a.m.side === 'view' ? -1 : 1,
      )
      for (let i = 0; i < visible.length; ) {
        const { m, y } = visible[i++]
        const group = [...m.exact]
        while (
          i < visible.length &&
          visible[i].m.side === m.side &&
          visible[i].y - y < 24
        ) {
          const next = visible[i++].m
          if (!next.button.hidden) next.button.hidden = true
          group.push(...next.exact)
        }
        for (const entry of group) entry.group = group
        const button = m.button
        nextButtons.add(button)
        if (button.hidden) button.hidden = false
        if (!split && !margin.hidden)
          visibleBadges.push({
            button,
            y: y + viewport.top,
            origin: viewport.top,
          })
        else button.style.top = y + 'px'
        button.style.left =
          split && m.side === 'view'
            ? viewport.left + viewport.width / 2 - box.left - left - 41 + 'px'
            : ''
        if (button.textContent !== String(group.length)) {
          button.textContent = String(group.length)
          const icon = lucide.createElement(lucide.icons.MessageSquare)
          icon.setAttribute('aria-hidden', 'true')
          button.prepend(icon)
          button.classList.toggle('dense', group.length >= 10)
          button.classList.toggle('hundreds', group.length >= 100)
          button.setAttribute('aria-label', '此处 ' + group.length + ' 条批注')
        }
        button.classList.toggle(
          'manual',
          group.some((entry) => entry.item.manual),
        )
      }
      for (const b of shownButtons) if (!nextButtons.has(b)) b.hidden = true
      shownButtons = nextButtons
      alignBadges()
      if (highlighted.length) emphasize(highlighted)
    }
  }
  function scheduleNotes() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(draw)
  }
  let active, mode
  function sync() {
    if (current !== active || current?.review) cancelRelink()
    if (
      active === current &&
      mode === current?.mode &&
      current?.aiNotesPath === current?.path &&
      current?.aiNotesIdentity === current?.noteIdentity
    ) {
      scheduleNotes()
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
    visibleBadges = []
    alignBadges()
    rail.replaceChildren()
    markers = []
    orderedButtons = []
    shownButtons.clear()
    CSS.highlights.delete('resolvedNotes')
    CSS.highlights.delete('readingNotes')
    load(current).catch((e) => notice('批注读取失败：' + e.message))
  }
  window.addEventListener('document-mode', sync)
  document.addEventListener(
    'scroll',
    (e) => {
      if (current?.pane?.contains(e.target) || surface.contains(e.target)) {
        if (!navigationFrame && !$('.noteEditor[open]')) {
          if (opened) close()
          if (displayed) closeNote()
        }
        layout()
      }
    },
    true,
  )
  const resize = new ResizeObserver(layout)
  resize.observe($('#work'))
  let timer
  function changed(t) {
    if (t !== current || !markers.length) return
    clearTimeout(timer)
    timer = setTimeout(scheduleNotes, 300)
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && relinking) cancelRelink()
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
  function reviewChanged() {
    if (current?.review) cancelRelink()
    generation++
    close()
    visibleBadges = []
    alignBadges()
    rail.replaceChildren()
    markers = []
    orderedButtons = []
    shownButtons.clear()
    ordered = []
    CSS.highlights.delete('resolvedNotes')
    CSS.highlights.delete('readingNotes')
    scheduleNotes()
  }
  return {
    close,
    navigating,
    alignBadges,
    measureNotes,
    selection: noteSelection,
    create,
    list,
    changed,
    invalidate,
    reviewChanged,
  }
}
