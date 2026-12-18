// Plain and structured documents use one CodeMirror view in both modes.
const textLanguages = {
  plain: 'TEXT',
  log: 'LOG',
  yaml: 'YAML',
  json: 'JSON',
  toml: 'TOML',
  ini: 'INI',
  xml: 'XML',
  csv: 'CSV',
  tsv: 'TSV',
  mdx: 'MDX',
}
const languageBox = $('#language')
const markdownOption = new Option('Markdown', 'md')
languageBox.add(markdownOption)
for (const [value, label] of Object.entries(textLanguages))
  languageBox.add(new Option(label, value))

function draftFormat(t, language) {
  const name = t.name.replace(/\.[^.]+$/, '') + '.' + extensionFor(language)
  return { name, language, syntaxMode: undefined }
}
languageBox.onchange = async () => {
  const t = current
  if (!hasDocument(t) || t.saving || t.composing) return reflectText(t)
  const language = languageBox.value === 'md' ? null : languageBox.value
  if (t.path) {
    if (!t.language || !language) return reflectText(t)
    t.syntaxMode = language
    t.sourceView.setLanguage(language)
    updateSyntax(t)
  } else {
    const format = draftFormat(t, language)
    if (!!t.language !== !!language) {
      const text = documentValue(t)
      clearTimeout(t.timer)
      hideFind()
      languageBox.disabled = true
      try {
        await remount(t, format, text, t.reading ? 'reading' : 'edit')
        t.savedText = ''
        dirty(t)
      } finally {
        languageBox.disabled = false
      }
    } else if (language) {
      Object.assign(t, format)
      t.sourceView.setLanguage(language)
    }
    drawTabs()
    if (current === t) {
      reflectMode(t)
      renderNav()
      count()
    }
  }
  if (current === t && !t.reading) (t.sourceView || t.editor).focus()
  schedule()
}

function reflectIndent(text) {
  const spaces = /^\t* /m.test(text)
  const tabs = /^ *\t/m.test(text)
  $('#indentStyle').textContent = tabs
    ? spaces
      ? '混合缩进'
      : 'Tab 缩进'
    : spaces
      ? '空格缩进'
      : '无缩进'
}

const spaces = $('#spaces')
let spacingTab
function openWhitespace() {
  if (!hasDocument(current) || current.composing) return
  for (const control of spaces.querySelectorAll(
    'select, [data-space], [data-eol], #resetEol',
  ))
    control.disabled = !!(current.reading || current.saving)
  spacingTab = current
  $('#showSpaces').checked = cfg.invisibles
  $('#spaceScope').value = 'indent'
  const style = current.targetEol || current.eol || 'LF'
  for (const button of spaces.querySelectorAll('[data-eol]')) {
    button.classList.toggle('on', button.dataset.eol === style)
    button.setAttribute('aria-pressed', String(button.dataset.eol === style))
  }
  $('#resetEol').textContent = '保留原换行符（' + (current.eol || 'LF') + '）'
  spaces.showModal()
}
$('#whitespace').onclick = openWhitespace
$('#closeSpaces').onclick = () => spaces.close()
spaces.onclick = (event) => {
  const button = event.target.closest('button')
  if (!button || button.id === 'closeSpaces') return
  const t = current
  spaces.close()
  if (
    spacingTab !== t ||
    !hasDocument(t) ||
    t.reading ||
    t.composing ||
    t.saving
  )
    return
  const { space, eol } = button.dataset
  if (!space) {
    t.targetEol = eol === (t.eol || 'LF') ? undefined : eol
    dirty(t)
    reflectText(t)
    notice('换行符 · ' + (t.targetEol || t.eol || 'LF'))
    return
  }
  const size = Number($('#tabSize').value)
  const text = documentValue(t)
  const range = $('#spaceScope').value === 'indent' ? /^[ \t]+/gm : /[ \t]+/g
  const unit = ' '.repeat(size)
  const result = text.replace(range, (run) =>
    space === 'tabs' ? run.replaceAll(unit, '\t') : run.replaceAll('\t', unit),
  )
  if (text === result) return notice('没有需要转换的空白符')
  if (usesSource(t)) {
    t.sourceView.replaceMatches({ from: 0, to: text.length, insert: result })
    t.sourceView.focus()
  } else {
    const top = t.scroll.scrollTop
    project(t, result, false)
    t.scroll.scrollTop = top
    dirty(t)
  }
}

const syntaxStatus = $('#syntaxStatus')
const pretty = $('#pretty')
const syntaxOf = (t) => t.syntaxMode || t.language
let syntaxTimer
function updateSyntax(t) {
  clearTimeout(syntaxTimer)
  const active = !t.pages && ['json', 'yaml', 'xml'].includes(syntaxOf(t))
  $('#textToolbar').hidden = !t.language || !cfg.textTools || t.reading
  $('#compact').hidden = !active || syntaxOf(t) !== 'json'
  $('#validate').hidden = pretty.hidden = syntaxStatus.hidden = !active
  pretty.disabled = t.reading
  if (!active) return
  syntaxStatus.textContent = '检查语法'
  syntaxStatus.title = '检查语法'
  syntaxStatus.classList.remove('error')
  if (!t.composing)
    syntaxTimer = setTimeout(() => {
      if (t === current && t.sourceView?.text().trim()) checkSyntax(t)
    }, 400)
}
function checkSyntax(t, jump = false) {
  clearTimeout(syntaxTimer)
  const error = SourceEditor.validate(syntaxOf(t), t.sourceView.text())
  syntaxStatus.classList.toggle('error', !!error)
  syntaxStatus.textContent = error
    ? '第 ' + error.line + ' 行，第 ' + error.column + ' 列 · ' + error.message
    : '语法正确'
  syntaxStatus.title = error
    ? syntaxStatus.textContent + ' · 点击定位'
    : '重新检查语法'
  if (jump && error) {
    t.sourceView.jumpToError(error.pos)
    notice(syntaxStatus.textContent)
  }
  return !error
}
syntaxStatus.onclick = () => checkSyntax(current, true)
$('#validate').onclick = () => {
  if (checkSyntax(current, true)) notice('语法正确')
}
$('#textToolbar').onmousedown = (event) => event.preventDefault()
$('#textToolbar').onclick = (event) => {
  const action = event.target.closest('button')?.dataset.action
  if (action && current.language && !current.reading && !current.composing)
    current.sourceView.textCommand(action)
}
pretty.onclick = () => formatDocument(false)
$('#compact').onclick = () => formatDocument(true)
async function formatDocument(compact) {
  const t = current,
    view = t.sourceView,
    language = syntaxOf(t)
  if (!view || t.reading || t.composing || !checkSyntax(t, true)) return
  const text = view.text()
  if (!text.trim()) return
  try {
    const result = await SourceEditor.beautify(language, text, compact)
    if (
      current !== t ||
      view !== t.sourceView ||
      language !== syntaxOf(t) ||
      t.reading ||
      t.composing ||
      text !== view.text()
    )
      return
    if (result === text) return notice('文档已完成格式化')
    if (SourceEditor.validate(language, result))
      return notice('格式化结果未通过语法检查，已保留原文')
    view.replaceMatches({ from: 0, to: text.length, insert: result })
    view.focus()
  } catch (error) {
    notice('格式化失败，已保留原文。' + error.message)
  }
}

function reflectText(t) {
  updateSyntax(t)
  const active = !!t.language
  document.body.classList.toggle('textActive', active)
  $('#paging').hidden = !t.pages
  $('#whitespace').hidden = !hasDocument(t)
  languageBox.hidden = !hasDocument(t) || (!!t.path && !active)
  if (!hasDocument(t)) return
  markdownOption.hidden = markdownOption.disabled = !!t.path
  languageBox.title = t.path
    ? '语法高亮 · 仅当前标签'
    : '文件格式 · 同步更改草稿后缀'
  languageBox.setAttribute('aria-label', t.path ? '语法高亮' : '文件格式')
  languageBox.value = t.syntaxMode || t.language || 'md'
  reflectIndent(documentValue(t))
  $('#encoding').textContent =
    (t.encoding || 'UTF-8') + ' · ' + (t.targetEol || t.eol || 'LF')
  if (t.pages) {
    $('#pageNumber').value = t.page + 1
    $('#pageNumber').max = t.pages
    $('#pageTotal').textContent = '/ ' + t.pages
    $('#prevPage').disabled = t.page === 0
    $('#nextPage').disabled = t.page === t.pages - 1
  }
}
function mountText(t, mode) {
  t.pane.classList.add('textFile')
  t.reading = !!t.pages || mode === 'reading'
  t.mode = t.reading ? 'reading' : 'source'
  t.pane.dataset.mode = t.mode
  const text = normalizeText(t.text)
  t.savedText = t.draft ? '' : text
  t.dirty = !!t.draft
  ensureSource(t, text)
  t.scroll = t.sourceView.scroll
}
function textMode(t, mode, focus) {
  if (t.pages || !['source', 'reading'].includes(mode)) return
  if (t.review && mode !== 'reading') endReview(t)
  t.mode = t.pane.dataset.mode = mode
  t.reading = mode === 'reading'
  t.sourceView.setReadonly(t.reading)
  if (t === current) {
    reflectMode(t)
    if (focus) t.sourceView.focus()
    if (document.body.classList.contains('fullscreen'))
      notice(t.reading ? '阅读' : '源码')
  }
  schedule()
}
async function turnPage(step) {
  const t = current,
    index = t.page + step
  if (!t.pages || t.loadingPage || index < 0 || index >= t.pages) return
  t.loadingPage = true
  try {
    const text = await call('readPage', t.path, index)
    if (current !== t) return
    const searching = !findBar.hidden
    hideFind()
    t.page = index
    t.text = text
    t.eol = text.includes('\r\n') ? 'CRLF' : text.includes('\r') ? 'CR' : 'LF'
    t.sourceView.destroy()
    t.sourceView = null
    mountText(t, 'reading')
    if (t.review) loadReview(t, t.review.revision)
    reflectText(t)
    count()
    schedule()
    if (searching) openFind()
  } catch (e) {
    notice(e)
  } finally {
    if (t === current) $('#pageNumber').value = t.page + 1
    t.loadingPage = false
  }
}
$('#prevPage').onclick = () => turnPage(-1)
$('#nextPage').onclick = () => turnPage(1)

$('#pageNumber').onkeydown = (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    const input = e.currentTarget
    const page = input.valueAsNumber
    if (Number.isInteger(page) && page >= 1 && page <= current.pages)
      turnPage(page - current.page - 1)
    else input.value = current.page + 1
    input.blur()
  }
}
$('#pageNumber').onblur = (e) => {
  if (current.pages) e.target.value = current.page + 1
}
