// Keep the original Markdown in the conversation. Actions on a selection
// use visible text, while code block actions use the literal code.
function aiMessages(thread, insert, quote, copy) {
  const bar = $('#aiSelectionTools')
  function hide() {
    if (bar.matches(':popover-open')) bar.hidePopover()
  }
  document.addEventListener('selectionchange', () => {
    hide()
    const selection = getSelection()
    if (!selection.rangeCount || selection.isCollapsed) return
    const range = selection.getRangeAt(0)
    const parent = range.commonAncestorContainer
    const block = (
      parent.nodeType === 1 ? parent : parent.parentElement
    )?.closest('.aiMarkdown')
    if (!block || !thread.contains(block)) return
    const text = selection.toString()
    if (!text.trim()) return
    const rect = range.getBoundingClientRect()
    bar.showPopover()
    bar.style.left =
      Math.max(6, Math.min(rect.left, innerWidth - bar.offsetWidth - 8)) + 'px'
    bar.style.top =
      (rect.top > bar.offsetHeight + 12
        ? rect.top - bar.offsetHeight - 6
        : rect.bottom + 6) + 'px'
    ;[copy, insert, quote].forEach(
      (action, i) =>
        (bar.children[i].onclick = () => {
          hide()
          action(text)
        }),
    )
  })
  bar.onmousedown = (e) => e.preventDefault()
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!bar.contains(e.target)) hide()
    },
    true,
  )
  thread.addEventListener('scroll', hide)
  window.addEventListener('resize', hide)
  return (node) => {
    for (const code of node.querySelectorAll('pre > code')) {
      const raw = code.textContent
      const controls = document.createElement('div')
      controls.className = 'aiCodeActions'
      code.parentElement.before(controls)
      const lang = code.className.replace(/^language-/, '')
      el('span', controls, '', lang || '代码')
      el('button', controls, '', '复制').onclick = () => copy(raw)
      el('button', controls, '', '插入').onclick = () => insert(raw)
      if (lang === 'mermaid') {
        const button = el('button', controls, '', '预览图表')
        button.onclick = () => {
          if (controls.nextElementSibling.tagName === 'IFRAME') {
            controls.nextElementSibling.remove()
            button.textContent = '预览图表'
            return
          }
          const frame = document.createElement('iframe')
          frame.title = 'Mermaid 图表'
          frame.sandbox = 'allow-scripts'
          frame.onload = () => frame.contentWindow.postMessage(raw, '*')
          frame.src = 'ai-diagram.html'
          controls.after(frame)
          button.textContent = '收起图表'
        }
      }
    }
    for (const block of node.querySelectorAll('p,li,td')) {
      for (const child of [...block.childNodes]) {
        if (child.nodeType !== 3 || !child.data.includes('$')) continue
        const pieces = child.data.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g)
        if (pieces.length === 1) continue
        const result = document.createDocumentFragment()
        pieces.forEach((s, i) => {
          if (i % 2 === 0) result.append(s)
          else {
            const display = s.startsWith('$$')
            const formula = el(
              display ? 'div' : 'span',
              result,
              'language-math',
              s.slice(display ? 2 : 1, display ? -2 : -1).trim(),
            )
            if (display) formula.setAttribute('data-display', 'block')
          }
        })
        child.replaceWith(result)
      }
    }
    if (node.querySelector('.language-math'))
      Vditor.mathRender(node, { cdn, math: { engine: 'KaTeX' } })
  }
}
