lucide.createIcons()
const section = $('section')
const outlineList = $('#outlineList')
const outlineDock = $('#outlineDock')
const outlineToggle = $('#outlineToggle')
const outlinePanel = $('#outlinePanel')
const outlineTools = $('#outlineTools')
const outlineSearch = $('#outlineSearch')
const placement = $('#outlinePlacement')
let previousPanel = 1
function syncOutlineDock() {
  const docked = cfg.outlineDocked
  if (docked === (outlineToggle.parentElement === $('nav'))) return
  if (docked) {
    previousPanel = panel
    panel = 0
    $('nav').prepend(outlineToggle)
    section.before(outlineDock)
    outlineDock.classList.remove('above', 'room')
    outlineDock.style.removeProperty('max-height')
  } else {
    if (panel === 0) panel = previousPanel
    $('.outlineHeader').prepend(outlineToggle)
    $('#work').prepend(outlineDock)
    outlineToggle.classList.remove('on')
  }
  placement.title = docked ? '恢复悬浮大纲' : '停靠到左侧栏'
  placement.setAttribute('aria-label', placement.title)
  placement.replaceChildren()
  icon(docked ? 'panels-top-left' : 'panel-left', placement)
  outlinePinned = docked
}
placement.onclick = () => {
  const top = outlineList.scrollTop
  cfg.outlineDocked = !cfg.outlineDocked
  if (cfg.outlineDocked) cfg.show = true
  apply()
  renderNav()
  showOutline(true)
  outlineList.scrollTop = top
  schedule()
}
let outlinePinned = false,
  dockWidth = 0,
  dockOwner
// Leave context above and below without scrolling for every new heading.
function outlineFollowTop(selected) {
  if (!selected || outlinePanel.hidden) return
  const bounds = outlineList.getBoundingClientRect()
  const rect = selected.getBoundingClientRect()
  const offset = rect.top + rect.height / 2 - bounds.top - bounds.height / 2
  const limit = Math.min(bounds.height / 4, (bounds.height - rect.height) / 2)
  if (Math.abs(offset) > limit) return outlineList.scrollTop + offset
}
function showOutline(show) {
  show = show && !outlineDock.hidden && !current?.language
  outlinePinned =
    cfg.outlineDocked || (show && outlineDock.classList.contains('room'))
  placement.hidden = !show
  outlineToggle.setAttribute('aria-expanded', String(show))
  outlineToggle.setAttribute(
    'aria-pressed',
    String(cfg.outlineDocked ? show : outlinePinned),
  )
  outlinePanel.hidden = outlineTools.hidden = !show
  if (!show) {
    if (outlinePanel.querySelector('.headingTools') && author.finishHeadings())
      outline()
    return
  }
  outlineList.scrollTop = current.outlineTop || 0
  const top = outlineFollowTop(outlineList.querySelector(':scope > button.on'))
  if (top != null) outlineList.scrollTop = top
}
function fitOutline() {
  // Reserve the full panel and the chapter fold controls in the left margin.
  const fits =
    !cfg.wide &&
    !current?.review?.split &&
    !['split', 'source'].includes(current?.mode) &&
    dockWidth >= Number(cfg.width) + 580
  outlineDock.classList.toggle('room', fits)
  if (!cfg.outlineDocked && outlinePinned && !fits) closeOutline()
}
// The anchor is the progress rectangle, independent of the list's height.
const positionOutline = (() => {
  const work = $('#work')
  const menu = $('#outlineMenu')
  const gap = 8
  const height = 32 // 30px toggle and the two border pixels
  let toolbar,
    barHeight = 0,
    workHeight = 0,
    drag,
    suppressClick = false
  const travel = () => Math.max(0, workHeight - barHeight - gap * 2 - height)
  const clamp = (n) => Math.max(0, Math.min(1, n))
  const ratio = () => clamp(Number(cfg.outlinePosition) || 0)
  function place(value = ratio()) {
    if (cfg.outlineDocked) return
    const space = travel()
    const offset = Math.round(value * space)
    const above = offset > space / 2
    outlineDock.classList.toggle('above', above)
    outlineDock.style.top = above ? 'auto' : barHeight + gap + offset + 'px'
    outlineDock.style.bottom = above ? gap + space - offset + 'px' : 'auto'
    outlineDock.style.maxHeight =
      height + (above ? offset : space - offset) + 'px'
  }
  const resize = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === work) {
        workHeight = entry.contentRect.height
        dockWidth = entry.contentRect.width
      } else if (entry.target === toolbar)
        barHeight = entry.borderBoxSize[0].blockSize
    }
    place(drag?.value)
    fitOutline()
  })
  resize.observe(work)
  function finish(commit) {
    if (!drag) return
    const last = drag
    drag = null
    if (outlineToggle.hasPointerCapture(last.id))
      outlineToggle.releasePointerCapture(last.id)
    if (!last.moved) return
    suppressClick = true
    if (commit) {
      cfg.outlinePosition = last.value
      schedule()
    }
    place()
    outlineDock.classList.remove('dragging')
    if (!outlinePanel.hidden) outlineList.scrollTop = last.scroll
  }
  outlineToggle.onpointerdown = (e) => {
    if (cfg.outlineDocked || !e.isPrimary || e.button !== 0 || drag) return
    suppressClick = false
    const value = ratio()
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: value, value }
    outlineToggle.setPointerCapture(e.pointerId)
  }
  outlineToggle.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return
    const dy = e.clientY - drag.y
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.x, dy) <= 5) return
      drag.moved = true
      drag.scroll = outlineList.scrollTop
      outlineDock.classList.add('dragging')
    }
    drag.value = clamp(drag.start + dy / Math.max(1, travel()))
    place(drag.value)
  }
  outlineToggle.onpointerup = (e) => {
    if (drag?.id === e.pointerId) finish(true)
  }
  outlineToggle.onpointercancel = outlineToggle.onlostpointercapture = (e) => {
    if (drag?.id === e.pointerId) finish(false)
  }
  window.addEventListener('blur', () => finish(false))
  outlineToggle.onclick = (e) => {
    if (cfg.outlineDocked) {
      if (panel && !current?.language && !outlineDock.hidden) {
        previousPanel = panel
        panel = 0
        renderNav()
      }
      return
    }
    if (!suppressClick || e.detail === 0) showOutline(outlinePanel.hidden)
    suppressClick = false
  }
  outlineToggle.oncontextmenu = (e) => {
    if (cfg.outlineDocked) return
    e.preventDefault()
    finish(false)
    popupAt(menu, e.clientX, e.clientY)
  }
  $('#resetOutline').onclick = () => {
    menu.hidePopover()
    cfg.outlinePosition = 0
    place()
    schedule()
  }
  return (t) => {
    // Source and text toolbars already sit outside #work.
    const next = !t?.review && t?.node?.querySelector('.vditor-toolbar')
    if (toolbar !== next) {
      if (toolbar) resize.unobserve(toolbar)
      toolbar = next
      barHeight = 0
      if (toolbar) resize.observe(toolbar, { box: 'border-box' })
    }
    if (dockOwner !== t) {
      finish(false)
      menu.hidePopover()
    }
    place(drag?.value)
  }
})()
function closeOutline() {
  showOutline(false)
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (
      !outlinePinned &&
      !outlineDock.contains(e.target) &&
      !e.target.closest('#outlineMenu') &&
      !outlinePanel.hidden
    )
      showOutline(false)
  },
  true,
)
outlineList.addEventListener('scroll', () => {
  if (
    !outlinePanel.hidden &&
    !outlineDock.classList.contains('dragging') &&
    dockOwner === current
  )
    current.outlineTop = outlineList.scrollTop
})
for (const [i, [title, id]] of [
  ['所在目录', 'folder'],
  ['打开历史', 'history'],
  ['关注的文件', 'star'],
  ['批注', 'message-square-text'],
  ['讨论稿', 'notebook-pen'],
].entries()) {
  const btn = el('button', $('nav'))
  btn.title = title
  icon(id, btn)
  btn.onclick = () => {
    panel = i + 1
    renderNav()
  }
}
let reviewHeadingFrame
function highlight() {
  if (!current?.body || outlineDock.hidden) return
  if (current.review) {
    reviewHeadingFrame ||= requestAnimationFrame(() => {
      reviewHeadingFrame = 0
      if (current?.review && !current.review.busy) measureHeading()?.()
    })
    return
  }
  if (!current.readLayout) {
    deferView(current, 'outline', () => measureHeading()?.())
    return
  }
  readingLayout.measure(current, 'outline', measureHeading)
}
function measureHeading() {
  const pane = current.review ? observed : current.scroll
  if (!current?.body || !pane || outlineDock.hidden) return
  const top =
    pane.getBoundingClientRect().top + (current.review?.split ? 20 : 70)
  const line =
    !current.review && usesSource(current) ? current.sourceView.position() : 0
  let rows = current.rows || []
  // Headings are already in document order. Only a collapsed chapter can
  // leave a row without a visible location in the rendered pane.
  if (pane === current.body && current.folds?.length)
    rows = rows.filter(([h]) => !h.classList.contains('chapterHidden'))
  let lo = 0,
    hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const heading = rows[mid][0]
    if (
      line ? heading.line <= line : heading.getBoundingClientRect().top <= top
    )
      lo = mid + 1
    else hi = mid
  }
  const row = rows[Math.max(0, lo - 1)]
  if (!row) return
  const selected = row[1]
  const chapter = row[0].textContent
  const update = () => {
    if (outlineToggle.dataset.chapter !== chapter)
      outlineToggle.dataset.chapter = chapter
  }
  if (!selected)
    return () => {
      update()
      outlineList.querySelector(':scope > button.on')?.classList.remove('on')
    }
  if (selected.classList.contains('on'))
    return outlineToggle.dataset.chapter !== chapter ? update : undefined
  const section = outlineList
  const topToFollow = outlineFollowTop(selected)
  return () => {
    update()
    section.querySelector(':scope > button.on')?.classList.remove('on')
    selected.classList.add('on')
    if (topToFollow != null && !outlinePanel.hidden)
      section.scrollTop = topToFollow
  }
}
function historyBucket(time) {
  if (!time) return '更早'
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  if (time >= d) return '今天'
  d.setDate(d.getDate() - 1)
  if (time >= d) return '昨天'
  d.setDate(d.getDate() - 5)
  return time >= d ? '最近七天' : '更早'
}
function groupFavorite(path, refresh) {
  const panel = studio.panel('关注分组')
  const field = studio.input(
    panel,
    '分组名称，留空取消分组',
    cfg.groups?.[path] || '',
  )
  const options = el('datalist', panel)
  options.id = 'knownGroups'
  for (const value of new Set(
    stars.map((p) => cfg.groups?.[p]).filter(Boolean),
  ))
    options.append(new Option(value, value))
  field.setAttribute('list', options.id)
  const apply = studio.button(panel, '确定', () => {
    ;(cfg.groups ??= {})[path] = field.value.trim()
    studio.box.close()
    refresh()
    schedule()
  })
  field.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      apply.click()
    }
  }
  field.select()
  field.focus()
}
let movingStar
function arrangeFavorite(btn, p, refresh) {
  const edit = el('span', btn, 'remove', '分组')
  edit.title = '调整关注分组'
  edit.onclick = (e) => {
    e.stopPropagation()
    groupFavorite(p, refresh)
  }
  btn.draggable = true
  btn.ondragstart = (e) => {
    movingStar = p
    e.dataTransfer.setData('text/plain', p)
  }
  btn.ondragend = () => (movingStar = null)
  btn.ondragover = (e) => {
    if (movingStar) e.preventDefault()
  }
  btn.ondrop = (e) => {
    if (!movingStar || movingStar === p || !stars.includes(movingStar)) return
    e.preventDefault()
    const i = stars.indexOf(p)
    stars.splice(stars.indexOf(movingStar), 1)
    stars.splice(i, 0, movingStar)
    ;(cfg.groups ??= {})[movingStar] = cfg.groups[p] || ''
    movingStar = null
    refresh()
    schedule()
  }
}
// Resolve source offsets in the left column only. A single pairRow may
// contain 100 lines, and an inserted row on the right has no left anchor.
function splitHeadings(review) {
  if (mountedReview !== review) return []
  const pane = observed
  const cells = pane.querySelectorAll('pre[data-side="view"]')
  const headings = []
  let line = 1,
    offset = 0
  for (const h of markdownHeadings(review.viewText)) {
    while (line < h.line) {
      offset = review.viewText.indexOf('\n', offset) + 1
      line++
    }
    const [anchor] = splitNoteRanges(cells, offset, offset + 1)
    if (!anchor) continue
    headings.push({
      ...h,
      getBoundingClientRect: () => anchor.getBoundingClientRect(),
      scrollIntoView() {
        pane.scrollTop +=
          anchor.getBoundingClientRect().top -
          pane.getBoundingClientRect().top -
          12
      },
    })
  }
  return headings
}
// Keep only document anchors, never a detached sidebar or its listeners.
function outlineHeadings(t, body) {
  if (t.review) return t.review.split ? splitHeadings(t.review) : rendered()
  if (!body || !t.editor) return []
  return (t.headingIndex ??= usesSource(t) ? sourceHeadings(t) : rendered())
  function rendered() {
    return [...(body?.querySelectorAll('h1,h2,h3,h4,h5,h6') || [])].filter(
      (h) => !h.closest('.vditor-wysiwyg__preview'),
    )
  }
}
let stopProgress
function outline() {
  stopProgress?.()
  stopProgress = null
  const t = current,
    section = outlineList
  const prev = t?.outlineTop || 0
  section.replaceChildren()
  outlinePanel.querySelector('.headingTools')?.remove()
  outlineTools.querySelector('.batchHeadings')?.remove()
  outlineSearch.oninput = null
  $('#outlineMeter').replaceChildren()
  outlineToggle.dataset.chapter = ''
  outlineDock.hidden = !t?.scroll || !!t.home || !!t.lazy
  outlineToggle.hidden = outlineDock.hidden
  if (cfg.outlineDocked && panel === 0 && (outlineDock.hidden || t.language))
    panel = previousPanel
  if (outlineDock.hidden || t.language || (dockOwner !== t && !outlinePinned))
    closeOutline()
  positionOutline(t)
  dockOwner = t
  fitOutline()
  if (outlineDock.hidden) {
    author.finishHeadings()
    return
  }
  t.rows = []
  outlineToggle.setAttribute('aria-disabled', String(!!t.language))
  outlineToggle.setAttribute(
    'aria-label',
    t.language ? '阅读进度' : '阅读进度与文档大纲',
  )
  if (!t.review || observed) stopProgress = outlineProgress(t)
  if (t.language) {
    author.finishHeadings()
    return
  }
  const search = outlineSearch
  search.value = t.outlineFilter || ''
  if (inspector.navigation(t, search, section)) {
    if (!outlinePanel.hidden) section.scrollTop = prev
    return
  }
  if (t.review) author.finishHeadings()
  else if (author.headings(t, section, outlineTools, search)) {
    if (!outlinePanel.hidden) section.scrollTop = prev
    return
  }
  const body = t.review?.body || t.body
  const hs = outlineHeadings(t, body)
  search.oninput = () => {
    t.outlineFilter = search.value
    paintHeadings()
  }
  if (!hs.length) {
    el('p', section, '', '暂无标题')
    return
  }
  function paintHeadings() {
    t.rows = []
    section.replaceChildren()
    const term = search.value.toLowerCase().trim()
    const base = Math.min(...hs.map((h) => +h.tagName[1]))
    const fragment = document.createDocumentFragment()
    hs.forEach((h, i) => {
      const level = +h.tagName[1]
      if (term && !h.textContent.toLowerCase().includes(term)) {
        t.rows.push([h, null])
        return
      }
      const btn = el('button', fragment)
      btn.style.paddingLeft = (level - base) * 14 + 5 + 'px'
      el('span', btn, 'label', h.textContent)
      btn.title = h.textContent
      btn.onclick = () =>
        readingLayout.jump(t, h, () => {
          rememberLocation(t)
          if (h.classList?.contains('chapterHidden')) expandChapters(t)
          // A queued alignment for the previous viewport must not undo this jump.
          if (!t.review) t.position = null
          h.scrollIntoView({ block: 'start' })
          section.querySelector(':scope > button.on')?.classList.remove('on')
          btn.classList.add('on')
          if (!outlinePinned) closeOutline()
        })
      t.rows.push([h, btn])
    })
    const empty = !fragment.childElementCount
    section.append(fragment)
    if (empty) el('p', section, '', '没有匹配的标题')
    highlight()
  }
  paintHeadings()
  if (!outlinePanel.hidden) section.scrollTop = prev
}
function openListedFile() {
  return openFiles([this.dataset.file])
}
async function tree(dir, parent, refreshGit) {
  for (const f of await call('list', dir)) {
    const btn = el('button', parent, f.path === current.path ? 'on' : '')
    icon(f.folder ? 'folder' : 'file-text', btn)
    el('span', btn, 'label', f.name)
    btn.title = f.path
    if (f.folder) {
      const group = el('div', parent)
      group.style.paddingLeft = '12px'
      group.hidden = true
      btn.onclick = async () => {
        group.hidden = !group.hidden
        if (!group.hidden && !group.childElementCount)
          await tree(f.path, group, refreshGit)
      }
    } else {
      btn.dataset.file = f.path
      btn.onclick = openListedFile
    }
  }
  refreshGit?.()
}
let stopFileSearch, syncDirectory
function renderDocumentNav() {
  outline()
  if (panel === 1 && syncDirectory?.()) return
  renderNav()
}
function focusFileSearch() {
  if (!cfg.show) {
    cfg.show = true
    apply()
    schedule()
  }
  if (panel !== 1) {
    panel = 1
    renderNav()
  }
  const input = $('#fileSearch')
  input.focus()
  input.select()
}
function fileBrowser(revision) {
  let t = current
  const header = el('div', section, 'fileSearchHeader')
  const input = el('input', header)
  input.id = 'fileSearch'
  input.type = 'search'
  input.placeholder = '搜索文件名或路径'
  input.setAttribute('aria-label', input.placeholder)
  const heading = el('button', header, 'directoryScope')
  heading.id = 'directoryScope'
  heading.setAttribute('aria-haspopup', 'true')
  const title = el('span', heading, 'label')
  heading.append(lucide.createElement(lucide.icons.ChevronDown))
  const view = studio.button(
    header,
    '',
    () => {
      cfg.flatFiles = !cfg.flatFiles
      schedule()
      describe()
      refresh()
    },
    'dirView',
  )
  const menu = el('div', header, 'directoryChoices')
  const list = el('div', section, 'fileResults')
  let dir = t.dir,
    scope = dir ? 'folder' : 'open',
    timer,
    serial = 0,
    cursor = -1,
    enterPending = false
  function toggle(open) {
    menu.hidden = !open
    heading.setAttribute('aria-expanded', String(open))
    if (open) section.scrollTop = 0
  }
  toggle(false)
  function cancel() {
    clearTimeout(timer)
    serial++
    call('stopSearch', 'files').catch(notice)
  }
  const outside = (e) => {
    if (!header.contains(e.target)) toggle(false)
  }
  document.addEventListener('pointerdown', outside, true)
  let gitTimer,
    gitEpoch = 0
  function refreshGit() {
    clearTimeout(gitTimer)
    gitTimer = setTimeout(scanGit, 120)
  }
  async function scanGit() {
    if (!valid() || !cfg.show || panel !== 1) return
    const token = ++gitEpoch
    const groups = new Map()
    for (const b of list.querySelectorAll('button[data-file]')) {
      if (!b.getClientRects().length) continue
      const folder = dir || b.dataset.file.replace(/[^\\/]+$/, '')
      if (!groups.has(folder)) groups.set(folder, [])
      groups.get(folder).push(b)
    }
    for (const [folder, buttons] of groups) {
      if (!valid() || token !== gitEpoch) return
      const changes = new Map(
        await call(
          'gitChanges',
          folder,
          buttons.map((b) => b.dataset.file),
        ).catch(() => []),
      )
      if (!valid() || token !== gitEpoch) return
      for (const b of buttons) {
        const file = b.dataset.file
        const code = changes.get(file.toLowerCase())
        const old = b.querySelector('.gitChange')
        if (old?.dataset.code === code) continue
        old?.remove()
        if (!code) continue
        const untracked = code === '??',
          added = code[0] === 'A' && !code.includes('U')
        const tag = el(
          'span',
          b,
          'gitChange',
          untracked ? '未跟踪' : added ? '新增' : '对比',
        )
        tag.dataset.code = code
        tag.title = untracked
          ? 'Git 尚未跟踪此文件'
          : added
            ? '新增文件，暂无提交基线'
            : '与 Git 最近提交对比 · ' + code
        if (untracked || added) continue
        tag.tabIndex = 0
        tag.setAttribute('role', 'button')
        tag.setAttribute('aria-label', '对比 ' + basename(file))
        tag.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            tag.click()
          }
        }
        tag.onclick = studio.guard(async (e) => {
          e.stopPropagation()
          await openFiles([file])
          const tab = current
          if (tab.path?.toLowerCase() !== file.toLowerCase()) return
          if (tab.review && !(await endReview(tab))) return
          if (current === tab) await compare('HEAD')
        })
      }
    }
  }
  const checkGit = setInterval(() => {
    if (document.hasFocus() && cfg.show) refreshGit()
  }, 10000)
  window.addEventListener('focus', refreshGit)
  // Switching within this directory must not detach the focused row, scroll
  // the tree back to the top or clear Git badges while waiting for IPC.
  syncDirectory = () => {
    if (
      !valid() ||
      !dir ||
      !current.path ||
      (scope === 'folder' && current.dir !== dir)
    )
      return false
    t = current
    menu.querySelector('[data-scope=current]').disabled = !hasDocument(t)
    const selected = list.querySelector(
      'button[data-file="' + CSS.escape(t.path) + '" i]',
    )
    cursor = selected
      ? [...list.querySelectorAll('button')].indexOf(selected)
      : -1
    list.querySelector('.on')?.classList.remove('on')
    selected?.classList.add('on')
    refreshGit()
    return true
  }
  stopFileSearch = () => {
    syncDirectory = null
    gitEpoch++
    clearInterval(checkGit)
    clearTimeout(gitTimer)
    window.removeEventListener('focus', refreshGit)
    cancel()
    document.removeEventListener('pointerdown', outside, true)
  }
  const valid = () => revision === navVersion && header.isConnected
  function describe() {
    view.hidden = !dir
    view.textContent = cfg.flatFiles ? '列表' : '树形'
    view.title = cfg.flatFiles ? '切换为目录树' : '切换为平铺列表'
    title.textContent =
      scope === 'open'
        ? '已打开文档'
        : scope === 'current'
          ? '当前文档'
          : (scope === 'git' ? 'Git · ' : '') + (basename(dir) || dir)
    heading.title =
      (dir ? dir + ' · 双击在文件资源管理器中打开 · ' : '') + '单击切换搜索域'
    for (const b of menu.children)
      b.classList.toggle('on', b.dataset.scope === scope)
  }
  async function update() {
    if (!valid()) return
    const n = ++serial,
      term = input.value.trim()
    const group = el('div', list)
    list.replaceChildren(group)
    cursor = -1
    if (!term && dir && !cfg.flatFiles) {
      await tree(dir, group, refreshGit)
    } else {
      const docs = new Map()
      for (const tab of tabs) {
        if (
          (!hasDocument(tab) && !tab.lazy) ||
          (scope === 'current' && tab !== t)
        )
          continue
        const path = tab.path || 'draft:' + crypto.randomUUID()
        docs.set(path.toLowerCase(), { tab, path, label: name(tab) })
      }
      const records = Array.from(docs.values(), ({ path, label, tab }) => ({
        path,
        label: term && tab.path ? tab.path : label,
      }))
      let files
      if (!term && !dir)
        files = records.map((d) => ({ path: d.path, relative: d.label }))
      else {
        el('p', group, '', '正在搜索…')
        const result = await call('searchFiles', {
          quick: true,
          scope: dir ? 'custom' : scope,
          directory: dir,
          docs: records,
          term: term.replaceAll('/', '\\'),
        })
        if (!result || !valid() || n !== serial) return
        files = result.found
        group.replaceChildren()
      }
      for (const item of files) {
        const doc = docs.get(item.path.toLowerCase())
        const b = el('button', group, 'history')
        if (!doc || doc.tab.path) b.dataset.file = item.path
        b.title = doc && !doc.tab.path ? item.relative : item.path
        const label = el('span', b, 'label', basename(item.relative))
        el('small', label, '', dir ? item.relative : doc?.tab.path || '草稿')
        if (b.dataset.file) {
          b.classList.toggle('on', !term && item.path === current.path)
          b.onclick = openListedFile
        } else b.onclick = () => tabs.includes(doc.tab) && activate(doc.tab)
      }
      if (files.length && term) {
        cursor = 0
        group.firstChild.classList.add('on')
      }
    }
    if (!valid() || n !== serial) return
    refreshGit()
    if (!group.children.length)
      el('p', group, '', term ? '没有匹配的文件' : '暂无文件')
    if (enterPending && document.activeElement === input) {
      enterPending = false
      group.querySelector('button')?.click()
    }
  }
  function refresh(delay = 0) {
    cancel()
    enterPending = false
    list.replaceChildren()
    section.scrollTop = 0
    timer = setTimeout(
      () =>
        update().catch((e) => {
          if (valid()) list.textContent = e.message.split('Error: ').pop()
        }),
      delay,
    )
  }
  for (const [key, label] of [
    ['folder', '当前文件所在目录'],
    ['open', '已打开文档'],
    ['current', '当前文档'],
    ['git', 'Git 仓库'],
    ['custom', '选择文件夹…'],
  ]) {
    const b = studio.button(menu, label, async () => {
      toggle(false)
      const root =
        key === 'custom'
          ? await call('chooseFolder', true)
          : ['folder', 'git'].includes(key)
            ? await call('directoryRoot', key, t.path)
            : null
      if (!valid() || (key === 'custom' && !root)) return
      dir = root
      scope = key
      describe()
      refresh()
      input.focus()
    })
    b.dataset.scope = key
    b.disabled =
      key === 'current'
        ? !hasDocument(t)
        : ['folder', 'git'].includes(key) && !t.path
  }
  heading.onclick = () => toggle(menu.hidden)
  heading.ondblclick = studio.guard(() => {
    toggle(false)
    if (dir) return call('openDirectory', dir)
  })
  input.onfocus = () => toggle(false)
  input.oninput = () => refresh(input.value ? 150 : 0)
  input.onkeydown = (e) => {
    if (e.isComposing) return
    const buttons = list.querySelectorAll('button')
    if (e.key === 'Enter') {
      e.preventDefault()
      const choice = buttons[cursor < 0 ? 0 : cursor]
      if (choice) choice.click()
      else if (input.value.trim()) enterPending = true
      return
    }
    if (!buttons.length || !['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    list.querySelector('.on')?.classList.remove('on')
    cursor =
      cursor < 0
        ? e.key === 'ArrowDown'
          ? 0
          : buttons.length - 1
        : (cursor + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) %
          buttons.length
    buttons[cursor].classList.add('on')
    buttons[cursor].scrollIntoView({ block: 'nearest' })
  }
  header.onkeydown = (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      e.preventDefault()
      toggle(false)
      input.focus()
    }
  }
  describe()
  refresh()
}
function renderNav() {
  stopFileSearch?.()
  stopFileSearch = null
  const revision = ++navVersion
  const activeOutline = cfg.outlineDocked && panel === 0
  section.hidden = activeOutline
  outlineDock.classList.toggle('inactive', cfg.outlineDocked && !activeOutline)
  ;[...$('nav').children].forEach((b, i) =>
    b.classList.toggle('on', i + (cfg.outlineDocked ? 0 : 1) === panel),
  )
  if (cfg.outlineDocked && activeOutline === outlinePanel.hidden)
    showOutline(activeOutline)
  if (activeOutline) {
    section.replaceChildren()
    return
  }
  if (panel === 4) return readingNotes.list(true)
  section.replaceChildren()
  if (panel === 5) return discussions.list()
  if (panel === 1) {
    section.scrollTop = 0
    return fileBrowser(revision)
  }
  const input = el('input', section)
  input.placeholder = '搜索文件名或路径'
  if (panel === 2)
    studio.button(section, '清理失效记录', async () => {
      const invalid = new Set(await call('invalidPaths', recent))
      recent = recent.filter((p) => !invalid.has(p))
      if (panel === 2) refresh()
      schedule()
      notice('已清理 ' + invalid.size + ' 条失效记录')
    })
  const list = el('div', section)
  function refresh() {
    list.replaceChildren()
    const paths = panel === 2 ? recent : stars
    const buckets = new Map()
    for (const p of paths.filter((p) =>
      p.toLowerCase().includes(input.value.toLowerCase()),
    )) {
      const group =
        panel === 2
          ? historyBucket(cfg.openedAt?.[p])
          : cfg.groups?.[p] || '未分组'
      if (!buckets.has(group)) {
        el('strong', list, 'bucketLabel', group)
        buckets.set(group, el('div', list))
      }
      const b = el(
        'button',
        buckets.get(group),
        'history' + (current.path === p ? ' on' : ''),
      )
      b.title = p
      const label = el('span', b, 'label', basename(p))
      el('small', label, '', p)
      if (panel === 3) arrangeFavorite(b, p, refresh)
      const x = el('span', b, 'remove', '×')
      x.title = '移除'
      x.onclick = (e) => {
        e.stopPropagation()
        paths.splice(paths.indexOf(p), 1)
        refresh()
        drawTabs()
        schedule()
      }
      b.onclick = () => openFiles([p])
    }
    if (!list.childElementCount)
      el(
        'p',
        list,
        '',
        input.value
          ? '没有匹配的文件'
          : panel === 2
            ? '暂无打开历史'
            : '点击标题栏的星标关注文件',
      )
  }
  input.oninput = refresh
  refresh()
}
function toggleStar() {
  const p = current.path
  if (!p) return
  if (stars.includes(p)) stars = stars.filter((x) => x !== p)
  else stars.unshift(p)
  drawTabs()
  renderNav()
  schedule()
}
$('#side').onclick = () => {
  cfg.show = !cfg.show
  apply()
  schedule()
}
$('#grip').ondblclick = () => {
  cfg.side = 260
  apply()
  schedule()
}
$('#widthGrip').ondblclick = () => {
  cfg.wide = !cfg.wide
  apply()
  schedule()
}
$('#widthGrip').onpointerdown = (e) => {
  if (e.button !== 0 || !e.isPrimary) return
  const grip = e.currentTarget,
    area = (
      current.language ? current.pane : current.node
    ).getBoundingClientRect()
  const start = Math.min(cfg.wide ? Infinity : cfg.width, area.width - 88)
  grip.setPointerCapture(e.pointerId)
  let dragging = false
  grip.onpointermove = (ev) => {
    // A small tremor during the second double-click must not replace the stored width.
    if (ev.pointerId !== e.pointerId) return
    if (!dragging) {
      if (Math.abs(ev.clientX - e.clientX) < 4) return
      dragging = true
      grip.classList.add('dragging')
    }
    cfg.width = Math.max(
      280,
      Math.min(
        area.width - 88,
        Math.round(start + 2 * (ev.clientX - e.clientX)),
      ),
    )
    cfg.wide = false
    document.documentElement.classList.remove('wide')
    document.documentElement.style.setProperty('--width', cfg.width + 'px')
  }
  grip.onlostpointercapture = () => {
    grip.onpointermove = null
    grip.classList.remove('dragging')
    if (dragging) schedule()
  }
}
$('#grip').onpointerdown = (e) => {
  e.target.setPointerCapture(e.pointerId)
  e.target.onpointermove = (ev) => {
    cfg.side = Math.max(170, Math.min(ev.clientX, innerWidth * 0.5))
    document.documentElement.style.setProperty('--side', cfg.side + 'px')
  }
  e.target.onlostpointercapture = () => {
    e.target.onpointermove = null
    schedule()
  }
}
$('#format').onclick = () => {
  const opening = current.reading
  if (!startEditing(current)) return
  if (current.language) {
    cfg.textTools = opening || !cfg.textTools
    reflectMode(current)
  } else {
    cfg.tools = opening || !cfg.tools
    apply()
  }
  schedule()
}
$('#star').onclick = toggleStar
$('#browse').onclick = async () => {
  const files = call('choose')
  if (current?.home) warmMarkdown()
  return openFiles(await files)
}
$('#create').onpointerenter = warmMarkdown
$('#add').onclick = home
$('#create').onclick = () => create()

desktop.onFull((active) => {
  document.body.classList.toggle('fullscreen', active)
  if (active) {
    hideFind()
  }
})
$('#leaveFull').onclick = () => call('action', 'leaveFull')
$('#settings').onclick = settings
let pendingSettingsAction = 0
async function settingsAction(...args) {
  pendingSettingsAction++
  try {
    return await call(...args)
  } finally {
    pendingSettingsAction--
  }
}
// Native closedby="any" handles clicks on the backdrop, never window blur.
$('#prefs').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.isComposing) e.preventDefault()
})
$('#done').onclick = () => $('#prefs').close()
for (const a of ['max', 'min', 'full', 'pin', 'close'])
  $('#' + a).onclick = async () => {
    const state = await call('action', a)
    if (a === 'pin') $('#pin').classList.toggle('on', state)
  }
$('#tabs').onwheel = (e) => ($('#tabs').scrollLeft += e.deltaY)
window.oncontextmenu = (e) => {
  const documentMenu =
    e.target.closest('.docPane,#reviewSurface,#comparison') &&
    !e.target.closest('input,textarea,.vditor-toolbar')
  if (documentMenu || e.target.closest('[contenteditable],input,textarea')) {
    e.preventDefault()
    const readOnly = documentMenu
      ? current.reading ||
        !!current.pages ||
        (current.mode === 'split' && current.body.contains(e.target))
      : !!e.target.readOnly
    if (!documentMenu) return void call('action', 'menu', null, readOnly)
    const t = current,
      review = t.review,
      overlay = !!e.target.closest('#reviewSurface,#comparison'),
      exportable = hasDocument(t) && !t.pages && !overlay,
      md = !!(exportable && !t.language && t.path)
    const selection = readingNotes.selection(e.target)
    const img = md && e.target.closest('img')
    const href =
      t.body?.contains(e.target) &&
      e.target.closest('a[href]')?.getAttribute('href')
    const table = t.body?.contains(e.target) && e.target.closest('table')
    const text = exportable ? documentValue(t) : ''
    const image = img && author.imageAt(t, text, img)
    studio.guard(async () => {
      const key = await call(
        'action',
        'menu',
        overlay ? null : !!cfg.invisibles,
        readOnly,
        {
          annotate: !!selection,
          conflict: !!(review && t.external && !t.pages),
          exportable,
          md,
          link: !!href,
          table: !!table,
          image: !!image,
          absolute: !!image && author.absolute(image.href),
        },
      )
      if (!key || current !== t || t.review !== review) return
      if (selection && (key === 'annotate' || key === 'highlight'))
        return readingNotes.create(selection, key === 'highlight')
      if (key === 'keepMine' || key === 'saveMine')
        return save(t, key === 'saveMine')
      if (key === 'undo' || key === 'redo') {
        if (t.reading) return
        if (usesSource(t)) t.sourceView.format(key)
        else
          t.node
            .querySelector('.vditor-toolbar [data-type="' + key + '"]')
            .click()
        return
      }
      studio.validate(t, text)
      if (key === 'openLink') return followLink(t, href)
      if (key === 'copyLink') return call('copy', href)
      if (key === 'copyTable') return call('copy', table.innerText)
      if (key === 'links' || key === 'images')
        return author.links(key === 'images', readOnly)
      if (key.endsWith('Image')) return author.imageAction(t, text, image, key)
    })()
  }
}
window.ondragover = (e) => e.preventDefault()
window.addEventListener(
  'drop',
  (e) => {
    if (e.dataTransfer.files.length) {
      e.preventDefault()
      e.stopPropagation()
      openFiles([...e.dataTransfer.files].map((f) => desktop.path(f)))
    }
  },
  true,
)
window.addEventListener(
  'keydown',
  (e) => {
    if (
      !current ||
      e.target.closest?.('#claudePanel,#contentDock') ||
      $('dialog[open]') ||
      (e.key === 'Escape' && $('.inkMenu:popover-open')) ||
      tabMenu.matches(':popover-open') ||
      e.isComposing
    )
      return
    const key = e.key.toLowerCase()
    const pressed = chord(e)
    const binding = editorKeys.find(
      (action) => action.run && actionKey(action.id) === pressed,
    )
    if (binding) {
      e.preventDefault()
      e.stopImmediatePropagation()
      binding.run()
      return
    }
    if (key === 'f3' && !findBar.hidden) {
      e.preventDefault()
      e.stopPropagation()
      moveHit(e.shiftKey ? -1 : 1)
      return
    }
    if (
      current.review &&
      (e.ctrlKey || e.metaKey) &&
      ['z', 'y'].includes(key) &&
      !e.target.closest('input,textarea')
    ) {
      e.preventDefault()
      e.stopPropagation()
      moveRestore(key === 'y' || e.shiftKey ? 1 : -1)
      return
    }
    if (current.review && key === 'f7') {
      e.preventDefault()
      jumpChange(e.shiftKey ? -1 : 1)
      return
    }
    if (key === 'escape' && findBar.hidden && author.finishHeadings()) {
      outline()
      return
    }
    if (
      key === 'escape' &&
      !cfg.outlineDocked &&
      !outlinePanel.hidden &&
      findBar.hidden
    ) {
      closeOutline()
      e.preventDefault()
      return
    }
    if (key === 'escape' && current.review && $('#find').hidden) {
      if (!$('.aiNoteCard').hidden) return
      if (!$('#note').hidden) closeNote()
      else endReview(current)
      return
    }
    if (key === 'escape') {
      if ($('#find').hidden && document.body.classList.contains('fullscreen'))
        $('#leaveFull').click()
      hideFind()
      return
    }
    const fn =
      (e.ctrlKey || e.metaKey) && key === 'tab'
        ? () =>
            activate(
              tabs[
                (tabs.indexOf(pendingTab || current) +
                  (e.shiftKey ? -1 : 1) +
                  tabs.length) %
                  tabs.length
              ],
            )
        : null
    if (fn) {
      e.preventDefault()
      e.stopPropagation()
      fn()
    }
  },
  true,
)
async function init() {
  const { data, paths, warning } = await call('init')
  Object.assign(cfg, data.cfg)
  recent = data.recent || []
  stars = data.stars || []
  apply()
  home()
  updateBindings()
  studio.backupPolicy(await call('versionOptions'))
  await restoreSession(data, paths)
  if (cfg.outlineDocked && !current?.language && !outlineDock.hidden) {
    panel = 0
    renderNav()
  }
  loaded = true
  if (warning) notice(warning)
  studio.recover().catch(notice)
  configureUpdates()
  schedule()
}
init()

document.addEventListener(
  'click',
  async (e) => {
    const copy = e.target.closest('.vditor-copy')
    if (!copy) return
    e.preventDefault()
    e.stopImmediatePropagation()
    await call('copy', copy.querySelector('textarea').value)
    notice('代码已复制')
  },
  true,
)
