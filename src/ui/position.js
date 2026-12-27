// A position is a zero-based Markdown line plus progress within that line.
// Only interpolate between adjacent landmarks. A tall diagram changes the
// mapping inside its fence, never the position of the paragraph after it.
const positionParser = markdownit({ html: true })
positionParser.block.ruler.before(
  'fence',
  'display_math',
  (state, start, end, silent) => {
    const line = (i) =>
      state.src
        .slice(state.bMarks[i] + state.tShift[i], state.eMarks[i])
        .trimEnd()
    if (!line(start).startsWith('$$')) return false
    let last = start
    if (line(start) === '$$' || !line(start).endsWith('$$')) {
      do {
        last++
      } while (last < end && !line(last).endsWith('$$'))
      if (last === end) return false
    }
    if (!silent) {
      state.line = last + 1
      state.push('display_math', 'div', 0).map = [start, state.line]
    }
    return true
  },
  { alt: ['paragraph'] },
)

function sourceBlocks(text) {
  const tokens = []
  positionParser.block.parse(text, positionParser, {}, tokens)
  const blocks = []
  for (const token of tokens) {
    if (!token.map || token.nesting < 0 || token.type === 'inline') continue
    let tag = token.tag
    if (['fence', 'code_block', 'html_block'].includes(token.type)) tag = 'div'
    if (!token.level) blocks.push({ tag, map: token.map, children: [] })
    else {
      const parent = blocks.at(-1)
      if (
        parent &&
        (tag === 'tr' ||
          tag === 'li' ||
          (parent.tag === 'blockquote' && token.level === 1))
      )
        parent.children.push({ tag, map: token.map })
    }
  }
  return blocks
}

// Match structural tags so renderer-only nodes (e.g. footnotes) don't
// shift every subsequent match. Never inject markers into editable text.
function matchBlocks(blocks, nodes, visit) {
  const parts = Diff.diffArrays(
    blocks.map((b) => b.tag),
    nodes.map((n) => n.localName),
    { timeout: 40 },
  )
  let i = 0,
    j = 0
  for (const part of parts || []) {
    if (part.added) j += part.count
    else if (part.removed) i += part.count
    else for (let k = 0; k < part.count; k++) visit(blocks[i++], nodes[j++])
  }
}

// Lute collapses runs of blank lines when parsing Markdown. In the live
// editor a paragraph boundary accounts for one blank line, and each further
// Enter produces an empty paragraph. Recreate only top-level source gaps.
function paragraphGaps(text, blocks, visit) {
  if (!/\n{3}/.test(text)) return
  const lines = text.split('\n')
  for (let i = 1; i < blocks.length; i++) {
    const start = blocks[i - 1].map[1],
      end = blocks[i].map[0]
    if (end - start < 2 || end - start > 4096) continue
    if (lines.slice(start, end).every((line) => line === ''))
      visit(i, start + 1, end)
  }
}
function editorBlocks(text) {
  const blocks = sourceBlocks(text)
  const result = []
  let cursor = 0
  paragraphGaps(text, blocks, (i, start, end) => {
    while (cursor < i) result.push(blocks[cursor++])
    for (let line = start; line < end; line++)
      result.push({ tag: 'p', map: [line, line + 1], children: [] })
  })
  return result.concat(blocks.slice(cursor))
}
function restoreParagraphGaps(root, text) {
  if (!/\n{3}/.test(text)) return false
  const blocks = sourceBlocks(text)
  const nodes = new Map()
  matchBlocks(blocks, [...root.children], (block, node) =>
    nodes.set(block, node),
  )
  let changed = false
  paragraphGaps(text, blocks, (i, start, end) => {
    const left = nodes.get(blocks[i - 1]),
      right = nodes.get(blocks[i])
    if (!left || !right || left.nextElementSibling !== right) return
    const fragment = document.createDocumentFragment()
    for (let line = start; line < end; line++) {
      const p = document.createElement('p')
      p.dataset.block = '0'
      fragment.append(p)
    }
    right.before(fragment)
    changed = true
  })
  return changed
}

function indexPreview(t, text, watch = true) {
  const points = []
  const add = (line, node, edge) => {
    if (!points.length || line > points.at(-1).line)
      points.push({ line, node, edge })
    else if (line === points.at(-1).line && edge === 'top')
      points[points.length - 1] = { line, node, edge }
  }
  const nodes = [...t.body.children]
  if (t.indexText !== text || !t.indexBlocks) {
    t.indexText = text
    t.indexBlocks = editorBlocks(text)
  }
  matchBlocks(t.indexBlocks, nodes, ({ map, children }, node) => {
    add(map[0], node, 'top')
    if (children.length) {
      const rows = node.matches('table')
        ? node.rows
        : node.matches('blockquote')
          ? node.children
          : node.querySelectorAll('li')
      matchBlocks(children, [...rows], (block, row) =>
        add(block.map[0], row, 'top'),
      )
    }
    add(map[1], node, 'bottom')
  })
  if (!points.length && nodes.length) {
    add(0, nodes[0], 'top')
    add(text.split('\n').length, nodes.at(-1), 'bottom')
  }
  t.landmarks = points
  if (!watch) return
  t.positionObserver ??= new ResizeObserver(() => queueAlignment(t))
  t.positionObserver.disconnect()
  for (const node of nodes) t.positionObserver.observe(node)
}

function previewCoordinate(t, value, toPixels) {
  const points = t.landmarks
  if (!points?.length) return 0
  const origin = t.body.getBoundingClientRect().top - t.body.scrollTop
  const pixel = (p) => p.node.getBoundingClientRect()[p.edge] - origin
  const line = (p) => p.line
  const [key, result] = toPixels ? [line, pixel] : [pixel, line]
  let lo = 0,
    hi = points.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (key(points[mid]) <= value) lo = mid
    else hi = mid
  }
  const a = points[lo],
    b = points[hi]
  const fraction = Math.min(
    1,
    Math.max(0, (value - key(a)) / Math.max(1, key(b) - key(a))),
  )
  return result(a) + (result(b) - result(a)) * fraction
}

function readPosition(t, pane) {
  if (pane.scrollTop <= 0) return 'start'
  if (pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1) return 'end'
  return pane === t.body
    ? previewCoordinate(t, pane.scrollTop, false)
    : t.sourceView.lineAtTop()
}

const alignedTops = new WeakMap()
function placePosition(t, pane, position) {
  const top =
    position === 'start'
      ? 0
      : position === 'end'
        ? pane.scrollHeight
        : pane === t.body
          ? previewCoordinate(t, position, true)
          : t.sourceView.topAtLine(position)
  pane.scrollTop = top
  alignedTops.set(pane, pane.scrollTop)
}

// After re-rendering, a list can become one scrollable indented code block.
// The outer document anchor alone cannot reveal lines inside its scroller.
function restorePreviewPosition(t, position) {
  placePosition(t, t.body, position)
  if (!Number.isFinite(position)) return
  const i = t.landmarks.findLastIndex((point) => point.line <= position)
  const start = t.landmarks[i],
    end = t.landmarks[i + 1]
  if (!end || start?.node.dataset.type !== 'code-block') return
  const fraction = (position - start.line) / (end.line - start.line)
  const block = start.node
  function revealLine() {
    const code = block.querySelector('.vditor-wysiwyg__preview > code')
    if (!code?.clientHeight || code.scrollHeight <= code.clientHeight) return
    const clipped =
      t.body.getBoundingClientRect().top - code.getBoundingClientRect().top
    code.scrollTop = fraction * code.scrollHeight - Math.max(0, clipped)
  }
  revealLine()
  // Highlighting can replace the code node and change line wrapping.
  if (!block.querySelector('.hljs')) {
    const observer = new MutationObserver(() => {
      if (current !== t || !block.isConnected || t.position !== position)
        return observer.disconnect()
      if (block.querySelector('.hljs')) {
        observer.disconnect()
        revealLine()
      }
    })
    observer.observe(block, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    })
    setTimeout(() => observer.disconnect(), 1000)
  }
}

function alignPosition(t) {
  if (current !== t || t.position == null || !t.pane.isConnected) return
  if (usesSource(t)) placePosition(t, t.sourceView.scroll, t.position)
  if (!t.language && t.mode !== 'source') placePosition(t, t.body, t.position)
}

// CodeMirror measures wrapped lines lazily. Images, math and Mermaid can
// also finish after the initial layout. Reapply the same logical position.
function queueAlignment(t) {
  if (t.alignFrame || t.position == null) return
  t.alignFrame = requestAnimationFrame(() => {
    t.alignFrame = 0
    alignPosition(t)
  })
}

// During the first layout CodeMirror may scroll itself to compensate for
// measured line heights. Preserve the mode-switch anchor until layout settles.
function settlePosition(t) {
  const token = (t.settling = {})
  let left = 5
  function frame() {
    if (t.settling !== token) return
    alignPosition(t)
    if (--left) requestAnimationFrame(frame)
    else t.settling = null
  }
  requestAnimationFrame(frame)
}
for (const event of ['wheel', 'pointerdown', 'keydown', 'touchstart'])
  window.addEventListener(
    event,
    () => {
      if (current) {
        current.settling = null
        current.followPreview = null
      }
    },
    { capture: true, passive: true },
  )
function paneScrolled(t, from) {
  if (t.settling && t.position != null) return
  if (current !== t || (t.mode !== 'split' && from !== t.scroll)) return
  if (Math.abs(alignedTops.get(from) - from.scrollTop) < 1) return
  // CodeMirror may compensate its scrollTop after measuring wrapped lines.
  // Only correct feedback from the preview while the estimate is changing.
  if (
    from !== t.body &&
    t.followPreview &&
    t.mode === 'split' &&
    Number.isFinite(t.position) &&
    from.scrollTop > 0 &&
    Math.abs(t.sourceView.topAtLine(t.position) - alignedTops.get(from)) > 1
  ) {
    placePosition(t, from, t.position)
    return
  }
  t.followPreview = null
  alignedTops.set(from, from.scrollTop)
  if (t.mode !== 'split' || t.previewTimer) {
    t.position = null
    return
  }
  t.position = readPosition(t, from)
  if (from === t.body) {
    const token = (t.followPreview = {})
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (t.followPreview === token) t.followPreview = null
      }),
    )
  }
  placePosition(t, from === t.body ? t.sourceView.scroll : t.body, t.position)
}

// Map visible text runs in document order. Markdown delimiters have no
// visible caret, so use the nearest following text for a hidden offset.
function languageCaret(t, text, restore) {
  if (!restore && t.inline) {
    const pos = t.inline.caret()
    if (pos)
      return {
        anchor: t.inline.from + pos.head - pos.range.toString().length,
        head: t.inline.from + pos.head,
      }
  }
  const selection = getSelection()
  if (!restore && !t.body.contains(selection.anchorNode)) return
  const snapshot = viewSnapshot(t)
  if (snapshot.caret?.text !== text)
    snapshot.caret = { text, runs: caretRuns(t, text) }
  const { runs } = snapshot.caret
  if (!runs.length) return
  if (restore) {
    const point = (pos) => {
      const run = runs.find((r) => r.end >= pos) || runs.at(-1)
      return [run.node, Math.max(0, Math.min(run.end, pos) - run.start)]
    }
    selection.setBaseAndExtent(...point(restore.anchor), ...point(restore.head))
    return
  }
  const source = (node, pos) => {
    const run = runs.find((r) => r.node === node)
    if (run) return Math.min(run.start + pos, run.end)
    const next = node.childNodes[pos]
    return next
      ? (runs.find((r) => next.contains(r.node))?.start ?? 0)
      : text.length
  }
  return {
    anchor: source(selection.anchorNode, selection.anchorOffset),
    head: source(selection.focusNode, selection.focusOffset),
  }
}

function caretRuns(t, text) {
  let offset = 0
  const runs = []
  for (const block of textBlocks(t.body)) {
    for (const { node } of block.nodes) {
      const value = node.data.replace(/[\u200b\n]+$/g, '')
      if (!value) continue
      const start = text.indexOf(value, offset)
      if (start < 0) continue
      offset = start + value.length
      runs.push({ node, start, end: offset })
    }
  }
  return runs
}
