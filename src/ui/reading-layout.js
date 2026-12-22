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
    if (!s || !target || t.review) return action()
    s.jump = () => {
      const n = block(t, target)
      if (!n) return
      if (s.strategy === 'window')
        warm(s, [n.previousElementSibling, n, n.nextElementSibling])
      action()
    }
    schedule(t, s)
  }
  function mount(t, length, cost) {
    const body = t.body
    // Retain the layout already paid for by innerText when reflowing a
    // moderately sized tree costs more than keeping its line boxes.
    const count = body.childElementCount
    const heavy = body.querySelectorAll('table,.vditor-wysiwyg__preview').length
    const windowed =
      count > 2400 ||
      length > 360000 ||
      body.getElementsByTagName('*').length > 12000 ||
      (cost > 150 && (count > 1900 || heavy > 90))
    const s = (t.readLayout = {
      strategy: windowed ? 'window' : 'retained',
      reads: new Map(),
      warm: new Set(),
      nodes: [],
    })
    t.syncBlocks?.limitAnchors(true)
    if (!windowed) return
    // Sample natural content boxes together before applying containment. Chromium
    // remembers subsequent actual sizes via "auto" as each block becomes visible.
    s.nodes = [
      ...body.querySelectorAll(
        ':scope > :is(p,ul,ol,blockquote,pre):not(:has(img,.vditor-wysiwyg__preview))',
      ),
    ]
    const sizes = s.nodes.map((n) => n.getBoundingClientRect().height)
    s.nodes.forEach((n, i) => {
      if (sizes[i]) n.dataset.inkHeight = sizes[i]
    })
    body.dataset.windowed = ''
    let top = body.scrollTop,
      time = performance.now()
    // Look just beyond Chromium's own overscan. Skip transient destinations
    // during a fling, then prepare a bounded strip when the reader slows.
    function prefetch() {
      const now = performance.now(),
        delta = body.scrollTop - top
      const speed = Math.abs(delta) / Math.max(1, now - time)
      if (delta) s.direction = Math.sign(delta)
      top = body.scrollTop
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
    body.addEventListener('scroll', prefetch)
    prefetch()
    // Natural heights are only valid at the original measure. After reflow
    // let the browser remember the new sizes and use a relative fallback.
    let width = body.clientWidth
    const invalidate = () => {
      body.dataset.windowed = 'reflow'
    }
    const resize = new ResizeObserver(() => {
      if (width !== body.clientWidth) {
        width = body.clientWidth
        invalidate()
      }
    })
    resize.observe(body)
    const theme = new MutationObserver(invalidate)
    theme.observe(document.documentElement, {
      attributeFilter: ['class', 'style'],
    })
    document.fonts.addEventListener('loadingdone', invalidate)
    s.cleanup = () => {
      resize.disconnect()
      theme.disconnect()
      document.fonts.removeEventListener('loadingdone', invalidate)
      body.removeEventListener('scroll', prefetch)
    }
  }
  function pause(t) {
    const s = t?.readLayout
    if (!s) return
    s.paused = true
    clearTimeout(s.timer)
    cancelIdleCallback(s.idle)
    cancelAnimationFrame(s.frame)
    s.frame = 0
    s.jump = null
    s.reads.clear()
  }
  function resume(t) {
    if (t.readLayout) {
      t.readLayout.paused = false
      t.readLayout.prefetch?.()
    }
  }
  function dispose(t) {
    const s = t.readLayout
    if (!s) return
    pause(t)
    s.cleanup?.()
    t.syncBlocks?.limitAnchors(false)
    warm(s, [])
    for (const n of s.nodes) n.removeAttribute('data-ink-height')
    delete t.body.dataset.windowed
    delete t.readLayout
  }
  return { mount, pause, resume, dispose, measure, jump, block }
})()
