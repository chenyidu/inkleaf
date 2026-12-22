// Cache cumulative counts. During scrolling only locate the bottom edge,
// never serialize the editor or change its selection.
function sourceProgress(source) {
  const text = source.text()
  const step = 1024
  const prefix = [0]
  for (let i = 0; i < text.length; i += step)
    prefix.push(prefix.at(-1) + characterCount(text.slice(i, i + step)))
  return {
    total: prefix.at(-1),
    before(rect) {
      const offset = source.atCoords({ x: rect.right - 2, y: rect.bottom - 1 })
      if (offset == null) return 0
      const chunk = Math.floor(offset / step)
      return prefix[chunk] + characterCount(text.slice(chunk * step, offset))
    },
  }
}

// Avoid forcing synchronous layout of every skipped block.
function visibleReadingText(node, virtual) {
  if (
    virtual &&
    node.closest('.virtualReading > :is(p,ul,ol,blockquote,pre)') &&
    !node.closest(
      '[hidden],.chapterHidden,.virtualReading [style],.vditor-wysiwyg__block,.katex,svg',
    )
  )
    return true
  return node.checkVisibility({ visibilityProperty: true })
}
function renderedProgress(body) {
  const virtual = body.classList.contains('virtualReading')
  // Parallel arrays avoid a per-text-node wrapper for long documents.
  const nodes = [],
    starts = []
  let count = 0
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  for (let node; (node = walker.nextNode()); ) {
    const size = characterCount(node.data)
    if (!size || !visibleReadingText(node.parentElement, virtual)) continue
    nodes.push(node)
    starts.push(count)
    count += size
  }
  // Search text runs first, then the wrapped line within a long paragraph.
  // A tall image or a gap between paragraphs contributes no characters.
  const range = document.createRange()
  function visible(node, i, bottom) {
    if (virtual) {
      let block = node.parentElement
      while (block.parentElement && block.parentElement !== body)
        block = block.parentElement
      const box = block.getBoundingClientRect()
      if (box.top > bottom) return false
      if (box.bottom <= bottom) return true
    }
    range.setStart(node, i)
    range.setEnd(node, i + 1)
    const rect = range.getBoundingClientRect()
    return rect.top + rect.height / 2 <= bottom
  }
  function firstBelow(length, shown) {
    let lo = 0,
      hi = length
    while (lo < hi) {
      const mid = (hi + lo) >> 1
      if (shown(mid)) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  return {
    total: body.classList.contains('virtualReading')
      ? count
      : characterCount(body.innerText),
    before({ bottom }) {
      const index = firstBelow(nodes.length, (i) => {
        const node = nodes[i]
        return visible(node, node.length - 1, bottom)
      })
      if (index === nodes.length) return count
      const node = nodes[index],
        start = starts[index]
      const end = firstBelow(node.length, (i) => visible(node, i, bottom))
      return start + characterCount(node.data.slice(0, end))
    },
  }
}

function outlineProgress(t, section) {
  const top = el('div', section, 'outlineTop')
  const button = section.querySelector('.batchHeadings')
  if (button) top.append(button)
  const label = el('span', top, '', '0%')
  label.id = 'readingProgress'
  label.setAttribute('role', 'progressbar')
  label.setAttribute('aria-label', '阅读进度')
  const pane = t.scroll
  const source = usesSource(t)
  const format = new Intl.NumberFormat('zh-CN').format
  let frame, index
  function draw() {
    frame = 0
    if (!label.isConnected || !label.offsetWidth || !pane.clientHeight) return
    index ??= source ? sourceProgress(t.sourceView) : renderedProgress(pane)
    const { total } = index
    const end = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1
    const n = end
      ? total
      : Math.min(total, index.before(pane.getBoundingClientRect()))
    const percent = !total
      ? 0
      : n === total
        ? 100
        : Math.min(99, Math.round((n * 100) / total))
    const hint =
      '阅读位置 ' +
      format(n) +
      ' / ' +
      format(total) +
      ' 字\n剩余 ' +
      format(total - n) +
      ' 字'
    if (label.dataset.hint === hint) return
    return () => {
      label.dataset.hint = hint
      // Replacing the text node invalidates layout outside the progress label.
      const value = percent + '%'
      if (label.firstChild.data !== value) label.firstChild.data = value
      label.style.setProperty('--progress', percent + '%')
      label.setAttribute('aria-valuenow', percent)
      label.setAttribute('aria-valuetext', hint)
    }
  }
  function queue() {
    if (t.readLayout) return readingLayout.measure(t, 'progress', draw)
    frame ||= requestAnimationFrame(() => draw()?.())
  }
  const resize = new ResizeObserver(queue)
  resize.observe(top)
  resize.observe(pane)
  // Font and line-height changes can reflow text without resizing the pane.
  const typography = new MutationObserver(queue)
  typography.observe(document.documentElement, {
    attributeFilter: ['style', 'class'],
  })
  const changes = new MutationObserver(() => {
    index = null
    queue()
  })
  if (source) resize.observe(t.sourceBox.querySelector('.cm-content'))
  else {
    changes.observe(pane, {
      childList: true,
      characterData: true,
      subtree: true,
      attributeFilter: ['class', 'hidden'],
    })
    document.fonts.addEventListener('loadingdone', queue)
    pane.addEventListener('load', queue, true)
  }
  pane.addEventListener('scroll', queue)
  queue()
  return () => {
    cancelAnimationFrame(frame)
    resize.disconnect()
    typography.disconnect()
    changes.disconnect()
    document.fonts.removeEventListener('loadingdone', queue)
    pane.removeEventListener('load', queue, true)
    pane.removeEventListener('scroll', queue)
  }
}
