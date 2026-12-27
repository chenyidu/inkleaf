// Session entries contain positions and options only. Avoid constructing a
// document (including its watcher and annotations) until it is selected.
function sessionState(t) {
  const position = t.lazy || t.mounting
  if (position) return { ...position, pinned: t.pinned }
  return {
    path: t.path,
    ...indentState(t),
    folds: t.folds,
    page: t.page,
    caret: t.caret,
    pinned: t.pinned,
    mode:
      t.reviewOrigin?.mode ??
      (t.languageOverride && !t.reading
        ? t.fileLanguage
          ? 'source'
          : 'edit'
        : t.mode),
    top: t.restoreTop || (t.idleTop ?? pageScrollTop(t)),
  }
}
// Serialize commits so each metadata-only update refers to a confirmed body.
let committedDrafts = new WeakMap()
let sessionWrite = Promise.resolve()
function persist() {
  if (!loaded) return
  const task = sessionWrite.then(async () => {
    const drafts = tabs.filter((t) => !t.path && t.draft != null)
    const values = drafts.map((t) => t.draft)
    const ids = await call('persist', {
      cfg,
      recent,
      stars,
      active: current?.path,
      activeDraft: current?.draft != null ? tabs.indexOf(current) : undefined,
      drafts: drafts.map(draftState),
      session: tabs.filter((t) => t.path).map(sessionState),
    })
    committedDrafts = new WeakMap(
      drafts.map((t, i) => [t, { text: values[i], id: ids[i] }]),
    )
  })
  sessionWrite = task.catch(() => {})
  return task
}
function draftState(t) {
  const s = t.lazy || t
  const saved = committedDrafts.get(t)
  const meta = sessionState(t)
  delete meta.text
  delete meta.draftId
  return {
    ...meta,
    index: tabs.indexOf(t),
    name: t.name,
    ...(saved?.text === t.draft ? { draftId: saved.id } : { text: t.draft }),
    targetEol: s.targetEol,
    targetEncoding: s.targetEncoding,
    language: s.language,
  }
}
async function restoreSession(data, paths) {
  const entries = []
  const seen = new Set()
  if (cfg.restore)
    for (const item of data.session || []) {
      const s = typeof item === 'string' ? { path: item } : item
      if (!s?.path || seen.has(s.path.toLowerCase())) continue
      seen.add(s.path.toLowerCase())
      entries.push({ path: s.path, pinned: s.pinned, lazy: s })
    }
  for (const s of data.drafts || []) {
    sequence++
    const { text, draftId, ...lazy } = s
    const t = { name: s.name, draft: text, pinned: s.pinned, lazy }
    if (draftId) committedDrafts.set(t, { text, id: draftId })
    entries.splice(
      cfg.restore && Number.isInteger(s.index) ? s.index : entries.length,
      0,
      t,
    )
  }
  if (!entries.length) return openFiles(paths)
  const last =
    entries.find((t) => t.path && t.path === data.active) ||
    entries.find(
      (t) =>
        !t.path &&
        data.activeDraft != null &&
        t.lazy.index === data.activeDraft,
    ) ||
    (!data.active && entries.findLast((t) => !t.path)) ||
    entries[0]
  if (current?.home) tabs.splice(tabs.indexOf(current), 1)
  tabs.push(...entries)
  // An explicit shell request wins, including a path already in this session.
  if (paths.length) {
    drawTabs()
    await openFiles(paths)
    if (tabs.includes(current)) return
  }
  const index = tabs.indexOf(last)
  const candidates = [last]
  for (let distance = 1; distance < tabs.length; distance++)
    candidates.push(tabs[index + distance], tabs[index - distance])
  for (const t of candidates) {
    if (!t || !tabs.includes(t)) continue
    await activate(t)
    if (current !== t || !t.lazy || quitting) return
  }
  if (tabs.includes(last)) activate(last)
}
function loadTab(t) {
  if (t.opening) return t.opening
  if (t.failure) return
  const meta = t.lazy
  const status = el('div', $('#work'), 'tabLoad')
  status.setAttribute('role', 'status')
  status.hidden = t !== current
  t.pane = status
  const timer = setTimeout(() => {
    if (current === t) {
      status.textContent = '正在加载…'
      if (t.pane !== status) t.pane?.append(status)
    }
  }, 200)
  t.opening = (async () => {
    try {
      const file = t.path
        ? await call('read', t.path, meta.page, true)
        : { ...meta, draft: t.draft, text: t.draft }
      if (!window.Lute && (current === t || pendingTab === t))
        await prepareFirstMarkdown(file, meta.mode)
      if (!tabs.includes(t)) return
      if (current !== t && pendingTab !== t) {
        if (file && t.path) call('release', t.path)
        return
      }
      if (!file) throw Error('无法作为文本打开')
      status.remove()
      delete t.lazy
      t.mounting = meta
      await create(
        {
          ...file,
          mode: meta.mode,
          folds: meta.folds,
          pinned: t.pinned,
          caret: meta.caret || cfg.carets?.[t.path],
          ...indentState(meta),
          reading: !!meta.reading,
        },
        meta.top,
        t,
      )
    } catch (error) {
      if (!tabs.includes(t)) return
      if (t.lazy && current !== t && pendingTab !== t) return
      if (!t.lazy) {
        releaseEditors(t)
        t.pane?.remove()
        if (t.path) call('release', t.path)
        t.lazy = meta
        delete t.language
        delete t.mode
        delete t.reading
        $('#work').append(status)
      }
      t.pane = status
      status.hidden = t !== current
      t.failure = true
      status.textContent = /ENOENT|ENOTDIR/.test(error.message)
        ? '文件不存在，请检查文件是否已移动或删除。'
        : '无法加载 · ' + error.message
      el('button', status, '', '重试').onclick = () => {
        status.remove()
        delete t.failure
        activate(t)
      }
      el('button', status, '', '关闭标签页').onclick = () => closeTab(t)
      if (pendingTab === t) activate(t)
    } finally {
      clearTimeout(timer)
      delete t.mounting
      delete t.opening
      if (!t.failure) status.remove()
      if (t.lazy && !t.failure) {
        delete t.pane
      }
    }
  })()
  return t.opening
}

async function referenceSnapshot(t) {
  try {
    if (hasDocument(t)) return { text: documentValue(t), language: t.language }
    if (!t.lazy) throw Error('文档正在加载')
    if (!t.path) return { text: t.draft, language: t.lazy.language }
    const data = await call('sessionText', t.path)
    if (tabs.includes(t)) return { ...data, text: normalizeText(data.text) }
  } catch (error) {
    notice(error.message)
  }
}
