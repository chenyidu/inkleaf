function jumpTo(t, anchor) {
  rememberLocation(t)
  if (usesSource(t)) {
    const anchors = author.anchors(documentValue(t))
    const h = sourceHeadings(t).find(
      (h, i) =>
        h.textContent.trim() === anchor ||
        anchors[i]?.id === anchor.toLowerCase(),
    )
    if (h) h.scrollIntoView()
    else if (!anchor) t.scroll.scrollTop = 0
    else notice('没有找到章节：' + anchor)
    return
  }
  if (!anchor) {
    t.scroll.scrollTop = 0
    return
  }
  const slug = (s) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
      .replace(/\s+/g, '-')
  const seen = new Map()
  const heading = [...t.body.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(
    (h) => {
      const key = slug(h.textContent)
      const n = seen.get(key) || 0
      seen.set(key, n + 1)
      return (
        h.textContent.trim() === anchor ||
        (n ? key + '-' + n : key) === anchor.toLowerCase()
      )
    },
  )
  const target = t.body.querySelector('#' + CSS.escape(anchor)) || heading
  if (target)
    readingLayout.jump(t, target, () =>
      target.scrollIntoView({ block: 'start' }),
    )
  else notice('没有找到章节：' + anchor)
}
async function followLink(t, href) {
  try {
    const dest = await call('follow', t.path, href)
    if (!dest) return
    if (dest.path) await openFiles([{ ...dest, reading: t.reading }])
    else if (t === current) jumpTo(t, dest.anchor)
  } catch (e) {
    notice(e.message.split('Error: ').pop())
  }
}

// Capture before the editor changes selection or opens its link popover.
const work = $('#work')
work.addEventListener(
  'click',
  (e) => {
    if (
      !current.body?.contains(e.target) &&
      !current.review?.body?.contains(e.target)
    )
      return
    const link = e.target.closest('a[href]')
    if (link) {
      e.preventDefault()
      if (
        e.button === 0 &&
        (current.reading || current.mode === 'split' || e.ctrlKey || e.metaKey)
      ) {
        e.stopImmediatePropagation()
        followLink(current, link.getAttribute('href'))
        return
      }
    }
    if (!current.reading && current.mode !== 'split') return
    const diagram = e.target.closest('.language-mermaid > svg')
    if (diagram && current.reading) {
      e.preventDefault()
      e.stopImmediatePropagation()
      openDiagram(diagram)
      return
    }
    if (e.target.matches('input,button,select,textarea')) e.preventDefault()
    if (!e.target.matches('img')) e.stopImmediatePropagation()
  },
  true,
)
for (const event of [
  'mousedown',
  'mouseup',
  'dblclick',
  'keydown',
  'beforeinput',
  'paste',
  'cut',
  'drop',
]) {
  work.addEventListener(
    event,
    (e) => {
      if (
        (!current.reading && current.mode !== 'split') ||
        !current.body?.contains(e.target)
      )
        return
      if (['beforeinput', 'paste', 'cut', 'drop'].includes(event))
        e.preventDefault()
      e.stopPropagation()
    },
    true,
  )
}
