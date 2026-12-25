// Vditor constructs the whole editable tree synchronously. Defer only expensive projections.
;(() => {
  const jobs = new WeakMap(),
    costs = new WeakMap()
  const delayed = new WeakMap()
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        clearTimeout(delayed.get(target))
        if (!target.isConnected) observer.unobserve(target)
        else if (isIntersecting) {
          if (
            target.closest('.virtualReading') &&
            current?.body?.contains(target) &&
            current.body.scrollTop > 0
          ) {
            delayed.set(
              target,
              setTimeout(() => {
                if (target.isConnected && current?.body?.contains(target))
                  show(target)
              }, 90),
            )
          } else show(target)
        }
      }
    },
    { rootMargin: '1000px' },
  )
  function show(node) {
    observer.unobserve(node)
    const job = jobs.get(node)
    if (!job) return
    jobs.delete(node)
    node.style.minHeight = ''
    if (
      node.isConnected &&
      node.previousElementSibling?.textContent === job.source &&
      node.dataset.render === '2'
    )
      job.paint()
  }
  window.deferInkBlock = (node, paint) => {
    const root = node.closest('.vditor-reset')
    if (!root) return paint()
    let cost = costs.get(root)
    if (cost === undefined) {
      cost =
        root.childElementCount > 300 ||
        root.querySelectorAll('.vditor-wysiwyg__preview').length > 15
      costs.set(root, cost)
      queueMicrotask(() => costs.delete(root))
    }
    if (
      !cost ||
      !(
        node.parentElement?.dataset.type === 'code-block' ||
        node.previousElementSibling?.querySelector(
          'code.language-math,code[data-type="math-block"]',
        )
      )
    )
      return paint()
    // Unhighlighted code already has text and its natural height.
    if (node.firstElementChild?.matches('.language-mermaid,.language-math'))
      node.style.minHeight = '96px'
    jobs.set(node, { paint, source: node.previousElementSibling.textContent })
    observer.observe(node)
  }
  // Keep the tab, but let the existing lazy-session path reopen the file.
  // Check the live editor as well as the debounced dirty flag.
  let idleRedraw = 0
  window.releaseIdleDocument = (t) => {
    const i = tabs.indexOf(t)
    if (
      !cfg.energySaving ||
      t.keepActive ||
      i < 0 ||
      t === current ||
      !t.path ||
      !hasDocument(t) ||
      t.lazy ||
      t.opening ||
      t.review ||
      t.batch ||
      t.draft != null ||
      t.dirty ||
      t.external ||
      t.recoveryKey ||
      t.composing ||
      t.switchingLanguage ||
      t.languageOverride ||
      t.encodingOverride ||
      t.saving ||
      t.saveError ||
      t.reloading ||
      t.loadingPage ||
      t.closing ||
      t.trashing ||
      t.inline ||
      quitting ||
      !findBar.hidden ||
      tabMenu.matches(':popover-open') ||
      t.sourceView?.hasHistory()
    )
      return false
    const undo = t.editor?.vditor.undo.wysiwyg
    if (
      t.editor &&
      (!undo || undo.undoStack.length > 1 || undo.redoStack.length)
    )
      return false
    if (!t.pages && modified(t)) return false
    const lazy = sessionState(t)
    clearTimeout(t.timer)
    clearTimeout(t.backupTimer)
    clearTimeout(t.reloadTimer)
    releaseEditors(t)
    t.pane.remove()
    tabs[i] = { path: t.path, pinned: t.pinned, lazy }
    call('release', t.path, true).catch(notice)
    if (!idleRedraw)
      idleRedraw = requestAnimationFrame(() => {
        idleRedraw = 0
        drawTabs()
      })
    return true
  }
  let pressureTimer
  function pending() {
    return (
      cfg.energySaving &&
      tabs.some((t) => t.idleSince != null && !t.retryIdle && t.path && !t.lazy)
    )
  }
  function schedulePressure() {
    if (pressureTimer || !pending()) return
    const timer = (pressureTimer = setTimeout(async () => {
      try {
        if (
          pending() &&
          (await call('memoryPressure')) &&
          timer === pressureTimer
        )
          releaseUnderPressure()
      } catch {
        // A failed system query must not interrupt the normal idle timer.
      } finally {
        if (timer === pressureTimer) {
          pressureTimer = null
          schedulePressure()
        }
      }
    }, 30000))
  }
  // Release at most one eligible document per check, oldest first.
  window.releaseUnderPressure = (now = performance.now()) => {
    if (!cfg.energySaving) return false
    return tabs
      .filter((t) => t !== current && now - t.idleSince >= 60000)
      .sort((a, b) => a.idleSince - b.idleSince)
      .some((t) => releaseIdleDocument(t))
  }
  function cancelIdle(t) {
    clearTimeout(t.idleTimer)
    delete t.retryIdle
    delete t.idleSince
    delete t.idleTimer
  }
  function armIdle(t, since) {
    cancelIdle(t)
    if (!cfg.energySaving || t.keepActive || !hasDocument(t) || t.lazy) return
    const now = performance.now()
    t.idleSince = since ?? now
    schedulePressure()
    const delay =
      Math.max(1, Math.min(120, Number(cfg.idleMinutes) || 3)) * 60000
    t.idleTimer = setTimeout(
      checkIdle,
      Math.max(0, delay - (now - t.idleSince)),
    )
    function checkIdle() {
      if (
        !cfg.energySaving ||
        t === current ||
        !t.pane?.isConnected ||
        quitting
      )
        return cancelIdle(t)
      if (releaseIdleDocument(t)) return
      // Transient blockers such as search or a save can clear without activation.
      if (t.path) {
        t.retryIdle = true
        t.idleTimer = setTimeout(checkIdle, 30000)
      } else cancelIdle(t)
      if (t.dirty || t.review || t.suspended) return
      t.positionObserver?.disconnect()
      t.suspended = true
      t.indexBlocks = t.indexText = t.landmarks = null
      if (
        !usesSource(t) &&
        t.sourceBox &&
        t.sourceView &&
        !t.sourceView.hasHistory?.()
      ) {
        t.sourceView.destroy()
        t.sourceView = null
      }
      t.pane.querySelectorAll('.vditor-wysiwyg__preview').forEach((n) => {
        clearTimeout(delayed.get(n))
        observer.unobserve(n)
      })
    }
  }
  window.configureEnergySaving = () => {
    clearTimeout(pressureTimer)
    pressureTimer = null
    for (const t of tabs) if (t !== current) armIdle(t, t.idleSince)
    drawTabs()
  }
  window.inkIdle = (t) => {
    readingLayout.pause(t)
    if (!t?.pane) return
    // renderNav rebuilds these buttons on activation. Drop the detached sidebar.
    t.rows = null
    if (t.scroll) t.idleTop = pageScrollTop(t)
    armIdle(t)
  }
  window.inkResume = (t) => {
    readingLayout.resume(t)
    delete t.idleTop
    cancelIdle(t)
    if (t.suspended && t.body && t.mode !== 'source')
      indexPreview(t, documentValue(t))
    t.suspended = false
    t.pane?.querySelectorAll('.vditor-wysiwyg__preview').forEach((n) => {
      if (jobs.has(n)) observer.observe(n)
    })
  }
  window.inkRelease = (t) => {
    readingLayout.dispose(t)
    cancelIdle(t)
    t.pane?.querySelectorAll('.vditor-wysiwyg__preview').forEach((n) => {
      clearTimeout(delayed.get(n))
      jobs.delete(n)
      observer.unobserve(n)
    })
  }
})()
