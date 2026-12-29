'use strict'
const $ = (s) => document.querySelector(s),
  call = desktop.call,
  cdn = new URL('../vendor/vditor', location.href).href
const el = (tag, parent, cls, txt) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (txt) n.textContent = txt
  parent.append(n)
  return n
}
// createIcons scans the whole document in our Lucide build. Construct only
// the requested icon, especially when mounting many code blocks at once.
function icon(name, parent) {
  const key = name.replace(/(?:^|-)([a-z])/g, (_, c) => c.toUpperCase())
  const svg = lucide.createElement(lucide.icons[key])
  svg.classList.add('lucide', 'lucide-' + name)
  svg.dataset.lucide = name
  parent.append(svg)
}
const basename = (p) => p.split(/[\\/]/).pop()
const system = matchMedia('(prefers-color-scheme:dark)')
let cfg = {
  width: 820,
  outlinePosition: 0,
  outlineDocked: false,
  wide: false,
  size: 17,
  lh: 1.85,
  gap: 16,
  font: 'Microsoft YaHei',
  latin: '跟随正文',
  code: 14,
  mono: 'Consolas',
  theme: '跟随系统',
  syntax: '自动',
  activeLine: true,
  wrap: false,
  lines: false,
  invisibles: false,
  tips: true,
  pasteFolder: 'assets/{name}',
  fullPath: true,
  restore: true,
  energySaving: true,
  idleMinutes: 3,
  noteScope: 'current',
  checkUpdates: true,
  downloadUpdates: true,
  installUpdates: true,
  previewUpdates: false,
  auto: false,
  side: 260,
  show: true,
  tools: false,
  textTools: true,
}
const defaultPreferences = structuredClone(cfg)
let recent = [],
  stars = [],
  tabs = [],
  current,
  panel = 1,
  sequence = 0,
  dragged,
  navVersion = 0,
  quitting = false,
  loaded = false
const dark = () => nightThemes.has(effectiveTheme())
const syntax = () =>
  cfg.syntax === '自动' ? (dark() ? 'github-dark' : 'github') : cfg.syntax
let appliedTheme
function apply() {
  const root = document.documentElement
  root.classList.toggle('dark', dark())
  applyAppearance(root)
  for (const k of ['width', 'size', 'gap', 'code', 'side', 'lh'])
    root.style.setProperty(
      '--' + k,
      k === 'side' && !cfg.show ? '0px' : cfg[k] + (k === 'lh' ? '' : 'px'),
    )
  root.classList.toggle('wide', cfg.wide)
  $('aside').hidden = !cfg.show
  syncOutlineDock()
  positionOutline(current)
  fitOutline()
  $('main').style.gridColumn = '2'
  document.body.classList.toggle('wrap', cfg.wrap)
  document.body.classList.toggle('tools', cfg.tools)
  $('#format').classList.toggle(
    'on',
    !current?.reading &&
      (current?.language ? cfg.textTools : cfg.tools) &&
      !$('#format').disabled,
  )
  document.body.classList.toggle('noLine', !cfg.activeLine)
  queueWhitespace()
  const themeKey = [dark(), syntax()].join('/')
  if (themeKey === appliedTheme) return
  appliedTheme = themeKey
  for (const t of tabs)
    if (t.editor) {
      t.editor.setTheme(
        dark() ? 'dark' : 'classic',
        dark() ? 'dark' : 'light',
        syntax(),
        cdn + '/dist/css/content-theme',
      )
    }
}
system.onchange = apply
function settings(target) {
  hideFind()
  const prefs = $('#prefs'),
    scroll = $('#settingsScroll'),
    nav = $('#settingsNav')
  const categories = [...scroll.querySelectorAll('[data-category]')]
  nav.replaceChildren()
  let section, destinationButton
  const buttons = categories.map((group) => {
    const { section: title, category } = group.dataset
    if (section?.ariaLabel !== title) {
      section = el('div', nav, 'settingsGroup')
      section.setAttribute('role', 'group')
      section.ariaLabel = title
      el('div', section, 'settingsLabel', title)
    }
    const b = el('button', section, '', category)
    b.setAttribute('aria-controls', group.id)
    if (group.id === 'versionSettings') b.id = 'versionPrefs'
    b.onclick = () => {
      scroll.scrollTop = group.offsetTop
      destinationButton = { button: b, top: scroll.scrollTop }
      highlightCategory()
    }
    return b
  })
  function highlightCategory() {
    const top = scroll.scrollTop
    if (destinationButton?.top !== top || destinationButton?.button.hidden)
      destinationButton = null
    const i =
      top > 0 && scroll.scrollHeight - top - scroll.clientHeight < 2
        ? categories.findLastIndex((g) => !g.hidden)
        : categories.findLastIndex((g) => !g.hidden && g.offsetTop <= top + 16)
    const active = destinationButton?.button || buttons[i]
    for (const b of buttons)
      b.setAttribute('aria-current', String(b === active))
    if (active) {
      const rect = active.getBoundingClientRect(),
        box = nav.getBoundingClientRect()
      if (rect.top < box.top || rect.bottom > box.bottom)
        active.scrollIntoView({ block: 'nearest' })
    }
  }
  scroll.onscroll = highlightCategory
  $('#windowOptions').replaceChildren()
  $('#readingOptions').replaceChildren()
  $('#codeOptions').replaceChildren()
  $('#updateOptions').replaceChildren()
  $('#options').replaceChildren()
  $('#themeChoice').replaceChildren()

  showPalette()
  Vditor.setCodeTheme(syntax(), cdn)
  const sections = {
    windowOptions: [
      ['restore', '启动时恢复标签页'],
      ['energySaving', '标签页节能（自动释放空闲标签页）'],
      ['idleMinutes', '空闲时长（分钟）', [1, 120, 1]],
      ['side', '侧栏宽度 (px)', [170, Math.floor(innerWidth / 2), 1]],
      ['fullPath', '标题栏显示文件完整路径'],
      ['tips', '显示状态栏操作提示'],
    ],
    options: [['auto', '自动保存文件和本地草稿']],
    themeChoice: [['theme', '当前主题', themeChoices]],
    readingOptions: [
      ['wide', '正文铺满可用宽度'],
      [
        'width',
        '正文栏宽 (px)',
        [280, Math.max(280, $('#work').clientWidth - 88), 10],
      ],
      ['font', '正文字体', bodyFonts],
      ['latin', '西文字体', latinFonts],
      ['size', '字号', [12, 30, 1]],
      ['lh', '行高', [1.2, 2.6, 0.01]],
      ['gap', '段落间距', [0, 40, 1]],
    ],
    codeOptions: [
      ['mono', '代码字体', codeFonts],
      ['code', '代码字号', [11, 26, 1]],
      ['syntax', '代码主题', codeStyles],
      ['wrap', '代码自动换行'],
      ['lines', '显示代码行号'],
      ['activeLine', '源码和文本编辑器高亮当前行'],
    ],
    updateOptions: [
      ['checkUpdates', '自动检查更新'],
      ['downloadUpdates', '自动下载更新'],
      ['installUpdates', '退出时自动安装'],
      ['previewUpdates', '接收预发布版本'],
    ],
  }
  for (const [sectionId, rows] of Object.entries(sections))
    for (const [key, title, values] of rows) {
      const row = el('label', $('#' + sectionId), '', title),
        box = el('span', row)
      const type = !values
        ? 'checkbox'
        : typeof values[0] === 'string'
          ? 'select'
          : 'range'
      const input = el(type === 'select' ? 'select' : 'input', box)
      input.id = 'opt-' + key
      if (type === 'select')
        for (const v of values) input.add(new Option(fontLabel(v), v))
      else input.type = type
      if (type === 'range') {
        ;[input.min, input.max, input.step] = values
        const output = el('input', box)
        output.type = 'number'
        output.min = input.min
        output.max = key === 'width' ? 7680 : input.max
        output.step = key === 'width' ? 1 : input.step
        output.id = input.id + '-number'
        output.setAttribute('aria-label', title + '数值')
        input.value = output.value = cfg[key]
        if (key === 'idleMinutes') {
          row.title =
            '默认 3 分钟，内存紧张时可能提前释放。右键文件标签可选择本次保持活跃。'
          input.disabled = output.disabled = !cfg.energySaving
        }
        input.oninput = output.oninput = ({ target }) => {
          if (!target.value || !target.validity.valid) return
          // The typed width can exceed the current window or fall between slider ticks.
          cfg[key] = target.valueAsNumber
          if (target === input) output.value = input.value
          else input.value = output.value
          if (key === 'idleMinutes') {
            configureEnergySaving()
            schedule()
            return
          }
          if (key === 'width') {
            cfg.wide = false
            $('#opt-wide').checked = false
          }
          apply()
          schedule()
        }
        output.onblur = () => (output.value = cfg[key])
        continue
      }
      if (type === 'checkbox') input.checked = cfg[key]
      else input.value = cfg[key]
      input.oninput = () => {
        cfg[key] = type === 'checkbox' ? input.checked : input.value
        if (key.endsWith('Updates')) {
          configureUpdates()
          schedule()
          return
        }
        if (key === 'tips' || key === 'fullPath') {
          if (key === 'fullPath') drawTitle()
          else statusTips()
          schedule()
          return
        }
        if (key === 'energySaving') {
          $('#opt-idleMinutes').disabled = $(
            '#opt-idleMinutes-number',
          ).disabled = !cfg.energySaving
          configureEnergySaving()
          schedule()
          return
        }
        if (key === 'auto') setAuto(cfg.auto)
        if (key === 'lines' || key === 'wrap')
          for (const t of tabs) if (t.body) syncCodeLines(t, true)
        if ((key === 'theme' || key === 'syntax') && !current.editor)
          Vditor.setCodeTheme(syntax(), cdn)
        apply()
        schedule()
      }
    }
  for (const group of categories) {
    if (!group.querySelector(':scope > h3'))
      group.prepend(el('h3', group, '', group.dataset.category))
  }
  imageLocationSettings()
  setupPreferences(categories, nav, scroll)
  if (!prefs.open) prefs.showModal()
  prefs.dispatchEvent(new Event('settingsopen'))
  const destination =
    typeof target === 'string' ? document.getElementById(target) : null
  scroll.scrollTop = destination?.offsetTop || 0
  highlightCategory()
  studio
    .settingsPanel()
    .then(() => {
      if ($('#settingsSearch').value) $('#settingsSearch').oninput()
      if (prefs.open && destination) scroll.scrollTop = destination.offsetTop
      highlightCategory()
    })
    .catch(notice)
}
function imageLocationSettings() {
  const panel = el('div', $('#options'), 'pasteLocation')
  const label = el('label', panel, '', '粘贴图片保存位置')
  const mode = el('select', label)
  mode.id = 'pasteMode'
  mode.add(new Option('相对文档目录', 'relative'))
  mode.add(new Option('固定文件夹', 'fixed'))
  const line = el('div', panel)
  const input = el('input', line)
  input.id = 'pasteFolder'
  input.ariaLabel = '图片保存路径'
  const pick = el('button', line)
  const hint = el('small', panel)
  hint.setAttribute('aria-live', 'polite')
  function show() {
    const fixed = /^[a-z]:[\\/]/i.test(cfg.pasteFolder)
    mode.value = fixed ? 'fixed' : 'relative'
    input.readOnly = fixed
    input.value = input.title = cfg.pasteFolder
    pick.textContent = fixed ? '选择目录…' : '默认路径'
    pick.disabled = cfg.pasteFolder === defaultPreferences.pasteFolder
    hint.textContent = fixed
      ? '跨盘时插入绝对路径。更改位置不会移动已有图片。'
      : '{name} 代表不含后缀的文档名，输入 . 可保存到文档所在目录。'
    hint.classList.remove('invalid')
  }
  function save(value) {
    cfg.pasteFolder = value
    schedule()
    show()
  }
  async function choose() {
    try {
      const path = await settingsAction('choosePasteFolder')
      if (path) save(path)
      else show()
    } catch (e) {
      show()
      hint.textContent = e.message
      hint.classList.add('invalid')
    }
  }
  mode.onchange = () =>
    mode.value === 'fixed' ? choose() : save(defaultPreferences.pasteFolder)
  pick.onclick = () =>
    input.readOnly ? choose() : save(defaultPreferences.pasteFolder)
  input.oninput = () => {
    const raw = input.value
    const value = raw
      .trim()
      .replaceAll('\\', '/')
      .replace(/^\.\//, '')
      .replace(/\/$/, '')
    if (
      value !== '.' &&
      value
        .split('/')
        .some(
          (s) =>
            !s ||
            /[<>:"|?*\x00-\x1f]|[. ]$/.test(s) ||
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(s),
        )
    ) {
      hint.classList.add('invalid')
      hint.textContent =
        '请输入有效的相对目录。固定路径请切换到「固定文件夹」。'
      return
    }
    cfg.pasteFolder = value
    pick.disabled = value === defaultPreferences.pasteFolder
    hint.classList.remove('invalid')
    hint.textContent =
      '示例路径 · ' +
      (value === '.'
        ? ''
        : value.replaceAll('{name}', () =>
            basename(current?.path || '示例.md').replace(/\.[^.]+$/, ''),
          ) + '/') +
      '图片.png'
    schedule()
  }
  input.onblur = show
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      input.blur()
    }
  }
  show()
}
let noticeTimer, syncTimer
function notice(msg) {
  const n = $('#toast')
  n.textContent = String(msg.message || msg)
  n.title = '点击复制消息'
  n.onclick = () => call('copy', n.textContent)
  n.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (n.hidden = true), 3800)
}
window.onunhandledrejection = (e) => notice(e.reason)
function schedule() {
  clearTimeout(syncTimer)
  if (!quitting) syncTimer = setTimeout(() => persist()?.catch(notice), 400)
}
function name(t) {
  return t.path ? basename(t.path) : t.home ? '新标签页' : t.name
}
function drawTitle() {
  const title = $('#title')
  const file = name(current)
  const directory =
    cfg.fullPath && current.path ? current.path.slice(0, -file.length) : ''
  title.replaceChildren()
  if (current.dirty) el('span', title, 'titleDirty', '● ')
  if (directory) el('span', title, 'titleDirectory', directory)
  el('span', title, 'titleFile', file + ' - InkLeaf')
  document.title = title.textContent
  title.title = directory + file
}
const tabButtons = new WeakMap()
function drawTabs() {
  tabs.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  const list = $('#tabs')
  list.replaceChildren()
  for (const t of tabs) {
    const tab = el('div', list, 'tab' + (t === current ? ' selected' : ''))
    tabButtons.set(t, tab)
    tab.title = t.path || name(t)
    if (t.keepActive && cfg.energySaving) tab.title += '\n本次保持活跃'
    tab.classList.toggle('pinned', !!t.pinned)
    if (cfg.energySaving && t.path && t.lazy && !t.failure && t !== current) {
      const leaf = lucide.createElement(lucide.icons.Leaf)
      leaf.classList.add('sleepLeaf')
      leaf.setAttribute('role', 'img')
      leaf.setAttribute('aria-label', '节能中')
      tab.append(leaf)
      tab.title += '\n节能中，切换时自动加载'
    }
    tab.draggable = true
    el('span', tab, '', name(t))
    const x = el('button', tab, '', t.dirty ? '●' : '×')
    x.title = '关闭标签页'
    x.onclick = (e) => {
      e.stopPropagation()
      closeTab(t)
    }
    tab.onclick = (e) => {
      if (e.detail === 2 && !t.pinned) closeTab(t)
      else if (t !== current || pendingTab) activate(t)
    }
    tab.ondblclick = (e) => {
      if (!t.pinned && !t.closing && !e.target.closest('button')) closeTab(t)
    }
    tab.oncontextmenu = (event) => openTabMenu(event, t)
    tab.onauxclick = (e) => {
      if (e.button === 1) closeTab(t)
    }
    tab.ondragstart = () => (dragged = t)
    tab.ondragend = () => (dragged = null)
    tab.ondragover = (e) => e.preventDefault()
    tab.ondrop = (e) => {
      if (!dragged || !!dragged.pinned !== !!t.pinned) return
      e.preventDefault()
      const i = tabs.indexOf(t)
      tabs.splice(tabs.indexOf(dragged), 1)
      tabs.splice(i, 0, dragged)
      dragged = null
      drawTabs()
      schedule()
    }
  }
  reflectActiveTab()
}
function reflectActiveTab() {
  deferView(current, 'tab', () =>
    $('#tabs .selected')?.scrollIntoView({
      inline: 'nearest',
      block: 'nearest',
      container: 'nearest',
    }),
  )
  drawTitle()
  statusTips()
  $('#compare').disabled = !current.path || !!current.lazy
  $('#star').disabled = !current.path
  $('#star').classList.toggle('on', stars.includes(current.path))
  showSaveState()
  $('#widthGrip').hidden = !!current.home
}
function showSaveState() {
  const b = $('#autosave')
  b.classList.toggle('on', cfg.auto)
  b.setAttribute('aria-pressed', String(cfg.auto))
  $('#diskStatus').hidden = !current?.external
  b.textContent = !cfg.auto
    ? '自动保存：关'
    : current?.external || pendingRestore(current)
      ? '自动保存已暂停'
      : current?.saveError
        ? '保存失败'
        : current?.saving
          ? '保存中…'
          : current?.dirty
            ? current.path || current.draft !== documentValue(current)
              ? '待保存'
              : '草稿已保存'
            : current?.saved
              ? '已自动保存'
              : '自动保存：开'
}
function setAuto(enabled) {
  cfg.auto = enabled
  for (const t of tabs)
    if (hasDocument(t) && !t.pages) {
      clearTimeout(t.timer)
      if (enabled) dirty(t)
    }
  showSaveState()
  schedule()
}
$('#autosave').onclick = () => setAuto(!cfg.auto)
async function flushAuto(t) {
  if (
    pendingRestore(t) ||
    !cfg.auto ||
    !hasDocument(t) ||
    t.pages ||
    !tabs.includes(t) ||
    t.closing ||
    t.switchingLanguage ||
    t.composing ||
    t.external ||
    t.saveError
  )
    return
  clearTimeout(t.timer)
  const value = documentValue(t)
  if (!modified(t, value)) {
    if (t.draft != null && !t.path) {
      delete t.draft
      await persist()
    }
    return
  }
  if (t.path) return save(t, false, true)
  if (
    t.draft === value &&
    t.draftEol === t.targetEol &&
    t.draftEncoding === t.targetEncoding &&
    !t.saveError
  )
    return
  const previous = t.draft
  t.draftEol = t.targetEol
  t.draftEncoding = t.targetEncoding
  t.draft = value

  try {
    await persist()
  } catch (e) {
    if (t.draft === value) t.draft = previous
    t.saveError = true
    notice(e)
  }
  showSaveState()
}
window.addEventListener('blur', () => {
  if (!quitting) flushAuto(current)
})
let pendingTab
function activate(t) {
  if (!tabs.includes(t)) return
  pendingTab = null
  // Keep the old tab and its controls together until disk I/O completes.
  // A later selection (including returning to the old tab) wins.
  if (
    t !== current &&
    t.lazy &&
    t.path &&
    !t.failure &&
    tabs.includes(current) &&
    hasDocument(current)
  ) {
    pendingTab = t
    return loadTab(t)
  }
  if (current !== t) {
    if (tabs.includes(current)) rememberLocation()
    current?.inline?.finish()
    rememberCaret(current)
    flushAuto(current)
    inkIdle(current)
  }
  const previous = current
  current = t
  updateLocationSoon()
  reflectMode(t)
  hideFind()
  if (previous !== t) {
    inspector.close()
    retainReadingLayout(previous, t)
  }
  for (const item of tabs) {
    const hidden = item !== t
    if (item.pane && item.pane.hidden !== hidden) item.pane.hidden = hidden
  }
  inkResume(t)
  $('#home').hidden = !t.home
  // Switching between mounted documents does not change the strip's layout.
  const button = tabButtons.get(t)
  if (
    hasDocument(previous) &&
    hasDocument(t) &&
    !t.mounting &&
    button?.isConnected &&
    tabs.includes(previous)
  ) {
    tabButtons.get(previous)?.classList.remove('selected')
    button.classList.add('selected')
    reflectActiveTab()
  } else drawTabs()
  if (!t.initializing) {
    if (t.reading) protectReadingAnchor(t)
    renderDocumentNav()
    count()
  }
  schedule()
  restoreScroll(t)
  syncReview(t)
  if (t.lazy) return loadTab(t)
  return t.opening
}
function home() {
  const t = { home: true }
  tabs.push(t)
  activate(t)
}
function characterCount(text) {
  // Count UTF-16 units as before, without constructing a second document.
  const whitespace = /\s/g
  let count = text.length
  while (whitespace.test(text)) count--
  return count
}
function renderedCount(t) {
  return (t.renderedCount ??= characterCount(t.body.innerText))
}
function count() {
  if (current.language) {
    $('#count').textContent = current.sourceView.lines() + ' 行'
    return
  }
  if (current.virtualReading && current.reading) {
    $('#count').textContent = '字数 ' + current.readingCount
    return
  }
  $('#count').textContent = current.editor
    ? '字数 ' +
      (usesSource(current)
        ? (current.sourceCount ??= characterCount(current.sourceView.text()))
        : renderedCount(current))
    : ''
}
function modified(t, value = documentValue(t)) {
  // A partial restore can equal the last save while other external changes remain.
  return (
    value !== t.savedText ||
    !!t.targetEol ||
    !!t.targetEncoding ||
    !!(t.external && t.preserveConflict)
  )
}
function dirty(t) {
  invalidateDocumentView(t)
  if (!hasDocument(t) || t.pages || !tabs.includes(t)) return
  const value = documentValue(t)
  if (t === current && t.language) updateSyntax(t)
  if (t === current && !t.reading) queueFind(value)
  t.saved = false
  t.saveError = false
  const changed = modified(t, value)
  studio.track(t, changed)
  if (t.external && !changed && t.dirty) queueReload(t)
  if (changed !== t.dirty) {
    t.dirty = changed
    if (t === current) reflectEncoding(t)
    drawTabs()
  }
  if (t === current) {
    count()
    readingNotes.changed(t)
    if (!t.language) outline()
    else deferView(t, 'textProgress', outline)
  }
  clearTimeout(t.timer)
  if (cfg.auto && !t.external && (changed || t.draft != null) && !t.composing)
    t.timer = setTimeout(() => flushAuto(t), 1000)
  showSaveState()
}
// Vditor highlights asynchronously. Decorate its finished previews without
// rebuilding the editor or feeding line numbers back into the Markdown.
function syncCodeLines(t, reset = false, root = t.body) {
  for (const code of root.matches('pre > code.hljs')
    ? [root]
    : root.querySelectorAll('pre > code.hljs')) {
    const old = code.querySelector(':scope > .vditor-linenumber__rows')
    if (old && !reset) continue
    old?.remove()
    code.classList.toggle('vditor-linenumber', cfg.lines)
    if (!cfg.lines) continue
    const rows = document.createElement('span')
    rows.className = 'vditor-linenumber__rows'
    rows.setAttribute('aria-hidden', 'true')
    for (const line of code.textContent.replace(/\n$/, '').split('\n')) {
      const row = document.createElement('span')
      if (cfg.wrap) row.dataset.line = line
      rows.append(row)
    }
    code.append(rows)
  }
}
function updateImages(t, root = t.body) {
  if (!t.id) return
  for (const img of root.matches('img')
    ? [root]
    : root.querySelectorAll('img')) {
    const src = img.getAttribute('src')
    if (src && (/^[a-z]:\//i.test(src) || !/^(?:[a-z]+:|\/|#)/i.test(src))) {
      let file = src.split(/[?#]/)[0].replaceAll('\\', '/')
      try {
        file = decodeURIComponent(file)
      } catch {}
      const url = 'inkimg://' + t.id + '/?file=' + encodeURIComponent(file)
      if (img.srcset !== url) img.srcset = url
    }
  }
}
function extensionFor(language) {
  return language === 'plain' ? 'txt' : language || 'md'
}
async function create(data = {}, top = 0, existing) {
  const t = Object.assign(existing || {}, {
    ...data,
    name:
      data.name || '未命名 ' + ++sequence + '.' + extensionFor(data.language),
    ...indentSettings(data),
    fileLanguage: data.language,
    dirty: false,
  })
  if (!t.path && t.syntaxMode) {
    Object.assign(t, draftFormat(t, t.syntaxMode))
  }
  if (!existing && current?.home && tabs.includes(current))
    tabs.splice(tabs.indexOf(current), 1)
  if (!existing) tabs.push(t)
  const initialMode = t.mode || (t.reading ? 'reading' : 'edit')
  t.mode = 'edit'
  t.reading = false
  t.pane = el('div', $('#work'), 'docPane')
  if (t.language) {
    mountText(t, initialMode)
    t.restoreTop = top
    activate(t)
    restoreCaret(t)
    if (!t.text && t === current) t.sourceView.focus()
    return
  }
  t.initializing = true
  try {
    activate(t)
    await mountMarkdown(t, initialMode, top)
  } finally {
    delete t.initializing
  }
  restoreCaret(t)
}
async function mountMarkdown(t, initialMode, top = 0) {
  invalidateDocumentView(t)
  // The source pane owns the Markdown. Its hidden preview can wait until
  // reading, split, compare or rich editing actually needs the projection.
  t.previewPending = initialMode === 'source'
  t.pane.dataset.mode = initialMode
  if (!t.previewPending) inkDiagrams.prepare(t.text)
  t.pane.style.setProperty('--tab-width', t.tabSize)
  if (parserLoading) await parserLoading
  if (!tabs.includes(t)) return
  t.node = el('div', t.pane)
  // Avoid laying out an editable tree before its read-only styles apply.
  if (initialMode === 'reading') t.node.hidden = true
  await new Promise((resolve, reject) => {
    const v = new Vditor(t.node, {
      cdn,
      mode: 'wysiwyg',
      customWysiwygToolbar(type, panel) {
        if (type !== 'a') return
        // 新建链接会同步聚焦输入框。只屏蔽自动弹出的编辑框，标记随面板内容一起移除。
        const field = panel.querySelector('input')
        queueMicrotask(() => {
          if (!panel.contains(document.activeElement))
            field?.classList.add('inkPassiveLink')
        })
      },
      tab: indentString(t),
      lang: 'zh_CN',
      height: '100%',
      cache: { enable: false },
      value: t.previewPending ? '' : t.text || '',
      placeholder: '开始书写…',
      theme: dark() ? 'dark' : 'classic',
      toolbar: [
        'headings',
        'bold',
        'italic',
        'strike',
        '|',
        'list',
        'ordered-list',
        'check',
        'quote',
        'line',
        'code',
        'inline-code',
        'link',
        'table',
        ...inserts(),
        '|',
        'undo',
        'redo',
      ],
      preview: {
        theme: {
          current: dark() ? 'dark' : 'light',
          path: cdn + '/dist/css/content-theme',
        },
        hljs: { style: syntax(), lineNumber: false },
        markdown: {
          sanitize: true,
          mark: true,
          sup: true,
          sub: true,
          footnotes: true,
        },
        math: { engine: 'KaTeX', inlineDigit: true },
      },
      input: (markdown) => {
        if (t.editor !== v || t.switchingLanguage) return
        if (t.mode === 'edit') {
          // Vditor has just serialized this exact DOM in its input callback.
          if (typeof markdown === 'string' && !t.inline)
            viewSnapshot(t).markdown = markdown
          expandChapters(t)
          t.position = null
          t.positionObserver?.disconnect()
          t.landmarks = null
        }
        dirty(t)
      },
      after: () => {
        try {
          if (!tabs.includes(t)) {
            v.destroy()
            resolve()
            return
          }
          t.node.hidden = false
          t.editor = v
          bindInlineUndo(t)
          for (const action of ['undo', 'redo']) {
            const button = t.node.querySelector(
              '.vditor-toolbar [data-type="' + action + '"]',
            )
            const svg = $('#textToolbar [data-action="' + action + '"] svg')
            button?.replaceChildren(svg.cloneNode(true))
          }
          t.releaseTableToolbar = constrainTableToolbar(v)
          t.body = t.node.querySelector('.vditor-wysiwyg .vditor-reset')
          const folds = t.folds
          t.folds = []
          t.syncBlocks = blockPanes(t.body)
          t.syncBlocks()
          t.scroll = t.body
          t.raw = t.text = normalizeText(t.text)
          t.savedText = t.draft ? '' : t.raw
          t.undoProjection = null
          t.pristinePreview = initialMode !== 'edit'
          if (
            !t.previewPending &&
            restoreParagraphGaps(t.body, t.raw) &&
            !t.pristinePreview
          )
            v.clearStack()
          if (t.pristinePreview) deferPreviewUndo(t)
          else t.baseline = richMarkdown(t)
          if (initialMode !== 'edit') setMode(t, initialMode, false)
          else if (t === current) reflectMode(t)
          if (folds?.length) {
            t.folds = folds
            t.restoreFolds = true
            t.syncBlocks()
            delete t.restoreFolds
          }
          if (t.draft != null) {
            t.dirty = true
            drawTabs()
          }
          t.body.addEventListener('compositionstart', () => {
            t.composing = true
            clearTimeout(t.timer)
          })
          t.body.addEventListener('compositionend', () => {
            t.composing = false
            dirty(t)
          })
          t.body.onscroll = (event) => {
            if (t.body !== event.currentTarget || current !== t) return
            const top = t.body.scrollTop
            inkDiagrams.scroll(t.body, top - (t.diagramTop || 0))
            t.diagramTop = top
            paneScrolled(t, t.body)
            highlight()
            schedule()
          }
          observeDocumentView(t)
          updateImages(t)
          if (cfg.lines) syncCodeLines(t)
          if (t === current && initialMode === 'edit') {
            renderDocumentNav()
            count()
            if (!t.text && t.mode === 'edit') v.focus()
          }
          if (top) {
            t.restoreTop = top
            restoreScroll(t)
          }
          resolve()
        } catch (e) {
          reject(e)
        }
      },
    })
  })
}
function touch(p) {
  ;(cfg.openedAt ??= {})[p] = Date.now()
  recent = [p, ...recent.filter((x) => x !== p)].slice(0, 150)
  if (Object.keys(cfg.openedAt).length > 150)
    cfg.openedAt = Object.fromEntries(recent.map((x) => [x, cfg.openedAt[x]]))
}
let queue = Promise.resolve()
function openFiles(paths, restore = false) {
  queue = queue
    .then(async () => {
      for (const item of paths) {
        const p = item.path || item
        try {
          const existing = tabs.find(
            (t) => t.path && t.path.toLowerCase() === p.toLowerCase(),
          )
          if (!restore && existing) touch(p)
          if (existing) await activate(existing)
          else {
            const data = await call('read', p, item.page, restore)
            if (!data) continue
            if (!restore) touch(p)
            const memory = cfg.views?.[p]
            const view =
              memory &&
              memory.identity === data.noteIdentity &&
              !item.mode &&
              !item.reading &&
              !(typeof item.anchor === 'string' && item.anchor)
                ? memory
                : {}
            if (!window.Lute)
              await prepareFirstMarkdown(data, item.mode ?? view.mode)
            await create(
              {
                ...data,
                mode: item.mode ?? view.mode,
                folds: item.folds ?? view.folds,
                pinned: item.pinned,
                caret: item.caret || cfg.carets?.[p],
                ...indentState(item),
                reading: !!item.reading,
              },
              item.top ?? view.top,
            )
          }
          if (
            typeof item.anchor === 'string' &&
            item.anchor &&
            current.editor &&
            current.path?.toLowerCase() === p.toLowerCase()
          )
            jumpTo(current, item.anchor)
        } catch (e) {
          notice('打开失败 ' + p + ' · ' + e.message)
        }
      }
    })
    .catch(notice)
  return queue
}
async function save(t = current, as = false, automatic = false, reviewItems, reviewedText) {
  if (!hasDocument(t) || t.pages || t.trashing || t.switchingLanguage)
    return false
  if (t.confirming) return false
  const batch = pendingRestore(t) ? t.batch : null
  if (batch && (automatic || !(await confirmRestore(t, 'save')))) return false
  if (t.saving) {
    const ok = await t.saving
    if (!as && (!t.dirty || t.saveError || !ok)) return ok
  }
  clearTimeout(t.timer)
  const comparing = reviewedText !== undefined
  if (comparing && (!t.review || !reviewItems || batch || modified(t))) return false
  const value = reviewedText ?? batch?.text ?? documentValue(t),
    old = t.path,
    targetEol = t.targetEol,
    targetEncoding = t.targetEncoding
  t.saving = (async () => {
    try {
      const language = t.language
      const result = await call(
        'save',
        old,
        value,
        as,
        extensionFor(language),
        automatic,
        targetEol,
        targetEncoding,
        reviewItems,
      )
      if (!result) {
        if (automatic) t.saveError = true
        return false
      }
      const anchor = comparing && t.review?.view === 'latest'
        ? exitPosition(t, t.review)
        : undefined
      if (comparing) projectReviewedText(t, value)
      if (batch) await applyRestore(t, batch, true)
      delete t.draft
      if (t.targetEol === targetEol) delete t.targetEol
      if (t.targetEncoding === targetEncoding) delete t.targetEncoding
      t.preserveConflict = false
      t.external = false
      t.saveError = false
      t.saved = automatic
      if (old && old === result.path) {
        if (!result.notesPreserved) t.noteEpoch = (t.noteEpoch || 0) + 1
        else if (t.aiNotesIdentity === t.noteIdentity)
          t.aiNotesIdentity = result.noteIdentity
      }
      if (old && old !== result.path) await call('release', old)
      if (old !== result.path) {
        clearTimeout(t.backupTimer)
        delete t.backupTimer
        t.fileLanguage = result.language
        t.languageOverride = false
        const live = documentValue(t)
        if (t.review) endReview(t)
        if (t === current) hideFind()
        if (!!t.language !== !!result.language) {
          await remount(t, result, live, 'edit')
        } else {
          Object.assign(t, result)
          if (t.language) {
            t.sourceView.setLanguage(t.language)
          } else updateImages(t)
        }
      } else Object.assign(t, result, { language: t.language })
      t.savedText = value
      if (t.review) {
        if (comparing) refreshAfterReview(t, anchor).catch(notice)
        else loadReview(t, t.review.revision)
      }
      if (
        !t.inline &&
        !t.pristinePreview &&
        !usesSource(t) &&
        documentValue(t) === value
      ) {
        t.raw = value
        t.baseline = richMarkdown(t)
        t.serialized = null
      }
      t.dirty = modified(t)
      studio.track(t, t.dirty)
      if (!automatic) touch(t.path)
      if (t === current) {
        reflectMode(t)
        count()
      }
      drawTabs()
      if (!automatic) renderNav()
      if (old !== t.path) await persist()
      else schedule()
      if (cfg.auto && t.dirty) t.timer = setTimeout(() => flushAuto(t), 1000)
      return !t.dirty
    } catch (e) {
      t.saveError = true
      notice(e)
      return false
    } finally {
      t.saving = null
      showSaveState()
    }
  })()
  showSaveState()
  return t.saving
}
async function mayClose(t) {
  if (pendingRestore(t) && !(await endReview(t))) return false
  if (t.switchingLanguage) return false
  if (t.saving) await t.saving
  if (hasDocument(t) && !t.pages) t.dirty = modified(t)
  if (!t.dirty) return true
  if (
    cfg.auto &&
    t.path &&
    !t.external &&
    !t.saveError &&
    (await save(t, false, true))
  )
    return true
  const choice = await call('confirm', name(t))
  return choice === 1 || (choice === 0 && (await save(t)))
}
const tabMenu = $('#tabMenu')
tabMenu.ontoggle = () => {
  if (!tabMenu.matches(':popover-open'))
    for (const button of tabMenu.querySelectorAll('button'))
      button.onclick = null
}
function openTabMenu(event, t) {
  event.preventDefault()
  if (t.closing || t.composing) return
  const path = t.path
  $('#deleteFile').hidden = !path
  for (const button of tabMenu.querySelectorAll('[data-copy], #revealFile')) {
    button.hidden = !path
    button.onclick = async () => {
      tabMenu.hidePopover()
      if (!path || t.path !== path || !tabs.includes(t)) return
      if (button.id === 'revealFile') return call('reveal', path)
      const full = button.dataset.copy === 'path'
      await call('copy', full ? path : basename(path))
      notice(full ? '文件路径已复制' : '文件名已复制')
    }
  }
  const keep = $('#keepActive')
  keep.hidden = !path || !cfg.energySaving
  keep.textContent = t.keepActive ? '恢复标签页节能' : '本次保持活跃'
  keep.title = '仅对此标签页生效，关闭标签页或重启后失效'
  keep.onclick = studio.guard(async () => {
    tabMenu.hidePopover()
    if (!tabs.includes(t)) return
    if (t.lazy) await activate(t)
    if (!tabs.includes(t) || t.lazy) return
    t.keepActive = !t.keepActive
    configureEnergySaving()
    notice(t.keepActive ? '此标签页本次保持活跃' : '此标签页已恢复节能')
  })
  const pin = $('#pinTab')
  pin.hidden = !!t.home
  pin.textContent = t.pinned ? '取消固定' : '固定标签页'
  pin.onclick = () => {
    tabMenu.hidePopover()
    t.pinned = !t.pinned
    drawTabs()
    schedule()
  }
  const groups = {
    current: [t],
    others: tabs.filter((item) => item !== t),
    right: tabs.slice(tabs.indexOf(t) + 1),
    all: [...tabs],
  }
  for (const button of tabMenu.querySelectorAll('[data-close]')) {
    const group = groups[button.dataset.close].filter(
      (x) => button.dataset.close === 'current' || !x.pinned,
    )
    button.disabled = !group.length
    button.onclick = async () => {
      tabMenu.hidePopover()
      if (!tabs.includes(t)) return
      // Close the active tab last so batch close never opens each neighbour.
      group.sort((a, b) => Number(a === current) - Number(b === current))
      for (const item of group) {
        if (!tabs.includes(item)) continue
        await closeTab(item)
        if (tabs.includes(item)) break
      }
    }
  }
  tabMenu.showPopover()
  tabMenu.style.left =
    Math.min(event.clientX, innerWidth - tabMenu.offsetWidth) + 'px'
  tabMenu.style.top =
    Math.min(event.clientY, innerHeight - tabMenu.offsetHeight) + 'px'
  $('#deleteFile').onclick = () => {
    tabMenu.hidePopover()
    trashDocument(t)
  }
}
async function trashDocument(t) {
  const path = t.path
  if (t.saving) await t.saving
  if (t.lazy) await activate(t)
  if (
    !tabs.includes(t) ||
    t.path !== path ||
    t.closing ||
    t.composing ||
    !hasDocument(t)
  )
    return
  if (pendingRestore(t) && !(await endReview(t))) return
  t.closing = t.trashing = true
  clearTimeout(t.timer)
  t.pane.inert = true
  try {
    const dirtyBuffer = !t.pages && modified(t)
    if (!(await call('trash', path, t.id, dirtyBuffer))) return
    const keep = (item) => item.toLowerCase() !== path.toLowerCase()
    stars = stars.filter(keep)
    recent = recent.filter(keep)
    removeTab(t)
    notice('文件已移到回收站')
  } catch (error) {
    notice('删除失败 · ' + error.message)
  } finally {
    if (tabs.includes(t)) {
      t.closing = t.trashing = false
      t.pane.inert = false
      if (!t.pages) dirty(t)
    }
  }
}
async function closeTab(t) {
  if (t.closing || !tabs.includes(t)) return
  t.closing = true
  clearTimeout(t.timer)
  if (t.draft != null && !hasDocument(t)) {
    const choice = await call('confirm', name(t))
    if (choice !== 1) {
      t.closing = false
      if (choice === 0) {
        await activate(t)
        if (hasDocument(t) && (await save(t))) removeTab(t)
      }
      return
    }
  } else if (!(await mayClose(t))) {
    t.closing = false
    return
  }
  rememberCaret(t)
  if (t.path) {
    const state = sessionState(t)
    if (t.noteIdentity && !t.review && !t.pages && !t.lazy) {
      const views = (cfg.views ??= {})
      delete views[t.path]
      views[t.path] = {
        identity: t.noteIdentity,
        mode: state.mode,
        top: state.top,
        folds: t.folds,
      }
      if (Object.keys(views).length > 100) delete views[Object.keys(views)[0]]
    }
    recentlyClosed.unshift(state)
    recentlyClosed.splice(30)
  }
  removeTab(t)
}
function removeTab(t) {
  clearTimeout(t.backupTimer)
  studio.track(t, false)
  const i = tabs.indexOf(t)
  if (i < 0) return
  tabs.splice(i, 1)
  if (pendingTab === t) pendingTab = null
  if (t === current) hideFind()
  releaseEditors(t)
  t.pane?.remove()
  if (t.path && (!t.lazy || t.opening)) call('release', t.path)
  if (!tabs.length) home()
  else if (t === current) activate(tabs[Math.min(i, tabs.length - 1)])
  else {
    drawTabs()
    schedule()
  }
  if (t.draft != null) persist()?.catch(notice)
}
async function remount(t, data, text, mode) {
  releaseEditors(t)
  Object.assign(t, data, {
    text,
    mode: 'edit',
    reading: false,
    previewTimer: 0,
    settling: null,
    position: null,
    serialized: null,
  })
  if (t.language) mountText(t, mode)
  else await mountMarkdown(t, mode)
}
function releaseEditors(t) {
  t.inline?.finish()
  t.pristinePreview = t.previewPending = t.virtualReading = false
  t.readingCount = null
  delete t.pendingMeasure
  invalidateDocumentView(t)
  inkRelease(t)
  t.positionObserver?.disconnect()
  cancelAnimationFrame(t.alignFrame)
  t.releaseTableToolbar?.()
  t.observer?.disconnect()
  if (t.body) t.body.onscroll = null
  delete t.diagramTop
  t.syncBlocks = null
  // Vditor removes the shared icon script when any instance is destroyed.
  const icons = $('#vditorIconScript')
  t.editor?.destroy()
  if (icons && !icons.isConnected) document.head.append(icons)
  clearTimeout(t.previewTimer)
  t.sourceView?.destroy()
  t.pane?.replaceChildren()
  t.pane?.classList.remove('textFile')
  if (t.pane) delete t.pane.dataset.mode
  t.editor = t.node = t.body = t.sourceBox = t.sourceView = t.scroll = null
  t.rows = t.landmarks = t.indexBlocks = t.indexText = null
  t.releaseTableToolbar = t.positionObserver = t.observer = null
  t.alignFrame = 0
}
desktop.onQuit(() => requestQuit(false))
async function requestQuit(restart) {
  if (quitting) return
  if (globalBusy || tabs.some((t) => t.acceptingReview))
    return notice('正在完成批量修改，请稍后再退出')
  if (
    $('#aiToggle').classList.contains('live') &&
    !confirm('AI 终端仍在运行。退出将中断当前任务，确定退出吗？')
  )
    return
  rememberCaret(current)
  quitting = true
  try {
    for (const t of tabs) {
      clearTimeout(t.timer)
      if (t.lazy || t.mounting) continue
      if (cfg.auto && hasDocument(t) && !t.path && modified(t)) {
        t.draft = documentValue(t)
        continue
      }
      if (!(await mayClose(t))) return
      delete t.draft
    }
    document.body.inert = true
    try {
      await persist()
    } catch (error) {
      for (const t of tabs) if (t.draft != null && !t.path) t.saveError = true
      showSaveState()
      notice(error)
      return
    }
    for (const t of tabs) studio.track(t, false)
    await call('action', restart ? 'restart' : 'exit')
  } finally {
    document.body.inert = false
    quitting = false
  }
}
desktop.onOpen(openFiles)
desktop.onChange((path) => {
  const t = tabs.find((tab) => tab.path === path)
  if (t && !t.lazy) queueReload(t)
})
function queueReload(t) {
  clearTimeout(t.reloadTimer)
  t.reloadTimer = setTimeout(() => reloadDisk(t), 100)
}
async function reloadDisk(t, reopen) {
  if (!tabs.includes(t) || !t.path) return
  const busy = () =>
    t.switchingLanguage ||
    t.composing ||
    t.saving ||
    t.loadingPage ||
    t.closing ||
    !hasDocument(t)
  if (reopen && (pendingRestore(t) || t.reloading || busy() || modified(t))) {
    notice('请在文档保存完成后重新打开')
    return
  }
  if (t.reloading || busy()) return queueReload(t)
  const { path, page, id } = t
  t.reloading = true
  let accepted = false
  try {
    const data = await call('checkDisk', path, page, reopen)
    if (!tabs.includes(t) || path !== t.path) return
    if (busy() || page !== t.page || id !== t.id) {
      if (reopen) throw Error('文件状态已变化，请重试')
      return queueReload(t)
    }
    if (reopen && modified(t)) throw Error('请先保存编辑')
    if (data && !t.pages && (pendingRestore(t) || modified(t))) {
      throw Error('有未保存的编辑，已暂停自动保存。请另存或手动保存。')
    }
    const resume = t.external && !data
    t.preserveConflict = false
    t.external = false
    if (resume) {
      dirty(t)
      if (t.review) loadReview(t, t.review.revision)
    }
    if (data) {
      delete t.batch
      await applyDisk(t, data)
      accepted = true
    }
  } catch (error) {
    if (!tabs.includes(t) || path !== t.path || t.id !== id) return
    if (reopen) {
      if (t === current) {
        const reason = error.message.replace(
          /^Error invoking remote method 'ink': (?:Type)?Error: /,
          '',
        )
        notice('重新打开失败，已保留原文。' + reason)
      }
      return
    }
    if (!t.saving && !t.closing) {
      const next = await call(
        'followRename',
        path,
        id,
        tabs.map((x) => x.path),
      ).catch(() => null)
      if (next) {
        if (!tabs.includes(t) || t.path !== path) {
          call('release', next)
          return
        }
        t.path = next
        t.name = basename(next)
        if (t.aiNotesPath === path) t.aiNotesPath = next
        for (const map of [cfg.groups, cfg.openedAt, cfg.views, cfg.carets]) {
          if (map && Object.hasOwn(map, path)) {
            map[next] = map[path]
            delete map[path]
          }
        }
        const move = (list) => [
          ...new Set(list.map((x) => (x === path ? next : x))),
        ]
        recent = move(recent)
        stars = move(stars)
        for (const x of [
          ...previousLocations,
          ...nextLocations,
          ...recentlyClosed,
        ])
          if (x.path === path) x.path = next
        drawTabs()
        drawTitle()
        renderNav()
        schedule()
        queueReload(t)
        return
      }
    }
    clearTimeout(t.timer)
    if (t === current && !t.external)
      notice('磁盘文件已更改或无法读取。' + error.message)
    const firstConflict = !t.external
    t.external = true
    if (firstConflict && t.review) loadReview(t, t.review.revision)
  } finally {
    call('finishReload', path, id, accepted).catch(notice)
    t.reloading = false
    showSaveState()
  }
}
function relocatedPosition(t, after) {
  if (
    t !== current ||
    t.pages ||
    t.review ||
    !t.scroll ||
    (!t.sourceView && t.scroll !== t.body) ||
    !after ||
    after.length > 4000000
  )
    return
  if (t.scroll === t.body && !t.landmarks && t.scroll.scrollTop > 0)
    indexPreview(t, documentValue(t), false)
  const position = readPosition(t, t.scroll)
  if (!Number.isFinite(position)) return position
  const before = documentValue(t)
  if (before.length > 4000000) return
  const lines = before.split('\n'),
    start = Math.max(0, Math.floor(position) - 1)
  for (const delta of [0, 1, -1, 2, -2]) {
    const line = lines[start + delta]
    if (!line?.trim()) continue
    const text = '\n' + after + '\n',
      key = '\n' + line + '\n',
      at = text.indexOf(key)
    if (at >= 0 && text.lastIndexOf(key) === at)
      return Math.max(
        1,
        text.slice(0, at).split('\n').length -
          delta +
          position -
          Math.floor(position),
      )
  }
  return position
}
async function applyDisk(t, data) {
  const anchor = relocatedPosition(t, data.text)
  if (data.noteIdentity !== t.noteIdentity) t.noteEpoch = (t.noteEpoch || 0) + 1
  const searching = t === current && !findBar.hidden
  const focused = t === current && t.sourceBox?.contains(document.activeElement)
  const selection = !t.pages && usesSource(t) && t.sourceView.selection()
  const top = t.restoreTop || (t.idleTop ?? pageScrollTop(t))
  if (searching) hideFind()
  clearTimeout(t.timer)
  clearTimeout(t.backupTimer)
  delete t.backupTimer
  const previous = t.language
  t.fileLanguage = data.language
  if (data.pages) t.languageOverride = false
  if (t.languageOverride) data.language = t.language
  Object.assign(t, data, {
    saved: false,
    targetEol: undefined,
    targetEncoding: undefined,
    ...(t.indentChosen ? indentState(t) : indentSettings(data)),
    dirty: false,
    saveError: false,
    position: null,
  })
  if (!!previous !== !!t.language) {
    await remount(t, data, data.text, t.reading ? 'reading' : 'edit')
  } else if (t.language) {
    mountText(t, t.mode)
    t.sourceView.setReadonly(t.reading)
  } else {
    const text = (t.text = normalizeText(data.text))
    if (t.mode === 'source' && !t.review) {
      // Refresh CodeMirror now. Keep any hidden rich projection out of the
      // external-reload path until a mode actually needs the new Markdown.
      invalidateDocumentView(t)
      t.previewPending = true
      t.raw = text
      t.undoProjection = t.serialized = null
    } else project(t, text)
    virtualReading(t)
    protectReadingAnchor(t)
    t.previewTimer = 0
    t.savedText = text
    if (usesSource(t)) {
      ensureSource(t, text)
      t.scroll = t.sourceView.scroll
    }
    t.positionObserver?.disconnect()
    t.landmarks = null
    if (t.mode === 'split' || (t.mode !== 'source' && Number.isFinite(anchor)))
      indexPreview(t, text)
  }
  applyIndent(t)
  if (t.review) loadReview(t, t.review.revision)
  if (selection) t.sourceView?.restoreSelection(selection)
  if (focused) t.sourceView?.focus()
  if (anchor != null && !t.pages && t === current) {
    delete t.restoreTop
    t.position = anchor
    if (t.language) placePosition(t, t.scroll, anchor)
    else alignPosition(t)
  } else {
    t.restoreTop = top
    restoreScroll(t)
  }
  if (t.mode === 'split' && !top) t.body.scrollTop = 0
  if (t === current) {
    reflectMode(t)
    renderDocumentNav()
    count()
    if (searching) {
      findBar.hidden = false
      find(false)
    }
  }
  drawTabs()
  schedule()
}

function restoreScroll(t) {
  if (t === current && t.restoreTop)
    requestAnimationFrame(() => {
      if (t !== current || !t.restoreTop) return
      t.scroll.scrollTop = t.restoreTop
      delete t.restoreTop
      highlight()
    })
}
function inserts() {
  return [
    {
      name: 'diagram',
      tip: '插入 Mermaid 图表',
      icon: '<b>◇</b>',
      click: () => openTemplates(false),
    },
    {
      name: 'equation',
      tip: '插入 LaTeX 数学公式',
      icon: '<b>∑</b>',
      click: () => openTemplates(true),
    },
  ]
}

function renderInserted(t) {
  for (const preview of t.body.querySelectorAll('.vditor-wysiwyg__preview')) {
    if (
      preview.querySelector('.language-mermaid:not([data-processed])') &&
      !preview.querySelector('svg')
    )
      Vditor.mermaidRender(preview, cdn, dark() ? 'dark' : 'classic')
    if (
      preview.querySelector('.language-math') &&
      !preview.querySelector('.katex')
    )
      Vditor.mathRender(preview, { cdn, math: { engine: 'KaTeX' } })
  }
}
