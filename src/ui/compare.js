// Compare the contents of reading blocks. Never attach annotations to the editable DOM.
const note = $('#note'),
  margin = $('#annotations'),
  baseSelect = $('#base'),
  viewSelect = $('#viewVersion'),
  surface = $('#reviewSurface')
const kinds = {
  edit: ['改', '内容修改'],
  add: ['＋', '新增内容'],
  remove: ['−', '删除内容'],
}
let displayed, closeTimer, layoutFrame, observed
const resizeReview = new ResizeObserver(() => {
  scheduleLayout()
  const r = current?.review
  if (!r || r.busy || !observed) return
  reviewRail(current, r)
})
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
function reviewFragment(t, text, historicalBody) {
  const template = document.createElement('template')
  if (historicalBody) template.content.append(historyMarkdown(t, text))
  else template.innerHTML = t.editor.vditor.lute.Md2VditorDOM(text)
  return template.content
}
const ignoreFlags = () =>
  Object.fromEntries(
    [...document.querySelectorAll('#ignoreOptions input:checked')].map((x) => [
      x.value,
      true,
    ]),
  )
$('#ignoreOptions').onchange = () => {
  if (!current.review) return
  current.review.flags = ignoreFlags()
  loadReview(current, current.review.revision)
}
function diffKey(s, f) {
  if (f.space) s = s.replace(/\s/g, '')
  return f.case ? s.toLowerCase() : s
}
// Retain both original slices on equal runs. Only actual changes are patchable.
function filteredParts(before, after, f) {
  const tokenize = (s) =>
    (s.match(/[^\n]*\n|[^\n]+$/g) || []).map((raw, i) => ({
      raw,
      i,
      key:
        diffKey(raw.replace(/\n$/, ''), f) +
        (f.blank || raw.endsWith('\n') ? '' : '\n'),
    }))
  const a = tokenize(before),
    b = tokenize(after)
  const keep = (x) => !f.blank || x.raw.trim()
  const prev = a.filter(keep),
    now = b.filter(keep)
  const delta = Diff.diffArrays(prev, now, {
    comparator: (x, y) => x.key === y.key,
    timeout: 1200,
  })
  if (!delta) throw Error('变更过多，请选择更近的版本')
  const out = []
  let ai = 0,
    bi = 0,
    pi = 0,
    ni = 0
  const slice = (arr, i, end) =>
    arr
      .slice(i, end)
      .map((x) => x.raw)
      .join('')
  function same(x, y) {
    if (x !== ai || y !== bi)
      out.push({
        value: slice(b, bi, y),
        oldValue: slice(a, ai, x),
        count: y - bi,
        oldCount: x - ai,
      })
    ai = x
    bi = y
  }
  for (let i = 0; i < delta.length; i++) {
    const part = delta[i]
    if (!part.added && !part.removed) {
      pi += part.count
      ni += part.count
      if (f.blank) {
        // Keep matching lines opposite each other even with different-sized blank runs.
        for (let j = part.count; j > 0; j--) {
          const x = prev[pi - j].i,
            y = now[ni - j].i
          if (x - ai !== y - bi) same(x, y)
          if (
            j > 1 &&
            (prev[pi - j + 1].i !== x + 1 || now[ni - j + 1].i !== y + 1)
          )
            same(x + 1, y + 1)
        }
      }
      same(prev[pi - 1].i + 1, now[ni - 1].i + 1)
      continue
    }
    const del = part.removed ? part.count : 0,
      add = part.added ? part.count : delta[i + 1]?.added ? delta[++i].count : 0
    same(del ? prev[pi].i : ai, add ? now[ni].i : bi)
    if (del) {
      pi += del
      const end = prev[pi - 1].i + 1
      out.push({ removed: true, value: slice(a, ai, end), count: end - ai })
      ai = end
    }
    if (add) {
      ni += add
      const end = now[ni - 1].i + 1
      out.push({ added: true, value: slice(b, bi, end), count: end - bi })
      bi = end
    }
  }
  same(a.length, b.length)
  return out
}
function patchReviewRange(text, start, end, replacement) {
  const prefix = text.slice(0, start),
    suffix = text.slice(end)
  // An ignored terminal line break can leave an insertion at an unterminated EOF.
  if (replacement && prefix && !prefix.endsWith('\n'))
    replacement = '\n' + replacement
  if (replacement && suffix && !replacement.endsWith('\n')) replacement += '\n'
  return prefix + replacement + suffix
}
function paintSplit(pre, a, b, isLeft) {
  if (a == null || b == null || a.length + b.length > 5000) return
  const pieces = Diff.diffChars(b, a, { maxEditLength: 300 })
  if (!pieces) return
  pre.replaceChildren()
  for (const p of pieces) {
    if (isLeft ? p.removed : p.added) continue
    if (p.added || p.removed) el('mark', pre, '', p.value)
    else pre.append(p.value)
  }
}
function reviewRail(t, r) {
  const rail = $('#diffRail')
  const list = r.split ? r.hunks : r.changes
  if (!list.length) return
  const height = Math.max(1, observed.scrollHeight)
  const origin = observed.getBoundingClientRect().top
  const positions = list.map((c) => {
    if (c.number) return (c.number - 1) / (r.source || t.sourceView).lines()
    const node = r.split ? c : c.anchor
    return (
      (node.getBoundingClientRect().top - origin + observed.scrollTop) / height
    )
  })
  positions.forEach((p, i) => {
    const b = rail.children[i] || el('button', rail, list[i].kind || 'edit')
    b.title = '跳转到第 ' + (i + 1) + ' 处变更'
    b.style.top = Math.max(0, Math.min(100, 100 * p)) + '%'
    b.onclick = () => jumpChange(1, i)
  })
}
function flashPatch(t, r) {
  if (!r.flash) return
  const { start, added } = r.flash
  delete r.flash
  const line = r.viewText.slice(0, start).split('\n').length
  const last = line + added.replace(/\n$/, '').split('\n').length - 1
  let nodes = []
  if (r.split) {
    const rows = [...surface.querySelectorAll('.pairRow[data-start]')]
    nodes = rows.filter(
      (n) => +n.dataset.start <= last && +n.dataset.end >= line,
    )
    if (!nodes.length) nodes = [rows.at(-1)]
  } else if (t.language) {
    const view = r.source || t.sourceView
    view.goto(Math.min(line, view.lines()))
    return requestAnimationFrame(() => {
      if (current === t && t.review === r) view.flash(line, last)
    })
  } else {
    const blocks = readingBlocks(r.body || t.body)
    const { ranges } = mappedBlocks(r.viewText, blocks)
    nodes = [...ranges]
      .filter(([, m]) => m.start < last && m.end >= line)
      .map(([node]) => node)
    if (!nodes.length)
      nodes = [
        blocks.find((b) => ranges.get(b.node)?.start >= line)?.node ||
          blocks.at(-1)?.node,
      ]
  }
  nodes[0]?.scrollIntoView({ block: 'nearest' })
  for (const n of nodes)
    n?.animate(
      [{ backgroundColor: '#e8b42c88' }, { backgroundColor: 'transparent' }],
      1600,
    )
}
function diffBlocks(t, text, historicalBody, r) {
  const previous = readingBlocks(reviewFragment(t, text, historicalBody)),
    present = readingBlocks(historicalBody || t.body)
  if (r?.filtered)
    for (const x of [...previous, ...present]) x.key = diffKey(x.key, r.flags)
  if (r) r.blocks = { previous, present }
  // Prefer a same-position match to a repeated neighbour. Otherwise restoring
  // one duplicate can turn its sibling into an unrelated insertion/deletion.
  if (previous.length === present.length)
    previous.forEach((block, i) => {
      if (block.key === present[i].key) block.aligned = present[i].aligned = i
    })
  const delta = Diff.diffArrays(previous, present, {
    comparator: (a, b) => a.key === b.key && a.aligned === b.aligned,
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
        removed: deleted,
        before: {
          text: deleted.map((n) => n.text).join('\n\n'),
          links: deleted.flatMap((n) => n.links),
        },
        anchor:
          present[offset]?.node ||
          present.at(-1)?.node ||
          historicalBody ||
          t.body,
        atEnd: !present[offset],
      })
    }
  }
  return changes
}

// CodeMirror virtualizes its DOM. Keep logical line numbers across scrolls
// and group adjacent changes into a single note.
function diffText(t, base, r) {
  const lines = (text) => (text ? normalizeText(text).split('\n') : [])
  const present = lines(r.viewText)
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
  if (r.filtered) offset = 0
  let sourceOffset = 0
  const delta = r.filtered
    ? r.parts.map((p) => {
        const start = sourceOffset
        if (!p.removed) sourceOffset += p.value.length
        return {
          ...p,
          start,
          raw: p.value,
          value: p.value ? p.value.replace(/\n$/, '').split('\n') : [],
        }
      })
    : Diff.diffArrays(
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
    const number = Math.min(offset + 1, present.length || 1)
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
      rawPatch: r.filtered
        ? {
            start: part.start,
            end: part.start + (delta[i].added ? delta[i].raw.length : 0),
            replacement: part.removed ? part.raw : '',
          }
        : null,
      atEnd: offset >= present.length,
      anchor: {
        getBoundingClientRect: () => (r.source || t.sourceView).lineBox(number),
        scrollIntoView: () => (r.source || t.sourceView).goto(number),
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
// Two 26px hit targets separated by a 4px gutter.
const badgePitch = 30
function annotationLeft(area, body) {
  const grip = $('#widthGrip').getBoundingClientRect()
  const edge = Math.min(area.width - 60, body.right - area.left - 35)
  return grip.width ? Math.min(edge, grip.left - area.left - 29) : edge
}
// Sorted anchors allow a fresh viewport lookup after jumps, zoom and reflow.
// Measure current geometry rather than extrapolating cached pixel positions.
function anchorWindow(entries, area, boxFor) {
  if (entries.length < 64) return entries
  let lo = 0,
    hi = entries.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1,
      rect = boxFor(entries[mid])
    if (!rect || !rect.height) return entries
    if (rect.bottom < area.top - 80) lo = mid + 1
    else hi = mid
  }
  let end = lo
  while (end < entries.length) {
    const rect = boxFor(entries[end])
    if (rect?.top > area.bottom + 80) break
    end++
  }
  return entries.slice(lo, end)
}
function layoutNotes() {
  const review = current?.review
  if (!review || review.busy) return
  const paintNotes = readingNotes.measureNotes()
  if (margin.hidden || !observed) return paintNotes?.()
  const area = margin.getBoundingClientRect(),
    body = observed.getBoundingClientRect()
  const right = annotationLeft(area, body) - badgePitch
  const visible = []
  // Read all anchor rectangles before changing visibility or positioning.
  const candidates = anchorWindow(review.changes, area, (c) =>
    c.anchor.getBoundingClientRect(),
  )
  const boxes = candidates.map((c) => c.anchor.getBoundingClientRect())
  const reserved = $('.aiNoteRail .noteNav') ? 34 : -Infinity
  const previous = review.onScreen || new Set()
  const next = new Set()
  let last = -Infinity
  for (const [index, change] of candidates.entries()) {
    const box = boxes[index]
    const deletion = change.kind === 'remove'
    let y =
      (change.atEnd ? box.bottom : box.top) - area.top + (deletion ? -13 : 3)
    if (change.anchor === (review.body || current.body)) y = 36
    // Cull at the original position before reserving space for neighbours.
    const outside = y + 23 <= 0 || y >= area.height
    if (outside) continue
    next.add(change)
    if (change.line?.hidden) change.line.hidden = false
    if (change.line) {
      change.line.style.left = body.left - area.left + 44 + 'px'
      change.line.style.top = y + 12 + 'px'
    }
    y = Math.max(y, reserved, last + 26)
    last = y
    change.button.style.left = right + 'px'
    change.button.style.top = y + 'px'
    const offscreen = y >= area.height
    if (change.button.hidden !== offscreen) change.button.hidden = offscreen
    if (!change.button.hidden)
      visible.push({ button: change.button, y: area.top + y })
  }
  for (const c of previous)
    if (!next.has(c)) {
      c.button.hidden = true
      if (c.line) c.line.hidden = true
    }
  review.onScreen = next
  review.visibleBadges = visible
  if (paintNotes) paintNotes()
  else readingNotes.alignBadges()
  if (displayed) {
    if (displayed.button.hidden) closeNote()
    else positionNote()
  }
}
function closeNote() {
  clearTimeout(closeTimer)
  displayed?.button.classList.remove('active')
  displayed?.line?.classList.remove('focusedDeletion')
  CSS.highlights.delete('activeDifference')
  displayed = null
  note.hidden = true
}
function later() {
  clearTimeout(closeTimer)
  closeTimer = setTimeout(closeNote, 320)
}
function annotationTop(popup, area, button, topInset) {
  const y = button.top - area.top
  const below = Math.max(topInset, button.bottom - area.top + 8)
  const available = area.height - below - 6
  const above = y - 8 - topInset
  // Both horizontal layouts start one row below the badge. Keep the controls
  // usable when the badge is close to the bottom of the viewport.
  const flip = available < 140 && above > available
  popup.style.maxHeight =
    Math.max(0, Math.min(420, area.height * 0.65, flip ? above : available)) +
    'px'
  return flip ? Math.max(topInset, y - popup.offsetHeight - 8) : below
}
function positionNote() {
  placeReviewPopup(note, displayed.button)
}
function placeReviewPopup(popup, badge) {
  const area = margin.getBoundingClientRect(),
    button = badge.getBoundingClientRect()
  const x = button.left - area.left
  // Leave both marker lanes and the width grip reachable, even in a narrow pane.
  const grip = $('#widthGrip').getBoundingClientRect()
  const outer =
    Math.max(
      button.right - area.left + badgePitch,
      grip.width ? grip.right - area.left : 0,
    ) + 8
  const room = outer + 360 + 8 <= area.width
  const width = Math.max(
    0,
    Math.min(360, room ? area.width - outer - 8 : x - 16),
  )
  popup.style.width = popup.style.maxWidth = width + 'px'
  const topInset = !room && $('.noteNav') ? 36 : 6
  // The difference is absolute in #work. The reading card is fixed to the window.
  const top = annotationTop(popup, area, button, topInset)
  popup.style.top = top + (popup === note ? 0 : area.top) + 'px'
  popup.style.left =
    Math.max(8, room ? outer : x - width - 8) +
    (popup === note ? 0 : area.left) +
    'px'
}
function showNote(change) {
  if ($('.noteEditor[open],.replyComposer:focus-within')) return
  readingNotes.close()
  closeNote()
  const review = current.review
  displayed = change
  change.button.classList.add('active')
  change.line?.classList.add('focusedDeletion')
  if (change.after?.node)
    CSS.highlights.set('activeDifference', new Highlight(...ranges(change)))
  else if (change.number && change.count) {
    const highlight = new Highlight()
    for (const span of $('#work').querySelectorAll(
      '[data-diff-line="' + change.number + '"]',
    )) {
      const range = new Range()
      range.selectNodeContents(span)
      highlight.add(range)
    }
    CSS.highlights.set('activeDifference', highlight)
  }
  rememberStop(review, observed, change, !!change.number)
  review.index = review.changes.indexOf(change)
  statusReview()
  note.replaceChildren()
  note.dataset.kind = change.kind
  const bar = el('div', note, 'noteTitle')
  el('strong', bar, '', kinds[change.kind][1])
  const close = el('button', bar, '', '×')
  close.title = '关闭批注'
  close.onclick = closeNote
  function paragraph(block, old) {
    if (!block) return
    el('div', note, 'labelText', old ? review.label : review.viewLabel)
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
  if (canRestore(current, review)) {
    // For long Markdown a full re-render verifies the patch. Only pay that
    // cost on an explicit restore, never while navigating or hovering.
    const defer = !current.language && review.current.length >= 65536
    function verifiedPatch() {
      if (!canRestore(current, review)) return
      try {
        return localPatch(current, review, change)
      } catch {}
    }
    const patch = defer ? undefined : verifiedPatch()
    if (defer || patch != null)
      studio.button(
        note,
        '恢复此处',
        (event) => {
          if (!canRestore(current, review)) return
          const text = defer ? verifiedPatch() : patch
          if (text != null) return restoreReview(review, text)
          const button = event.currentTarget
          button.textContent = '在分屏中恢复…'
          button.onclick = () => {
            if (canRestore(current, review)) switchReview(true)
          }
          notice('无法单独定位此处，请在分屏中确认源码范围')
        },
        'restorePart',
      )
    else
      studio.button(
        note,
        '在分屏中恢复…',
        () => switchReview(true),
        'restorePart',
      ).title = '无法单独定位此批注，请在分屏中确认源码范围'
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
// History is a separate read-only projection. Never replace the live editor or its undo stack.
function historyMarkdown(t, text) {
  const tmp = document.createElement('template')
  tmp.innerHTML = t.editor.vditor.lute.Md2HTML(text)
  publishDocument.clean(tmp.content)
  for (const n of tmp.content.querySelectorAll('*')) {
    for (const key of [
      'id',
      'name',
      'contenteditable',
      'autofocus',
      'tabindex',
    ])
      n.removeAttribute(key)
    if (n.matches('input,button,select,textarea')) n.disabled = true
  }
  for (const img of tmp.content.querySelectorAll('img')) {
    const src = img.getAttribute('src') || ''
    if (/^(https?:|\/\/)/i.test(src))
      img.replaceWith(document.createTextNode(img.alt || src))
  }
  for (const code of tmp.content.querySelectorAll(
    'pre > code.language-mermaid,pre > code.language-math',
  )) {
    const block = document.createElement('div')
    block.className = code.className
    block.textContent = code.textContent
    code.parentNode.replaceWith(block)
  }
  restoreParagraphGaps(tmp.content, text)
  return tmp.content
}
function showHistory(t, r) {
  if (t.language) {
    const box = el('div', surface, 'sourceBox')
    r.source = SourceEditor.mount(
      box,
      r.viewText,
      () => {},
      scheduleLayout,
      t.language,
      true,
      cfg.invisibles,
      indentString(t),
      t.tabSize,
    )
    r.source.setReview(r.changes)
    return r.source.scroll
  }
  surface.append(r.body)
  if (!r.rendered) {
    r.rendered = true
    updateImages({ body: r.body, id: t.id })
    if (r.body.querySelector('.language-math'))
      Vditor.mathRender(r.body, { cdn, math: { engine: 'KaTeX' } })
  }
  if (r.body.querySelector('.language-mermaid'))
    Vditor.mermaidRender(r.body, cdn, dark() ? 'dark' : 'classic')
  return r.body
}
// One scroll container keeps both columns aligned even across inserted lines and wraps.
function showSplit(r, host = surface) {
  const header = el('div', host, 'pairHeading')
  el('strong', header, '', '查看 · ' + r.viewLabel).title = viewSelect.title
  el('strong', header, 'pairBase', '对比 · ' + r.label).title = baseSelect.title
  const rows = el('div', host, 'pairRows')
  rows.tabIndex = 0
  const offsets = { view: 0, base: 0 }
  r.hunks = []
  let offset = 0,
    left = 1,
    right = 1
  for (let i = 0; i < r.parts.length; i++) {
    const part = r.parts[i]
    const changed = part.added || part.removed
    const old = part.added ? null : part
    const next = !part.removed
      ? part
      : r.parts[i + 1]?.added
        ? r.parts[++i]
        : null
    // Bound DOM size for long logs by grouping lines into chunks.
    const chunk =
      changed && Math.max(old?.count || 0, next?.count || 0) < 100 ? 1 : r.chunk
    const lines = (block) =>
      block?.value ? block.value.replace(/\n$/, '').split('\n') : []
    const a = lines(next),
      b =
        old?.oldValue !== undefined
          ? old.oldValue
            ? lines({ value: old.oldValue })
            : []
          : lines(old)
    for (let j = 0; j < Math.max(a.length, b.length); j += chunk) {
      const row = el('div', rows, changed ? 'pairRow delta' : 'pairRow')
      if (j < a.length) {
        row.dataset.start = left + j
        row.dataset.end = left + Math.min(a.length, j + chunk) - 1
      }
      if (changed && !j) {
        r.hunks.push(row)
        if (canRestore(current, r)) {
          const start = offset,
            end = start + (next?.value.length || 0)
          const button = studio.button(
            row,
            '←',
            () =>
              restoreReview(
                r,
                patchReviewRange(r.current, start, end, old?.value || ''),
              ),
            'restoreHunk',
          )
          button.title = '将右侧这处变更恢复到左侧当前版本'
          button.setAttribute('aria-label', button.title)
        }
      }
      for (const [block, num, values] of [
        [next, left, a],
        [old, right, b],
      ]) {
        const cell = el('div', row, j < values.length ? '' : 'missing')
        if (j >= values.length) continue
        const line = el('span', cell, '', String(num + j))
        line.title = '起始行号'
        const pre = el('pre', cell, '', values.slice(j, j + chunk).join('\n'))
        if (host === surface) {
          const side = values === a ? 'view' : 'base'
          pre.dataset.side = side
          pre.dataset.from = offsets[side]
          offsets[side] += pre.textContent.length + 1
        }
        if (changed && chunk === 1) paintSplit(pre, a[j], b[j], values === a)
        if (
          changed &&
          j + chunk >= values.length &&
          !block.value.endsWith('\n')
        )
          pre.classList.add('noNewline')
      }
    }
    offset += next?.value.length || 0
    left += next?.count || 0
    right += old?.oldCount ?? old?.count ?? 0
  }
  rows.scrollTop = r.splitTop || 0
  if (r.index >= 0) r.hunks[r.index]?.classList.add('focusedChange')
  return rows
}
function reviewCount(r) {
  return r.split ? r.hunks.length : r.changes.length
}
let mountedReview
function unmountReview() {
  if (mountedReview) {
    const prev = mountedReview
    if (prev.body) inkDiagrams.release(prev.body)
    if (observed)
      prev[surface.classList.contains('sideBySide') ? 'splitTop' : 'viewTop'] =
        observed.scrollTop
    prev.source?.destroy()
    prev.source = null
    mountedReview = null
  }
  surface.replaceChildren()
  surface.hidden = true
  surface.className = ''
}
function statusReview() {
  const r = current.review,
    n = reviewCount(r)
  $('#reviewStatus').textContent =
    (current.pages ? '当前页 · ' : '') +
    (r.busy
      ? '读取中…'
      : (!r.split && r.error) ||
        (!n
          ? r.revision === 'none'
            ? '—'
            : '无差异'
          : r.index < 0
            ? n + ' 处变更'
            : r.index + 1 + ' / ' + n + ' 处'))
  $('#reviewStatus').title = r.split
    ? '按行对齐显示源码'
    : r.error ||
      (r.revision === 'none' ? '选择对比版本后查看差异' : '悬停查看批注')
  $('#diffPrev').disabled = $('#diffNext').disabled = !n || r.busy
}
// Refresh local history without replacing the comparison surface or re-reading Git.
async function refreshLocalVersions(t, r) {
  const list = await call('snapshots', r.file, t.pages ? undefined : r.current)
  if (t.review !== r) return
  const items = r.options.filter((option) => !option[4])
  const commits = r.options.map((option) => option[4]).filter((row) => row?.commit)
  studio.appendHistory(items, t.pages ? list.filter((row) => row.paged) : list, commits)
  r.options = items
  if (current === t) {
    $('#versionChoices').hidePopover()
    fillVersionMenus(r)
  }
}
function fillVersionMenus(r) {
  studio.fill(viewSelect, r.options)
  studio.fill(baseSelect, [
    ['none', '无', false, '对比'],
    ...r.options
      .filter(([key]) => key !== 'latest')
      .map(([key, title, disabled, group]) => [
        key,
        title,
        disabled || key === r.view,
        group,
      ]),
  ])
  for (const [menu, value] of [
    [viewSelect, r.view],
    [baseSelect, r.revision],
  ]) {
    menu.value = value
    menu.title =
      menu === baseSelect && r.options.length === 1
        ? '暂无其他版本'
        : menu.selectedOptions[0]?.text || ''
    menu.disabled = r.busy
  }
}
function syncReview(t) {
  documentScroll()
  for (const menu of document.querySelectorAll('.inkMenu:popover-open'))
    menu.hidePopover()
  closeNote()
  resizeReview.disconnect()
  observed?.removeEventListener('scroll', scheduleLayout)
  observed?.removeEventListener('scroll', highlight)
  for (const key of ['reviewAdded', 'reviewChanged']) CSS.highlights.delete(key)
  $('#diffRail').replaceChildren()
  margin.replaceChildren()
  unmountReview()
  observed = null
  const r = t.review
  readingNotes?.reviewChanged()
  updateLocationSoon()
  $('#comparison').hidden = !r
  margin.hidden = true
  $('#compare').classList.toggle('on', !!r)
  updateRecoveryUI(t)
  const history =
    (r?.view !== 'latest' || pendingRestore(t)) && r?.viewText != null
  const overlay = history || !!r?.split
  if (t.pane) t.pane.inert = overlay
  $('#widthGrip').hidden = !!t.home || !!t.lazy || !!r?.split
  if (t.language) t.sourceView.setReview(overlay ? [] : r?.changes || [])
  if (!r) return
  for (const input of document.querySelectorAll('#ignoreOptions input'))
    input.checked = !!r.flags[input.value]
  $('#reviewCreate').disabled = r.busy
  fillVersionMenus(r)
  const split = $('#reviewSplit')
  split.disabled = !r.different || r.busy
  split.checked = !!r.split
  if (overlay) {
    mountedReview = r
    surface.hidden = false
    surface.className = r.split
      ? 'sideBySide'
      : t.language
        ? 'textFile'
        : 'snapshot'
    observed = r.split ? showSplit(r) : showHistory(t, r)
    if (!r.split) observed.scrollTop = r.viewTop || 0
  } else observed = t.scroll
  // The editor already listens to its own scroller. Snapshots and split
  // views have a separate one even when no differences are displayed.
  if (!r.busy) {
    if (!t.language && observed !== t.scroll) observed.addEventListener('scroll', highlight)
    outline()
  }
  statusReview()
  if (!r.busy) {
    reviewRail(t, r)
    flashPatch(t, r)
  }
  if (r.split) resizeReview.observe(observed)
  if (r.split || !r.changes.length) return
  margin.hidden = false
  const added = new Highlight(),
    changed = new Highlight()
  for (const c of r.changes) {
    const button = el('button', margin, '', kinds[c.kind][0])
    button.dataset.kind = c.kind
    button.setAttribute('aria-label', kinds[c.kind][1] + '，悬停查看差异')
    let hover
    button.onmouseenter = () => {
      if (!button.classList.contains('paired') || $('.aiNoteCard').hidden)
        return showNote(c)
      hover = setTimeout(() => {
        if (button.isConnected && button.matches(':hover')) showNote(c)
      }, 100)
    }
    button.onmouseleave = () => {
      clearTimeout(hover)
      if (displayed === c) later()
    }
    button.onclick = () => showNote(c)
    c.button = button
    button.hidden = true
    if (c.kind === 'remove') {
      c.line = el('div', margin, 'deletionLine')
      c.line.hidden = true
    }
    if (t.language) continue
    for (const range of ranges(c))
      (c.kind === 'add' ? added : changed).add(range)
  }
  CSS.highlights.set('reviewAdded', added)
  CSS.highlights.set('reviewChanged', changed)
  observed.addEventListener('scroll', scheduleLayout)
  resizeReview.observe(observed)
  if (r.body || t.body)
    for (const child of (r.body || t.body).children) resizeReview.observe(child)
  layoutNotes()
}
// A scroll invalidates the last selection. Keep consecutive clicks in order
// even when several entries share a line or scrolling is clamped at an edge.
const readingStops = new WeakMap()
function rememberStop(owner, viewport, item, measuring = false) {
  if (!viewport) return
  const stop = { viewport, item, top: viewport.scrollTop }
  readingStops.set(owner, stop)
  if (measuring)
    requestAnimationFrame(() => {
      if (readingStops.get(owner) === stop) stop.top = viewport.scrollTop
    })
}
function adjacentStop(owner, viewport, items, step, locate) {
  const last = readingStops.get(owner)
  // The two sides of a split review have independent source offsets.
  // Other long lists are already in document order.
  if (items.length >= 64 && !owner.review?.split) {
    const n = items.length
    if (
      last?.viewport === viewport &&
      Math.abs(last.top - viewport.scrollTop) < 2
    ) {
      const i = items.indexOf(last.item)
      if (i >= 0) return (i + step + n) % n
    }
    const top = viewport.getBoundingClientRect().top
    let lo = 0,
      hi = n
    if (
      viewport.scrollTop < 1 ||
      viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 1
    )
      hi = 0
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      const y = locate(items[mid], mid)
      if (y == null || !Number.isFinite(y)) break
      if (y < top - 1) lo = mid + 1
      else hi = mid
    }
    if (lo === hi) return (lo + (step < 0 ? -1 : 0) + n) % n
  }
  const positions = items.map((item, index) => ({
    index,
    item,
    y: locate(item, index) ?? Infinity,
  }))
  positions.sort((a, b) => a.y - b.y)
  if (
    last?.viewport === viewport &&
    Math.abs(last.top - viewport.scrollTop) < 2
  ) {
    const at = positions.findIndex((p) => p.item === last.item)
    if (at >= 0)
      return positions[(at + step + positions.length) % positions.length].index
  }
  const top = viewport.getBoundingClientRect().top
  const bottom =
    viewport.scrollTop > 0 &&
    viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 1
  const pos = bottom
    ? positions.length
    : viewport.scrollTop < 1
      ? 0
      : positions.findIndex((p) => p.y >= top - 1)
  const at = (pos < 0 ? positions.length : pos) + (step < 0 ? -1 : 0)
  return positions[(at + positions.length) % positions.length].index
}
function jumpChange(step, target) {
  const r = current.review,
    n = reviewCount(r)
  if (!n || r.busy || $('.noteEditor[open]')) return
  readingNotes.close()
  readingNotes.navigating()
  const i =
    target ??
    adjacentStop(r, observed, r.split ? r.hunks : r.changes, step, (c) => {
      const rect = (r.split ? c : c.anchor).getBoundingClientRect()
      return c.atEnd ? rect.bottom : rect.top
    })
  if (r.split) {
    r.hunks[r.index]?.classList.remove('focusedChange')
    r.index = i
    const row = r.hunks[i]
    row.classList.add('focusedChange')
    row.scrollIntoView({
      block: row.offsetHeight > observed.clientHeight ? 'start' : 'center',
    })
    rememberStop(r, observed, row)
    statusReview()
    return
  }
  const change = r.changes[i]
  const tall =
    change.anchor.getBoundingClientRect().height >= observed.clientHeight
  change.anchor.scrollIntoView({
    block: tall ? (change.atEnd ? 'end' : 'start') : 'center',
  })
  layoutNotes()
  showNote(change)
}
const latestOption = ['latest', '当前版本', false, '文档']
async function loadReview(
  t,
  revision = 'none',
  view = t.review?.view || 'latest',
  previous = t.review,
  retainSelection = false,
) {
  const r = (t.review = {
    flags: previous?.flags || {},
    flash: previous?.pendingFlash,
    options: previous?.options || [latestOption],
    busy: true,
    file: t.path,
    current: reviewText(t),
    changes: [],
    index: -1,
    view,
    revision,
    split: false,
    preferSplit: previous?.split || previous?.preferSplit,
  })
  if (t === current) syncReview(t)
  try {
    const versions = await studio.baselines(t, r.current)
    if (t.review !== r) return
    r.options = [latestOption, ...versions.items]
    const available = (id) =>
      r.options.some(([key, , disabled, , item]) =>
        id === key && (!disabled || (retainSelection && item?.same)),
      )
    if (!available(view)) {
      r.view = view = 'latest'
      revision = 'none'
    }
    const restoring =
      pendingRestore(t) && view === 'latest' && revision === t.batch.revision
    if (
      restoring &&
      !r.options.some((item) => item[0] === revision) &&
      revision === 'disk'
    )
      r.options.splice(1, 0, ['disk', t.batch.label, true, '文档'])
    if (
      revision === 'latest' ||
      revision === view ||
      (!available(revision) &&
        !(restoring && r.options.some((x) => x[0] === revision)))
    )
      revision = 'none'
    r.revision = revision
    const read = (id) => (id === 'latest' ? r.current : versions.get(id))
    const label = (id) =>
      r.options
        .find(([key]) => key === id)[1]
        .split(' · ')
        .slice(0, 2)
        .join(' · ')
    r.viewLabel = label(view)
    const value = await read(view)
    if (t.review !== r) return
    if ((view !== 'latest' || pendingRestore(t)) && !t.language) {
      r.body = document.createElement('article')
      r.body.className = 'vditor-reset'
      r.body.tabIndex = 0
      r.body.append(historyMarkdown(t, value))
    }
    r.viewText = value
    if (view === previous?.view)
      r.viewTop = previous.viewTop ?? t.scroll.scrollTop
    if (revision === 'none') return
    r.label = label(revision)
    const text =
      restoring &&
      revision === 'disk' &&
      !versions.items.some((x) => x[0] === 'disk')
        ? t.batch.source
        : await read(revision)
    if (t.review !== r) return
    r.text = text
    if (value === text) return
    r.filtered = Object.keys(r.flags).length > 0
    if (r.filtered) {
      r.parts = filteredParts(text, value, r.flags)
      if (!r.parts.some((x) => x.added || x.removed)) {
        return
      }
    }
    r.different = true
    r.changes = t.language
      ? diffText(t, text, r)
      : diffBlocks(t, text, r.body, r)
    if (!r.changes.length) r.error = '正文无差异，可分屏查看源码'
    if (previous?.split || previous?.preferSplit) {
      r.splitTop = previous.splitTop
      prepareSplit(r)
    }
  } catch (e) {
    if (t.review !== r) return
    r.error = e.message.split('Error: ').pop()
  } finally {
    if (t.review === r) {
      r.busy = false
      if (t === current) syncReview(t)
    }
  }
}
function prepareSplit(r) {
  r.parts ??= Diff.diffLines(r.text, r.viewText, { timeout: 1200 })
  if (!r.parts || r.parts.length > 12000)
    throw Error('源码变更过多，请选择更近的版本')
  r.chunk = r.parts.reduce((n, p) => n + p.count, 0) > 8000 ? 100 : 1
  r.split = true
}
function switchReview(split) {
  const r = current.review
  if (!r?.different || r.split === split) return
  if (split) prepareSplit(r)
  else r.split = r.preferSplit = false
  r.index = -1
  syncReview(current)
}
// Project the visible left-hand source line back to today's document.
function exitPosition(t, r) {
  if (t !== current || !observed || r.busy || r.viewText == null || t.pages)
    return
  const pane = observed
  if (pane.scrollTop <= 0) return 'start'
  if (pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1) return 'end'
  const fallback = () =>
    (pane.scrollTop / (pane.scrollHeight - pane.clientHeight)) *
    r.current.split('\n').length
  let line
  if (r.split) {
    const top = pane.getBoundingClientRect().top
    const rows = pane.children
    let lo = 0,
      hi = rows.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (rows[mid].getBoundingClientRect().bottom <= top) lo = mid + 1
      else hi = mid
    }
    let row = rows[lo]
    while (row && !row.dataset.start) row = row.nextElementSibling
    if (!row) return 'end'
    const rect = row.getBoundingClientRect()
    const start = Number(row.dataset.start) - 1
    line =
      start +
      Math.max(0, (top - rect.top) / rect.height) *
        (Number(row.dataset.end) - start)
  } else if (t.language) line = (r.source || t.sourceView).lineAtTop()
  else {
    const projection = { body: r.body || t.body }
    indexPreview(projection, r.viewText, false)
    if (!projection.landmarks.length) return fallback()
    line = readPosition(projection, pane)
  }
  if (!Number.isFinite(line)) return fallback()
  return mapReviewLine(r.viewText, r.current, line, fallback)
}
function mapReviewLine(before, after, line, fallback) {
  if (before === after || !Number.isFinite(line)) return line
  const parts = Diff.diffLines(before, after, { timeout: 100 })
  if (!parts) return fallback()
  let old = 0,
    now = 0
  for (const part of parts) {
    if (!part.added) {
      if (line < old + part.count) return part.removed ? now : now + line - old
      old += part.count
    }
    if (!part.removed) now += part.count
  }
  return 'end'
}
// Reload only after the atomic save. Never delay the MCP acknowledgement on Git.
async function refreshAfterReview(t, anchor) {
  const old = t.review
  const loading = loadReview(t, old.revision, old.view, old, true)
  const next = t.review
  await loading
  if (t !== current || next !== t.review || anchor == null || !observed) return
  const line = mapReviewLine(old.current, next.current, anchor, () => anchor)
  if (!next.split) {
    if (!t.language && Number.isFinite(line)) indexPreview(t, next.current, false)
    placePosition(t, t.scroll, line)
  } else if (!Number.isFinite(line)) {
    observed.scrollTop = line === 'end' ? observed.scrollHeight : 0
  } else {
    for (const row of observed.children) {
      const first = Number(row.dataset.start) - 1
      const end = Number(row.dataset.end)
      if (!(first <= line && line < end)) continue
      const rect = row.getBoundingClientRect()
      observed.scrollTop += rect.top - observed.getBoundingClientRect().top +
        rect.height * (line - first) / (end - first)
      break
    }
  }
}
async function endReview(t, mode) {
  if (t.acceptingReview) return false
  if (!t.review) return true
  if (pendingRestore(t) && !(await confirmRestore(t, 'exit'))) return false
  const position = exitPosition(t, t.review)
  const origin = t.reviewOrigin
  delete t.batch
  delete t.review
  delete t.reviewOrigin
  if (t === current) syncReview(t)
  if (origin && !t.pages) {
    setMode(t, mode || origin.mode, t === current)
    if (!mode || mode === origin.mode) {
      if (origin.selection) {
        if (usesSource(t)) t.sourceView.restoreSelection(origin.selection)
        else if (t === current)
          languageCaret(t, documentValue(t), origin.selection)
      }
    }
    t.position = position ?? origin.position
    if (t.position != null) {
      if (
        !t.language &&
        t.mode !== 'source' &&
        !t.landmarks &&
        Number.isFinite(t.position)
      )
        indexPreview(t, documentValue(t))
      alignPosition(t)
      if (usesSource(t)) settlePosition(t)
      else queueAlignment(t)
    } else t.scroll.scrollTop = origin.top
  } else if (t === current) reflectMode(t)
  schedule()
  return true
}
function compare(revision, view) {
  const t = current
  isolatePage(t)
  if (t.review) {
    endReview(t)
    return
  }
  if (!t.path || !hasDocument(t) || t.composing) {
    notice('请先打开已保存的文件')
    return
  }
  hideFind()
  t.reviewOrigin = {
    mode: t.mode,
    top: t.scroll.scrollTop,
    position: t.position,
    selection: usesSource(t)
      ? t.sourceView.selection()
      : languageCaret(t, documentValue(t)),
  }
  if (!t.reading) {
    setReading(t, true)
    schedule()
  }
  const loaded = loadReview(t, revision, view)
  reflectMode(t)
  return loaded
}
$('#compare').onclick = () => compare()
viewSelect.onchange = () => {
  loadReview(current, current.review.revision, viewSelect.value)
}
$('#reviewSplit').onchange = ({ target }) => {
  try {
    switchReview(target.checked)
  } catch (error) {
    notice(error.message)
  } finally {
    target.checked = !!current.review?.split
  }
}
baseSelect.onchange = () => loadReview(current, baseSelect.value)
$('#diffPrev').onclick = () => jumpChange(-1)
$('#diffNext').onclick = () => jumpChange(1)
$('#diffClose').onclick = () => endReview(current)

// A single diffLines hunk may contain several independently annotated rows,
// or only part of one multiline paragraph. Map both sides by source position.
function mappedBlocks(text, blocks) {
  const rows = sourceBlocks(text).flatMap((b) =>
    b.children.length ? b.children : [b],
  )
  const lines = text.split('\n')
  const ranges = new Map()
  matchBlocks(
    rows,
    blocks.map((b) => b.node),
    ({ map }, node) => {
      const [start, end] = map
      ranges.set(node, { start, end })
    },
  )
  // A parent list item's range includes its children. Never replace those
  // along with the parent text.
  let limit = lines.length
  for (const { node } of blocks.slice().reverse()) {
    const span = ranges.get(node)
    if (!span) continue
    span.end = Math.min(span.end, limit)
    while (span.end > span.start + 1 && !lines[span.end - 1].trim()) span.end--
    limit = span.start
  }
  return { lines, ranges }
}
function blockPatch(t, r, change) {
  const { previous, present } = r.blocks
  const old = (r.oldMap ??= mappedBlocks(r.text, previous))
  const now = (r.newMap ??= mappedBlocks(r.current, present))
  const removed = change.removed || (change.before ? [change.before] : [])
  const index = change.atEnd
    ? present.length
    : present.findIndex((x) => x.node === change.anchor)
  if (index < 0) return
  const here = now.ranges.get(change.anchor)
  const from = change.atEnd ? now.lines.length : here?.start
  if (from == null) return
  let to = change.after ? here.end : from
  let insert = []
  if (removed.length) {
    const a = old.ranges.get(removed[0].node),
      b = old.ranges.get(removed.at(-1).node)
    if (!a || !b) return
    let start = a.start,
      end = b.end
    if (!change.after) {
      if (change.atEnd) {
        while (start > 0 && !old.lines[start - 1].trim()) start--
      } else while (end < old.lines.length && !old.lines[end].trim()) end++
    }
    insert = old.lines.slice(start, end)
  } else while (to < now.lines.length && !now.lines[to].trim()) to++
  const patch = now.lines
    .slice(0, from)
    .concat(insert, now.lines.slice(to))
    .join('\n')
  if (patch === r.current) return
  // Check the complete expected sequence, including neighbours and duplicate
  // rows. Never write HTML or normalized editor serialization to the source.
  const expected = present.slice()
  expected.splice(index, change.after ? 1 : 0, ...removed)
  const actual = readingBlocks(reviewFragment(t, patch, r.body))
  if (
    actual.length === expected.length &&
    actual.every((b, i) => b.key === expected[i].key)
  )
    return patch
}
// Only offer a partial restore when the annotation identifies one source change.
function localPatch(t, r, change) {
  if (t.language) {
    if (change.rawPatch) {
      const { start, end, replacement } = change.rawPatch
      return patchReviewRange(r.current, start, end, replacement)
    }
    const next = r.current ? r.current.split('\n') : []
    const index = change.atEnd ? next.length : change.number - 1
    next.splice(
      index,
      change.count,
      ...(change.before ? change.before.text.split('\n') : []),
    )
    return next.join('\n')
  }
  const mapped = change.kind === 'edit' ? blockPatch(t, r, change) : undefined
  if (mapped != null) return mapped
  const fallback = () =>
    change.kind === 'edit' ? undefined : blockPatch(t, r, change)
  const parts = r.parts ?? Diff.diffLines(r.text, r.current, { timeout: 150 })
  if (!parts) return fallback()
  let offset = 0
  const candidates = []
  for (let i = 0; i < parts.length; i++) {
    const d = parts[i]
    if (!d.removed && !d.added) {
      offset += d.value.length
      continue
    }
    const old = d.removed ? d.value : ''
    const now = d.added ? d.value : parts[i + 1]?.added ? parts[++i].value : ''
    candidates.push({ offset, old, now })
    offset += now.length
  }
  // Rendered text may omit markup or join table cells. Use order only as a hint,
  // and verify the exact rendered anchor before applying a source range.
  const matches = candidates.filter(
    ({ old, now }) =>
      (!change.after || now.includes(change.after.text)) &&
      (!change.before || old.includes(change.before.text)),
  )
  const candidate =
    matches.length === 1
      ? matches[0]
      : candidates.length === r.changes.length
        ? candidates[r.changes.indexOf(change)]
        : null
  if (!candidate) return fallback()
  const { old, now, offset: start } = candidate
  const patch =
    r.current.slice(0, start) + old + r.current.slice(start + now.length)
  const changes = diffBlocks(t, patch, r.body)
  const [check] = changes
  if (
    changes.length === 1 &&
    check.kind === change.kind &&
    check.anchor === change.anchor &&
    check.before?.key === change.before?.key &&
    check.before?.text === change.before?.text &&
    JSON.stringify(check.before?.links) === JSON.stringify(change.before?.links)
  )
    return patch
  return fallback()
}
function canRestore(t, r) {
  return (
    !!r &&
    t.review === r &&
    !t.pages &&
    !r.busy &&
    r.view === 'latest' &&
    r.revision !== 'none' &&
    r.revision !== 'latest' &&
    r.text != null &&
    r.different
  )
}
// The editor remains untouched until confirmation. Keep one baseline plus
// reversible splices, not a copy of the entire document for each arrow click.
function pendingRestore(t) {
  return !!t?.batch?.index
}
function reviewText(t) {
  return pendingRestore(t) ? t.batch.text : documentValue(t)
}
function updateRecoveryUI(t) {
  const b = t.batch
  $('#restoreControls').hidden = !b
  $('#restoredCount').textContent = b?.index ? '已恢复 ' + b.index + ' 处' : ''
  $('#undoPart').disabled = $('#undoAll').disabled =
    !!t.review?.busy || !b?.index
  $('#redoPart').disabled = !!t.review?.busy || !b || b.index === b.steps.length
  $('#exportDoc').disabled = !hasDocument(t) || !!t.pages || !!t.review
  showSaveState()
  statusTips()
}
function moveRestore(direction) {
  const t = current,
    b = t.batch,
    r = t.review
  if (!b || !r || r.busy || t.confirming || t.saving || t.acceptingReview) return
  if (direction === 0) {
    b.index = 0
    b.text = b.original
  } else {
    const step = b.steps[direction > 0 ? b.index : b.index - 1]
    if (!step) return
    const { start, removed, added } = step
    b.text =
      b.text.slice(0, start) +
      (direction > 0 ? added : removed) +
      b.text.slice(start + (direction > 0 ? removed : added).length)
    b.index += direction
  }
  if (!b.index) dirty(t)
  loadReview(t, r.revision, r.view, r)
}
$('#undoPart').onclick = () => moveRestore(-1)
$('#redoPart').onclick = () => moveRestore(1)
$('#undoAll').onclick = () => moveRestore(0)

function requestRestore(t, b, action, protectedCopy) {
  const dialog = $('#restoreConfirm')
  const save = action === 'save',
    other = action === 'change'
  const accept = dialog.querySelector('.confirm')
  dialog.querySelector('strong').textContent = save
    ? '确认恢复内容并保存文件？'
    : other
      ? '确认上一版本的恢复内容？'
      : '确认恢复内容并退出对比？'
  dialog.querySelector('p').textContent =
    basename(t.path) +
    ' · 已从「' +
    b.label +
    '」恢复 ' +
    b.index +
    ' 处。' +
    (other ? '确认后将开始从另一版本恢复。' : '')
  accept.textContent = save ? '确认并保存' : other ? '确认并继续' : '确认并退出'
  const check = dialog.querySelector('input'),
    warning = dialog.querySelector('.warning')
  check.checked = false
  check.parentElement.hidden = protectedCopy
  check.onchange = () => {
    warning.textContent =
      (save ? '保存后将写入文件。' : '') +
      (protectedCopy
        ? '恢复前的内容已保留在本地版本中。'
        : check.checked
          ? '将保留恢复前的本地版本。'
          : '确认后将清除临时快照。若没有其他备份，恢复前的内容将丢失，且无法撤销本次恢复。')
    warning.classList.toggle('danger', !protectedCopy && !check.checked)
  }
  check.onchange()
  return new Promise((resolve) => {
    dialog.returnValue = ''
    dialog.onclose = () =>
      resolve(
        dialog.returnValue === 'accept' ? { backup: check.checked } : null,
      )
    dialog.showModal()
    dialog.querySelector('.cancel').focus()
  })
}
async function confirmRestore(t, action) {
  if (!pendingRestore(t)) return true
  if (t.confirming || t.saving || $('#restoreConfirm').open) return false
  if (t !== current) activate(t)
  const b = t.batch
  t.confirming = true
  try {
    const versions = await call('snapshots', t.path, b.original)
    const answer = await requestRestore(
      t,
      b,
      action,
      versions.some((v) => v.same),
    )
    if (!answer || b !== t.batch) return false
    studio.validate(t, b.original)
    if (answer.backup) await call('snapshot', t.path, b.original, '')
    studio.validate(t, b.original)
    if (action !== 'save') await applyRestore(t, b, false, action === 'change')
    return true
  } catch (e) {
    notice(e)
    return false
  } finally {
    t.confirming = false
  }
}
function projectReviewedText(t, text) {
  if (t.reviewOrigin) t.reviewOrigin.selection = null
  if (t.language) {
    ensureSource(t, text)
    t.scroll = t.sourceView.scroll
  } else project(t, text)
  delete t.batch
}
async function applyRestore(t, b, alreadySaved = false, changing = false) {
  if (
    !alreadySaved &&
    !changing &&
    t.external &&
    b.revision === 'disk' &&
    b.text === b.source
  ) {
    const data = await call('checkDisk', t.path, t.page)
    if (!data || data.pages || normalizeText(data.text) !== b.text)
      throw Error('外部文件已变化，请重新对比')
    delete t.batch
    await applyDisk(t, data)
    t.preserveConflict = t.external = false
    studio.track(t, false)
    await call('finishReload', t.path, t.id, true)
    showSaveState()
    call('restored', false).catch(() => {})
    return
  }
  if (t.external) t.preserveConflict = true
  projectReviewedText(t, b.text)
  if (!alreadySaved) dirty(t)
  else studio.scheduleBackup(t)
  call('restored', false).catch(() => {})
}
async function restoreReview(r, patch) {
  const t = current
  if (!canRestore(t, r) || t.confirming || patch == null || patch === r.current)
    return
  function verify() {
    if (
      t !== current ||
      t.acceptingReview ||
      !canRestore(t, r) ||
      t.path !== r.file ||
      reviewText(t) !== r.current
    )
      throw Error('版本已变化，请重新对比')
    studio.validate(t, t.batch?.original ?? r.current)
  }
  verify()
  if (
    r.revision === 'disk' &&
    normalizeText(await call('diskText', t.path)) !== r.text
  )
    throw Error('文件已变更，请重新对比')
  verify()
  if (
    t.batch &&
    (t.batch.revision !== r.revision || t.batch.source !== r.text)
  ) {
    if (!(await confirmRestore(t, 'change'))) return
    if (!pendingRestore(t)) delete t.batch
    if (t.review !== r) return
    verify()
  }
  const b = (t.batch ??= {
    original: r.current,
    source: r.text,
    revision: r.revision,
    label: r.options.find((x) => x[0] === r.revision)[1],
    steps: [],
    index: 0,
  })
  clearTimeout(t.timer)
  let start = 0,
    end = 0
  while (start < patch.length && patch[start] === r.current[start]) start++
  while (
    end < Math.min(patch.length, r.current.length) - start &&
    patch.at(-1 - end) === r.current.at(-1 - end)
  )
    end++
  b.steps.splice(b.index++, Infinity, {
    start,
    removed: r.current.slice(start, r.current.length - end),
    added: patch.slice(start, patch.length - end),
  })
  r.pendingFlash = b.steps[b.index - 1]
  b.text = patch
  await loadReview(t, r.revision, 'latest', r)
}
$('#diskStatus').onclick = () => {
  if (current.review) loadReview(current, 'disk', 'latest')
  else compare('disk')
}
