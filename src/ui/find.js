const findBar = $('#find'),
  queryBox = $('#query'),
  replaceBox = $('#replacement'),
  findScope = $('#findScope'),
  findFilter = $('#findFilter')
function multiFileFind() {
  return findScope.value !== 'current'
}
let clearWindow, foundBlocks
let results = [],
  pos = 0,
  sourceWithHits,
  findTimer,
  searchedValue,
  regexWorker,
  regexTimeout,
  idleWorker,
  workerExpiry,
  replacing = false
function stopFind() {
  clearTimeout(findTimer)
  clearTimeout(regexTimeout)
  regexWorker?.terminate()
  regexWorker = null
}
function clearHits() {
  clearWindow?.()
  clearWindow = null
  foundBlocks = null
  CSS.highlights.delete('found')
  CSS.highlights.delete('otherMatches')
  sourceWithHits?.highlightMatches([], 0, false)
  sourceWithHits = null
  results = []
}
function hideFind() {
  idleWorker?.terminate()
  idleWorker = null
  clearTimeout(workerExpiry)
  resetFindScope()
  stopFind()
  clearHits()
  searchedValue = undefined
  findBar.hidden = true
}
function queueFind(value) {
  // Delayed Vditor notifications can arrive after a replacement or mode
  // switch. Keep valid matches active when the Markdown hasn't changed.
  if (multiFileFind() || findBar.hidden || replacing || value === searchedValue)
    return
  searchedValue = undefined
  stopFind()
  clearWindow?.()
  clearWindow = null
  foundBlocks = null
  // Do not dispatch another transaction inside a CodeMirror update.
  results = []
  showMatches(false)
  findTimer = setTimeout(() => find(false), 100)
}

// Treat inline formatting as transparent, but never join adjacent cells,
// paragraphs, line breaks or embedded previews into one editable match.
function textBlocks(root) {
  const blocks = []
  let block
  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.length) return
      if (!block) {
        block = { text: '', nodes: [] }
        blocks.push(block)
      }
      block.nodes.push({ node, start: block.text.length })
      block.text += node.data
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    if (
      node.matches(
        'br,img,input,style,script,svg,.vditor-wysiwyg__preview,[contenteditable=false]',
      ) ||
      !visibleReadingText(node, root.classList.contains('virtualReading'))
    ) {
      block = null
      return
    }
    const separate = node.matches(
      'p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,div,pre,hr',
    )
    if (separate) block = null
    for (const child of node.childNodes) visit(child)
    if (separate) block = null
  }
  for (const child of root.childNodes) visit(child)
  return blocks
}
function nodeAtOffset(nodes, offset) {
  let lo = 0,
    hi = nodes.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if (nodes[mid].start <= offset) lo = mid
    else hi = mid
  }
  return nodes[lo]
}
function makeRange(nodes, from, to) {
  const first = nodeAtOffset(nodes, from),
    last = to === from ? first : nodeAtOffset(nodes, to - 1)
  const range = new Range()
  range.setStart(first.node, from - first.start)
  range.setEnd(last.node, to - last.start)
  return range
}
function syncReplace() {
  const enabled = !!replaceBox.value && !current?.reading && results.length > 0
  $('#replace').disabled = $('#all').disabled = !enabled
}
replaceBox.oninput = () => {
  if (multiFileFind()) queueGlobal?.()
  else syncReplace()
}
function rangeFor(i) {
  const hit = results.at(i)
  return makeRange(foundBlocks[hit.block].nodes, hit.from, hit.to)
}
function paintSearchWindow() {
  const root = current.body
  let frame = 0
  const refresh = () => {
    frame = 0
    if (!foundBlocks || !results.length) return
    const visible = new Highlight()
    const box = root.getBoundingClientRect()
    // Seek by rendered line, then only materialize nearby ranges.
    let first = 0,
      last = results.length
    if (last > 1500) {
      while (first < last) {
        const mid = (first + last) >>> 1
        if (rangeFor(mid).getBoundingClientRect().bottom < box.top - 120)
          first = mid + 1
        else last = mid
      }
      last = results.length
    }
    for (let i = first; i < last; i++) {
      const r = rangeFor(i)
      if (
        last > 1500 &&
        i % 32 === 0 &&
        r.getBoundingClientRect().top > box.bottom + 120
      )
        break
      visible.add(r)
    }
    CSS.highlights.set('otherMatches', visible)
  }
  refresh()
  if (results.length <= 1500) return
  const queue = () => {
    frame ||= requestAnimationFrame(refresh)
  }
  root.addEventListener('scroll', queue, true)
  const resize = new ResizeObserver(queue)
  resize.observe(root)
  clearWindow = () => {
    cancelAnimationFrame(frame)
    resize.disconnect()
    root.removeEventListener('scroll', queue, true)
  }
}
function showMatches(scroll, error = '') {
  const active = results.at(pos)
  $('#matches').textContent =
    error || (active ? pos + 1 : 0) + ' / ' + results.length
  $('#matches').classList.toggle('error', !!error)
  queryBox.setAttribute('aria-invalid', String(!!error))
  syncReplace()
  for (const id of ['prev', 'next']) $('#' + id).disabled = !active
  if (!active) return
  if (usesSource(current)) {
    sourceWithHits = current.sourceView
    sourceWithHits.highlightMatches(results, pos, scroll)
  } else {
    if (!CSS.highlights.has('otherMatches')) paintSearchWindow()
    const range = rangeFor(pos),
      owner = results,
      index = pos
    const selected = new Highlight(range)
    selected.priority = 2
    CSS.highlights.set('found', selected)
    if (scroll)
      readingLayout.jump(current, range, () => {
        if (owner !== results || pos !== index || findBar.hidden) return
        const rect = range.getBoundingClientRect(),
          body = current.body
        body.scrollTop +=
          rect.top - body.getBoundingClientRect().top - body.clientHeight / 2
        const table = range.startContainer.parentElement.closest('table')
        if (table && table.scrollWidth > table.clientWidth)
          table.scrollLeft +=
            rect.left -
            table.getBoundingClientRect().left -
            table.clientWidth / 2
      })
  }
}
function find(scroll = true, anchor) {
  if (multiFileFind()) return queueGlobal?.()
  stopFind()
  clearHits()
  const query = queryBox.value
  if (!hasDocument(current) || findBar.hidden || !query)
    return showMatches(false)
  searchedValue = documentValue(current)
  const options = { query }
  for (const id of ['matchCase', 'wholeWord', 'regexp'])
    options[id] = $('#' + id).classList.contains('on')
  const source = usesSource(current)
  const blocks = source ? [{ text: searchedValue }] : textBlocks(current.body)
  const texts = blocks.map((b) => b.text)
  function finish({ matches = [], offsets, error }) {
    stopFind()
    results = offsets
      ? {
          length: offsets.length / 3,
          at(i) {
            const j = i * 3
            if (j >= offsets.length || j < 0) return
            return {
              block: offsets[j],
              from: offsets[j + 1],
              to: offsets[j + 2],
            }
          },
        }
      : matches
    if (!source) foundBlocks = blocks
    if (anchor) {
      let block = 0,
        offset = anchor.offset
      if (!source) {
        block = blocks.findIndex((b) =>
          b.nodes.some((n) => n.node === anchor.node),
        )
        if (block >= 0)
          offset += blocks[block].nodes.find(
            (n) => n.node === anchor.node,
          ).start
      } else if (anchor.node) block = -1
      let lo = 0,
        hi = results.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        const hit = results.at(mid)
        if (hit.block < block || (hit.block === block && hit.from < offset))
          lo = mid + 1
        else hi = mid
      }
      const hit = results.at(lo)
      pos = hit && hit.block === block && hit.from === offset ? lo : 0
    }
    if (pos >= results.length) pos = 0
    showMatches(scroll, error)
  }
  if (!options.regexp && searchedValue.length < 32768)
    return finish({ matches: matchText(texts, options) })
  // A pathological pattern must not hang the editor or block autosave.
  showMatches(false)
  $('#matches').textContent = '查找中'
  clearTimeout(workerExpiry)
  const worker = (regexWorker = idleWorker || new Worker('matching.js'))
  idleWorker = null
  worker.onmessage = (e) => {
    if (regexWorker !== worker) return
    worker.onmessage = null
    worker.onerror = null
    regexWorker = null
    idleWorker = worker
    workerExpiry = setTimeout(() => {
      idleWorker?.terminate()
      idleWorker = null
    }, 15000)
    finish(e.data)
  }
  worker.onerror = () => {
    if (regexWorker === worker) finish({ error: '查找失败' })
  }
  if (options.regexp)
    regexTimeout = setTimeout(() => finish({ error: '正则超时' }), 1500)
  worker.postMessage({ texts, options })
}
function moveHit(step) {
  if (multiFileFind()) return moveGlobal?.(step)
  if (!results.length) return
  pos = (pos + step + results.length) % results.length
  showMatches(true)
}
function substitute(hit) {
  return expandReplacement(hit, replaceBox.value)
}
// Group hits inside the same text node. Vditor can rebuild the current
// paragraph on input, so live ranges cannot be reused after a replacement.
function replaceRendered(selected) {
  const edits = []
  for (const hit of selected) {
    const nodes = foundBlocks[hit.block].nodes
    const first = nodeAtOffset(nodes, hit.from),
      end = hit.to === hit.from ? first : nodeAtOffset(nodes, hit.to - 1)
    const node = first === end ? first.node : null
    const last = edits.at(-1)
    if (node && last?.node === node) {
      last.insert +=
        node.data.slice(last.end, hit.from - first.start) + substitute(hit)
      last.end = hit.to - end.start
      last.to = hit.to
    } else
      edits.push({
        ...hit,
        node,
        nodes,
        end: hit.to - end.start,
        insert: substitute(hit),
      })
  }
  const selection = getSelection()
  current.body.focus({ preventScroll: true })
  for (const edit of edits.reverse()) {
    let nodes = edit.nodes
    if (nodes.some((n) => !current.body.contains(n.node)))
      nodes = textBlocks(current.body)[edit.block]?.nodes
    if (!nodes) break
    const range = makeRange(nodes, edit.from, edit.to)
    if (!edit.insert && range.collapsed) continue
    selection.removeAllRanges()
    selection.addRange(range)
    document.execCommand(
      edit.insert ? 'insertText' : 'delete',
      false,
      edit.insert,
    )
  }
  dirty(current)
}
function replace(all) {
  if (
    current.reading ||
    !replaceBox.value ||
    !results.length ||
    multiFileFind()
  )
    return
  if (documentValue(current) !== searchedValue) {
    find(false)
    return notice('内容已变化，请核对后再替换')
  }
  if (foundBlocks) {
    const fresh = textBlocks(current.body)
    if (
      fresh.length !== foundBlocks.length ||
      fresh.some((b, i) => b.text !== foundBlocks[i].text)
    ) {
      find(false)
      return notice('正文已变化，请核对后再替换')
    }
    foundBlocks = fresh
  }
  const selected = all
    ? Array.isArray(results)
      ? results
      : Array.from({ length: results.length }, (_, i) => results.at(i))
    : [results.at(pos)]
  replacing = true
  try {
    if (usesSource(current)) {
      current.sourceView.replaceMatches(
        selected.map((hit) => ({
          from: hit.from,
          to: hit.to,
          insert: substitute(hit),
        })),
      )
    } else replaceRendered(selected)
  } finally {
    replacing = false
    replaceBox.focus({ preventScroll: true })
    if (all) pos = 0
    find()
  }
}
replaceBox.addEventListener('focus', () => {
  if (!multiFileFind() && current.reading && startEditing(current)) {
    replaceBox.focus({ preventScroll: true })
  }
})
function openFind(replaceFocus = false, scroll = true, anchor) {
  if (replaceFocus && current.reading) startEditing(current)
  isolatePage(current)
  if (!hasDocument(current)) return
  setFindScope('current')
  findBar.hidden = false
  const field =
    replaceFocus && !current.reading && queryBox.value ? replaceBox : queryBox
  field.focus()
  field.select()
  find(scroll, anchor)
}
for (const id of ['matchCase', 'wholeWord', 'regexp']) {
  const btn = $('#' + id)
  btn.onclick = () => {
    btn.setAttribute('aria-pressed', String(btn.classList.toggle('on')))
    replaceBox.placeholder = $('#regexp').classList.contains('on')
      ? '替换为，支持 $1、$2'
      : '替换为'
    queryBox.focus()
    pos = 0
    find()
  }
}
queryBox.oninput = () => {
  pos = 0
  find()
}
queryBox.onkeydown = (e) => {
  if (multiFileFind()) {
    if (e.key === 'Enter' && !e.isComposing) moveGlobal?.(e.shiftKey ? -1 : 1)
    return
  }
  if (e.key === 'Enter' && !e.isComposing) moveHit(e.shiftKey ? -1 : 1)
}
replaceBox.onkeydown = (e) => {
  if (multiFileFind()) {
    if (!replaceBox.value && e.key === 'Enter' && !e.isComposing)
      moveGlobal?.(e.shiftKey ? -1 : 1)
    return
  }
  if (e.key === 'Enter' && !e.isComposing) {
    if (!replaceBox.value) moveHit(e.shiftKey ? -1 : 1)
    else replace(e.ctrlKey || e.metaKey)
  }
}
function findSelection(t) {
  if (
    !hasDocument(t) ||
    t.review ||
    (!findBar.hidden && findBar.contains(document.activeElement))
  )
    return
  const s = getSelection()
  if (
    t.mode !== 'source' &&
    !s.isCollapsed &&
    t.body?.contains(s.anchorNode) &&
    t.body.contains(s.focusNode)
  ) {
    const range = s.getRangeAt(0)
    return {
      text: s.toString(),
      node: range.startContainer,
      offset: range.startOffset,
    }
  }
  if (usesSource(t) && t.sourceView) {
    const { from, to } = t.sourceView.selection()
    if (from !== to)
      return { text: documentValue(t).slice(from, to), offset: from }
  }
}
$('#search').onclick = () => {
  const selected = findSelection(current)
  const term = selected?.text.split(/\r?\n/).find(Boolean)
  if (term) queryBox.value = term
  openFind(false, true, term ? selected : undefined)
}
$('#prev').onclick = () => moveHit(-1)
$('#next').onclick = () => moveHit(1)
$('#dismiss').onclick = hideFind
$('#replace').onclick = () => replace(false)
$('#all').onclick = () => replace(true)
