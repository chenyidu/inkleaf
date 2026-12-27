// One owner for the editor, history, template previews and offscreen export.
// Only strings survive tab eviction. Never retain documents in the cache.
window.inkDiagrams = (() => {
  const cache = new Map()
  const limit = 8 * 1024 * 1024
  let bytes = 0
  const jobs = new WeakMap()
  const queue = new Set()
  const motion = new WeakMap()
  let retry
  let drawing = null,
    frame = 0
  const keyFor = (text, night) => [devicePixelRatio, +night, text].join('\n')

  let pressureUntil = 0
  function trim(cap) {
    while (cache.size > 96 || bytes > cap) {
      const oldest = cache.keys().next().value
      bytes -= cache.get(oldest).size
      cache.delete(oldest)
    }
  }
  function pressure() {
    pressureUntil = performance.now() + 60000
    trim(limit / 4)
    call('trimDiagrams').catch(() => {})
  }
  function remember(key, svg) {
    const prefix = svg.match(/<svg\b[^>]*\bid="(mermaid-ink-[a-f0-9-]+)"/i)?.[1]
    const size = (key.length + svg.length) * 2
    if (!prefix || size > limit) return
    const viewBox = /<svg\b[^>]*\bviewBox="([^"]+)"/i
      .exec(svg)?.[1]
      .trim()
      .split(/[ ,]+/)
      .map(Number)
    const [, , width, height] = viewBox || []
    cache.set(key, { svg, prefix, size, width, height })
    bytes += size
    trim(performance.now() < pressureUntil ? limit / 4 : limit)
    schedulePressure()
  }

  function prepare(text) {
    // Overlap cold start with Markdown parsing, never with a plain-text open.
    if (
      !cache.size &&
      performance.now() >= pressureUntil &&
      /^ {0,3}(?:`{3,}|~{3,})[ \t]*mermaid\b/im.test(text)
    )
      call('warmDiagrams').catch(() => {})
  }

  // While the editor is laying out its first page, let the detached view
  // fetch the relevant local font subsets. Send unique glyphs only; the
  // actual draw still verifies its full text before measuring anything.
  const primed = new WeakSet()
  function primeFonts(root) {
    if (!root || primed.has(root) || performance.now() < pressureUntil) return
    primed.add(root)
    const sample = new Set('Aa0')
    let remaining = 16384
    for (const code of root.querySelectorAll(
      '.vditor-wysiwyg__preview > .language-mermaid',
    )) {
      for (const char of code.textContent) {
        if (char.charCodeAt(0) > 127) sample.add(char)
        if (!--remaining || sample.size >= 384) break
      }
      if (!remaining || sample.size >= 384) break
    }
    call('warmDiagrams', [...sample].sort().join('')).catch(() => {})
  }

  function changed(entries, outer) {
    for (const { target, isIntersecting } of entries) {
      const job = jobs.get(target)
      if (!job || job.done) continue
      if (outer) {
        if (job.near) continue
        if (
          isIntersecting &&
          !motion.get(target.closest('.vditor-reset'))?.flinging
        )
          continue
      } else job.near = isIntersecting
      if (!isIntersecting) queue.delete(job)
      else if (job !== drawing) queue.add(job)
    }
    // Intersection callbacks already have a fresh layout. A visible miss
    // need not wait another frame before starting its offscreen work.
    if (!frame && !drawing && queue.size) draw()
    else schedule()
  }
  // The outer band only starts offscreen layout during a sustained fling.
  // Keep the inner boundary observable even when the user stops moving:
  // a resize or a late image can bring a diagram into view without a scroll.
  const nearby = nearDocumentBlocks(1800, (entries) => changed(entries, false))
  const advance = nearDocumentBlocks(3000, (entries) => changed(entries, true))
  function unwatch(target) {
    nearby.unobserve(target)
    advance.unobserve(target)
  }
  function movementAt(root) {
    const last = motion.get(root)
    // A jump in requestAnimationFrame can deliver intersection changes
    // before the next scroll event. Let the new viewport win immediately.
    if (last?.flinging && (root.scrollTop - last.top) * last.direction < -200)
      return { direction: -last.direction, hold: last.hold }
    return last
  }

  function schedule() {
    if (!frame && queue.size) frame = requestAnimationFrame(draw)
  }
  function valid(job) {
    const { target, text } = job
    return (
      jobs.get(target) === job &&
      target.matches('.language-mermaid') &&
      target.dataset.processed !== 'true' &&
      target.textContent === text &&
      (!job.source || job.source.textContent === job.original)
    )
  }
  function atTopEdge(box, view) {
    return (
      box.top + box.height / 2 <= view.top &&
      box.bottom <= view.top + view.height / 3
    )
  }
  function pick(frameTime) {
    let best,
      distance = Infinity
    for (const job of queue) {
      const { target } = job
      if (!target.isConnected || !valid(job)) {
        queue.delete(job)
        job.done?.(false)
        continue
      }
      if (target.closest('.docPane[hidden]')) {
        queue.delete(job)
        continue
      }
      const cached = cache.has(keyFor(job.text, job.night))
      if (drawing && !cached) continue
      if (job.done || target.closest('#templatePreview')) return job
      const box = target.getBoundingClientRect()
      if (!box.height) {
        // Still observed: a tab, chapter or diagram may become visible again.
        queue.delete(job)
        continue
      }
      const root = target.closest('.vditor-reset')
      const view = root?.getBoundingClientRect()
      const gap = Math.max(
        (view?.top ?? 0) - box.bottom,
        box.top - (view?.bottom ?? innerHeight),
        0,
      )
      const movement = movementAt(root)
      const ahead =
        (movement?.direction || 1) > 0
          ? box.top >= (view?.bottom ?? innerHeight)
          : box.bottom <= (view?.top ?? 0)
      const now = performance.now()
      // A visible diagram can resume on a quiet frame. An intersection or
      // worker callback alone cannot establish that scrolling has stopped.
      // Check scrollTop as the next scroll event might still be pending.
      if (
        movement?.flinging &&
        !gap &&
        frameTime > movement.time + 16 &&
        root.scrollTop === movement.top
      )
        movement.flinging = false
      const coasting = movement?.flinging && movement.hold > now
      if (!job.near && !coasting) {
        queue.delete(job)
        continue
      }
      // During a sustained fling, let the worker look ahead at a bounded
      // rate. A cache hit still changes layout, so defer insertion too.
      if (movement?.hold > now && (gap || movement.flinging)) {
        const forecast =
          coasting && (ahead || !gap) && !cached && now >= movement.next
        if (!forecast) {
          if (coasting && !gap) {
            schedule()
            continue
          }
          retry ??= setTimeout(
            () => {
              retry = null
              schedule()
            },
            movement.hold - now + 1,
          )
          continue
        }
      }
      // By the time the worker finishes, the nearest chart may be behind us.
      // A diagram that is mostly above the viewport should not hold up
      // the one the reader has just reached.
      let rank
      if (coasting) rank = -gap
      else if (gap) rank = gap + (ahead ? 0 : 600)
      else rank = view && atTopEdge(box, view) ? 0 : -1
      if (rank < distance) {
        best = job
        distance = rank
      }
    }
    return best
  }
  async function draw(frameTime) {
    frame = 0
    const job = pick(frameTime)
    if (!job) return
    queue.delete(job)
    const { target, text, night, done } = job
    const key = keyFor(text, night)
    let success = false
    try {
      let svg
      const hit = cache.get(key)
      if (hit) {
        cache.delete(key)
        cache.set(key, hit)
        svg = hit.svg.replaceAll(
          hit.prefix,
          'mermaid-ink-' + crypto.randomUUID(),
        )
      } else {
        const movement = movementAt(target.closest('.vditor-reset'))
        if (movement?.flinging) movement.next = performance.now() + 100
        drawing = job
        // A slow miss must never hold cached diagrams behind its IPC.
        schedule()
        svg = await call('layoutDiagram', text, night).catch(() => null)
        if (svg && key === keyFor(text, night)) remember(key, svg)
        // Dispatch the next request while layout is clean, before inserting
        // this SVG. There is still only one outstanding render in the worker.
        if (!frame && queue.size && drawing === job) {
          drawing = null
          draw()
        }
      }
      if (!target.isConnected || !valid(job)) return
      if (
        !done &&
        (!job.near ||
          target.closest('.docPane[hidden]') ||
          !target.getClientRects().length)
      )
        return
      if (key !== keyFor(text, night)) {
        queue.add(job)
        return
      }
      const root = target.closest('.vditor-reset')
      const movement = movementAt(root)
      if (
        !done &&
        svg &&
        movement?.flinging &&
        movement.hold > performance.now() &&
        cache.has(key)
      ) {
        queue.add(job)
        return
      }
      const restore = keepReadingTail(job, root)
      if (svg) {
        target.innerHTML = svg
        success = true
      } else {
        target.textContent = 'Mermaid 图表渲染失败，请检查语法或重新打开文档。'
        target.classList.add('vditor-reset--error')
      }
      clearPlaceholder(job)
      target.dataset.processed = 'true'
      restore?.()
      jobs.delete(target)
      unwatch(target)
    } finally {
      if (drawing === job) drawing = null
      if (!queue.has(job)) done?.(success)
      schedule()
    }
  }

  // Chromium may anchor to the previous block even when only its bottom
  // edge is left on screen. In that case keep the following content still.
  // Excluding all Mermaid blocks would scroll away a diagram at its start.
  function keepReadingTail({ preview, target }, root) {
    if (!preview || !root?.scrollTop || !root.closest('.readonly')) return
    const block = preview.parentElement
    const box = block.getBoundingClientRect()
    const view = root.getBoundingClientRect()
    if (box.bottom <= view.top || box.top >= view.top) return
    if (!atTopEdge(target.getBoundingClientRect(), view)) return
    return () => {
      // Correct only the residual after native scroll anchoring.
      const shift = block.getBoundingClientRect().bottom - box.bottom
      if (Math.abs(shift) >= 1) root.scrollTop += shift
    }
  }

  function clearPlaceholder({ preview, target }) {
    if (!preview) return
    preview.style.minHeight = ''
    target.style.removeProperty('--ink-ratio')
    target.style.removeProperty('--ink-width')
    target.removeAttribute('data-ink-reserved')
  }
  function render(nodes, night) {
    for (const target of nodes) {
      if (target.dataset.processed === 'true') continue
      const text = target.textContent
      if (!text.trim()) continue
      const old = jobs.get(target)
      if (old?.text === text && old.night === night) continue
      const preview = target.closest('.vditor-wysiwyg__preview')
      if (old) clearPlaceholder(old)
      const hit = cache.get(keyFor(text, night))
      // A cached chart need not restart an idle worker. A different chart
      // can still start it here, before the first intersection callback.
      if (preview && !hit) primeFonts(preview.closest('.vditor-reset'))
      if (preview && hit?.width > 0 && hit.height > 0) {
        target.style.setProperty('--ink-ratio', hit.width + ' / ' + hit.height)
        target.style.setProperty('--ink-width', hit.width + 'px')
        target.setAttribute('data-ink-reserved', '')
      } else if (preview) preview.style.minHeight = '96px'
      const source = preview?.previousElementSibling
      jobs.set(target, {
        target,
        text,
        night,
        preview,
        source,
        original: source?.textContent,
      })
      if (old) {
        queue.delete(old)
        unwatch(target)
      }
      observe(target, true)
    }
  }
  async function exportAll(root) {
    for (const target of root.querySelectorAll('.language-mermaid')) {
      const ok = await new Promise((done) => {
        const job = { target, text: target.textContent, night: false, done }
        jobs.set(target, job)
        queue.add(job)
        schedule()
      })
      if (!ok) throw Error('图表渲染失败，请检查 Mermaid 语法')
    }
  }
  function release(root) {
    for (const target of root.querySelectorAll('.language-mermaid')) {
      const job = jobs.get(target)
      if (!job) continue
      queue.delete(job)
      clearPlaceholder(job)
      unwatch(target)
      jobs.delete(target)
    }
  }
  function observe(target, active) {
    const job = jobs.get(target)
    if (!job || job.done) return
    if (active) {
      nearby.observe(target)
      if (job.preview) advance.observe(target)
    } else {
      job.near = false
      queue.delete(job)
      unwatch(target)
    }
  }
  function scroll(root, delta) {
    if (!delta) return
    const fast = Math.abs(delta) > Math.max(200, root.clientHeight / 3)
    const previous = motion.get(root)
    const direction = Math.sign(delta)
    const now = performance.now()
    // A single jump must not wait behind an earlier, opposite scroll.
    // A missed frame at 30 Hz can put consecutive events 66 ms apart.
    // Allow that gap only after a fling is established, never on reversal.
    const consecutive =
      previous?.direction === direction &&
      now - previous.time < (previous.flinging ? 104 : 64)
    const count = fast ? (consecutive ? previous.count + 1 : 1) : 0
    const flinging = count >= 3
    motion.set(root, {
      top: root.scrollTop,
      direction,
      time: now,
      count,
      flinging,
      next: consecutive ? previous.next : 0,
      hold: fast ? now + (flinging ? 42 : 26) : 0,
    })
    // A prefetched target can come into view without crossing another
    // observer boundary. Recheck just the pending jobs on the next frame.
    if (!drawing) schedule()
  }
  return {
    prepare,
    render,
    exportAll,
    release,
    observe,
    scroll,
    pressure,
    get large() {
      return bytes > limit / 4
    },
  }
})()
