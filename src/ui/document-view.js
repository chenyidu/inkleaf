// Warm Vditor through its public parser entry point. A file picker or a
// Markdown session can overlap loading the local script with other work.
// Ignore a speculative failure so the normal Vditor path can still retry.
let parserLoading
function warmMarkdown() {
  if (window.Lute) return
  return (parserLoading ??= Vditor.md2html('', { cdn })
    .catch(() => {})
    .finally(() => {
      parserLoading = null
    }))
}
function prepareFirstMarkdown(file, mode) {
  if (!file || file.language || window.Lute) return
  if (mode !== 'source') inkDiagrams.prepare(file.text)
  return warmMarkdown()
}

// A window-root observer is clipped by .vditor-wysiwyg before its
// rootMargin reaches the document. Each scroll pane needs its own root.
// Forget the old observer on moves, edits, tab switches and disposal.
function nearDocumentBlocks(distance, changed) {
  const observers = new WeakMap()
  const watched = new WeakMap()
  function unobserve(target) {
    watched.get(target)?.unobserve(target)
    watched.delete(target)
  }
  function observe(target) {
    const root = target.closest('.vditor-reset')
    const key = root || document
    let observer = observers.get(key)
    if (!observer) {
      observer = new IntersectionObserver(
        (entries, owner) => {
          const fresh = entries.filter(
            ({ target }) => watched.get(target) === owner,
          )
          if (fresh.length) changed(fresh)
        },
        { root, rootMargin: distance + 'px 0px' },
      )
      observers.set(key, observer)
    }
    if (watched.get(target) === observer) return
    unobserve(target)
    watched.set(target, observer)
    observer.observe(target)
  }
  return { observe, unobserve }
}

// Keyed, per-document work. Closing or replacing a view cancels stale writes.
const documentFrames = new WeakMap()
function deferView(t, key, fn) {
  let work = documentFrames.get(t)
  if (!work) {
    work = new Map()
    documentFrames.set(t, work)
    work.frame = requestAnimationFrame(() => {
      documentFrames.delete(t)
      if (t !== current || !t.pane?.isConnected) return
      for (const job of work.values()) job()
    })
  }
  work.set(key, fn)
}
function cancelView(t) {
  const work = documentFrames.get(t)
  if (work) cancelAnimationFrame(work.frame)
  documentFrames.delete(t)
}
function invalidateDocumentView(t) {
  t.headingIndex = t.renderedCount = t.sourceCount = t.progressIndex = null
}

// Selection, status and save may all ask for Markdown in the same turn.
// Observe independently from decoration: takeRecords catches even a DOM edit
// immediately followed by Ctrl+S, before mutation callbacks have run.
function viewSnapshot(t) {
  let s = t.viewSnapshot
  if (!s) {
    const invalidate = () => {
      s.markdown = s.caret = null
    }
    const observer = new MutationObserver(invalidate)
    observer.observe(t.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    })
    s = t.viewSnapshot = { observer, invalidate }
  } else if (s.observer.takeRecords().length) s.invalidate()
  return s
}
function richMarkdown(t) {
  return (viewSnapshot(t).markdown ??= t.editor.getValue())
}
function releaseSnapshot(t) {
  t.viewSnapshot?.observer.disconnect()
  delete t.viewSnapshot
}

function observeDocumentView(t) {
  const body = t.body
  const roots = new Set()
  let blocks = false
  const refresh = () => {
    if (blocks) t.syncBlocks()
    blocks = false
    for (const root of roots) {
      if (!body.contains(root)) continue
      updateImages(t, root)
      if (cfg.lines) syncCodeLines(t, false, root)
    }
    roots.clear()
    if (cfg.invisibles) queueWhitespace()
  }
  t.observer = new MutationObserver((records) => {
    if (body !== t.body) return
    t.progressIndex = t.renderedCount = null
    if (t !== current) {
      t.pendingDecoration = true
      t.headingIndex = null
      return
    }
    for (const r of records) {
      const target = r.target.nodeType === 1 ? r.target : r.target.parentElement
      if (!target) continue
      if (r.type === 'attributes') {
        if (target.matches('img')) roots.add(target)
        continue
      }
      // SVG, KaTeX and line markers are projections, never document structure.
      if (
        target.closest(
          '.language-mermaid,.language-math,.vditor-linenumber__rows',
        )
      )
        continue
      if (!target.closest('.vditor-wysiwyg__preview')) {
        if (
          target === body ||
          target.closest('.vditor-wysiwyg__block') ||
          target.querySelector('.vditor-wysiwyg__block') ||
          r.removedNodes.length
        )
          blocks = true
        t.headingIndex = null
      }
      if (target.matches('pre > code.hljs')) roots.add(target)
      for (const node of r.addedNodes)
        if (node.nodeType === 1 && !node.matches('.vditor-linenumber__rows'))
          roots.add(node)
    }
    if (blocks || roots.size || cfg.invisibles)
      deferView(t, 'decorate', refresh)
  })
  t.observer.observe(body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['src'],
  })
  t.flushDecoration = () => {
    roots.clear()
    blocks = false
    t.syncBlocks()
    updateImages(t)
    if (cfg.lines) syncCodeLines(t)
  }
  t.pauseDecoration = () => {
    if (roots.size || blocks || t.observer.takeRecords().length)
      t.pendingDecoration = true
    roots.clear()
    blocks = false
  }
}
// Chromium normally anchors the viewport. Compensate only for residual
// motion of a reading paragraph when a media block changes its height.
function protectReadingAnchor(t) {
  t.stopAnchor?.()
  t.stopAnchor = null
  if (!t.reading || t !== current || t.review || !t.body) return
  const body = t.body
  const media = body.querySelectorAll(
    'img,.vditor-wysiwyg__preview,.language-math',
  )
  if (!media.length) return
  let anchor, top, y, width, frame
  function sample() {
    frame = 0
    anchor = null
    if (t !== current || t.review || !body.scrollTop || !body.clientHeight)
      return
    const rect = body.getBoundingClientRect()
    const hit = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + Math.min(64, rect.height / 3),
    )
    const node = readingLayout.block(t, hit)
    if (!node || node.matches('.vditor-wysiwyg__block') || !body.contains(node))
      return
    anchor = node
    width = body.clientWidth
    top = body.scrollTop
    y = node.getBoundingClientRect().top - rect.top
  }
  function queue() {
    if (!frame) frame = requestAnimationFrame(sample)
  }
  const resize = new ResizeObserver(() => {
    if (t !== current || t.review || !body.clientHeight) return
    if (
      anchor &&
      body.contains(anchor) &&
      width === body.clientWidth &&
      top === body.scrollTop &&
      !t.restoreTop &&
      t.position == null &&
      !anchor.classList.contains('chapterHidden')
    ) {
      const drift =
        anchor.getBoundingClientRect().top -
        body.getBoundingClientRect().top -
        y
      if (Math.abs(drift) >= 1) body.scrollTop += drift
    }
    queue()
  })
  for (const node of media) resize.observe(node)
  body.addEventListener('scroll', queue)
  queue()
  t.stopAnchor = () => {
    cancelAnimationFrame(frame)
    resize.disconnect()
    body.removeEventListener('scroll', queue)
  }
}
