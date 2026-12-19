const section = $('section')
for (const [i, [title, id]] of [
  ['当前内容标题', 'list-tree'],
  ['所在目录', 'folder'],
  ['打开历史', 'history'],
  ['关注的文件', 'star'],
].entries()) {
  const btn = el('button', $('nav'))
  btn.title = title
  icon(id, btn)
  btn.onclick = () => {
    panel = i
    renderNav()
  }
}
function highlight() {
  if (panel || !current.body) return
  const line = usesSource(current) ? current.sourceView.position() : 0
  let selected
  for (const [heading, btn] of current.rows || []) {
    if (
      (line
        ? heading.line <= line
        : heading.getBoundingClientRect().top <=
          current.scroll.getBoundingClientRect().top + 70) ||
      !selected
    )
      selected = btn
  }
  if (!selected || selected.classList.contains('on')) return
  section.querySelector('.on')?.classList.remove('on')
  selected.classList.add('on')
  if (
    selected.offsetTop < section.scrollTop + 35 ||
    selected.offsetTop > section.scrollTop + section.clientHeight
  )
    selected.scrollIntoView({ block: 'nearest' })
}
function outline() {
  const t = current,
    prev = section.scrollTop
  section.replaceChildren()
  t.rows = []
  if (t.language) {
    author.finishHeadings()
    el(
      'p',
      section,
      '',
      t.pages
        ? '大文件分页只读 · 查找仅限当前页'
        : '文本文件没有 Markdown 标题',
    )
    return
  }
  if (author.headings(t, section)) {
    section.scrollTop = prev
    return
  }
  const hs = usesSource(t)
    ? sourceHeadings(t)
    : [...(t.body?.querySelectorAll('h1,h2,h3,h4,h5,h6') || [])].filter(
        (h) => !h.closest('.vditor-wysiwyg__preview'),
      )
  if (!hs.length) {
    el('p', section, '', '暂无标题')
    return
  }
  let hidden = 7
  const base = Math.min(...hs.map((h) => +h.tagName[1]))
  hs.forEach((h, i) => {
    const level = +h.tagName[1]
    if (level > hidden) return
    hidden = 7
    const btn = el('button', section)
    btn.style.paddingLeft = (level - base) * 14 + 5 + 'px'
    const arrow = el('span', btn)
    arrow.style.width = '12px'
    if (+hs[i + 1]?.tagName[1] > level) {
      if (t.fold.has(i)) hidden = level
      arrow.textContent = t.fold.has(i) ? '▸' : '▾'
      arrow.onclick = (e) => {
        e.stopPropagation()
        if (!t.fold.delete(i)) t.fold.add(i)
        outline()
      }
    }
    el('span', btn, 'label', h.textContent)
    btn.title = h.textContent
    btn.onclick = () => {
      h.scrollIntoView({ block: 'start' })
      section.querySelector('.on')?.classList.remove('on')
      btn.classList.add('on')
    }
    t.rows.push([h, btn])
  })
  section.scrollTop = prev
  highlight()
}
async function tree(dir, parent) {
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
        if (!group.hidden && !group.childElementCount) await tree(f.path, group)
      }
    } else btn.onclick = () => openFiles([f.path])
  }
  lucide.createIcons({ root: parent })
}
let stopFileSearch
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
  const t = current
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
  stopFileSearch = () => {
    cancel()
    document.removeEventListener('pointerdown', outside, true)
  }
  const valid = () => revision === navVersion && header.isConnected
  function describe() {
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
    if (!term && dir) {
      await tree(dir, group)
    } else {
      const docs = new Map()
      for (const tab of tabs) {
        if (!hasDocument(tab) || (scope === 'current' && tab !== t)) continue
        const path = tab.path || 'draft:' + crypto.randomUUID()
        docs.set(path.toLowerCase(), { tab, path, label: name(tab) })
      }
      const records = Array.from(docs.values(), ({ path, label, tab }) => ({
        path,
        label: term && tab.path ? tab.path : label,
      }))
      let files
      if (!term)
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
        b.title = doc && !doc.tab.path ? item.relative : item.path
        const label = el('span', b, 'label', basename(item.relative))
        el('small', label, '', dir ? item.relative : doc?.tab.path || '草稿')
        b.onclick = () =>
          doc && tabs.includes(doc.tab)
            ? activate(doc.tab)
            : openFiles([item.path])
      }
      if (files.length && term) {
        cursor = 0
        group.firstChild.classList.add('on')
      }
    }
    if (!valid() || n !== serial) return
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
  ;[...$('nav').children].forEach((b, i) =>
    b.classList.toggle('on', i === panel),
  )
  if (!panel) return outline()
  author.finishHeadings()
  section.replaceChildren()
  if (panel === 1) {
    section.scrollTop = 0
    return fileBrowser(revision)
  }
  const input = el('input', section)
  input.placeholder = '搜索文件名或路径'
  const list = el('div', section)
  function refresh() {
    list.replaceChildren()
    const paths = panel === 2 ? recent : stars
    for (const p of paths.filter((p) =>
      p.toLowerCase().includes(input.value.toLowerCase()),
    )) {
      const b = el(
        'button',
        list,
        'history' + (current.path === p ? ' on' : ''),
      )
      b.title = p
      const label = el('span', b, 'label', basename(p))
      el('small', label, '', p)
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
  if (e.button !== 0) return
  const grip = e.currentTarget,
    area = (
      current.language ? current.pane : current.node
    ).getBoundingClientRect()
  const start = Math.min(cfg.wide ? Infinity : cfg.width, area.width - 88)
  grip.setPointerCapture(e.pointerId)
  let dragging = false
  grip.onpointermove = (ev) => {
    // A small tremor during the second double-click must not replace the stored width.
    if (!dragging && Math.abs(ev.clientX - e.clientX) < 4) return
    dragging = true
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
  if (current.language) {
    cfg.textTools = !cfg.textTools
    reflectMode(current)
  } else {
    cfg.tools = !cfg.tools
    apply()
  }
  schedule()
}
$('#star').onclick = toggleStar
$('#open').onclick = $('#browse').onclick = async () =>
  openFiles(await call('choose'))
$('#add').onclick = home
$('#create').onclick = () => create()
$('#save').onclick = () => save()
desktop.onFull((active) => {
  document.body.classList.toggle('fullscreen', active)
  if (active) {
    hideFind()
    notice('按 Esc 或 F11 退出全屏')
  }
})
$('#leaveFull').onclick = () => call('action', 'leaveFull')
$('#settings').onclick = settings
window.addEventListener('blur', () => {
  if ($('#prefs').open) $('#prefs').close()
})
$('#done').onclick = () => $('#prefs').close()
for (const a of ['max', 'min', 'full', 'pin', 'close'])
  $('#' + a).onclick = async () => {
    const state = await call('action', a)
    if (a === 'pin') $('#pin').classList.toggle('on', state)
  }
$('#tabs').onwheel = (e) => ($('#tabs').scrollLeft += e.deltaY)
$('#work').addEventListener(
  'click',
  (e) => {
    if (e.target.matches('img')) {
      $('#zoom img').src = e.target.currentSrc
      $('#zoom').showModal()
    }
  },
  true,
)
$('#zoom').onclick = () => $('#zoom').close()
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
      e.target.closest?.('#aiPanel, #aiInline, #aiReview') ||
      $('dialog[open]') ||
      (e.key === 'Escape' && $('.inkMenu:popover-open')) ||
      tabMenu.matches(':popover-open') ||
      e.isComposing
    )
      return
    const key = e.key.toLowerCase()
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 'm') {
      e.preventDefault()
      e.stopPropagation()
      openTemplates()
      return
    }
    if (e.altKey && e.shiftKey && key === 'f' && !$('#pretty').hidden) {
      e.preventDefault()
      $('#pretty').click()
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
    if (key === 'escape' && current.review && $('#find').hidden) {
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
      key === 'f11'
        ? $('#full').onclick
        : e.ctrlKey || e.metaKey
          ? {
              d: e.shiftKey ? createVersion : compare,
              e: current.review ? () => endReview(current) : cycleMode,
              n: () => create(),
              t: home,
              o: $('#open').onclick,
              s: () => save(current, e.shiftKey),
              w: () => closeTab(current),
              f: $('#search').onclick,
              h: () => openFind(true),
              ',': settings,
              tab: () =>
                activate(
                  tabs[
                    (tabs.indexOf(current) +
                      (e.shiftKey ? -1 : 1) +
                      tabs.length) %
                      tabs.length
                  ],
                ),
              '\\': $('#side').onclick,
            }[key]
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
  lucide.createIcons()
  const { data, paths } = await call('init')
  Object.assign(cfg, data.cfg)
  recent = data.recent || []
  stars = data.stars || []
  apply()
  home()
  studio.backupPolicy(await call('versionOptions'))
  if (cfg.restore && data.session?.length) {
    await openFiles(data.session, true)
    const last = tabs.find((t) => t.path === data.active)
    if (last) activate(last)
  }
  for (const draft of data.drafts || []) {
    sequence++
    await create({ ...draft, draft: draft.text })
  }
  await openFiles(paths)
  loaded = true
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
