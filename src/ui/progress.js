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
// A diagram, formula or highlighted block can finish well after first paint.
// Preserve the visible runs in its unchanged neighbours while that happens.
function progressRuns(root, virtual) {
  const runs = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode()
  for (; node; node = walker.nextNode()) {
    const parent = node.parentElement
    if (parent.localName === 'style' || parent.localName === 'script') continue
    const size = characterCount(node.data)
    if (size && visibleReadingText(parent, virtual)) runs.push(node, size)
  }
  return runs
}
// In a long document keep a single prefix per plain block. The same
// visibility exclusions as visibleReadingText apply to all its children.
// Complex blocks still need their individual text runs (e.g. hidden code).
function progressBlock(block, virtual) {
  if (
    virtual &&
    block.nodeType === Node.ELEMENT_NODE &&
    block.matches('p,ul,ol,blockquote,pre') &&
    !block.matches(
      '[hidden],.chapterHidden,[style],.vditor-wysiwyg__block,.katex',
    ) &&
    !block.querySelector(
      'style,script,[hidden],.chapterHidden,[style],.vditor-wysiwyg__block,.katex,svg',
    )
  ) {
    const size = characterCount(block.textContent)
    return size ? [block, size] : []
  }
  return progressRuns(block, virtual)
}
function renderedProgress(body, t, parts) {
  const virtual = body.classList.contains('virtualReading')
  const nodes = [],
    starts = []
  let count = 0
  const blocks = t.review?.split
    ? body.querySelectorAll('pre[data-side="view"]')
    : virtual || parts
      ? body.childNodes
      : [body]
  for (const block of blocks) {
    let runs = parts?.get(block)
    if (!runs) {
      runs = progressBlock(block, virtual)
      parts?.set(block, runs)
    }
    for (let i = 0; i < runs.length; i += 2) {
      nodes.push(runs[i])
      starts.push(count)
      count += runs[i + 1]
    }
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
  let boundary, runs
  function inside(block, bottom) {
    if (block.getBoundingClientRect().top > bottom) return 0
    if (boundary !== block) {
      boundary = block
      runs = progressRuns(block, true)
    }
    const at = firstBelow(runs.length / 2, (i) => {
      const node = runs[2 * i]
      return visible(node, node.length - 1, bottom)
    })
    let offset = 0
    for (let i = 0; i < at; i++) offset += runs[2 * i + 1]
    const node = runs[2 * at]
    return offset + (node ? partial(node, bottom) : 0)
  }
  function partial(node, bottom) {
    const end = firstBelow(node.length, (i) => visible(node, i, bottom))
    return characterCount(node.data.slice(0, end))
  }
  return {
    total: virtual || t.review ? count : renderedCount(t),
    before({ bottom }) {
      const index = firstBelow(nodes.length, (i) => {
        const node = nodes[i]
        if (node.nodeType === Node.ELEMENT_NODE)
          return node.getBoundingClientRect().bottom <= bottom
        return visible(node, node.length - 1, bottom)
      })
      if (index === nodes.length) return count
      const node = nodes[index],
        start = starts[index]
      return (
        start +
        (node.nodeType === Node.ELEMENT_NODE
          ? inside(node, bottom)
          : partial(node, bottom))
      )
    },
  }
}

function outlineProgress(t) {
  const top = $('#outlineMeter')
  const label = el('span', top, '', '0%')
  label.id = 'readingProgress'
  label.setAttribute('role', 'progressbar')
  label.setAttribute('aria-label', '阅读进度')
  if (t.pages && !t.review) {
    // A sliding window has no access to the full text. Reuse the whole-file scrollbar.
    const track = $('#documentScroll')
    const draw = () => {
      const percent = Number(track.getAttribute('aria-valuenow')) || 0
      label.textContent = percent + '%'
      label.style.setProperty('--progress', percent + '%')
      label.dataset.hint = '全文位置约 ' + percent + '%（按分页估算）'
      label.setAttribute('aria-valuenow', percent)
    }
    const watch = new MutationObserver(draw)
    watch.observe(track, { attributeFilter: ['aria-valuenow'] })
    draw()
    return () => watch.disconnect()
  }
  const pane = t.review ? observed : t.scroll
  const source = t.review?.split
    ? null
    : t.review?.source || (pane === t.sourceView?.scroll ? t.sourceView : null)
  const format = new Intl.NumberFormat('zh-CN').format
  let frame, index
  let parts =
    t.reading && !source && pane.querySelector('.vditor-wysiwyg__preview')
      ? new WeakMap()
      : null
  function draw() {
    frame = 0
    if (!label.isConnected || !label.offsetWidth || !pane.clientHeight) return
    if (!index) {
      const build = () =>
        source ? sourceProgress(source) : renderedProgress(pane, t, parts)
      index = t.review ? build() : (t.progressIndex ??= build())
    }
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
    if (!t.review && t.readLayout)
      return readingLayout.measure(t, 'progress', draw)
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
  const changes = new MutationObserver((records) => {
    if (parts) {
      for (const { target } of records) {
        const block = readingLayout.block(t, target)
        if (block) parts.delete(block)
        else {
          parts = new WeakMap()
          break
        }
      }
    }
    t.progressIndex = index = null
    t.renderedCount = null
    queue()
  })
  if (source) resize.observe(pane.querySelector('.cm-content'))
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
  deferView(t, 'progress', queue)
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
