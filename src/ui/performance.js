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
      !node.previousElementSibling?.querySelector(
        'code.language-mermaid,code.language-math,code[data-type="math-block"]',
      )
    )
      return paint()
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
  window.inkIdle = (t) => {
    readingLayout.pause(t)
    if (!t?.pane) return
    if (t.scroll) t.idleTop = pageScrollTop(t)
    clearTimeout(t.idleTimer)
    t.idleTimer = setTimeout(() => {
      if (t === current || !t.pane?.isConnected || t.dirty || t.review) return
      if (releaseIdleDocument(t)) return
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
      t.pane
        .querySelectorAll('.vditor-wysiwyg__preview')
        .forEach((n) => observer.unobserve(n))
    }, 180000)
  }
  window.inkResume = (t) => {
    readingLayout.resume(t)
    delete t.idleTop
    clearTimeout(t.idleTimer)
    if (t.suspended && t.body && t.mode !== 'source')
      indexPreview(t, documentValue(t))
    t.suspended = false
    t.pane?.querySelectorAll('.vditor-wysiwyg__preview').forEach((n) => {
      if (jobs.has(n)) observer.observe(n)
    })
  }
  window.inkRelease = (t) => {
    readingLayout.dispose(t)
    clearTimeout(t.idleTimer)
    t.pane
      ?.querySelectorAll('.vditor-wysiwyg__preview')
      .forEach((n) => observer.unobserve(n))
  }
})()
