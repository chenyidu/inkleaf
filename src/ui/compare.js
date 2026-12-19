// Compare the contents of reading blocks. Never attach annotations to the editable DOM.
const note = $('#note'),
  margin = $('#annotations'),
  baseSelect = $('#base')
const kinds = {
  edit: ['改', '内容修改'],
  add: ['＋', '新增内容'],
  remove: ['−', '删除内容'],
}
let displayed,
  pinned = false,
  closeTimer,
  layoutFrame,
  observed
const resizeReview = new ResizeObserver(scheduleLayout)
function describe(node) {
  const copy = node.cloneNode(true)
  copy
    .querySelectorAll('.vditor-wysiwyg__preview,.vditor-copy,.katex,svg,ul,ol')
    .forEach((n) => n.remove())
  copy.querySelectorAll('br').forEach((n) => n.replaceWith('\n'))
  copy.querySelectorAll('img').forEach((n) => n.replaceWith(n.alt || '图片'))
  copy
    .querySelectorAll('input[type=checkbox]')
    .forEach((n) => n.replaceWith(n.checked ? '已完成 · ' : '待办 · '))
  const text = (
    node.tagName === 'TR'
      ? [...copy.cells].map((c) => c.textContent.trim()).join('  ·  ')
      : copy.textContent
  )
    .replace(/\u200b/g, '')
    .trim()
  const links = [...node.querySelectorAll('a[href],img[src]')]
    .filter((n) => !n.closest('.vditor-wysiwyg__preview'))
    .map((n) => n.getAttribute('href') || n.getAttribute('src'))
  const style = [...copy.querySelectorAll('strong,em,s,del,mark,code')].map(
    (n) => [n.tagName, n.textContent, n.className],
  )
  const key = JSON.stringify([
    node.tagName,
    node.dataset.type,
    text,
    links,
    style,
  ])
  return { node, text, links, key }
}
function readingBlocks(root) {
  const result = []
  function visit(node) {
    if (node.matches('table,ul,ol,blockquote')) {
      const children = node.matches('table') ? node.rows : node.children
      for (const child of children) visit(child)
      return
    }
    const block = describe(node)
    if (block.text || block.links.length) result.push(block)
    if (node.matches('li'))
      for (const list of node.querySelectorAll(':scope > ul,:scope > ol'))
        visit(list)
  }
  for (const node of root.children) visit(node)
  return result
}
function diffBlocks(t, text) {
  const template = document.createElement('template')
  template.innerHTML = t.editor.vditor.lute.Md2VditorDOM(text)
  const previous = readingBlocks(template.content),
    present = readingBlocks(t.body)
  const delta = Diff.diffArrays(previous, present, {
    comparator: (a, b) => a.key === b.key,
    timeout: 1200,
  })
  if (!delta) throw Error('文档变更过多，请选择更近的提交。')
  const changes = []
  let offset = 0
  for (let i = 0; i < delta.length; i++) {
    const part = delta[i]
    if (!part.added && !part.removed) {
      offset += part.count
      continue
    }
    const old = part.removed ? part.value : []
    const fresh = part.added
      ? part.value
      : delta[i + 1]?.added
        ? delta[++i].value
        : []
    for (let j = 0; j < fresh.length; j++) {
      const before = old[j],
        after = fresh[j]
      const kind = before ? 'edit' : 'add'
      const pieces =
        before && before.text.length + after.text.length < 5000
          ? Diff.diffChars(before.text, after.text, { maxEditLength: 300 })
          : null
      changes.push({ kind, before, after, pieces, anchor: after.node })
    }
    offset += fresh.length
    if (old.length > fresh.length) {
      const deleted = old.slice(fresh.length)
      changes.push({
        kind: 'remove',
        before: {
          text: deleted.map((n) => n.text).join('\n\n'),
          links: deleted.flatMap((n) => n.links),
        },
        anchor: present[offset]?.node || present.at(-1)?.node || t.body,
        atEnd: !present[offset],
      })
    }
  }
  return changes
}

// CodeMirror virtualizes its DOM. Keep logical line numbers across scrolls
// and group adjacent changes into a single note.
function diffText(t, base) {
  const lines = (text) => (text ? normalizeText(text).split('\n') : [])
  const present = lines(documentValue(t))
  // Trim equal ends first so a changed line in a repetitive log stays at its actual position.
  const previous = lines(base)
  let offset = 0,
    end = present.length,
    oldEnd = previous.length
  while (offset < end && present[offset] === previous[offset]) offset++
  while (
    oldEnd > offset &&
    end > offset &&
    previous[oldEnd - 1] === present[end - 1]
  ) {
    oldEnd--
    end--
  }
  const delta = Diff.diffArrays(
    previous.slice(offset, oldEnd),
    present.slice(offset, end),
    { timeout: 1200 },
  )
  if (!delta) throw Error('文档变更过多，请选择更近的提交。')
  const changes = []
  const block = (part) =>
    part.length ? { text: part.join('\n'), links: [] } : null
  for (let i = 0; i < delta.length; i++) {
    const part = delta[i]
    if (!part.added && !part.removed) {
      offset += part.count
      continue
    }
    const old = part.removed ? part.value : []
    const fresh = part.added
      ? part.value
      : delta[i + 1]?.added
        ? delta[++i].value
        : []
    const before = block(old),
      after = block(fresh)
    const number = Math.min(offset + 1, t.sourceView.lines())
    const kind = !before ? 'add' : !after ? 'remove' : 'edit'
    const pieces =
      before && after && before.text.length + after.text.length < 5000
        ? Diff.diffChars(before.text, after.text, { maxEditLength: 300 })
        : null
    changes.push({
      kind,
      before,
      after,
      pieces,
      number,
      count: fresh.length,
      atEnd: offset >= present.length,
      anchor: {
        getBoundingClientRect: () => t.sourceView.lineBox(number),
        scrollIntoView: () => t.sourceView.goto(number),
      },
    })
    offset += fresh.length
  }
  return changes
}

// Highlight with ranges so undo, serialization, links and selection stay intact.
function ranges(change) {
  const block = change.after
  if (!block) return []
  const node = block.node
  const all = () => {
    const range = new Range()
    range.selectNodeContents(node)
    return [range]
  }
  if (!change.pieces || node.textContent.trim() !== block.text) return all()
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  const nodes = []
  let length = 0
  while (walker.nextNode()) {
    const text = walker.currentNode
    nodes.push({ text, start: length, end: length + text.length })
    length += text.length
  }
  let cursor = node.textContent.indexOf(block.text)
  const found = []
  for (const part of change.pieces) {
    if (part.removed) continue
    const end = cursor + part.value.length
    if (part.added)
      for (const n of nodes) {
        if (n.end <= cursor || n.start >= end) continue
        const r = new Range()
        r.setStart(n.text, Math.max(0, cursor - n.start))
        r.setEnd(n.text, Math.min(n.text.length, end - n.start))
        found.push(r)
      }
    cursor = end
  }
  return found.length ? found : all()
}
function scheduleLayout() {
  if (!current?.review || layoutFrame) return
  layoutFrame = requestAnimationFrame(() => {
    layoutFrame = 0
    layoutNotes()
  })
}
function layoutNotes() {
  const review = current?.review
  if (!review || review.busy) return
  const area = margin.getBoundingClientRect(),
    body = current.scroll.getBoundingClientRect()
  const right = Math.min(area.width - 31, body.right - area.left - 35)
  // Read all anchor rectangles before changing visibility or positioning.
  const boxes = review.changes.map((change) =>
    change.anchor.getBoundingClientRect(),
  )
  let last = -Infinity
  for (const [index, change] of review.changes.entries()) {
    const box = boxes[index]
    const deletion = change.kind === 'remove'
    let y =
      (change.atEnd ? box.bottom : box.top) - area.top + (deletion ? -13 : 3)
    if (change.anchor === current.body) y = 36
    // Cull at the original position before reserving space for neighbours.
    const outside = y + 23 <= 0 || y >= area.height
    if (change.line) change.line.hidden = outside
    if (outside) {
      change.button.hidden = true
      continue
    }
    if (change.line) {
      change.line.style.left = body.left - area.left + 44 + 'px'
      change.line.style.top = y + 12 + 'px'
    }
    y = Math.max(y, last + 26)
    last = y
    change.button.style.left = right + 'px'
    change.button.style.top = y + 'px'
    change.button.hidden = y >= area.height
  }
  if (displayed) {
    if (displayed.button.hidden) closeNote()
    else positionNote()
  }
}
function closeNote() {
  clearTimeout(closeTimer)
  displayed?.button.classList.remove('active')
  displayed = null
  pinned = false
  note.hidden = true
}
function later() {
  if (!pinned) closeTimer = setTimeout(closeNote, 220)
}
function positionNote() {
  const area = margin.getBoundingClientRect(),
    button = displayed.button.getBoundingClientRect()
  const y = button.top - area.top
  const x = button.left - area.left
  const width = note.offsetWidth,
    height = note.offsetHeight
  const room = x + width + 42 <= area.width
  note.style.left = Math.max(8, room ? x + 35 : x - width - 8) + 'px'
  const anchor = displayed.anchor.getBoundingClientRect()
  const below = Math.max(y + 31, anchor.bottom - area.top + 8)
  const desired = room
    ? y
    : below + height < area.height
      ? below
      : y - height > 0
        ? y - height - 9
        : y + 34
  note.style.top =
    Math.max(6, Math.min(desired, area.height - height - 6)) + 'px'
}
function showNote(change, lock) {
  if (pinned && !lock) return
  closeNote()
  const review = current.review
  displayed = change
  pinned = lock
  change.button.classList.add('active')
  review.index = review.changes.indexOf(change)
  statusReview()
  note.replaceChildren()
  note.dataset.kind = change.kind
  const bar = el('div', note, 'noteTitle')
  el('strong', bar, '', kinds[change.kind][1])
  el('small', bar, '', lock ? '已固定' : '点击标记固定')
  const close = el('button', bar, '', '×')
  close.title = '关闭批注'
  close.onclick = closeNote
  function paragraph(block, old) {
    if (!block) return
    el('div', note, 'labelText', old ? review.label : '当前正文')
    const box = el('div', note, 'noteText ' + (old ? 'previous' : 'present'))
    if (change.pieces) {
      for (const piece of change.pieces) {
        if (old ? piece.added : piece.removed) continue
        el(piece.added || piece.removed ? 'mark' : 'span', box, '', piece.value)
      }
    } else
      el('mark', box, '', block.text || (current.language ? '（空行）' : ''))
    if (
      block.links.length &&
      String(change.before?.links) !== String(change.after?.links)
    )
      el('div', box, 'destinations', block.links.join('\n'))
  }
  paragraph(change.before, true)
  paragraph(change.after, false)
  if (
    change.before &&
    change.after &&
    change.before.text === change.after.text &&
    String(change.before.links) === String(change.after.links)
  )
    el('small', note, 'labelText', '文字相同，格式发生变化')
  if (lock && !current.pages && !current.external) {
    let patch
    try {
      patch = localPatch(current, review, change)
    } catch {}
    if (patch != null)
      studio.button(
        note,
        '恢复此处',
        () => restoreReview(review, patch),
        'restorePart',
      )
  }
  note.hidden = false
  note.scrollTop = 0
  positionNote()
}
note.onmouseenter = () => clearTimeout(closeTimer)
note.onmouseleave = later
document.addEventListener(
  'pointerdown',
  (e) => {
    if (displayed && !note.contains(e.target) && !margin.contains(e.target))
      closeNote()
  },
  true,
)
function statusReview() {
  const r = current.review,
    n = r.changes.length
  $('#reviewStatus').textContent =
    (current.pages ? '当前页 · ' : '') +
    (r.busy
      ? '读取中…'
      : r.error ||
        (!n
          ? '正文无差异'
          : r.index < 0
            ? n + ' 处变更'
            : r.index + 1 + ' / ' + n + ' 处'))
  $('#reviewStatus').title = r.error || '悬停查看，点击固定批注'
  $('#diffPrev').disabled = $('#diffNext').disabled = !n || r.busy
}
function syncReview(t) {
  closeNote()
  resizeReview.disconnect()
  observed?.removeEventListener('scroll', scheduleLayout)
  observed = null
  for (const key of ['reviewAdded', 'reviewChanged']) CSS.highlights.delete(key)
  margin.replaceChildren()
  const r = t.review
  $('#comparison').hidden = margin.hidden = !r
  $('#compare').classList.toggle('on', !!r)
  if (t.language) t.sourceView.setReview(r?.changes || [])
  if (!r) return
  studio.fill(baseSelect, r.options)
  const disk = t.external && r.revision === 'disk'
  $('#restoreBase').hidden =
    !!t.pages || r.busy || r.text == null || (!disk && r.text === r.current)
  $('#restoreBase').textContent = disk ? '使用磁盘内容' : '恢复此版本'
  $('#keepMine').hidden = $('#saveMine').hidden = !t.external || !!t.pages
  baseSelect.value = r.revision
  baseSelect.title = baseSelect.selectedOptions[0]?.text || ''
  baseSelect.disabled = r.busy
  statusReview()
  if (!r.changes.length) return
  const added = new Highlight(),
    changed = new Highlight()
  for (const c of r.changes) {
    const button = el('button', margin, '', kinds[c.kind][0])
    button.dataset.kind = c.kind
    button.setAttribute('aria-label', kinds[c.kind][1] + '，点击固定批注')
    button.onmouseenter = () => showNote(c, false)
    button.onmouseleave = later
    button.onclick = () =>
      displayed === c && pinned ? closeNote() : showNote(c, true)
    c.button = button
    if (c.kind === 'remove') c.line = el('div', margin, 'deletionLine')
    if (t.language) continue
    for (const range of ranges(c))
      (c.kind === 'add' ? added : changed).add(range)
  }
  CSS.highlights.set('reviewAdded', added)
  CSS.highlights.set('reviewChanged', changed)
  observed = t.scroll
  observed.addEventListener('scroll', scheduleLayout)
  resizeReview.observe(observed)
  if (t.body) for (const child of t.body.children) resizeReview.observe(child)
  layoutNotes()
}
function jumpChange(step) {
  const r = current.review,
    n = r.changes.length
  if (!n || r.busy) return
  const i = r.index < 0 ? (step > 0 ? 0 : n - 1) : (r.index + step + n) % n
  const change = r.changes[i]
  const tall =
    change.anchor.getBoundingClientRect().height >= current.scroll.clientHeight
  change.anchor.scrollIntoView({
    block: tall ? (change.atEnd ? 'end' : 'start') : 'center',
  })
  layoutNotes()
  showNote(change, true)
}
async function loadReview(t, revision) {
  const r = (t.review = { ...t.review })
  r.busy = true
  r.text = null
  r.current = documentValue(t)
  r.file = t.path
  r.changes = []
  r.index = -1
  r.revision = revision
  r.error = ''
  if (t === current) syncReview(t)
  try {
    const versions = await studio.baselines(t)
    if (r !== t.review) return
    r.options = versions.items
    if (!revision || !versions.items.some(([key]) => key === revision))
      revision = versions.preferred
    r.revision = revision
    const item = r.options.find(([key]) => key === revision)
    if (!item) throw Error(versions.error || '暂无可对比版本')
    r.label = item[1].split(' · ').slice(0, 2).join(' · ')
    if (revision === 'disk' && versions.error && !t.external)
      r.error = versions.error
    const text = await versions.get(revision)
    if (r !== t.review) return
    r.text = text
    r.changes = t.language ? diffText(t, text) : diffBlocks(t, text)
    if (r.changes.length) r.error = ''
    else if (r.current !== text) r.error = '排版或源码不同，正文无差异'
  } catch (e) {
    if (r !== t.review) return
    r.error = e.message.split('Error: ').pop()
  } finally {
    if (r === t.review) {
      r.busy = false
      if (t === current) syncReview(t)
    }
  }
}
function endReview(t) {
  delete t.review
  if (t === current) syncReview(t)
}
function compare() {
  const t = current
  if (t.review) {
    endReview(t)
    return
  }
  if (!t.path || !hasDocument(t) || t.composing) {
    notice('请先打开已保存的文件')
    return
  }
  hideFind()
  if (!t.reading) {
    setReading(t, true)
    schedule()
  }
  t.review = { options: [['HEAD', '上次提交']] }
  loadReview(t)
}
$('#compare').onclick = compare
baseSelect.onchange = () => loadReview(current, baseSelect.value)
$('#diffPrev').onclick = () => jumpChange(-1)
$('#diffNext').onclick = () => jumpChange(1)
$('#diffClose').onclick = () => endReview(current)

// Only offer a partial restore when the annotation identifies one source change.
function localPatch(t, r, change) {
  if (t.language) {
    const next = r.current ? r.current.split('\n') : []
    const index = change.atEnd ? next.length : change.number - 1
    next.splice(
      index,
      change.count,
      ...(change.before ? change.before.text.split('\n') : []),
    )
    return next.join('\n')
  }
  const parts = Diff.diffLines(r.text, r.current, { timeout: 150 })
  if (!parts) return
  let offset = 0,
    match
  for (let i = 0; i < parts.length; i++) {
    const d = parts[i]
    if (!d.removed && !d.added) {
      offset += d.value.length
      continue
    }
    const old = d.removed ? d.value : ''
    const now = d.added ? d.value : parts[i + 1]?.added ? parts[++i].value : ''
    if (
      (!change.after || now.includes(change.after.text)) &&
      (!change.before || old.includes(change.before.text))
    ) {
      if (match != null) return
      match =
        r.current.slice(0, offset) + old + r.current.slice(offset + now.length)
    }
    offset += now.length
  }
  if (match != null) {
    const changes = diffBlocks(t, match)
    if (
      changes.length === 1 &&
      changes[0].anchor === change.anchor &&
      changes[0].before?.text === change.before?.text
    )
      return match
  }
}
async function restoreReview(r, patch) {
  const t = current
  const verify = () => {
    if (t !== current || t.review !== r || r.file !== t.path || r.busy)
      throw Error('版本已变化，请重新对比')
    studio.validate(t, r.current)
  }
  verify()
  const disk = t.external && r.revision === 'disk'
  if (
    !confirm(
      disk
        ? '放弃当前编辑，使用磁盘内容？'
        : (patch != null
            ? '恢复这处差异？'
            : '将全文恢复到「' + r.label + '」？') +
            '开启自动保存后会写回文件。',
    )
  )
    return
  await call('snapshot', t.path, r.current, '恢复前')
  verify()
  if (disk) {
    const data = await call('checkDisk', t.path, t.page)
    verify()
    if (!data || data.pages || normalizeText(data.text) !== r.text)
      throw Error('磁盘已变更，请重新对比')
    endReview(t)
    await applyDisk(t, data)
    t.external = false
    studio.track(t, false)
    await call('finishReload', t.path, t.id, true)
    showSaveState()
  } else {
    studio.edit(t, r.current, patch ?? r.text)
    if (patch != null && t === current) await loadReview(t, r.revision)
  }
}
$('#restoreBase').onclick = () =>
  studio.guard(() => restoreReview(current.review))()
$('#keepMine').onclick = () => studio.guard(() => save(current))()
$('#saveMine').onclick = () => studio.guard(() => save(current, true))()
$('#diskStatus').onclick = () => {
  if (current.review) loadReview(current, 'disk')
  else compare()
}
