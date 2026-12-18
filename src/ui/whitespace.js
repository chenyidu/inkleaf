// CodeMirror owns its decorations. In Vditor, draw outside the editable DOM
// so that the markers never enter Markdown serialization, clipboard or undo.
const spaceOverlay = $('#spaceOverlay')
let spaceFrame
desktop.onInvisibles((checked) => {
  cfg.invisibles = checked
  refreshWhitespace()
  schedule()
})
function refreshWhitespace() {
  for (const t of tabs) t.sourceView?.setWhitespace(cfg.invisibles)
  queueWhitespace()
}
function queueWhitespace() {
  document.body.classList.toggle('invisibles', cfg.invisibles)
  if (!cfg.invisibles) {
    spaceOverlay.hidden = true
    return
  }
  if (!spaceFrame) spaceFrame = requestAnimationFrame(drawWhitespace)
}
function drawWhitespace() {
  spaceFrame = 0
  const body = current?.body
  const eol = eolMarker(current)
  spaceOverlay.hidden = true
  if (!cfg.invisibles || !body?.clientWidth) return
  const box = body.getBoundingClientRect()
  const work = $('#work').getBoundingClientRect()
  const scale = devicePixelRatio
  spaceOverlay.width = Math.ceil(box.width * scale)
  spaceOverlay.height = Math.ceil(box.height * scale)
  Object.assign(spaceOverlay.style, {
    left: box.left - work.left + 'px',
    top: box.top - work.top + 'px',
    width: box.width + 'px',
    height: box.height + 'px',
  })
  const ctx = spaceOverlay.getContext('2d')
  ctx.scale(scale, scale)
  ctx.fillStyle = getComputedStyle(body).getPropertyValue('--muted')
  ctx.font = '12px sans-serif'
  ctx.textBaseline = 'middle'
  const range = document.createRange()
  function paint(rect, symbol, left = rect.left) {
    if (
      rect.bottom < box.top ||
      rect.top > box.bottom ||
      rect.left < box.left ||
      rect.left > box.right
    )
      return
    const x = left - box.left,
      y = rect.top - box.top + rect.height / 2
    if (symbol === ' ') {
      if (rect.width > 0) ctx.fillRect(x + rect.width / 2 - 1, y - 1, 2, 2)
    } else ctx.fillText(symbol, x, y)
  }
  for (const block of body.children) {
    const bounds = block.getBoundingClientRect()
    if (bounds.bottom < box.top || bounds.top > box.bottom) continue
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (
        node.parentElement.closest(
          'svg,.katex,.vditor-copy,.vditor-linenumber__rows,style,script,textarea',
        )
      )
        continue
      for (const match of node.data.matchAll(/[ \t\n\u00a0]/g)) {
        range.setStart(node, match.index)
        range.setEnd(node, match.index + 1)
        const rect = range.getBoundingClientRect()
        if (rect.height)
          paint(
            rect,
            match[0] === '\t'
              ? '→'
              : match[0] === '\n'
                ? eol
                : match[0] === '\u00a0'
                  ? '∘'
                  : ' ',
          )
      }
    }
    if (block.matches('p,h1,h2,h3,h4,h5,h6')) {
      range.selectNodeContents(block)
      const last = Array.from(range.getClientRects()).at(-1)
      if (last) paint(last, eol, last.right + 2)
    }
  }
  spaceOverlay.hidden = false
}
$('#work').addEventListener(
  'scroll',
  () => {
    if (cfg.invisibles && current?.body && current.mode !== 'source')
      queueWhitespace()
  },
  true,
)
new ResizeObserver(queueWhitespace).observe($('#work'))
