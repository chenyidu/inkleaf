// Keep buttons out of contenteditable and the Markdown serializer. CSS anchors
// track the block when scrolling or when diagrams above it finish rendering.
let blockAnchor = 0
for (const button of document.querySelectorAll(
  '#blockHeight button[type=button]',
))
  button.onclick = () => $('#blockHeight').close(button.value)
function expandChapters(t) {
  if (!t.body?.querySelector('.chapterFold,.chapterHidden')) return
  t.folds = []
  for (const heading of t.body.querySelectorAll('.chapterFold'))
    heading.classList.remove('chapterFold')
  t.syncBlocks?.()
}
// Store a compact key rather than heading text in view preferences.
function chapterKey(h, seen) {
  const title = h.tagName + ' ' + h.textContent.trim()
  const n = seen.get(title) || 0
  seen.set(title, n + 1)
  let value = 0
  for (let i = 0; i < title.length; i++)
    value = (Math.imul(value, 31) + title.charCodeAt(i)) | 0
  return n + '-' + (value >>> 0).toString(36)
}
// CSS anchor positioning participates in layout even for controls thousands of
// lines away. Use one observer per document for headings *and* block tools.
function blockAnchors(body) {
  const controls = new Map()
  let paused = false
  const observer = new IntersectionObserver(
    (entries) => {
      if (paused) return
      for (const { target, isIntersecting } of entries) {
        const item = controls.get(target)
        if (!item || item.near === isIntersecting) continue
        item.near = isIntersecting
        place(target)
      }
    },
    { root: body, rootMargin: '500px 0px' },
  )

  function place(node) {
    const item = controls.get(node)
    if (!item) return
    const visible = item.near && !node.classList.contains('chapterHidden')
    const name = visible ? item.bar.style.positionAnchor : ''
    if (node.style.anchorName !== name) node.style.anchorName = name
    if (item.bar.hidden === visible) item.bar.hidden = !visible
    if (item.grip) {
      const hidden = !visible || node.hasAttribute('data-folded')
      if (item.grip.hidden !== hidden) item.grip.hidden = hidden
    }
  }
  function add(node, bar, grip) {
    const name = '--ink-block-' + ++blockAnchor
    bar.style.positionAnchor = name
    if (grip) grip.style.positionAnchor = name
    controls.set(node, { bar, grip, near: false })
    place(node)
    if (!paused) observer.observe(node)
  }
  function remove(node) {
    observer.unobserve(node)
    const item = controls.get(node)
    item?.bar.remove()
    item?.grip?.remove()
    controls.delete(node)
    node.style.anchorName = ''
  }
  function observe(active) {
    if (paused === !active) return
    paused = !active
    if (paused) observer.disconnect()
    else for (const node of controls.keys()) observer.observe(node)
  }
  return { add, remove, observe, place }
}
function chapterButtons(body, layer, anchors) {
  const buttons = new Map()
  function remove(heading) {
    anchors.remove(heading)
    buttons.delete(heading)
  }
  function layout() {
    let depth = 7
    for (const node of body.children) {
      const level = /^H[1-6]$/.test(node.tagName) ? Number(node.tagName[1]) : 0
      if (level && level <= depth) depth = 7
      node.classList.toggle('chapterHidden', depth < 7)
      if (!level) continue
      const folded = node.classList.contains('chapterFold')
      const button = buttons.get(node)
      if (button) {
        anchors.place(node)
        button.title = folded ? '展开章节' : '折叠章节'
        button.setAttribute('aria-expanded', String(!folded))
      }
      if (depth === 7 && folded) depth = level
    }
  }
  function sync() {
    for (const heading of buttons.keys()) {
      if (heading.parentNode === body) continue
      remove(heading)
    }
    const owner = tabs.find((t) => t.body === body)
    const seen = owner?.folds?.length ? new Map() : null
    for (const h of body.children) {
      if (!/^H[1-6]$/.test(h.tagName)) continue
      if (seen) {
        const key = chapterKey(h, seen)
        if (
          (owner.restoreFolds || !buttons.has(h)) &&
          owner.folds.includes(key)
        )
          h.classList.add('chapterFold')
      }
      const next = h.nextElementSibling
      if (
        !next ||
        (/^H[1-6]$/.test(next.tagName) && next.tagName[1] <= h.tagName[1])
      ) {
        if (buttons.has(h)) remove(h)
        h.classList.remove('chapterFold')
        continue
      }
      let button = buttons.get(h)
      if (!button) {
        button = el('button', layer, 'chapterAction')
        buttons.set(h, button)
        anchors.add(h, button)
        button.append(lucide.createElement(lucide.icons.ChevronDown))
        button.onmousedown = (e) => e.preventDefault()
        button.onclick = () => {
          if (current.review || body !== current.body) return
          h.classList.toggle('chapterFold')
          const t = current
          t.folds = []
          const matches = new Map()
          for (const node of body.children) {
            if (!/^H[1-6]$/.test(node.tagName)) continue
            const key = chapterKey(node, matches)
            if (node.classList.contains('chapterFold')) t.folds.push(key)
          }
          schedule()
          layout()
          highlight()
        }
      }
    }
    layout()
  }
  return sync
}
function blockPanes(body) {
  const layer = el('div', body.parentElement, 'blockTools')
  const anchors = blockAnchors(body)
  const syncHeadings = chapterButtons(body, layer, anchors)
  const dialog = $('#blockHeight')
  const input = dialog.querySelector('input')
  const panes = new Map()
  layer.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) body.scrollTop += e.deltaY
    },
    { passive: true },
  )

  function create(block, label, previous) {
    const state = previous || { folded: false, height: 0 }
    const bar = el('div', layer, 'blockBar')
    const fold = el('button', bar, 'blockFold')
    icon('chevron-down', fold)
    const name = el('span', fold, '', label)
    const size = el('button', bar, 'blockSize')
    const value = el('span', size)
    const grip = el('div', layer, 'blockGrip')
    anchors.add(block, bar, grip)
    if (block.dataset.type === 'code-block') {
      const copy = el('button', bar, 'blockCopy')
      copy.title = '复制代码'
      copy.setAttribute('aria-label', copy.title)
      icon('copy', copy)
      copy.onmousedown = (e) => e.preventDefault()
      copy.onclick = async () => {
        const code = block.querySelector(':scope > pre:first-child > code')
        if (code) {
          await call('copy', code.textContent.replace(/\u200b/g, ''))
          notice('代码已复制')
        }
      }
    }
    icon('move-vertical', size)
    grip.title = '拖动调整高度，双击恢复自动高度'
    size.title = '设置窗格高度'
    size.setAttribute('aria-label', '设置' + label + '窗格高度')

    function paint() {
      block.toggleAttribute('data-folded', state.folded)
      block.toggleAttribute('data-fixed', !!state.height)
      block.style.setProperty(
        '--pane-height',
        state.height ? state.height + 'px' : '',
      )
      fold.setAttribute('aria-expanded', String(!state.folded))
      fold.title = (state.folded ? '展开' : '折叠') + label
      value.textContent = state.height ? state.height + ' px' : '自动'
      anchors.place(block)
    }
    function resize(height) {
      state.height = height
      state.folded = false
      paint()
    }
    fold.onclick = () => {
      state.folded = !state.folded
      paint()
    }
    size.onclick = () => {
      input.value = state.height || 240
      dialog.returnValue = ''
      dialog.onclose = () => {
        dialog.onclose = null
        if (dialog.returnValue === 'apply') resize(input.valueAsNumber)
        if (dialog.returnValue === 'auto') resize(0)
      }
      dialog.showModal()
      input.select()
    }
    grip.onpointerdown = (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      const start = e.clientY
      const height = block.querySelector(
        '.vditor-wysiwyg__preview',
      )?.offsetHeight
      if (!height) return
      grip.setPointerCapture(e.pointerId)
      grip.onpointermove = (event) => {
        resize(
          Math.max(
            48,
            Math.min(4096, Math.round(height + event.clientY - start)),
          ),
        )
      }
    }
    grip.onlostpointercapture = () => {
      grip.onpointermove = null
    }
    grip.ondblclick = () => resize(0)
    return {
      state,
      paint,
      name,
      remove() {
        anchors.remove(block)
      },
    }
  }

  // A split preview rebuild replaces the DOM. Transfer only matching blocks,
  // in document order, so an insertion cannot fold unrelated content.
  function syncBlocks() {
    syncHeadings()
    const removed = new Map()
    for (const [block, pane] of panes) {
      if (body.contains(block)) continue
      pane.remove()
      panes.delete(block)
      if (!removed.has(pane.key)) removed.set(pane.key, [])
      removed.get(pane.key).push(pane.state)
    }
    for (const block of body.querySelectorAll(
      'div.vditor-wysiwyg__block:is([data-type="code-block"],[data-type="math-block"])',
    )) {
      const code = block.querySelector(':scope > pre:first-child > code')
      if (!code) continue
      const lang = code.className.replace(/^language-/, '')
      const label =
        block.dataset.type === 'math-block'
          ? '数学公式'
          : lang === 'mermaid'
            ? 'Mermaid 图表'
            : lang || '代码块'
      const key = label + '\n' + code.textContent
      let pane = panes.get(block)
      if (pane && pane.name.textContent !== label) {
        pane.remove()
        panes.delete(block)
        pane = null
      }
      if (!pane) {
        pane = create(block, label, removed.get(key)?.shift())
        panes.set(block, pane)
        pane.paint()
      }
      pane.key = key
    }
  }
  syncBlocks.observe = anchors.observe
  return syncBlocks
}
