// The terminal owns message input. The editor only writes explicit copies.
readingNotes = aiNotes()
;(() => {
  const terminal = (window.inkAgent = claudePanel())
  const toggle = $('#aiToggle')
  function context() {
    const t = current
    if (!hasDocument(t) || t.review || t.pages) return
    const text = documentValue(t)
    const s = getSelection()
    if (
      usesSource(t) &&
      !(t.mode === 'split' && !s.isCollapsed && t.body.contains(s.anchorNode))
    ) {
      const { from, to } = t.sourceView.selection()
      if (from === to) return
      return { text, from, to, value: text.slice(from, to) }
    }
    if (
      s.isCollapsed ||
      !t.body?.contains(s.anchorNode) ||
      !t.body.contains(s.focusNode)
    )
      return
    const r = s.getRangeAt(0)
    const value = aiRangeMarkdown(t, r, text)
    if (!value) return
    let from = text.indexOf(value)
    if (from < 0 || from !== text.lastIndexOf(value)) {
      const top = (node, offset, end) => {
        if (node === t.body) return t.body.childNodes[offset - (end ? 1 : 0)]
        while (node && node.parentNode !== t.body) node = node.parentNode
        return node
      }
      const nodes = [...t.body.children],
        blocks = editorBlocks(text)
      const first = nodes.indexOf(top(r.startContainer, r.startOffset, false))
      const last = nodes.indexOf(top(r.endContainer, r.endOffset, true))
      if (first >= 0 && last >= first && nodes.length === blocks.length) {
        const lines = text.split('\n')
        const start = blocks[first].map[0],
          end = blocks[last].map[1]
        const chunk = lines.slice(start, end).join('\n')
        const at = chunk.indexOf(value)
        if (at >= 0 && at === chunk.lastIndexOf(value))
          from = lines.slice(0, start).join('\n').length + (start ? 1 : 0) + at
        else if (end === start + 1) return { value, lines: 'L' + (start + 1) }
        else from = -1
      } else from = noteSelection()?.item.origin?.at ?? -1
    }
    return { text, from, to: from + value.length, value }
  }
  function lines(snap) {
    if (snap.lines) return snap.lines
    const { text, from, to } = snap
    if (from < 0) return
    const start = text.slice(0, from).split('\n').length
    const end =
      start + text.slice(from, Math.max(from, to - 1)).split('\n').length - 1
    return 'L' + start + (start === end ? '' : '-L' + end)
  }
  async function copy(value, label) {
    try {
      await call('copy', value)
      notice('已复制' + label)
      terminal.focus()
    } catch {
      notice('无法写入剪贴板')
    }
  }
  $('#ccCopies').onmousedown = toggle.onmousedown = (e) => e.preventDefault()
  $('#ccFile').onclick = () =>
    current?.path ? copy(current.path, '文件路径') : notice('请先保存文件')
  $('#ccSelection').onclick = () => {
    const snap = context()
    if (!snap) return notice('请先选中正文')
    copy(snap.value, '选中文字')
  }
  $('#ccLines').onclick = () => {
    const snap = context()
    if (!snap) return notice('请先选中正文')
    const range = lines(snap)
    if (!range) return notice('无法准确定位，请切到源码模式选择')
    copy((current.path ? current.path + '#' : '') + range, '行号范围 ' + range)
  }
  for (const [id, name] of [
    ['ccReview', 'review'],
    ['ccWriting', 'writing'],
  ])
    $('#' + id).onclick = () => copy(terminal.command(name), '指令')
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.isComposing ||
        e.repeat ||
        $('dialog[open]') ||
        chord(e) !== actionKey('ask') ||
        (!current?.pane?.contains(e.target) && e.target !== document.body)
      )
        return
      e.preventDefault()
      e.stopImmediatePropagation()
      const snap = context()
      terminal.show()
      if (snap) copy(snap.value, '选中文字')
    },
    true,
  )
})()
