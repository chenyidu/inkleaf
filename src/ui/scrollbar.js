// One rail outside the centered column. Follow the pane actually being read,
// including the right preview in split mode and the historical review overlay.
const documentScroll = (() => {
  const work = $('#work')
  const track = $('#documentScroll')
  const thumb = track.firstElementChild
  const clamp = (x) => Math.min(1, Math.max(0, x))
  let pane,
    frame,
    drag,
    size,
    travel,
    ratio,
    seek = 0

  function viewport(t) {
    if (!t || !hasDocument(t)) return
    if (t.review) return observed
    return t.mode === 'split' ? t.body : t.scroll
  }
  function queue() {
    frame ||= requestAnimationFrame(draw)
  }
  const resized = new ResizeObserver(queue)
  const changed = new MutationObserver(queue)
  resized.observe(work)
  function bind(next) {
    if (next === pane) return
    drag = null
    pane?.removeEventListener('scroll', queue)
    resized.disconnect()
    resized.observe(work)
    changed.disconnect()
    pane = next
    if (!pane) return
    pane.addEventListener('scroll', queue)
    resized.observe(pane)
    const content = pane.querySelector(':scope > .cm-content')
    if (content) resized.observe(content)
    else {
      changed.observe(pane, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'hidden', 'style', 'open'],
      })
    }
  }

  // A paged file keeps at most three adjacent pages mounted. Map their
  // actual heights onto equally sized intervals in the full file.
  function pagePosition(t, max) {
    const pages = t.windowPages
    if (pages.at(-1).index === t.pages - 1 && pane.scrollTop >= max - 1)
      return 1
    let from = 0,
      offset = 0
    for (const p of pages) {
      offset += p.text.length
      const last = p === pages.at(-1)
      const to = last
        ? p.index === t.pages - 1
          ? max
          : pane.scrollHeight
        : t.sourceView.heightAt(offset)
      if (pane.scrollTop < to || last) {
        const fraction = clamp((pane.scrollTop - from) / Math.max(1, to - from))
        return (p.index + fraction) / t.pages
      }
      from = to
    }
  }

  function paint(value) {
    ratio = clamp(value)
    thumb.style.transform = 'translateY(' + ratio * travel + 'px)'
    track.setAttribute('aria-valuenow', Math.round(100 * ratio))
  }
  function draw() {
    frame = 0
    const t = current
    bind(viewport(t))
    const h = pane?.clientHeight || 0
    const max = h && pane.scrollHeight - h
    const paged = t?.pages && !t.review
    if (h < 2 || (!paged && max <= 1)) {
      if (!track.hidden) track.hidden = true
      return
    }
    const top =
      pane.getBoundingClientRect().top - work.getBoundingClientRect().top
    const length = paged
      ? (pane.scrollHeight * t.pages) / t.windowPages.length
      : pane.scrollHeight
    size = Math.min(h - 1, Math.max(30, (h * h) / length))
    travel = h - size
    const position =
      !drag && (paged ? pagePosition(t, max) : pane.scrollTop / max)
    if (track.hidden) track.hidden = false
    track.style.top = top + 'px'
    track.style.height = h + 'px'
    thumb.style.height = size + 'px'
    if (!drag) paint(position)
  }

  async function go(value) {
    const t = current
    const id = ++seek
    if (!pane || pane !== viewport(t)) return
    if (t.pages && !t.review) {
      while (t.loadingPage) {
        await new Promise(requestAnimationFrame)
        if (t !== current || id !== seek || t.review) return
      }
      const index = Math.min(t.pages - 1, Math.floor(value * t.pages))
      if (t.page !== index || t.windowPages.length > 1) {
        await turnPage(index - t.page)
        if (t !== current || id !== seek || t.review || t.page !== index) return
        // Page starts need no height measurement. A delayed reset to zero
        // could undo a subsequent scroll or the next sliding-window shift.
        if (value * t.pages !== index) {
          const mounted = t.scroll
          await new Promise(requestAnimationFrame)
          if (
            t !== current ||
            id !== seek ||
            t.review ||
            t.scroll !== mounted ||
            t.page !== index ||
            t.loadingPage
          )
            return
        }
      }
      const s = t.scroll
      s.scrollTop =
        (value * t.pages - index) *
        (index === t.pages - 1
          ? s.scrollHeight - s.clientHeight
          : s.scrollHeight)
      queue()
    } else pane.scrollTop = value * (pane.scrollHeight - pane.clientHeight)
  }

  function move(e) {
    if (drag?.id !== e.pointerId || viewport(current) !== pane) return
    paint((e.clientY - drag.origin) / travel)
    if (!current.pages || current.review) go(ratio)
  }
  // A page change remounts CodeMirror. A second input can arrive before
  // the queued draw has bound the replacement scroller and its geometry.
  function readyForInput() {
    if (pane !== viewport(current)) {
      cancelAnimationFrame(frame)
      draw()
    }
    return pane && !track.hidden
  }
  track.onpointerdown = (e) => {
    if (e.button !== 0 || !readyForInput() || drag) return
    e.preventDefault()
    const top = track.getBoundingClientRect().top
    const grab =
      e.target === thumb ? e.clientY - top - travel * ratio : size / 2
    drag = {
      id: e.pointerId,
      origin: top + grab,
      start: e.target === thumb ? e.clientY : null,
    }
    track.setPointerCapture(e.pointerId)
    move(e)
  }
  track.onpointermove = move
  track.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return
    move(e)
    if (current.pages && !current.review) {
      if (drag.start !== e.clientY) go(ratio)
    } else if (!current.review && current.mode === 'split') {
      // A mode switch can run before the preview's native scroll event.
      // Commit the last drag position to the source pane on release.
      paneScrolled(current, pane)
    } else if (pane?.classList.contains('cm-scroller')) {
      // CodeMirror replaces estimated line heights after a distant seek.
      // Reconcile once after measurement, unless another action took over.
      const target = pane,
        value = ratio,
        id = seek
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (
            !drag &&
            id === seek &&
            target === viewport(current) &&
            Math.abs(
              target.scrollTop -
                value * (target.scrollHeight - target.clientHeight),
            ) > 1
          )
            go(value)
        }),
      )
    }
    drag = null
    queue()
  }
  track.onlostpointercapture = () => {
    drag = null
    queue()
  }
  // Forward only the unused space around the column. The actual editor,
  // nested previews and floating cards keep their native wheel handling.
  work.addEventListener(
    'wheel',
    (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.shiftKey || !e.deltaY) return
      const t = current
      const view = viewport(t)
      if (!view || view.contains(e.target)) return
      if (!t.review && t.mode === 'split' && t.scroll.contains(e.target)) return
      if (
        !e.target.contains(view) &&
        !e.target.closest(
          '#documentScroll, #widthGrip, #diffRail, #annotations, .aiNoteRail',
        )
      )
        return
      if (t.pages && !t.review) scrollLargeFile(t, Math.sign(e.deltaY))
      view.scrollTop +=
        e.deltaY *
        (e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? view.clientHeight : 1)
    },
    { passive: true },
  )
  track.onkeydown = (e) => {
    if (!readyForInput()) return
    const step =
      (current.pages && !current.review
        ? current.windowPages.length / current.pages
        : 1) / Math.max(1, pane.scrollHeight - pane.clientHeight)
    const to = {
      Home: 0,
      End: 1,
      ArrowUp: ratio - 40 * step,
      ArrowDown: ratio + 40 * step,
      PageUp: ratio - pane.clientHeight * step,
      PageDown: ratio + pane.clientHeight * step,
    }[e.key]
    if (to == null) return
    e.preventDefault()
    e.stopPropagation()
    go(clamp(to))
  }
  window.addEventListener('document-mode', queue)
  for (const event of ['wheel', 'pointerdown', 'keydown'])
    window.addEventListener(event, () => seek++, {
      capture: true,
      passive: true,
    })
  work.addEventListener('load', queue, true)
  document.fonts.addEventListener('loadingdone', queue)
  return queue
})()
