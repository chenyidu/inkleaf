const controls = [...document.querySelectorAll('#modes button')]
const modes = controls.map((button) => button.dataset.mode)
const modeNames = controls.map((button) => button.textContent.trim())
const modeButtons = controls.map((button) => button.id)
const hasDocument = (t) => !!(t?.editor || t?.sourceView)
const usesSource = (t) =>
  !!t?.language || t?.mode === 'source' || t?.mode === 'split'
const normalizeText = (text) => (text ?? '').replace(/\r\n?/g, '\n')

// A rendered document is a projection. Do not reserialize verbatim source
// unless the user actually changed the rich-text document.
function documentValue(t) {
  if (t.pristineReading) return t.raw
  if (t.inline) return t.inline.source()
  if (usesSource(t) && t.sourceView) return t.sourceView.text()
  const rendered = t.editor.getValue()
  if (rendered === t.baseline) return t.raw
  // Saving advances the baseline. Undo must still recover the exact pre-edit source.
  if (rendered === t.undoProjection?.rendered) return t.undoProjection.text
  if (t.serialized?.rendered !== rendered)
    t.serialized = {
      rendered,
      text: serializeTables(rendered, t.baseline, t.raw),
    }
  return t.serialized.text
}
function project(t, text, clearStack = true) {
  t.inline?.finish()
  clearTimeout(t.previewTimer)
  t.pristineReading = false
  if (text === t.raw && t.editor.getValue() === t.baseline) return
  t.undoProjection = null
  t.editor.setValue(text, clearStack)
  if (restoreParagraphGaps(t.body, text) && clearStack) t.editor.clearStack()
  t.raw = text
  t.baseline = t.editor.getValue()
  t.serialized = null
  updateImages(t)
}
function ensureSource(t, text) {
  if (t.sourceView?.text() === text) return
  t.sourceView?.destroy()
  if (!t.sourceBox) {
    t.sourceBox = document.createElement('div')
    t.sourceBox.className = 'sourceBox'
    t.pane.prepend(t.sourceBox)
    t.sourceBox.addEventListener('compositionstart', () => {
      t.composing = true
      clearTimeout(t.timer)
    })
    t.sourceBox.addEventListener('compositionend', () => {
      t.composing = false
      dirty(t)
    })
  }
  t.sourceView = SourceEditor.mount(
    t.sourceBox,
    text,
    () => {
      if (t.pages) return
      dirty(t)
      t.position = null
      clearTimeout(t.previewTimer)
      if (t.mode === 'split')
        t.previewTimer = setTimeout(() => {
          t.previewTimer = 0
          const text = t.sourceView.text()
          t.position = readPosition(t, t.sourceView.scroll)
          project(t, text)
          indexPreview(t, text)
          if (t === current) restorePreviewPosition(t, t.position)
        }, 150)
    },
    () => {
      queueAlignment(t)
      if (t === current && t.review) scheduleLayout()
    },
    t.language || undefined,
    t.reading && !!t.language,
    cfg.invisibles,
    indentString(t),
    t.tabSize,
  )
  const scroller = t.sourceView.scroll
  scroller.addEventListener('keydown', (e) => {
    if (
      t.pages &&
      scroller === t.scroll &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey
    ) {
      if (['PageUp', 'ArrowUp'].includes(e.key)) scrollLargeFile(t, -1)
      if (['PageDown', 'ArrowDown'].includes(e.key)) scrollLargeFile(t, 1)
    }
  })
  scroller.addEventListener(
    'wheel',
    (e) => {
      if (t.pages && !e.ctrlKey && scroller === t.scroll)
        scrollLargeFile(t, Math.sign(e.deltaY))
    },
    { passive: true },
  )
  scroller.addEventListener('scroll', () => {
    if (scroller !== t.sourceView?.scroll) return
    if (t.pages) scrollLargeFile(t)
    if (t === current && usesSource(t)) {
      paneScrolled(t, t.sourceView.scroll)
      schedule()
      highlight()
    }
  })
}
// Explicit edit commands may leave reading mode. Ordinary selection, typing
// and navigation stay read-only. Never leave a comparison implicitly.
function canStartEdit(t) {
  return hasDocument(t) && !t.pages && !t.review
}
function startEditing(t) {
  if (t !== current || !canStartEdit(t) || t.composing || t.switchingLanguage)
    return false
  if (t.reading) setMode(t, t.language ? 'source' : 'edit', false)
  return !t.reading
}
function reflectMode(t) {
  window.dispatchEvent(new Event('document-mode'))
  queueWhitespace()
  const index = t.review ? -1 : modes.indexOf(t.mode || 'edit')
  modeButtons.forEach((id, i) => {
    const button = $('#' + id)
    button.hidden =
      !!t.language && (i < 2 || (!!t.pages && modes[i] !== 'reading'))
    button.disabled = !hasDocument(t)
    button.classList.toggle('on', i === index)
    button.setAttribute('aria-pressed', String(i === index))
  })
  document.body.classList.toggle('reading', !!t.reading)
  $('#replacement').disabled = !canStartEdit(t) && !multiFileFind()
  document.body.classList.toggle('sourceActive', usesSource(t))
  document.body.classList.toggle('splitActive', t.mode === 'split')
  reflectText(t)
  toggleHeadingMenu()
  if (usesSource(t) && t.editor) setupSourceToolbar(t)
  if (t.language) sourceToolbar.replaceChildren()
  $('#format').disabled = !canStartEdit(t)
  $('#format').classList.toggle(
    'on',
    !t.reading &&
      (t.language ? cfg.textTools : cfg.tools) &&
      !$('#format').disabled,
  )
  $('#search').title =
    (!canStartEdit(t) ? '查找 ' : '查找替换 ') + actionKey('find')
}
function virtualReading(t) {
  readingLayout.dispose(t)
  t.virtualReading = !!(t.reading && t.body?.childElementCount > 300)
  const start = performance.now()
  const text = t.virtualReading ? t.body.innerText : ''
  t.readingCount = t.virtualReading ? characterCount(text) : null
  if (t.virtualReading)
    readingLayout.mount(t, text.length, performance.now() - start)
  t.body?.classList.toggle('virtualReading', t.virtualReading)
}
function setMode(t, mode, focus = true) {
  if (!hasDocument(t) || t.composing || !modes.includes(mode)) return
  t.inline?.finish()
  if (t.review) return endReview(t, mode)
  if (t.language) return textMode(t, mode, focus)
  expandChapters(t)
  const keepFind = t === current && !findBar.hidden
  if (keepFind) hideFind()
  const text = documentValue(t)
  if (t.pristineReading && mode !== 'reading') {
    t.pristineReading = false
    t.baseline = t.editor.getValue()
  }
  const wasSource = usesSource(t)
  // Retain the exact anchor even when the shorter pane had to clamp its
  // scroll offset, or a tall diagram maps to only a few source pixels.
  let position = t.position
  if (position == null || alignedTops.get(t.scroll) !== t.scroll.scrollTop) {
    if (!wasSource && t.scroll.scrollTop > 0) indexPreview(t, text, false)
    position = readPosition(t, t.scroll)
  }
  t.positionObserver?.disconnect()
  if (mode === 'source' || mode === 'split') ensureSource(t, text)
  if (mode !== 'source' && wasSource) project(t, text)
  clearTimeout(t.previewTimer)
  t.previewTimer = 0
  t.mode = mode
  t.reading = mode === 'reading'
  t.pane.dataset.mode = mode
  virtualReading(t)
  t.scroll = usesSource(t) ? t.sourceView.scroll : t.body
  const readonly = mode !== 'edit'
  if (readonly) {
    t.editor.blur()
    t.editor.disabled()
  } else {
    t.editor.enable()
    if (t.deferInitialUndo) {
      delete t.deferInitialUndo
      // Source edits may already have established a baseline via project().
      if (!t.editor.vditor.undo.wysiwyg.undoStack.length) t.editor.clearStack()
    }
  }
  t.node.classList.toggle('readonly', readonly)
  t.body.tabIndex = 0
  t.body.setAttribute('aria-readonly', String(readonly))
  if (t === current) {
    reflectMode(t)
    count()
    renderNav()
    if (focus) {
      if (usesSource(t)) t.sourceView.focus()
      else t.body.focus({ preventScroll: true })
      if (document.body.classList.contains('fullscreen'))
        notice(modeNames[modes.indexOf(mode)])
    }
  }
  if (mode !== 'source' && !(t.virtualReading && position === 'start'))
    indexPreview(t, text)
  else t.landmarks = null
  t.position = position
  if (usesSource(t)) t.sourceView.refresh()
  alignPosition(t)
  if (usesSource(t)) settlePosition(t)
  else queueAlignment(t)
  if (keepFind) {
    findBar.hidden = false
    queryBox.focus({ preventScroll: true })
    find(false)
  }
  schedule()
}
function setReading(t, reading) {
  setMode(t, reading ? 'reading' : 'edit', false)
}
function cycleMode() {
  if (current.language)
    return setMode(current, current.reading ? 'source' : 'reading')
  setMode(current, modes[(modes.indexOf(current.mode) + 1) % modes.length])
}
modeButtons.forEach(
  (id, i) => ($('#' + id).onclick = () => setMode(current, modes[i])),
)

function sourceHeadings(t) {
  if (t.language) return []
  const text = t.sourceView.text(),
    tokens = []
  tableParser.block.parse(text, tableParser, {}, tokens)
  const hs = []
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.type === 'heading_open')
      hs.push({
        tagName: token.tag.toUpperCase(),
        textContent: tokens[i + 1].content,
        line: token.map[0] + 1,
        scrollIntoView: () => t.sourceView.goto(token.map[0] + 1),
      })
  }
  return hs
}
