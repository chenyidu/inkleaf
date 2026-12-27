const library = $('#library')
const queryTemplate = $('#templateQuery')
const templateList = $('#templateList')
const mathStyle = $('#mathStyle')
let libraryTab,
  savedRange,
  selectedTemplate,
  mathCategory = false
const inlineMath = () => mathCategory && mathStyle.value === 'inline'
function openTemplates(math = mathCategory, referenceOnly = false) {
  if (current.language && !referenceOnly) return
  libraryTab = referenceOnly ? null : current
  const selection = getSelection()
  savedRange =
    selection.rangeCount &&
    current.body?.contains(selection.getRangeAt(0).commonAncestorContainer)
      ? selection.getRangeAt(0).cloneRange()
      : null
  library.returnValue = ''
  library.showModal()
  listTemplates(math)
  queryTemplate.focus()
}
// Keep the document selection until the picker can save the insertion range.
document.addEventListener(
  'mousedown',
  (e) => {
    if (
      e.target.closest(
        '#format, .vditor-toolbar [data-type="diagram"], .vditor-toolbar [data-type="equation"]',
      )
    )
      e.preventDefault()
  },
  true,
)
$('#hideLibrary').onclick = () => library.close()
library.onclose = () => {
  if (library.open) return
  clearTimeout(hoverTimer)
  if (
    library.returnValue !== 'insert' &&
    libraryTab === current &&
    current.mode === 'edit' &&
    savedRange &&
    current.body.contains(savedRange.commonAncestorContainer)
  ) {
    current.body.focus({ preventScroll: true })
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(savedRange)
  }
  savedRange = null
  libraryTab = null
}
let hoverTimer
function listTemplates(math, reset = true) {
  clearTimeout(hoverTimer)
  mathCategory = math
  if (reset) queryTemplate.value = ''
  $('#showCharts').classList.toggle('on', !math)
  $('#showMath').classList.toggle('on', math)
  mathStyle.hidden = !math
  const catalog = math ? formulas : diagrams
  queryTemplate.placeholder = '搜索 ' + catalog.length + ' 个模板或语法'
  const items = catalog.filter((item) =>
    item
      .flat(2)
      .join(' ')
      .toLowerCase()
      .includes(queryTemplate.value.trim().toLowerCase()),
  )
  templateList.replaceChildren()
  templateList.scrollTop = 0
  for (const item of items) {
    const btn = el('button', templateList, '', item[0])
    const preview = () => {
      clearTimeout(hoverTimer)
      if (!btn.classList.contains('on')) selectTemplate(item, btn)
    }
    // Opening, filtering or scrolling the list can fire pointerenter under
    // a stationary cursor. Only actual movement should change the preview.
    btn.onpointermove = () => {
      clearTimeout(hoverTimer)
      if (!btn.classList.contains('on')) hoverTimer = setTimeout(preview, 80)
    }
    btn.onpointerleave = () => clearTimeout(hoverTimer)
    btn.onfocus = preview
    btn.onclick = () => {
      preview()
      $('#insertTemplate').click()
    }
  }
  $('.libraryMain').hidden = !items.length
  if (items.length) selectTemplate(items[0], templateList.firstChild)
  else el('p', templateList, '', '未找到模板，试试其他关键词')
}
function selectTemplate(item, btn) {
  clearTimeout(hoverTimer)
  selectedTemplate = item
  const notes = $('#syntaxNotes')
  notes.replaceChildren()
  for (const [example, detail] of item[3]) {
    el('dt', notes, '', example)
    el('dd', notes, '', detail)
  }
  templateList.querySelector('.on')?.classList.remove('on')
  btn.classList.add('on')
  $('#templateTitle').textContent = item[0]
  $('#templateHelp').textContent = item[1]
  $('#templateDetail').scrollTop = 0
  const preview = $('#templatePreview')
  inkDiagrams.release(preview)
  preview.replaceChildren()
  const inline = inlineMath()
  const code = inline ? item[2].replaceAll('\n', ' ') : item[2]
  el(
    inline ? 'span' : 'div',
    preview,
    mathCategory ? 'language-math' : 'language-mermaid',
    code,
  )
  if (mathCategory)
    Vditor.mathRender(preview, { cdn, math: { engine: 'KaTeX' } })
  else Vditor.mermaidRender(preview, cdn, dark() ? 'dark' : 'classic')
  $('#templateCode').textContent = mathCategory
    ? inline
      ? '$' + code + '$'
      : '$$\n' + code + '\n$$'
    : '```mermaid\n' + code + '\n```'
  $('#templateTip').textContent = mathCategory
    ? '使用 KaTeX 支持的 LaTeX 语法。行内公式用一对 $ 包围，独立公式用两行 $$ 包围。花括号用来组合多个字符。'
    : '用三枚反引号包围代码，开头标注 mermaid。第一行指定图表类型，请保留示例中的大小写和缩进。'
  const t = libraryTab
  $('#insertTemplate').disabled = !t?.editor || !canStartEdit(t)
  if (!t) {
    $('#insertHint').textContent = '操作指引中可预览和复制模板'
    return
  }
  $('#insertHint').textContent = !t.editor
    ? '打开文档后可插入'
    : t.reading
      ? '插入时切换到即时模式'
      : !usesSource(t) && !savedRange
        ? '点击选项插入到文末'
        : '悬停预览，点击插入'
  $('#copyTemplate').textContent = '复制 Markdown'
}
$('#showCharts').onclick = () => listTemplates(false)
$('#showMath').onclick = () => listTemplates(true)
mathStyle.onchange = () =>
  selectTemplate(selectedTemplate, templateList.querySelector('.on'))
queryTemplate.oninput = () => listTemplates(mathCategory, false)
queryTemplate.onkeydown = (e) => {
  const btn = templateList.querySelector('.on')
  if (!btn || e.isComposing) return
  if (e.key === 'Enter') {
    e.preventDefault()
    $('#insertTemplate').click()
    return
  }
  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault()
    const next =
      e.key === 'ArrowDown'
        ? btn.nextElementSibling
        : btn.previousElementSibling
    if (!next) return
    next.focus({ preventScroll: true })
    queryTemplate.focus({ preventScroll: true })
    next.scrollIntoView({ block: 'nearest' })
  }
}
$('#copyTemplate').onclick = async () => {
  await call('copy', $('#templateCode').textContent)
  $('#copyTemplate').textContent = '已复制'
}
$('#insertTemplate').onclick = () => {
  const t = libraryTab,
    range = savedRange,
    md = $('#templateCode').textContent
  if (!t?.editor || !startEditing(t)) return
  library.close('insert')
  if (usesSource(t)) {
    t.sourceView.insertTemplate(md, inlineMath())
    return
  }
  t.body.focus({ preventScroll: true })
  const selection = getSelection()
  selection.removeAllRanges()
  if (range && t.body.contains(range.commonAncestorContainer))
    selection.addRange(range)
  else {
    const end = document.createRange()
    end.selectNodeContents(t.body)
    end.collapse(false)
    selection.addRange(end)
  }
  t.editor.insertMD(inlineMath() ? md : '\n\n' + md + '\n\n')
  dirty(t)
  setTimeout(() => renderInserted(t), 320)
}
