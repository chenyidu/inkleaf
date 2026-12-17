// Plain and structured documents use one CodeMirror view in both modes.
const textLanguages = {
  plain: '纯文本',
  log: '日志',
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
for (const [value, label] of Object.entries(textLanguages))
  languageBox.add(new Option(label, value))
languageBox.onchange = () => {
  if (!current.language) return
  current.syntaxMode = languageBox.value
  current.sourceView.setLanguage(current.syntaxMode)
  current.sourceView.focus()
  schedule()
}
$('#newText').onclick = () => create({ language: 'plain', text: '' })

function reflectText(t) {
  const active = !!t.language
  document.body.classList.toggle('textActive', active)
  for (const id of ['templates', 'format', 'compare'])
    $('#' + id).hidden = active
  $('#paging').hidden = !t.pages
  $('#encoding').hidden = languageBox.hidden = !active
  if (!active) return
  languageBox.value = t.syntaxMode || t.language
  $('#encoding').textContent = (t.encoding || 'UTF-8') + ' · ' + (t.eol || 'LF')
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
