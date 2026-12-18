// Plain and structured documents use one CodeMirror view in both modes.
const textLanguages = {
  plain: 'TXT',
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
const markdownOption = new Option('MD', 'md')
languageBox.add(markdownOption)
for (const [value, label] of Object.entries(textLanguages))
  languageBox.add(new Option(label, value))

function draftFormat(t, language) {
  const name = t.name.replace(/\.[^.]+$/, '') + '.' + extensionFor(language)
  const defaults =
    !t.indentChosen && !(hasDocument(t) ? documentValue(t) : t.text)
      ? indentSettings({ language })
      : {}
  return { name, language, ...defaults, syntaxMode: undefined }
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
        if (current === t) languageBox.disabled = false
      }
    } else if (language) {
      Object.assign(t, format)
      t.sourceView.setLanguage(language)
      applyIndent(t)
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

const encodingBox = $('#encoding')
const encodingDialog = $('#encodingDialog')
const saveEncoding = $('#saveEncoding')
let encodingTab
const eolBox = $('#eol')
const indentBox = $('#whitespace')
const spaces = $('#spaces')
let spacingTab

function indentSettings({ text = '', language, indent, tabSize }) {
  const width = Number(tabSize ?? indent)
  if (Number.isInteger(width) && width >= 1 && width <= 32)
    return { indent: indent === 'tab' ? 'tab' : 'space', tabSize: width }
  const tabs = indent === 'tab' || /^\t/m.test(text)
  const fallback = !tabs && ['json', 'xml', 'yaml'].includes(language) ? 2 : 4
  let min = Infinity
  for (const match of text.matchAll(/^( {1,32})[^ \t\r\n]/gm)) {
    min = Math.min(min, match[1].length)
    if (min === 1) break
  }
  return {
    indent: tabs ? 'tab' : 'space',
    tabSize: min === Infinity ? fallback : min,
  }
}
function indentString(t) {
  return t.indent === 'tab' ? '\t' : ' '.repeat(t.tabSize)
}
function applyIndent(t) {
  const unit = indentString(t)
  t.pane.style.setProperty('--tab-width', t.tabSize)
  if (t.editor) t.editor.vditor.options.tab = unit
  t.sourceView?.setIndent(unit, t.tabSize)
}
function reflectEncoding(t) {
  const locked = !t.path || !!t.pages || t.dirty
  for (const option of encodingBox.querySelectorAll('[value^="open:"]'))
    option.disabled =
      locked && (t.reading || !!t.pages || option.value === 'open:auto')
  encodingBox.querySelector('[value="more"]').disabled = !!t.reading
  encodingBox.disabled = !!t.reading && locked
  encodingBox.options[0].textContent = t.targetEncoding || t.encoding || 'UTF-8'
  encodingBox.selectedIndex = 0
}
$('#cancelEncoding').onclick = () => encodingDialog.close()
$('#encodingForm').onsubmit = (event) => {
  event.preventDefault()
  const t = current
  encodingDialog.close()
  if (
    t !== encodingTab ||
    !hasDocument(t) ||
    t.reading ||
    t.composing ||
    t.saving
  )
    return
  const value = saveEncoding.value
  t.targetEncoding = value === (t.encoding || 'UTF-8') ? undefined : value
  dirty(t)
  reflectEncoding(t)
  if (usesSource(t)) t.sourceView.focus()
  else t.editor.focus()
}
encodingDialog.onclose = () => {
  // A queued close event can arrive after the next dialog opens.
  if (!encodingDialog.open) encodingTab = null
}
function eolMarker(t) {
  const eol = t?.targetEol || t?.eol || 'LF'
  return eol === '混合换行' ? '↵' : eol
}
function reflectFileOptions(t) {
  for (const control of [encodingBox, eolBox, indentBox]) {
    control.hidden = !hasDocument(t)
    control.disabled = !!t.reading
  }
  if (!hasDocument(t)) return
  reflectEncoding(t)
  $('#mixedEol').hidden = t.eol !== '混合换行'
  eolBox.value = t.targetEol || t.eol || 'LF'
  t.pane.style.setProperty('--eol-marker', JSON.stringify(eolMarker(t)))
  indentBox.options[0].textContent = t.indent + ':' + t.tabSize
  indentBox.value = 'current'
}
// Let the picker finish handling the option click before enabling light dismiss.
function showStatusDialog(dialog, t) {
  requestAnimationFrame(() => {
    if (t === current && hasDocument(t) && !t.reading && !dialog.open) {
      if (dialog === encodingDialog) encodingTab = t
      dialog.showModal()
    }
  })
}
function changeFileOption(event) {
  const t = current
  const control = event.target
  const value = control.value
  if (!hasDocument(t) || t.pages || t.composing || t.saving)
    return reflectFileOptions(t)
  if (control === encodingBox) {
    reflectEncoding(t)
    const reopen = value.startsWith('open:') && value.slice(5)
    if (reopen && t.path && !modified(t)) {
      reloadDisk(t, reopen)
    } else if (
      !t.reading &&
      (value === 'more' || (reopen && reopen !== 'auto'))
    ) {
      const reason = $('#encodingReason')
      reason.hidden = !reopen
      reason.textContent = !reopen
        ? ''
        : t.path
          ? '有未保存的修改，无法重新打开。可更改保存编码。'
          : '草稿尚未保存，可设置首次保存的编码。'
      saveEncoding.value = reopen || encodingBox.value
      showStatusDialog(encodingDialog, t)
    }
    return
  }
  if (t.reading) return reflectFileOptions(t)
  if (control === indentBox) {
    if (value === 'more') {
      indentBox.value = 'current'
      spacingTab = t
      $('#spaceScope').value = 'indent'
      $('#tabSize').value = t.tabSize
      showStatusDialog(spaces, t)
      return
    }
    if (value === 'tab' || value === 'space') setIndent(t, value, t.tabSize)
    return
  }
  t.targetEol = value === (t.eol || 'LF') ? undefined : value
  dirty(t)
  reflectFileOptions(t)
  queueWhitespace()
  if (usesSource(t)) t.sourceView.focus()
  else t.editor.focus()
}
for (const control of [encodingBox, eolBox, indentBox])
  control.onchange = changeFileOption

$('#tabWidthForm').onsubmit = (event) => {
  event.preventDefault()
  finishSpacing()
}
spaces.onclick = (event) => {
  const space = event.target.closest('[data-space]')?.dataset.space
  if (space) finishSpacing(space === 'tabs' ? 'tab' : 'space')
}
function finishSpacing(indent) {
  if (!$('#tabSize').reportValidity()) return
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
  setIndent(t, indent || t.indent, $('#tabSize').valueAsNumber, !!indent)
}
function setIndent(t, indent, width, explicit = false) {
  const unit = ' '.repeat(width)
  if (explicit) {
    const range = $('#spaceScope').value === 'indent' ? /^[ \t]+/gm : /[ \t]+/g
    convertWhitespace(t, range, (run) =>
      indent === 'tab'
        ? run.replaceAll(unit, '\t')
        : run.replaceAll('\t', unit),
    )
  } else if (
    t.language !== 'tsv' &&
    (indent !== t.indent || (indent === 'space' && width !== t.tabSize))
  ) {
    // A leading tab can be an empty TSV field. Only explicit conversion may change it.
    const old = ' '.repeat(t.tabSize)
    convertWhitespace(t, /^[ \t]+/gm, (run) => {
      if (indent === 'tab') return run.replaceAll(old, '\t')
      if (t.indent === 'tab') return run.replaceAll('\t', unit)
      return run.replaceAll(old, unit)
    })
  }
  t.indentChosen = true
  t.indent = indent
  t.tabSize = width
  applyIndent(t)
  reflectFileOptions(t)
  schedule()
  if (usesSource(t)) t.sourceView.focus()
  else t.editor.focus()
}
function convertWhitespace(t, range, convert) {
  const text = documentValue(t)
  const result = text.replace(range, convert)
  if (text === result) return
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
    const unit = indentString(t)
    const result = await SourceEditor.beautify(language, text, compact, unit)
    if (
      current !== t ||
      view !== t.sourceView ||
      language !== syntaxOf(t) ||
      unit !== indentString(t) ||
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
  reflectFileOptions(t)
  languageBox.hidden = !hasDocument(t)
  languageBox.disabled = !!t.path && !active
  if (!hasDocument(t)) return
  markdownOption.hidden = markdownOption.disabled = !!t.path && active
  languageBox.title = languageBox.disabled
    ? 'Markdown'
    : t.path
      ? '语法高亮 · 仅当前标签'
      : '文件格式 · 同步更改草稿后缀'
  languageBox.setAttribute(
    'aria-label',
    t.path && active ? '语法高亮' : '文件格式',
  )
  languageBox.value = t.syntaxMode || t.language || 'md'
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
  t.dirty = t.draft != null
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
