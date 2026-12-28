const languageBox = $('#language')
const coreLanguages = {
  md: 'MD',
  json: 'JSON',
  yaml: 'YAML',
  xml: 'XML',
  plain: 'TXT',
}
const codeLabels = {
  javascript: 'JS',
  typescript: 'TS',
  cpp: 'C++',
  python: 'Python',
  shell: 'Shell',
  java: 'Java',
  go: 'Go',
  rust: 'Rust',
}
const languageLabel = (key) =>
  coreLanguages[key] || codeLabels[key] || key.toUpperCase()
function showLanguage(t) {
  languageBox.hidden = !hasDocument(t)
  if (languageBox.hidden) return
  const key = t.language || 'md'
  const detected = t.fileLanguage || 'md'
  const signature = t.path ? detected : 'draft'
  if (languageBox.dataset.list !== signature) {
    languageBox.replaceChildren()
    if (t.path) {
      languageBox.add(
        new Option('自动识别 · ' + languageLabel(detected), 'auto'),
      )
      if (!Object.hasOwn(coreLanguages, detected)) {
        const option = new Option(languageLabel(detected), detected)
        option.hidden = true
        languageBox.add(option)
      }
    }
    for (const [value, label] of Object.entries(coreLanguages))
      languageBox.add(new Option(label, value))
    languageBox.dataset.list = signature
  }
  languageBox.value = key
  languageBox.disabled = !!(t.switchingLanguage || t.pages || t.review)
  const ext =
    (t.path ? basename(t.path) : t.name).match(/\.[^.]+$/)?.[0] || '无'
  languageBox.title = t.pages
    ? '大文件分页只读'
    : t.path
      ? '编辑语言：' +
        languageLabel(key) +
        (t.languageOverride ? '' : '（自动识别）') +
        '\n文件扩展名：' +
        ext +
        '\n切换仅影响当前标签，不改文件名'
      : '文件格式 · 同步更改草稿后缀'
  languageBox.setAttribute('aria-label', t.path ? '编辑语言' : '文件格式')
}
function draftFormat(t, language) {
  const name = t.name.replace(/\.[^.]+$/, '') + '.' + extensionFor(language)
  const defaults =
    !t.indentChosen && !(hasDocument(t) ? documentValue(t) : t.text)
      ? indentSettings({ language })
      : {}
  return { name, language, ...defaults, syntaxMode: undefined }
}
async function changeEditor(t, format) {
  const text = documentValue(t)
  const { savedText, mode, language, name } = t
  const source = usesSource(t)
  if (!source) indexPreview(t, text, false)
  const position = readPosition(t, t.scroll)
  const selection = source ? t.sourceView.selection() : languageCaret(t, text)
  if (t.review) throw Error('请先退出版本对比')
  hideFind()
  if (!language) t.lastMarkdownMode = mode
  const next = t.reading
    ? 'reading'
    : format.language
      ? 'source'
      : t.lastMarkdownMode === 'reading'
        ? 'edit'
        : t.lastMarkdownMode || 'edit'
  t.switchingLanguage = languageBox.disabled = true
  clearTimeout(t.timer)
  try {
    try {
      await remount(t, format, text, next)
    } catch (error) {
      await remount(t, { language, name }, text, mode)
      throw error
    }
    if (!tabs.includes(t)) return
    if (usesSource(t)) {
      if (selection) t.sourceView.restoreSelection(selection)
      t.sourceView.refresh()
    } else {
      indexPreview(t, text)
      if (selection && current === t) languageCaret(t, text, selection)
    }
    t.position = position
    alignPosition(t)
    settlePosition(t)
  } finally {
    t.switchingLanguage = false
    t.savedText = savedText
    if (hasDocument(t)) {
      t.dirty = modified(t)
      if (t.dirty && cfg.auto && !t.external && !t.saveError)
        t.timer = setTimeout(() => flushAuto(t), 1000)
    }
  }
}
languageBox.onchange = async () => {
  const t = current
  if (
    !hasDocument(t) ||
    t.saving ||
    t.composing ||
    t.pages ||
    t.reloading ||
    t.switchingLanguage
  )
    return showLanguage(t)
  const value = languageBox.value
  const language =
    value === 'auto' ? t.fileLanguage : value === 'md' ? null : value
  const format = t.path ? { language } : draftFormat(t, language)
  try {
    if (!!t.language !== !!language) await changeEditor(t, format)
    else if (language) {
      t.sourceView.setLanguage(language)
      Object.assign(t, format)
      applyIndent(t)
    }
    t.languageOverride = !!t.path && language !== t.fileLanguage
  } catch (error) {
    notice(error)
  }
  drawTabs()
  if (current === t) {
    reflectMode(t)
    renderDocumentNav()
    count()
    if (!t.reading) {
      if (usesSource(t)) t.sourceView.focus()
      else t.body.focus({ preventScroll: true })
    }
  }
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

let spacingSelection
function indentState({ indent, spaceCount, tabCount, tabSize, indentChosen }) {
  return { indent, spaceCount, tabCount, tabSize, indentChosen }
}
function indentSettings({
  text = '',
  language,
  indent,
  tabSize,
  spaceCount,
  tabCount,
  indentChosen,
}) {
  const valid = (n) => Number.isInteger(n) && n >= 1 && n <= 32
  // Older sessions stored both the space count and tab display width in tabSize.
  const legacy = Number(tabSize ?? indent)
  const tabs =
    indent === 'tab' ||
    (indent !== 'space' && !valid(legacy) && /^\t/m.test(text))
  let count = valid(spaceCount) ? spaceCount : legacy
  if (!valid(count)) {
    let min = Infinity
    for (const match of text.matchAll(/^( {1,32})[^ \t\r\n]/gm)) {
      min = Math.min(min, match[1].length)
      if (min === 1) break
    }
    count =
      min !== Infinity
        ? min
        : ['json', 'xml', 'yaml'].includes(language)
          ? 2
          : 4
  }
  return {
    indent: tabs ? 'tab' : 'space',
    spaceCount: count,
    tabCount: valid(tabCount) ? tabCount : 1,
    tabSize: valid(legacy) ? legacy : 4,
    indentChosen: !!indentChosen,
  }
}
function indentString(t) {
  return t.indent === 'tab' ? '\t'.repeat(t.tabCount) : ' '.repeat(t.spaceCount)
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
      locked && (!canStartEdit(t) || option.value === 'open:auto')
  encodingBox.querySelector('[value="more"]').disabled = !canStartEdit(t)
  encodingBox.disabled = !canStartEdit(t)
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
    control.disabled = !canStartEdit(t)
  }
  if (!hasDocument(t)) return
  reflectEncoding(t)
  $('#mixedEol').hidden = t.eol !== '混合换行'
  eolBox.value = t.targetEol || t.eol || 'LF'
  t.pane.style.setProperty('--eol-marker', JSON.stringify(eolMarker(t)))
  indentBox.options[0].textContent = 'Tab:' + t.tabCount
  indentBox.options[1].textContent = 'Space:' + t.spaceCount
  indentBox.value = t.indent
}
// Let the picker finish handling the option click before enabling light dismiss.
function showStatusDialog(dialog, t) {
  requestAnimationFrame(() => {
    if (
      t === current &&
      hasDocument(t) &&
      (dialog === spaces || !t.reading) &&
      !dialog.open
    ) {
      if (dialog === encodingDialog) encodingTab = t
      // Bind the new operation in the same frame as showModal. A pending
      // close event from the previous use must not clear the new selection.
      if (dialog === spaces) prepareSpacing(t)
      dialog.showModal()
    }
  })
}
function changeFileOption(event) {
  const t = current
  const control = event.target
  const value = control.value
  if (!canStartEdit(t) || t.composing || t.saving) return reflectFileOptions(t)
  if (control === encodingBox) {
    reflectEncoding(t)
    const reopen = value.startsWith('open:') && value.slice(5)
    if (reopen && t.path && !modified(t)) {
      reloadDisk(t, reopen)
    } else if (
      (value === 'more' || (reopen && reopen !== 'auto')) &&
      startEditing(t)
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
  if (control === indentBox) {
    indentBox.value = t.indent
    if (value === 'more') showStatusDialog(spaces, t)
    else if (value === 'tab' || value === 'space')
      setIndent(t, { ...indentState(t), indent: value })
    return
  }
  if (!startEditing(t)) return reflectFileOptions(t)
  t.targetEol = value === (t.eol || 'LF') ? undefined : value
  dirty(t)
  reflectFileOptions(t)
  queueWhitespace()
  if (usesSource(t)) t.sourceView.focus()
  else t.editor.focus()
}
for (const control of [encodingBox, eolBox, indentBox])
  control.onchange = changeFileOption

const indentFields = ['spaceCount', 'tabCount', 'tabSize']
function prepareSpacing(t) {
  spacingTab = t
  const text = documentValue(t)
  const sel = author.selection(t, text)
  spacingSelection =
    sel.from >= 0 &&
    sel.to > sel.from &&
    text.slice(sel.from, sel.to) === sel.selected
      ? sel
      : null
  $('#spaceScope').options[1].disabled = !spacingSelection
  $('#spaceScope').value = 'indent'
  for (const key of indentFields) $('#' + key).value = t[key]
  positionSpacing()
}
// The save indicator and cursor coordinates resize as we edit. Sample the
// anchor only on open and window resize so the spinner stays under the pointer.
function positionSpacing() {
  const rect = indentBox.getBoundingClientRect()
  spaces.style.right =
    Math.max(4, Math.min(innerWidth - 320, innerWidth - rect.right)) + 'px'
  spaces.style.bottom = innerHeight - rect.top + 'px'
}
window.addEventListener('resize', () => {
  if (spaces.open) positionSpacing()
})
const spacingTimers = new WeakMap()
function applySpacingField(field) {
  clearTimeout(spacingTimers.get(field))
  const t = spacingTab
  if (!t || t !== current || !canStartEdit(t) || !field.validity.valid) return
  const key = field.id
  const value = field.valueAsNumber
  if (value === t[key]) return
  if (t.composing || t.switchingLanguage || t.saving) {
    field.value = t[key]
    return notice('请在编辑或保存完成后调整缩进')
  }
  setIndent(t, { ...indentState(t), [key]: value })
}
const spacingForm = $('#tabWidthForm')
spacingForm.oninput = ({ target }) => {
  clearTimeout(spacingTimers.get(target))
  // Native number spinners fire change for every step, even while held.
  // Let the control paint now and apply only the last value of a burst.
  if (target.id === spacingTab.indent + 'Count')
    spacingTimers.set(
      target,
      setTimeout(() => applySpacingField(target), 160),
    )
  else applySpacingField(target)
}
spacingForm.onfocusout = ({ target }) => {
  if (spaces.open) applySpacingField(target)
}
function flushSpacing() {
  for (const key of indentFields) applySpacingField($('#' + key))
}
spaces.onclose = () => {
  if (spaces.open) return
  flushSpacing()
  spacingSelection = spacingTab = null
}
function closeSpacing(event) {
  event.preventDefault()
  flushSpacing()
  spaces.close()
  if (spacingTab === current && canStartEdit(current)) focusSpacing(current)
}
spaces.oncancel = closeSpacing
spacingForm.onsubmit = closeSpacing
spaces.onclick = (event) => {
  const action = event.target.closest('[data-space]')?.dataset.space
  if (action) finishSpacing(action)
}
function finishSpacing(action) {
  if (!spacingForm.reportValidity()) return
  flushSpacing()
  const t = current
  const scope = $('#spaceScope').value
  const selection = spacingSelection
  spaces.close()
  if (t !== spacingTab || !canStartEdit(t) || t.composing || t.saving) return
  const text = documentValue(t)
  if (
    scope === 'selection' &&
    (!selection ||
      text.slice(selection.from, selection.to) !== selection.selected)
  )
    return notice('选区已变化，请重新选择')
  if (!startEditing(t)) return
  const blank = ' '.repeat(t.spaceCount)
  const tabs = '\t'.repeat(t.tabCount)
  const convert = (run) =>
    action === 'tabs'
      ? run.replaceAll(blank, tabs)
      : run.replaceAll(tabs, blank)
  const result =
    scope === 'selection'
      ? text.slice(0, selection.from) +
        convert(selection.selected) +
        text.slice(selection.to)
      : scope === 'all'
        ? convert(text)
        : text.replace(/^[ \t]+/gm, convert)
  if (result === text) notice('没有可转换的空白符')
  else {
    replaceSpacing(t, text, result)
    if (action === 'tabs' && t.language === 'yaml')
      notice('YAML 缩进应使用空格，请检查转换结果')
  }
  focusSpacing(t)
}
// The document owns the unit. Parsers only infer nesting, never preferences.
function fileIndentation(t, text, unit, explicit) {
  const old = indentString(t)
  const align = old[0] === ' ' && unit[0] === ' ' && unit.length > old.length
  const ordinary = (line) => {
    if (explicit) return line
    return line.replace(align ? /^ +(?=[^ \t])/ : /^[ \t]+(?=[^ \t])/, (run) =>
      align
        ? run.padEnd(Math.ceil(run.length / unit.length) * unit.length)
        : run.replaceAll(old, unit),
    )
  }
  if (t.language && t.language !== 'mdx') {
    if (['tsv', 'csv'].includes(t.language)) return text
    if (
      ['python', 'yaml', 'json', 'javascript', 'typescript', 'css'].includes(
        t.language,
      )
    )
      return SourceEditor.normalizeCodeIndent(text, t.language, unit) ?? text
    if (explicit) {
      if (t.language !== 'plain') return text
      const stack = [0]
      return text
        .split('\n')
        .map((line) => {
          if (!line.trim()) return line
          const prefix = line.match(/^[ \t]*/)[0]
          const width = prefix.replaceAll('\t', ' '.repeat(t.tabSize)).length
          while (stack.at(-1) > width) stack.pop()
          if (width > stack.at(-1)) stack.push(width)
          if (stack.length > 129) return line
          return unit.repeat(stack.length - 1) + line.slice(prefix.length)
        })
        .join('\n')
    }
    return text.split('\n').map(ordinary).join('\n')
  }
  const lines = text.split('\n')
  function tokensOf(value) {
    const tokens = []
    positionParser.block.parse(value, positionParser, {}, tokens)
    return tokens
  }
  const tokens = tokensOf(text)
  const lists = []
  for (const token of tokens) {
    if (!token.map || token.level !== 0) continue
    const [start, end] = token.map
    if (token.type === 'fence') {
      const language = token.info.trim().split(/\s/)[0].toLowerCase()
      // Only complete, unindented fences. Leave container indentation intact.
      if (
        !lines[start].startsWith(token.markup) ||
        end <= start + 1 ||
        !lines[end - 1].startsWith(token.markup)
      )
        continue
      const source = lines.slice(start + 1, end - 1).join('\n')
      const normalized = SourceEditor.normalizeCodeIndent(
        source,
        language,
        unit,
      )
      if (normalized != null && normalized !== source)
        normalized
          .split('\n')
          .forEach((line, i) => (lines[start + 1 + i] = line))
    } else if (
      token.type === 'bullet_list_open' ||
      token.type === 'ordered_list_open'
    ) {
      lists.push([start, end])
    } else if (!explicit && token.type === 'paragraph_open') {
      for (let i = start; i < end; i++) lines[i] = ordinary(lines[i])
    }
  }
  // A marker offset can change the Markdown parse (especially wide units).
  // Accept it only if items, continuations and nested blocks stay identical.
  for (const [start, end] of lists) {
    const before = lines.slice(start, end)
    const after = before.slice()
    const items = tokensOf(before.join('\n'))
    for (const item of items) {
      if (item.type !== 'list_item_open') continue
      const i = item.map[0]
      if (item.level > 255 || item.level % 2 === 0) continue
      after[i] = after[i].replace(/^[ \t]*/, unit.repeat((item.level - 1) / 2))
    }
    const shape = (nodes) =>
      JSON.stringify(nodes.map((n) => [n.type, n.map, n.content]))
    if (shape(items) === shape(tokensOf(after.join('\n'))))
      after.forEach((line, i) => (lines[start + i] = line))
  }
  return lines.join('\n')
}
function applyFileIndent(t, unit, explicit = false) {
  const text = documentValue(t)
  const result = fileIndentation(t, text, unit, explicit)
  if (result === text) return false
  if (!startEditing(t) || documentValue(t) !== text) return false
  if (usesSource(t)) {
    const changes = []
    const after = result.split('\n')
    let from = 0
    text.split('\n').forEach((line, i) => {
      if (line !== after[i]) {
        const length = line.match(/^[ \t]*/)[0].length
        changes.push({
          from,
          to: from + length,
          insert: after[i].match(/^[ \t]*/)[0],
        })
      }
      from += line.length + 1
    })
    t.sourceView.replaceIndent(changes)
    t.sourceView.lineAtTop()
  } else replaceSpacing(t, text, result)
  return true
}
$('#normalizeIndent').onclick = () => {
  if (!spacingForm.reportValidity()) return
  flushSpacing()
  const t = current
  spaces.close()
  if (t !== spacingTab || !canStartEdit(t) || t.saving || t.composing) return
  if (!applyFileIndent(t, indentString(t), true)) notice('没有可安全调整的缩进')
  focusSpacing(t)
}
function setIndent(t, next) {
  const old = indentString(t)
  const unit = indentString(next)
  if (old !== unit && t.language !== 'tsv') {
    if (!startEditing(t)) return reflectFileOptions(t)
    applyFileIndent(t, unit)
  }
  if (next.indent === 'tab' && t.language === 'yaml' && old !== unit)
    notice('YAML 不支持 Tab 缩进，已保留原文')
  const refresh = old !== unit || t.tabSize !== next.tabSize
  Object.assign(t, next, { indentChosen: true })
  if (refresh) {
    applyIndent(t)
    // Flush CodeMirror's pending layout before the next paint. Otherwise
    // the old pixel offset is visible for a frame before the anchor settles.
    if (usesSource(t)) t.sourceView.lineAtTop()
  }
  reflectFileOptions(t)
  schedule()
  focusSpacing(t)
}
function focusSpacing(t) {
  if (t.reading || spaces.open) return
  if (usesSource(t)) t.sourceView.focus()
  else t.editor.focus()
}
// Re-indenting a list can replace its entire DOM with a code block. Bound
// diff refinement for this snapshot only. A coarse patch is still reversible.
function snapshotSpacing(v) {
  const diff = v.undo.dmp
  const timeout = diff.Diff_Timeout
  try {
    diff.Diff_Timeout = 0.016
    v.undo.addToUndoStack(v)
  } finally {
    diff.Diff_Timeout = timeout
  }
}
function replaceSpacing(t, text, result) {
  if (usesSource(t)) {
    t.sourceView.replaceMatches({ from: 0, to: text.length, insert: result })
  } else {
    t.inline?.finish()
    if (t.body.scrollTop > 0) indexPreview(t, text, false)
    const anchor = readPosition(t, t.body)
    const v = t.editor.vditor
    snapshotSpacing(v)
    const rendered = t.editor.getValue()
    project(t, result, false)
    // We snapshot synchronously. The delayed snapshot would record syntax
    // highlighting as a second undo step, with another expensive HTML diff.
    clearTimeout(v.wysiwyg.afterRenderTimeoutId)
    t.undoProjection = { rendered, text }
    snapshotSpacing(v)
    t.position = anchor
    indexPreview(t, result)
    restorePreviewPosition(t, anchor)
    dirty(t)
  }
}

const syntaxStatus = $('#syntaxStatus')
const pretty = $('#pretty')
const syntaxOf = (t) => t.language
let syntaxTimer
function updateSyntax(t) {
  clearTimeout(syntaxTimer)
  const active = !t.pages && ['json', 'yaml', 'xml'].includes(syntaxOf(t))
  $('#textToolbar').hidden = !t.language || !cfg.textTools || t.reading
  $('#compact').hidden = !active || syntaxOf(t) !== 'json'
  $('#validate').hidden = pretty.hidden = syntaxStatus.hidden = !active
  pretty.disabled = !canStartEdit(t)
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
  if (!view || !startEditing(t) || !checkSyntax(t, true)) return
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
  documentScroll()
  updateSyntax(t)
  const active = !!t.language
  document.body.classList.toggle('textActive', active)
  $('#paging').hidden = !t.pages
  reflectFileOptions(t)
  showLanguage(t)
  if (!hasDocument(t)) return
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
  t.windowPages = t.pages ? [{ index: t.page, text }] : null
  t.lastScrollTop = 0
  ensureSource(t, text)
  t.scroll = t.sourceView.scroll
}
function textMode(t, mode, focus) {
  if (t.pages || !['source', 'reading'].includes(mode)) return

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
function pageScrollTop(t) {
  const top = t.scroll?.scrollTop || 0
  if (!t.pages || !t.windowPages?.length) return top
  let offset = 0
  for (const p of t.windowPages) {
    if (p.index === t.page) break
    offset += p.text.length
  }
  return Math.max(0, top - (offset ? t.sourceView.heightAt(offset) : 0))
}
// Search and historical comparisons use one exact disk page.
function isolatePage(t) {
  if (!t?.pages || !t.windowPages) return
  const pages = t.windowPages
  if (pages.length === 1) {
    t.windowPages = pages.slice()
    return
  }
  const top = pageScrollTop(t)
  t.text = pages.find((p) => p.index === t.page).text
  mountText(t, 'reading')
  t.restoreTop = top
  restoreScroll(t)
  count()
}
function scrollLargeFile(t, direction = 0) {
  if (
    t !== current ||
    !t.pages ||
    t.review ||
    t.external ||
    !findBar.hidden ||
    !t.windowPages
  )
    return
  const scroller = t.scroll
  const dir = direction || Math.sign(scroller.scrollTop - t.lastScrollTop)
  t.lastScrollTop = scroller.scrollTop
  if (t.loadingPage || t.reloading || !dir) return
  const pages = t.windowPages,
    source = t.sourceView
  let pos = source.visibleOffset()
  if (
    scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 1 &&
    pages.at(-1).index === t.pages - 1
  )
    pos = source.text().length
  for (const page of pages) {
    if (pos < page.text.length || page === pages.at(-1)) {
      if (page.index !== t.page) {
        t.page = page.index
        t.text = page.text
        if (document.activeElement !== $('#pageNumber'))
          $('#pageNumber').value = t.page + 1
        $('#prevPage').disabled = !t.page
        $('#nextPage').disabled = t.page === t.pages - 1
        schedule()
      }
      break
    }
    pos -= page.text.length
  }
  const forward = dir > 0
  const gap = forward
    ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
    : scroller.scrollTop
  if (gap > scroller.clientHeight * 2) return
  const index = forward ? pages.at(-1).index + 1 : pages[0].index - 1
  if (index < 0 || index >= t.pages) return
  const selected = source.selection()
  if (
    pages.length === 3 &&
    !selected.empty &&
    (forward
      ? selected.from < pages[0].text.length
      : selected.to > source.text().length - pages.at(-1).text.length)
  )
    return
  t.loadingPage = true
  call('readPage', t.path, index)
    .then((raw) => {
      if (
        t !== current ||
        t.windowPages !== pages ||
        source !== t.sourceView ||
        t.reloading ||
        t.review ||
        t.external ||
        !findBar.hidden
      )
        return
      const text = normalizeText(raw),
        end = source.text().length
      const changes = []
      if (forward) {
        if (pages.length === 3)
          changes.push({ from: 0, to: pages[0].text.length })
        changes.push({ from: end, to: end, insert: text })
      } else {
        changes.push({ from: 0, to: 0, insert: text })
        if (pages.length === 3)
          changes.push({ from: end - pages.at(-1).text.length, to: end })
      }
      source.shiftWindow(changes)
      t.windowPages = forward
        ? [...pages.slice(-2), { index, text }]
        : [{ index, text }, ...pages.slice(0, 2)]
      count()
    })
    .catch((error) => {
      if (current === t) notice(error.message)
    })
    .finally(() => {
      t.loadingPage = false
    })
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
