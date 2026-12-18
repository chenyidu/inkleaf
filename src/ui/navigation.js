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
function renderNav() {
  const revision = ++navVersion
  ;[...$('nav').children].forEach((b, i) =>
    b.classList.toggle('on', i === panel),
  )
  if (!panel) return outline()
  section.replaceChildren()
  if (panel === 1) {
    if (!current.dir) return el('p', section, '', '打开文件后显示所在目录')
    const heading = el(
      'button',
      section,
      '',
      basename(current.dir) || current.dir,
    )
    heading.title = current.dir
    heading.onclick = () => call('reveal', current.path)
    const group = el('div', section)
    return tree(current.dir, group).catch((e) => {
      if (revision === navVersion) notice(e)
    })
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
  grip.onpointermove = (ev) => {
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
    schedule()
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
    e.target.closest('.docPane') &&
    !e.target.closest('input,textarea,.vditor-toolbar')
  if (documentMenu || e.target.closest('[contenteditable],input,textarea')) {
    e.preventDefault()
    const readOnly = documentMenu
      ? current.reading ||
        !!current.pages ||
        (current.mode === 'split' && current.body.contains(e.target))
      : !!e.target.readOnly
    call('action', 'menu', documentMenu ? !!cfg.invisibles : null, readOnly)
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
    if (current.review && key === 'f7') {
      e.preventDefault()
      jumpChange(e.shiftKey ? -1 : 1)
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
              d: compare,
              e: cycleMode,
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
