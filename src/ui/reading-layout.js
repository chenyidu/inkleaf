// One owner per rendered document. Keep DOM ranges intact for find, notes and selection.
const readingLayout = (() => {
  function block(t, target) {
    let node = target?.startContainer || target
    while (node && node.parentNode !== t.body) node = node.parentNode
    return node?.nodeType === 1 ? node : null
  }
  function schedule(t, s) {
    s.frame ||= requestAnimationFrame(() => {
      s.frame = 0
      if (current !== t || s !== t.readLayout || s.paused) return
      const jump = s.jump
      s.jump = null
      jump?.()
      const reads = [...s.reads.values()]
      s.reads.clear()
      for (const write of reads.map((fn) => fn())) write?.()
    })
  }
  function measure(t, key, read) {
    const s = t?.readLayout
    if (!s || t.review) return read()?.()
    if (s.paused) return
    s.reads.set(key, read)
    schedule(t, s)
  }
  function warm(s, nodes) {
    const next = new Set(
      nodes.filter((n) => n?.hasAttribute('data-ink-height')),
    )
    for (const n of s.warm) if (!next.has(n)) n.removeAttribute('data-ink-warm')
    for (const n of next)
      if (!s.warm.has(n)) n.setAttribute('data-ink-warm', '')
    s.warm = next
  }
  function jump(t, target, action) {
    const s = t.readLayout
    if (!s || !t.virtualReading || !target || t.review) return action()
    s.jump = () => {
      const n = block(t, target)
      if (!n) return
      if (s.strategy === 'window')
        warm(s, [n.previousElementSibling, n, n.nextElementSibling])
      action()
    }
    schedule(t, s)
  }
  // Anchor to the top paragraph, including the space before it. A hit test
  // alone is unreliable when the settings panel covers part of the text.
  function capture(body) {
    if (!body.scrollTop) return
    if (body.scrollTop + body.clientHeight >= body.scrollHeight - 1)
      return 'end'
    const top = body.getBoundingClientRect().top
    const nodes = body.children
    let lo = 0,
      hi = nodes.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      let i = mid
      while (i < hi && !nodes[i].getClientRects().length) i++
      if (i === hi || nodes[i].getBoundingClientRect().bottom > top) hi = mid
      else lo = i + 1
    }
    while (lo < nodes.length && !nodes[lo].getClientRects().length) lo++
    const node = nodes[lo]
    if (node) return { node, offset: node.getBoundingClientRect().top - top }
  }
  function keep(body, anchor) {
    if (!anchor) return
    if (anchor === 'end') {
      body.scrollTop = body.scrollHeight
      return
    }
    const { node, offset } = anchor
    if (node.parentElement !== body || !node.getClientRects().length) return
    const delta =
      node.getBoundingClientRect().top -
      body.getBoundingClientRect().top -
      offset
    if (Math.abs(delta) >= 1) body.scrollTop += delta
  }
  const fontLoads = new Map()
  document.fonts.addEventListener('loadingdone', ({ fontfaces }) => {
    for (const f of fontfaces)
      fontLoads.set(f.family, (fontLoads.get(f.family) || 0) + 1)
  })
  function typography() {
    const style = document.documentElement.style
    const values = [
      '--font',
      '--mono',
      '--size',
      '--lh',
      '--code',
      '--gap',
    ].map((key) => style.getPropertyValue(key))
    for (const [family, version] of fontLoads)
      if (values[0].includes(family) || values[1].includes(family))
        values.push(family, version)
    return values.join('|')
  }
  function mount(t, length, cost) {
    const body = t.body
    // Retain the layout already paid for by innerText when reflowing a
    // moderately sized tree costs more than keeping its line boxes.
    const count = body.childElementCount
    const windowed =
      t.virtualReading &&
      (count > 2400 ||
        length > 360000 ||
        body.getElementsByTagName('*').length > 12000 ||
        (cost > 150 &&
          (count > 1900 ||
            body.querySelectorAll('table,.vditor-wysiwyg__preview').length >
              90)))
    const s = (t.readLayout = {
      strategy: windowed ? 'window' : t.virtualReading ? 'retained' : 'natural',
      reads: new Map(),
      warm: new Set(),
      nodes: [],
    })
    // Reading positions belong to paragraphs, not to the layout strategy.
    // Short documents can shift just as far when the window becomes narrow.
    let anchor
    function adjust() {
      if (t.review || s.jump || t.settling || t.restoreTop) return
      keep(body, anchor)
      s.top = body.scrollTop
    }
    function follow() {
      if (t.review || s.paused || t !== current) return
      if (s.top !== body.scrollTop)
        measure(t, 'top', () => {
          anchor = capture(body)
        })
      s.prefetch?.()
      s.top = body.scrollTop
    }
    if (windowed) windowBlocks(t, s, adjust)
    // Only actual text metrics invalidate heights. Palette, sidebar and
    // unrelated icon/font changes must never reset thousands of paragraphs.
    let width = null,
      appearance = typography()
    function refresh(lateFont = false) {
      if (s.paused || t !== current || s !== t.readLayout || !body.clientHeight)
        return
      // A new jump may already have changed scrollTop before scroll fires,
      // or the scroll handler may still be waiting to sample its new anchor.
      // A resize can itself clamp the old position, so only apply the first
      // check to a late font notification. Invalidate offscreen heights either way.
      if ((!lateFont || s.top === body.scrollTop) && !s.reads.has('top'))
        adjust()
      s.remeasure?.()
    }
    const resize = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width
      if (width !== w) {
        const initial = width == null
        width = w
        if (!initial) refresh()
      }
    })
    const inspect = (event) => {
      const next = typography()
      if (appearance === next) return
      appearance = next
      refresh(event?.type === 'loadingdone')
    }
    const theme = new MutationObserver(inspect)
    s.reconnect = () => {
      resize.observe(body)
      theme.observe(document.documentElement, { attributeFilter: ['style'] })
      document.fonts.addEventListener('loadingdone', inspect)
      body.addEventListener('scroll', follow)
      inspect()
      if (windowed) follow()
      else if (s.top == null)
        measure(t, 'top', () => {
          s.top = body.scrollTop
          anchor = capture(body)
        })
      s.startBatch?.()
    }
    s.reconnect()
    s.cleanup = () => {
      s.stopBatch?.()
      resize.disconnect()
      theme.disconnect()
      document.fonts.removeEventListener('loadingdone', inspect)
      body.removeEventListener('scroll', follow)
    }
  }
  function windowBlocks(t, s, adjust) {
    const body = t.body
    // Containment stops nested paragraph margins from collapsing. Keep
    // loose lists, multi-paragraph quotes and media in natural layout.
    s.nodes = [
      ...body.querySelectorAll(
        ':scope > :is(p,ul,ol,blockquote,pre):not(:has(img,p,.vditor-wysiwyg__preview))',
      ),
    ]
    // Only measure blocks that are about to be skipped. During a resize,
    // preserve the previous heights until each group gets its new natural
    // line boxes. No global fallback can predict arbitrary paragraph lengths.
    let cursor = 0,
      movedAt = -Infinity
    function batch() {
      if (
        cursor >= s.nodes.length ||
        s.paused ||
        t !== current ||
        s !== t.readLayout
      )
        return
      const remaining = movedAt + 160 - performance.now()
      if (remaining > 0 || $('#widthGrip').classList.contains('dragging')) {
        s.batchTimer = setTimeout(batch, Math.max(remaining, 50))
        return
      }
      s.batch = requestIdleCallback((deadline) => {
        if (s.paused || t !== current || s !== t.readLayout) return
        const start = performance.now()
        // A layout pass has a fixed cost. Tiny retry batches spend most
        // of their time in that pass instead of measuring new paragraphs.
        if (
          deadline.timeRemaining() >= 2 &&
          !s.jump &&
          start >= movedAt + 160
        ) {
          const group = s.nodes.slice(cursor, cursor + (s.reflow ? 96 : 128))
          if (s.reflow)
            for (const n of group) n.removeAttribute('data-ink-height')
          const sizes = group.map((n) => n.getBoundingClientRect().height)
          if (s.reflow) adjust()
          for (let i = 0; i < group.length; i++) {
            const n = group[i]
            if (sizes[i] && n.parentElement === body) {
              // CSS attr() rounds lengths to six significant digits. Round
              // up before Chromium snaps down to its 1/64 px layout units.
              const step = sizes[i] < 1000 ? 1000 : 100
              n.dataset.inkHeight = Math.ceil(sizes[i] * step) / step
            }
          }
          cursor += group.length
          if (cursor === s.nodes.length && s.reflow) {
            s.reflow = false
            documentScroll()
          }
        }
        if (cursor < s.nodes.length) s.batchFrame = requestAnimationFrame(batch)
      })
    }
    function stopBatch() {
      clearTimeout(s.batchTimer)
      cancelIdleCallback(s.batch)
      cancelAnimationFrame(s.batchFrame)
    }
    body.dataset.windowed = ''
    let time = performance.now()
    // Look just beyond Chromium's own overscan. Skip transient destinations
    // during a fling, then prepare a bounded strip when the reader slows.
    function prefetch() {
      const now = performance.now(),
        delta = body.scrollTop - (s.top ?? body.scrollTop)
      const speed = Math.abs(delta) / Math.max(1, now - time)
      if (delta) {
        movedAt = now
        s.direction = Math.sign(delta)
      }
      time = now
      cancelIdleCallback(s.idle)
      clearTimeout(s.timer)
      const dir = s.direction || 1
      const idle = () => {
        s.idle = requestIdleCallback((deadline) => {
          if (
            s.paused ||
            t !== current ||
            s.jump ||
            deadline.timeRemaining() < 2
          )
            return
          const box = body.getBoundingClientRect()
          if (!box.height) return
          const y = dir > 0 ? box.bottom + box.height : box.top - box.height
          let lo = 0,
            hi = s.nodes.length
          while (lo < hi) {
            const mid = (lo + hi) >> 1
            if (s.nodes[mid].getBoundingClientRect().bottom < y) lo = mid + 1
            else hi = mid
          }
          const size = speed > 2 ? 14 : 6
          warm(
            s,
            dir > 0
              ? s.nodes.slice(lo, lo + size)
              : s.nodes.slice(Math.max(0, lo - size), lo),
          )
        })
      }
      if (speed > 6 || Math.abs(delta) > body.clientHeight)
        s.timer = setTimeout(idle, 100)
      else idle()
    }
    s.prefetch = prefetch
    s.startBatch = () => {
      cancelAnimationFrame(s.batchFrame)
      s.batchFrame = requestAnimationFrame(batch)
    }
    s.stopBatch = stopBatch
    s.remeasure = () => {
      stopBatch()
      s.reflow = !!(s.reflow || cursor)
      cursor = 0
      movedAt = performance.now()
      s.startBatch()
    }
  }
  function pause(t) {
    const s = t?.readLayout
    if (!s) return
    s.cleanup?.()
    s.paused = true
    clearTimeout(s.timer)
    cancelIdleCallback(s.idle)
    cancelAnimationFrame(s.frame)
    s.frame = 0
    s.jump = null
    s.reads.clear()
  }
  function resume(t) {
    if (t.readLayout?.paused) {
      t.readLayout.paused = false
      t.readLayout.reconnect?.()
    }
  }
  function dispose(t) {
    const s = t.readLayout
    if (!s) return
    pause(t)
    warm(s, [])
    for (const n of s.nodes) n.removeAttribute('data-ink-height')
    delete t.body.dataset.windowed
    delete t.readLayout
  }
  return { mount, pause, resume, dispose, measure, jump, block }
})()
