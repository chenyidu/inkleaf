// Reuse Vditor's icons and ordering, without its rich-text event handlers.
const sourceToolbar = $('#sourceToolbar')
function setupSourceToolbar(t) {
  if (sourceToolbar.childElementCount) return
  const toolbar = t.node.querySelector('.vditor-toolbar')
  for (const item of toolbar.children) {
    const original = item.querySelector('button[data-type]')
    if (!original) {
      if (item.classList.contains('vditor-toolbar__divider'))
        sourceToolbar.append(item.cloneNode(false))
      continue
    }
    const group = el('div', sourceToolbar, 'vditor-toolbar__item')
    const button = original.cloneNode(true)
    button.className = ''
    button.disabled = false
    const name = button.getAttribute('aria-label').split(' <')[0]
    button.title = name
    button.setAttribute('aria-label', name)
    group.append(button)
    if (button.dataset.type === 'headings') {
      const menu = el('div', group, 'sourceHeadings')
      menu.hidden = true
      button.setAttribute('aria-expanded', 'false')
      for (let level = 1; level <= 6; level++) {
        const option = el('button', menu, '', 'H' + level + '  标题 ' + level)
        option.dataset.type = 'h' + level
      }
    }
  }
}

function toggleHeadingMenu(open = false) {
  const menu = sourceToolbar.querySelector('.sourceHeadings')
  if (!menu) return
  menu.hidden = !open
  menu.previousElementSibling.setAttribute('aria-expanded', String(open))
}
sourceToolbar.onmousedown = (e) => e.preventDefault()
sourceToolbar.onclick = (e) => {
  const command = e.target.closest('button')?.dataset.type
  if (
    !command ||
    !current.editor ||
    current.reading ||
    !usesSource(current) ||
    current.composing
  )
    return
  if (command === 'whitespace') return openWhitespace()
  if (command === 'headings')
    return toggleHeadingMenu(
      sourceToolbar.querySelector('.sourceHeadings').hidden,
    )
  toggleHeadingMenu()
  if (command === 'diagram' || command === 'equation')
    openTemplates(command === 'equation')
  else current.sourceView.format(command)
}
document.addEventListener(
  'pointerdown',
  (event) => {
    if (!sourceToolbar.contains(event.target)) toggleHeadingMenu()
  },
  true,
)
document.addEventListener(
  'keydown',
  (event) => {
    if (
      event.key === 'Escape' &&
      sourceToolbar.querySelector('.sourceHeadings:not([hidden])')
    ) {
      event.stopPropagation()
      toggleHeadingMenu()
      current.sourceView.focus()
    }
  },
  true,
)
