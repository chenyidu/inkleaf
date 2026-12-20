// Only the active inline fragment owns a source editor. Keep its editable text
// out of the Vditor DOM, including when a backup reads the document mid-edit.
function bindInlineUndo(t) {
  // A delayed snapshot from typing in the surrounding paragraph may arrive
  // while the shadow editor is focused. Capture only the restored rich DOM.
  const undo = t.editor.vditor.undo
  const add = undo.addToUndoStack.bind(undo)
  undo.addToUndoStack = (v) => {
    if (t.inline) {
      t.inline.pendingUndo = true
      return
    }
    add(v)
  }
}
;(() => {
  const selector =
    'strong[data-marker],em[data-marker],s[data-marker],mark[data-marker],sub[data-marker],sup[data-marker],code[data-marker],a[href],img,span[data-type="math-inline"],[data-type="link-ref"]'
  function target(node, t) {
    let n = node?.nodeType === 3 ? node.parentElement : node
    if (
      !n ||
      !t?.body?.contains(n) ||
      t.mode !== 'edit' ||
      t.review ||
      t.composing ||
      n.closest('div.vditor-wysiwyg__block, .language-mermaid, .inkInline')
    )
      return
    let result
    while (n && n !== t.body) {
      if (n.matches(selector)) result = n
      n = n.parentElement
    }
    return result
  }
  function locate(t, node) {
    const text = documentValue(t)
    let block = node
    while (block.parentElement !== t.body) block = block.parentElement
    if (t.indexText !== text || !t.indexBlocks) {
      t.indexText = text
      t.indexBlocks = editorBlocks(text)
    }
    const blocks = t.indexBlocks,
      elements = [...t.body.children]
    let map
    matchBlocks(blocks, elements, (b, el) => {
      if (el === block) map = b.map
    })
    if (!map) return
    const lines = text.split('\n')
    const start = map[0] ? lines.slice(0, map[0]).join('\n').length + 1 : 0
    const raw = lines.slice(...map).join('\n')
    const lute = t.editor.vditor.lute
    const md = (n) => lute.VditorDOM2Md(n.outerHTML).replace(/\n$/, '')
    let value = md(node)
    if (!value) return
    // Locate the particular occurrence, not the first matching label in a document.
    const copy = block.cloneNode(true),
      all = [...block.querySelectorAll(selector)]
    const marker = 'INK' + crypto.randomUUID().replaceAll('-', '')
    copy.querySelectorAll(selector)[all.indexOf(node)].replaceWith(marker)
    const marked = md(copy),
      offset = marked.indexOf(marker)
    if (offset < 0) return
    const before = marked.slice(0, offset),
      after = marked.slice(offset + marker.length)
    let at = offset
    if (raw.startsWith(before) && raw.endsWith(after)) {
      const original = raw.slice(at, raw.length - after.length)
      if (
        original &&
        original !== value &&
        !original.includes('\n') &&
        mdFromSource(original) === mdFromSource(value)
      )
        value = original
    }
    function mdFromSource(s) {
      return lute.VditorDOM2Md(lute.Md2VditorDOM(s))
    }
    if (raw.slice(at, at + value.length) !== value) {
      const first = raw.indexOf(value)
      if (first < 0 || first !== raw.lastIndexOf(value)) return
      at = first
    }
    return { text, value, from: start + at }
  }
  // Map a rendered text position to its source, including nested markers.
  function positions(node, value) {
    const points = []
    let cursor = 0
    function walk(n) {
      if (n.nodeType === 3 || n.matches('img,span[data-type="math-inline"]')) {
        const text = (
          n.alt ??
          (n.nodeType === 3 ? n.data : n.querySelector('code').textContent)
        ).replaceAll('\u200b', '')
        if (!text) return
        const at = value.indexOf(text, cursor)
        if (at < 0) return
        if (points.length) points.pop()
        for (let i = 0; i <= text.length; i++) points.push(at + i)
        cursor = at + text.length
        return
      }
      const marker =
        n.dataset.marker || (n.matches('a,[data-type="link-ref"]') ? '[' : '')
      if (marker && value.startsWith(marker, cursor)) cursor += marker.length
      for (const child of n.childNodes) walk(child)
      if (marker && value.startsWith(marker, cursor)) cursor += marker.length
    }
    walk(node)
    if (!points.length) points.push(Math.max(0, value.indexOf('[') + 1))
    return points
  }
  function clickIndex(node, e) {
    if (
      node.matches('img,span[data-type="math-inline"]') ||
      node.querySelector('img,span[data-type="math-inline"]')
    )
      return 0
    const point = document.caretPositionFromPoint(e.clientX, e.clientY)
    if (point && node.contains(point.offsetNode)) {
      const prefix = document.createRange()
      prefix.selectNodeContents(node)
      prefix.setEnd(point.offsetNode, point.offset)
      return prefix.toString().replaceAll('\u200b', '').length
    }
    const box = node.getBoundingClientRect()
    return e.clientX < box.left + box.width / 2 ? 0 : Infinity
  }
  function boundary(node, end) {
    const range = document.createRange()
    range.selectNode(node)
    range.collapse(!end)
    return range
  }
  function select(range) {
    const sel = getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
  }
  function open(t, node, side, event) {
    if (!node || t.inline || !node.isConnected || !t.body.contains(node))
      return false
    const origin = locate(t, node)
    if (!origin) return false
    const { text, value, from } = origin
    const points = positions(node, value)
    const left = points[0],
      right = points.at(-1)
    const offset = event ? (points[event.index] ?? right) : side ? right : left
    const v = t.editor.vditor
    clearTimeout(v.wysiwyg.hlToolbarTimeoutId)
    v.wysiwyg.popover.style.display = 'none'
    const host = document.createElement('span')
    host.className = 'inkInline'
    host.contentEditable = 'false'
    const shadow = host.attachShadow({ mode: 'open' })
    const style = el('style', shadow)
    style.textContent =
      'span{outline:none;white-space:pre-wrap;overflow-wrap:anywhere;cursor:text;user-select:text}span:empty::before{content:"\\200b"}::highlight(inkMarkers){color:var(--muted)}::highlight(inkPath){color:var(--accent)}'
    const field = el('span', shadow, 'inlineSource', value)
    field.contentEditable = 'plaintext-only'
    field.role = 'textbox'
    field.ariaLabel = '行内 Markdown 源码'
    if (node.matches('strong')) field.style.fontWeight = 'bold'
    if (node.matches('em')) field.style.fontStyle = 'italic'
    const currentText = () => field.textContent
    function caret() {
      const sel = shadow.getSelection()
      if (!sel?.rangeCount || !field.contains(sel.focusNode)) return
      const r = sel.getRangeAt(0).cloneRange()
      const prefix = r.cloneRange()
      prefix.selectNodeContents(field)
      prefix.setEnd(r.endContainer, r.endOffset)
      return { range: r, head: prefix.toString().length }
    }
    function paint() {
      const str = currentText(),
        run = field.firstChild
      CSS.highlights.delete('inkMarkers')
      CSS.highlights.delete('inkPath')
      if (run?.nodeType !== 3 || run.length !== str.length) return
      const range = (a, b) => {
        const r = document.createRange()
        r.setStart(run, a)
        r.setEnd(run, b)
        return r
      }
      const markers = new Highlight()
      for (const m of str.matchAll(/^[*_~^=$`!\[<]+|[*_~^=$`)>\]]+$|\]\(/g))
        markers.add(range(m.index, m.index + m[0].length))
      CSS.highlights.set('inkMarkers', markers)
      const url = /\]\((.+)\)/.exec(str)
      if (url)
        CSS.highlights.set(
          'inkPath',
          new Highlight(range(url.index + 2, url.index + 2 + url[1].length)),
        )
    }
    function input() {
      paint()
      if (!t.composing) {
        dirty(t)
        author.complete().catch(author.hideCompletion)
      }
    }
    function finish(edge) {
      if (t.inline?.host !== host) return
      const str = currentText()
      const { pendingUndo } = t.inline
      t.inline = null
      author.hideCompletion()
      CSS.highlights.delete('inkMarkers')
      CSS.highlights.delete('inkPath')
      host.remove()
      if (!node.isConnected) return
      if (pendingUndo || str !== value) v.undo.addToUndoStack(v)
      const place = boundary(node, edge)
      if (str !== value) {
        const next = text.slice(0, from) + str + text.slice(from + value.length)
        const before = t.editor.getValue()
        const undo = v.undo
        const box = document.createElement('template')
        box.innerHTML = v.lute.Md2VditorDOM('x ' + str + ' x')
        const p = box.content.firstElementChild
        if (
          p?.tagName === 'P' &&
          !p.nextElementSibling &&
          p.firstChild?.data?.startsWith('x ') &&
          p.lastChild?.data?.endsWith(' x')
        ) {
          p.firstChild.deleteData(0, 2)
          p.lastChild.deleteData(p.lastChild.length - 2, 2)
          const parts = [...p.childNodes]
          node.replaceWith(...parts)
          place.selectNode(edge ? parts.at(-1) : parts[0])
          place.collapse(!edge)
          updateImages(t)
          renderInserted(t)
        } else {
          project(t, next, false)
          place.selectNodeContents(t.body)
          place.collapse(!edge)
        }
        t.raw = next
        t.baseline = t.editor.getValue()
        t.serialized = null
        t.undoProjection = { rendered: before, text }
        if (edge != null) select(place)
        undo.addToUndoStack(v)
        t.position = null
        t.landmarks = null
        dirty(t)
      }
      if (edge != null) {
        t.body.focus({ preventScroll: true })
        select(place)
      }
    }
    t.inline = {
      host,
      field,
      finish,
      caret,
      from,
      currentText,
      href: () =>
        author.destinations(currentText()).find((item) => !item.image)?.href,
      source: () =>
        text.slice(0, from) + currentText() + text.slice(from + value.length),
    }
    node.before(host)
    field.addEventListener('compositionstart', () => {
      t.composing = true
      author.hideCompletion()
      clearTimeout(t.timer)
    })
    field.addEventListener('compositionend', () => {
      t.composing = false
      input()
      if (document.activeElement !== host) finish()
    })
    field.addEventListener('input', input)
    field.addEventListener('beforeinput', (e) => {
      if (['insertParagraph', 'insertLineBreak'].includes(e.inputType))
        e.preventDefault()
    })
    for (const name of [
      'input',
      'beforeinput',
      'keydown',
      'keyup',
      'click',
      'mousedown',
      'mouseup',
      'compositionstart',
      'compositionend',
      'paste',
      'cut',
      'copy',
    ])
      host.addEventListener(name, (e) => e.stopPropagation())
    field.addEventListener('keydown', (e) => {
      if (e.isComposing || t.composing) return
      const pos = caret()
      if (!pos) return
      const isEnd = e.key === 'ArrowRight'
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        finish(true)
        getSelection().selectAllChildren(t.body)
        return
      }
      if (
        ctrl &&
        e.key.toLowerCase() === 'z' &&
        !e.shiftKey &&
        currentText() === value
      ) {
        e.preventDefault()
        finish(true)
        v.undo.undo(v)
        return
      }
      if (
        e.key === 'Escape' ||
        e.key === 'Enter' ||
        e.key === 'Tab' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        e.preventDefault()
        finish(e.key !== 'ArrowUp' && !e.shiftKey)
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
          getSelection().modify(
            'move',
            e.key === 'ArrowUp' ? 'backward' : 'forward',
            'line',
          )
        return
      }
      if (
        !pos.range.collapsed ||
        e.shiftKey ||
        ctrl ||
        e.altKey ||
        (!isEnd && e.key !== 'ArrowLeft')
      )
        return
      const at = pos.head,
        length = currentText().length
      if (
        isEnd
          ? at === length || at === right + length - value.length
          : at === 0 || at === left
      ) {
        e.preventDefault()
        finish(isEnd)
      }
    })
    field.focus({ preventScroll: true })
    shadow.getSelection().collapse(field.firstChild, offset)
    paint()
    return true
  }
  function adjacent(t, forward) {
    const s = getSelection()
    if (!s.isCollapsed || !t.body.contains(s.focusNode)) return
    let n = s.focusNode,
      at = s.focusOffset
    const inside = target(n, t)
    if (inside) return inside
    if (n.nodeType === 3) {
      if (
        (forward ? n.data.slice(at) : n.data.slice(0, at)).replaceAll(
          '\u200b',
          '',
        )
      )
        return
    } else {
      const child = n.childNodes[forward ? at : at - 1]
      if (child) return target(child, t)
    }
    while (n && n.parentElement !== t.body) {
      let next = forward ? n.nextSibling : n.previousSibling
      while (next?.nodeType === 3 && !next.data.replaceAll('\u200b', ''))
        next = forward ? next.nextSibling : next.previousSibling
      if (next) return target(next, t)
      n = n.parentElement
    }
  }
  window.addEventListener(
    'keydown',
    (e) => {
      const t = current
      if (
        !t?.body ||
        t.mode !== 'edit' ||
        t.composing ||
        e.isComposing ||
        t.review
      )
        return
      if (t.inline) {
        if (
          !['Control', 'Meta', 'Alt', 'Shift'].includes(e.key) &&
          (e.altKey ||
            ((e.ctrlKey || e.metaKey) &&
              !['a', 'z', 'y', 'v', 'c', 'x'].includes(e.key.toLowerCase())))
        )
          t.inline.finish(true)
        return
      }
      if (
        !t.body.contains(e.target) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.shiftKey ||
        !['ArrowLeft', 'ArrowRight'].includes(e.key)
      )
        return
      const forward = e.key === 'ArrowRight'
      if (open(t, adjacent(t, forward), !forward)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    true,
  )
  // Keep the old fragment in flow until click. Removing it during pointerdown
  // moves the next link away from the pointer before mouseup.
  window.addEventListener(
    'pointerdown',
    (e) => {
      const t = current
      if (
        t?.inline &&
        !t.body.contains(e.target) &&
        !e.target.closest('.linkComplete') &&
        !t.composing
      )
        t.inline.finish()
    },
    true,
  )
  window.addEventListener(
    'click',
    (e) => {
      const t = current
      if (!t?.body?.contains(e.target) || e.button !== 0 || t.composing) return
      if (e.target === t.inline?.host) {
        if (e.ctrlKey || e.metaKey) {
          const href = t.inline.href()
          if (href) {
            e.preventDefault()
            t.inline.finish()
            followLink(t, href)
          }
        }
        return
      }
      const node = target(e.target, t)
      const edit =
        node &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        e.detail <= 1 &&
        getSelection().isCollapsed
      const index = edit ? clickIndex(node, e) : 0
      t.inline?.finish()
      if (edit && open(t, node, false, { index })) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    true,
  )
  document.addEventListener('focusin', (e) => {
    const t = current
    if (
      t?.inline &&
      !t.body.contains(e.target) &&
      !t.composing &&
      !e.target.closest('.linkComplete')
    )
      t.inline.finish()
  })
})()
