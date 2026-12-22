const findBar = $('#find'),
  queryBox = $('#query'),
  replaceBox = $('#replacement'),
  findScope = $('#findScope'),
  findFilter = $('#findFilter')
function multiFileFind() {
  return findScope.value !== 'current'
}
let results = [],
  pos = 0,
  sourceWithHits,
  findTimer,
  searchedValue,
  regexWorker,
  regexTimeout,
  replacing = false
function stopFind() {
  clearTimeout(findTimer)
  clearTimeout(regexTimeout)
  regexWorker?.terminate()
  regexWorker = null
}
function clearHits() {
  CSS.highlights.delete('found')
  CSS.highlights.delete('otherMatches')
  sourceWithHits?.highlightMatches([], 0, false)
  sourceWithHits = null
  results = []
}
function hideFind() {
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
function makeRange(nodes, from, to) {
  const first = nodes.findLast((n) => n.start <= from)
  const last = from === to ? first : nodes.findLast((n) => n.start < to)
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
function showMatches(scroll, error = '') {
  const active = results[pos]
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
    if (!CSS.highlights.has('otherMatches')) {
      const all = new Highlight()
      for (const hit of results) all.add(hit.range)
      CSS.highlights.set('otherMatches', all)
    }
    const selected = new Highlight(active.range)
    selected.priority = 2
    CSS.highlights.set('found', selected)
    if (scroll)
      readingLayout.jump(current, active.range, () => {
        if (active !== results[pos] || findBar.hidden) return
        const rect = active.range.getBoundingClientRect(),
          body = current.body
        body.scrollTop +=
          rect.top - body.getBoundingClientRect().top - body.clientHeight / 2
        const table = active.range.startContainer.parentElement.closest('table')
        if (table && table.scrollWidth > table.clientWidth)
          table.scrollLeft +=
            rect.left -
            table.getBoundingClientRect().left -
            table.clientWidth / 2
      })
  }
}
function find(scroll = true) {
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
  function finish({ matches = [], error }) {
    stopFind()
    results = matches
    if (!source)
      for (const hit of results) {
        hit.nodes = blocks[hit.block].nodes
        hit.range = makeRange(hit.nodes, hit.from, hit.to)
      }
    if (pos >= results.length) pos = 0
    showMatches(scroll, error)
  }
  if (!options.regexp) return finish({ matches: matchText(texts, options) })
  // A pathological pattern must not hang the editor or block autosave.
  showMatches(false)
  $('#matches').textContent = '查找中'
  const worker = (regexWorker = new Worker('matching.js'))
  worker.onmessage = (e) => {
    if (regexWorker === worker) finish(e.data)
  }
  worker.onerror = () => {
    if (regexWorker === worker) finish({ error: '查找失败' })
  }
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
  const str = replaceBox.value
  if (!hit.captures) return str
  return str.replace(/\$(\$|&|\d{1,2}|<[^>]+>)/g, (token, key) => {
    if (key === '$') return '$'
    if (key === '&') return hit.captures[0]
    if (key.startsWith('<')) return hit.groups?.[key.slice(1, -1)] ?? ''
    return Number(key) < hit.captures.length
      ? (hit.captures[Number(key)] ?? '')
      : token
  })
}
// Group hits inside the same text node. Vditor can rebuild the current
// paragraph on input, so live ranges cannot be reused after a replacement.
function replaceRendered(selected) {
  const edits = []
  for (const hit of selected) {
    const range = hit.range
    const node =
      range.startContainer === range.endContainer ? range.startContainer : null
    const last = edits.at(-1)
    if (node && last?.node === node) {
      last.insert +=
        node.data.slice(last.end, range.startOffset) + substitute(hit)
      last.end = range.endOffset
      last.to = hit.to
    } else
      edits.push({
        ...hit,
        node,
        end: range.endOffset,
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
  const selected = all ? results : results.slice(pos, pos + 1)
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
function openFind(replaceFocus = false, scroll = true) {
  if (replaceFocus && current.reading) startEditing(current)
  isolatePage(current)
  if (!hasDocument(current)) return
  setFindScope('current')
  findBar.hidden = false
  const field =
    replaceFocus && !current.reading && queryBox.value ? replaceBox : queryBox
  field.focus()
  field.select()
  find(scroll)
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
$('#search').onclick = () => openFind()
$('#prev').onclick = () => moveHit(-1)
$('#next').onclick = () => moveHit(1)
$('#dismiss').onclick = hideFind
$('#replace').onclick = () => replace(false)
$('#all').onclick = () => replace(true)
