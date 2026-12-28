// Shared editor actions. Keep selection metadata separate from document content.
const recentlyClosed = []
function restoreCaret(t) {
  if (!t.caret || t.reading || t.review || !hasDocument(t)) return
  if (usesSource(t)) t.sourceView.restoreSelection(t.caret)
  else if (current === t) languageCaret(t, documentValue(t), t.caret)
}
function rememberCaret(t, point) {
  if (!hasDocument(t) || t.reading || t.review || t.pages) return
  if (!point && !usesSource(t) && !t.body.contains(getSelection().anchorNode))
    return
  const sel = usesSource(t)
    ? t.sourceView.selection()
    : point || languageCaret(t, documentValue(t))
  if (!sel) return
  t.caret = { anchor: sel.anchor, head: sel.head }
  if (t.path) {
    const memory = (cfg.carets ??= {})
    delete memory[t.path]
    memory[t.path] = t.caret
    if (Object.keys(memory).length > 150) delete memory[Object.keys(memory)[0]]
  }
}
let locationTimer
function updateLocationSoon() {
  clearTimeout(locationTimer)
  locationTimer = setTimeout(() => {
    const t = current,
      b = $('#location')
    const hidden = !hasDocument(t) || !!t.review
    if (b.hidden !== hidden) b.hidden = hidden
    if (hidden) return
    let info, point
    if (usesSource(t)) info = t.sourceView.cursorStats()
    else {
      const selection = getSelection()
      const inside = t.body.contains(selection.anchorNode)
      const selected =
        inside && !selection.isCollapsed ? selection.toString() : ''
      const lineText = selected.split('\n')
      const text = inside || t.inline || t.caret?.head ? documentValue(t) : ''
      if (inside || t.inline) point = languageCaret(t, text)
      const offset = point?.head ?? t.caret?.head ?? 0
      const before = text.slice(0, offset)
      info = {
        line: before.split('\n').length,
        col: before.length - before.lastIndexOf('\n'),
        chars: selected.length,
        lines: lineText.length,
      }
    }
    const label =
      info.line +
      ' 行 ' +
      info.col +
      ' 列' +
      (info.chars
        ? ' · 选中 ' + info.chars + ' 字 / ' + info.lines + ' 行'
        : '')
    if (b.textContent !== label) b.textContent = label
    if (t.pane.contains(document.activeElement)) {
      if (usesSource(t) || point) {
        rememberCaret(t, point)
        schedule()
      }
    }
  }, 120)
}
for (const event of ['selectionchange', 'document-mode', 'keyup', 'pointerup'])
  document.addEventListener(event, updateLocationSoon)
window.addEventListener('document-mode', updateLocationSoon)
function goLine() {
  const t = current
  if (!hasDocument(t) || t.review) return
  const text = documentValue(t),
    lines = text.split('\n')
  const panel = studio.panel('跳转到行（1 – ' + lines.length + '）')
  const row = studio.row(panel)
  const field = studio.input(row, '行号', '', 'number')
  field.min = 1
  field.max = lines.length
  field.required = true
  const jump = studio.button(row, '跳转', () => {
    if (!field.reportValidity()) return
    studio.box.close()
    const n = field.valueAsNumber
    if (usesSource(t)) return t.sourceView.goto(n)
    const offset = lines
      .slice(0, n - 1)
      .reduce((s, line) => s + line.length + 1, 0)
    t.body.focus()
    languageCaret(t, text, { anchor: offset, head: offset })
    const node = getSelection().anchorNode?.parentElement
    if (node && t.body.contains(node)) node.scrollIntoView({ block: 'center' })
  })
  field.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      jump.click()
    }
  }
  field.focus()
}
$('#location').onclick = goLine
$('#count').onclick = () => {
  if (!hasDocument(current)) return
  const text =
    current.review?.viewText ??
    (current.pages ? normalizeText(current.text) : documentValue(current))
  const panel = studio.panel(current.pages ? '当前页统计' : '文档统计')
  const words = (
    text.match(/\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu) || []
  ).length
  for (const [title, value] of Object.entries({
    '字符（不含空白）': text.replace(/\s/g, '').length,
    字词: words,
    段落: text.trim() ? text.trim().split(/\n\s*\n/).length : 0,
    预计阅读: Math.ceil(words / 300) + ' 分钟',
  })) {
    const row = studio.row(panel)
    el('span', row, 'grow', title)
    el('strong', row, '', String(value))
  }
}
function selectAnother() {
  const t = current
  if (!hasDocument(t) || t.reading || t.review || t.composing) return
  if (!usesSource(t)) {
    const sel = languageCaret(t, documentValue(t))
    if (!sel) return
    setMode(t, 'source')
    t.sourceView.restoreSelection(sel)
  }
  t.sourceView.nextOccurrence()
}
let modeFrame
function slideMode() {
  cancelAnimationFrame(modeFrame)
  modeFrame = 0
  const bar = $('#modes'),
    active = bar.querySelector('button.on'),
    left = active?.offsetLeft || 0,
    width = active?.offsetWidth || 0
  bar.style.setProperty('--slider-x', left + 'px')
  bar.style.setProperty('--slider-w', width + 'px')
}
new ResizeObserver(slideMode).observe($('#modes'))
window.addEventListener('document-mode', () => {
  modeFrame ||= requestAnimationFrame(slideMode)
})

const previousLocations = [],
  nextLocations = []
let travelling = false
function currentLocation(t = current) {
  if (!t?.path || t.review || !hasDocument(t)) return
  return { path: t.path, mode: t.mode, top: pageScrollTop(t), page: t.page }
}
function rememberLocation(t = current) {
  if (travelling) return
  const point = currentLocation(t)
  if (!point) return
  const last = previousLocations.at(-1)
  if (
    last?.path === point.path &&
    last.page === point.page &&
    Math.abs(last.top - point.top) < 4
  )
    return
  previousLocations.push(point)
  if (previousLocations.length > 80) previousLocations.shift()
  nextLocations.length = 0
}
async function travel(back) {
  if (travelling || current.review) return
  const from = back ? previousLocations : nextLocations,
    to = back ? nextLocations : previousLocations
  const target = from.pop(),
    here = currentLocation()
  if (!target) return notice(back ? '没有更早的位置' : '没有更晚的位置')
  travelling = true
  try {
    await openFiles([target])
    if (current.path !== target.path || current.review || !current.scroll)
      return
    if (here) to.push(here)
    current.restoreTop = target.top
    current.scroll.scrollTop = target.top
    restoreScroll(current)
  } finally {
    travelling = false
  }
}
function commandPalette() {
  const dialog = el('dialog', document.body, 'commandPalette')
  const input = el('input', dialog)
  input.placeholder = '搜索命令或快捷键'
  input.setAttribute('aria-label', '命令面板')
  const list = el('div', dialog)
  let index = 0
  function select(i) {
    const n = list.children.length
    if (!n) return
    index = (i + n) % n
    for (const row of list.children)
      row.classList.toggle('on', row === list.children[index])
    list.children[index].scrollIntoView({ block: 'nearest' })
  }
  input.oninput = () => {
    list.replaceChildren()
    const words = input.value.trim().toLowerCase().split(/\s+/)
    for (const action of editorKeys) {
      if (action.id === 'commands' || (!action.run && action.id !== 'ask'))
        continue
      const key = actionKey(action.id)
      if (
        !words.every((w) =>
          (action.group + ' ' + action.label + ' ' + key)
            .toLowerCase()
            .includes(w),
        )
      )
        continue
      const b = el('button', list, '', action.group + ' · ' + action.label)
      el('kbd', b, '', key)
      b.onclick = () => {
        dialog.close()
        dialog.remove()
        if (action.id === 'ask') window.inkAgent.show()
        else action.run()
      }
    }
    select(0)
  }
  input.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter') list.children[index]?.click()
    else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      select(index + (e.key === 'ArrowDown' ? 1 : -1))
    }
  }
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
  input.oninput()
  input.focus()
}
const editorKeys = [
  ['commands', '视图', '命令面板', 'Ctrl+Shift+P', commandPalette],
  ['back', '视图', '后退', 'Alt+ARROWLEFT', () => travel(true)],
  ['forward', '视图', '前进', 'Alt+ARROWRIGHT', () => travel(false)],
  ['newDoc', '文件', '新建文档', 'Ctrl+N', () => create()],
  ['newTab', '文件', '新标签页', 'Ctrl+T', () => home()],
  ['open', '文件', '打开', 'Ctrl+O', () => $('#browse').click()],
  ['save', '文件', '保存', 'Ctrl+S', () => save()],
  ['saveAs', '文件', '另存为', 'Ctrl+Shift+S', () => save(current, true)],
  ['closeTab', '文件', '关闭标签页', 'Ctrl+W', () => closeTab(current)],
  [
    'reopen',
    '文件',
    '重新打开关闭的文件',
    'Ctrl+Shift+T',
    () =>
      recentlyClosed.length
        ? openFiles([recentlyClosed.shift()])
        : notice('暂无最近关闭的文件'),
  ],
  ['create', '文件', '创建版本', 'Ctrl+Shift+D', () => createVersion()],
  ['compare', '文件', '版本对比', 'Ctrl+D', () => compare()],
  ['jump', '编辑', '跳转到行', 'Ctrl+G', goLine],
  ['next', '编辑', '加选下一个相同内容', 'Ctrl+Shift+L', selectAnother],
  ['find', '编辑', '查找', 'Ctrl+F', () => $('#search').click()],
  ['replace', '编辑', '替换', 'Ctrl+H', () => openFind(true)],
  ['globalFind', '编辑', '全局查找', 'Ctrl+Shift+F', () => openGlobal(false)],
  ['globalReplace', '编辑', '全局替换', 'Ctrl+Shift+H', () => openGlobal(true)],
  ['templates', '编辑', '插入模板', 'Ctrl+Shift+M', () => openTemplates()],
  [
    'quick',
    '视图',
    '快速打开',
    'Ctrl+P',
    () => {
      hideFind()
      focusFileSearch()
    },
  ],
  [
    'modes',
    '视图',
    '切换模式',
    'Ctrl+E',
    () => (current.review ? endReview(current) : cycleMode()),
  ],
  ['sidebar', '视图', '侧栏', 'Ctrl+\\', () => $('#side').click()],
  ['full', '视图', '全屏', 'F11', () => $('#full').click()],
  ['settings', '视图', '设置', 'Ctrl+,', () => settings()],

  [
    'format',
    '编辑',
    '格式化文档',
    'Alt+Shift+F',
    () => {
      if (!pretty.hidden) pretty.click()
    },
  ],
  ['annotate', '编辑', '添加批注', 'Ctrl+Alt+M', () => readingNotes.create()],
  ['ask', 'AI', '唤起 AI', 'Alt+Q'],
].map(([id, group, label, key, run]) => ({ id, group, label, key, run }))
const actions = new Map(editorKeys.map((item) => [item.id, item]))
function actionKey(id) {
  return shortcutFor(actions.get(id).key)
}
function shortcutFor(key) {
  return cfg.bindings?.[key] || key
}
function chord(e) {
  return [
    e.ctrlKey || e.metaKey ? 'Ctrl' : '',
    e.altKey ? 'Alt' : '',
    e.shiftKey ? 'Shift' : '',
    e.key.toUpperCase(),
  ]
    .filter(Boolean)
    .join('+')
}
function updateBindings() {
  const hints = {
    '#side': ['侧栏', 'sidebar'],
    '#compare': ['版本对比', 'compare'],
    '#reviewCreate': ['以当前文件最新保存的内容创建本地版本', 'create'],
    '#diffClose': ['结束对比', 'compare'],
    '#search': [!canStartEdit(current) ? '查找' : '查找替换', 'find'],
    '#location': ['跳转到行', 'jump'],
    '#settings': ['设置', 'settings'],
    '#full': ['全屏', 'full'],
    '#pretty': ['格式化文档', 'format'],
    '#aiToggle': ['AI 助手 · 在正文中唤起', 'ask'],
    '#add': ['新标签页', 'newTab'],
  }
  for (const [sel, [name, id]] of Object.entries(hints))
    $(sel).title = name + ' · ' + actionKey(id)
  for (const button of controls)
    button.title =
      button.textContent.trim() + ' · ' + actionKey('modes') + ' 切换'
  statusTips()
}
const builtins = [
  ['操作指引', 'F1'],
  ['表格移动单元格', 'Tab / Shift+Tab'],
  ['关闭弹层或退出全屏', 'Esc'],
  ['撤销', 'Ctrl+Z'],
  ['重做', 'Ctrl+Y / Ctrl+Shift+Z'],
  ['全选', 'Ctrl+A'],
  ['剪切', 'Ctrl+X'],
  ['复制', 'Ctrl+C'],
  ['粘贴', 'Ctrl+V'],
  ['切换页签', 'Ctrl+Tab / Ctrl+Shift+Tab'],
  ['添加光标', 'Alt+单击'],
  ['定位匹配', 'F3 / Shift+F3'],
  ['定位差异', 'F7 / Shift+F7'],
  ['缩进', 'Tab / Shift+Tab'],
  ['全部替换', 'Ctrl+Enter'],
  ['打开编辑区链接', 'Ctrl+单击'],
]
function shortcutSettings() {
  const list = $('#bindings'),
    search = $('#keySearch')
  list.replaceChildren()
  search.value = ''
  const groups = new Map()
  function add(group, name) {
    if (!groups.has(group)) {
      const holder = el('div', list)
      el('strong', holder, '', group)
      groups.set(group, holder)
    }
    const row = el('div', groups.get(group), 'keyRow')
    el('span', row, '', name)
    return row
  }
  for (const item of editorKeys) {
    const { id, key, group, label } = item
    const row = add(group, label)
    row.dataset.action = id
    if (
      item.topic &&
      !['saveAs', 'jump', 'full', 'sidebar', 'reopen'].includes(id)
    ) {
      const help = studio.button(
        row,
        '?',
        () => guide.open(item.topic),
        'keyHelp',
      )
      help.title = '查看操作指引 · ' + label
      help.ariaLabel = help.title
    }
    const field = studio.input(row, label, actionKey(id))
    field.readOnly = true
    field.title = '点击后按新组合键，Esc 取消'
    field.onfocus = () => field.select()
    field.onkeydown = (e) => {
      if (e.key === 'Tab') return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return field.blur()
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
      const pressed = chord(e)
      const other = editorKeys.find(
        (x) => x !== item && actionKey(x.id) === pressed,
      )
      if (
        other ||
        builtins.some(([, combo]) => combo.split(' / ').includes(pressed)) ||
        /^(Ctrl\+(B|I|U|Shift\+V)|Alt\+F4)$/.test(pressed)
      ) {
        field.value = '冲突 · ' + (other?.label || '内置快捷键')
        return
      }
      if (
        !/^(Ctrl\+(Alt\+)?|Alt\+)(Shift\+)?[A-Z0-9,\\]$|^F([2-9]|1[0-2])$/.test(
          pressed,
        )
      ) {
        field.value = '请按组合键'
        return
      }
      ;(cfg.bindings ??= {})[key] = pressed
      field.blur()
      updateBindings()
      schedule()
    }
    field.onblur = () => (field.value = actionKey(id))
  }
  for (const [label, key] of builtins)
    el('kbd', add('常用内置操作（只读）', label), '', key)
  const empty = el('p', list, '', '没有匹配的快捷键')
  search.oninput = () => {
    const q = guide.normalize(search.value)
    for (const [group, holder] of groups) {
      for (const row of holder.querySelectorAll('.keyRow')) {
        const action = actions.get(row.dataset.action)
        row.hidden = !guide
          .normalize(
            [
              group,
              row.textContent,
              action ? actionKey(action.id) : '',
              action?.aliases,
            ].join(' '),
          )
          .includes(q)
      }
      holder.hidden = !holder.querySelector('.keyRow:not([hidden])')
    }
    empty.hidden = !!list.querySelector('.keyRow:not([hidden])')
  }
  search.oninput()
}
function setupPreferences(groups, nav, scroll) {
  const search = $('#settingsSearch')
  const buttons = nav.querySelectorAll('button')
  search.value = ''
  shortcutSettings()
  search.oninput = () => {
    const term = search.value.trim().toLowerCase()
    groups.forEach((g, i) => {
      const text =
        [g.dataset.section, g.dataset.category, g.dataset.keywords].join(' ') +
        ' ' +
        g.textContent +
        ' ' +
        [...g.querySelectorAll('[aria-label]')]
          .map((x) => x.ariaLabel)
          .join(' ')
      buttons[i].hidden = g.hidden = !text.toLowerCase().includes(term)
    })
    for (const section of nav.children)
      section.hidden = !section.querySelector('button:not([hidden])')
    $('#noSettings').hidden = groups.some((g) => !g.hidden)
    scroll.scrollTop = 0
    scroll.onscroll()
  }
  search.oninput()
}
$('#resetPrefs').onclick = () => {
  const dialog = $('#confirmDefaults')
  dialog.showModal()
  dialog.querySelector('button').focus()
}
$('#confirmDefaults').onclose = async function () {
  if (this.returnValue !== 'reset') return
  this.returnValue = ''
  const prefs = await call('defaultVersionOptions')
  studio.backupPolicy(prefs)
  for (const k of ['bindings', 'flatFiles']) delete cfg[k]
  Object.assign(cfg, structuredClone(defaultPreferences))
  configureEnergySaving()
  setAuto(cfg.auto)
  for (const tab of tabs) if (tab.body) syncCodeLines(tab, true)
  apply()
  drawTitle()
  reflectMode(current)
  renderDocumentNav()
  configureUpdates()
  updateBindings()
  schedule()
  settings()
}
