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
function chapterButtons(body, layer) {
  const buttons = new Map()
  // Anchor positioning of every offscreen button otherwise forces layout
  // across the entire chapter list whenever a paragraph enters the viewport.
  let observer
  const nearby = new Set()
  function place(heading, button) {
    const enabled =
      (!observer || nearby.has(heading)) &&
      !heading.classList.contains('chapterHidden')
    button.hidden = !enabled
    const anchor = enabled ? button.style.positionAnchor : ''
    if (heading.style.anchorName !== anchor) heading.style.anchorName = anchor
  }
  function limitAnchors(active) {
    observer?.disconnect()
    nearby.clear()
    observer = active
      ? new IntersectionObserver(
          (entries, owner) => {
            if (owner !== observer) return
            for (const { target, isIntersecting } of entries) {
              const button = buttons.get(target)
              if (!button) continue
              if (isIntersecting) nearby.add(target)
              else nearby.delete(target)
              place(target, button)
            }
          },
          { root: body, rootMargin: '700px 0px' },
        )
      : null
    for (const [heading, button] of buttons) {
      observer?.observe(heading)
      place(heading, button)
    }
  }
  function remove(heading) {
    observer?.unobserve(heading)
    nearby.delete(heading)
    buttons.get(heading)?.remove()
    buttons.delete(heading)
    heading.style.anchorName = ''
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
        place(node, button)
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
        observer?.observe(h)
        button.style.positionAnchor = '--ink-heading-' + ++blockAnchor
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
  return { sync, limitAnchors }
}
function blockPanes(body) {
  const layer = el('div', body.parentElement, 'blockTools')
  const headings = chapterButtons(body, layer)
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
    const anchor = '--ink-block-' + ++blockAnchor
    const bar = el('div', layer, 'blockBar')
    const fold = el('button', bar, 'blockFold')
    icon('chevron-down', fold)
    const name = el('span', fold, '', label)
    const size = el('button', bar, 'blockSize')
    const value = el('span', size)
    const grip = el('div', layer, 'blockGrip')
    bar.style.positionAnchor = grip.style.positionAnchor = anchor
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
    lucide.createIcons({ root: bar })
    grip.title = '拖动调整高度，双击恢复自动高度'
    size.title = '设置窗格高度'
    size.setAttribute('aria-label', '设置' + label + '窗格高度')

    function paint() {
      block.style.anchorName = anchor
      block.toggleAttribute('data-folded', state.folded)
      block.toggleAttribute('data-fixed', !!state.height)
      block.style.setProperty(
        '--pane-height',
        state.height ? state.height + 'px' : '',
      )
      fold.setAttribute('aria-expanded', String(!state.folded))
      fold.title = (state.folded ? '展开' : '折叠') + label
      value.textContent = state.height ? state.height + ' px' : '自动'
      grip.hidden = state.folded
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
        bar.remove()
        grip.remove()
      },
    }
  }

  // A split preview rebuild replaces the DOM. Transfer only matching blocks,
  // in document order, so an insertion cannot fold unrelated content.
  function syncBlocks() {
    headings.sync()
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
  syncBlocks.limitAnchors = headings.limitAnchors
  return syncBlocks
}
