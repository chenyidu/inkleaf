// Keep buttons out of contenteditable and the Markdown serializer. CSS anchors
// track the block when scrolling or when diagrams above it finish rendering.
let blockAnchor = 0
for (const button of document.querySelectorAll(
  '#blockHeight button[type=button]',
))
  button.onclick = () => $('#blockHeight').close(button.value)
function blockPanes(body) {
  const layer = el('div', body.parentElement, 'blockTools')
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
  return () => {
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
}
