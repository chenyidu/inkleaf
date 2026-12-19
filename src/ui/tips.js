// Use a single catalog for contextual hints and the help dialog.
const statusTips = (() => {
  const footer = $('footer'),
    tip = $('#statusTip')
  const review = $('#aiReview'),
    accept = $('#aiAccept')
  let frame, previous, hovered
  const catalog = {
    create: ['创建本地版本', '[Ctrl+Shift+D] 创建版本'],
    compare: ['文件历史', '[Ctrl+D] 版本对比'],
    exit: ['版本对比', '[Ctrl+D] 退出版本对比'],
    changes: ['定位差异', '[F7] 下一处 · [Shift+F7] 上一处'],
    pending: ['恢复内容', '[Ctrl+Z] 撤销 · [Ctrl+D] 确认并退出'],
    saveRestore: ['保存恢复结果', '[Ctrl+S] 确认并保存'],
    conflict: ['外部修改', '文件已在外部更改 · 自动保存已暂停'],
    editor: ['编辑正文', '[Alt+Q] 唤起 AI'],
    selected: ['选中文字', '[Alt+Q] AI 处理选中内容'],
    repeat: ['重复选区指令', '[Alt+Shift+Q] 复用上次指令'],
    reading: ['阅读模式', '[Ctrl+E] 切换编辑模式'],
    link: ['编辑链接', '[Ctrl+单击] 打开链接'],
    open: ['预览链接', '[单击] 打开链接'],
    diagram: ['阅读图表', '[单击] 放大查看图表'],
    table: ['编辑表格', '[Tab] 切换单元格'],
    width: ['调整正文宽度', '[双击] 铺满或还原正文'],
    search: ['查找', '[Enter] 下一处 · [Shift+Enter] 上一处'],
    fileSearch: ['搜索文件名或路径', '[↑ ↓] 选择文件 · [Enter] 打开'],
    batchReplace: ['全局替换', '勾选匹配项，确认后替换'],
    replace: ['替换', '[Enter] 替换 · [Ctrl+Enter] 全部替换'],
    ai: ['AI 输入', '[@] 快捷指令 · [#] 引用 · [Shift+Enter] 换行'],
    files: ['选择引用', '[↑ ↓] 选择 · [→] 展开 · [←] 返回 · [Enter] 确定'],
    writing: ['生成中', '[Esc] 放弃'],
    review: ['改写预览', '[Tab] 接受 · [Esc] 放弃'],
  }
  function draw(parent, text) {
    for (const [i, part] of text.split(/\[([^\]]+)\]/).entries()) {
      if (i % 2) el('kbd', parent, '', part.trim())
      else if (part) parent.append(part)
    }
  }
  const dialog = $('#allTips')
  for (const [scene, text] of Object.values(catalog)) {
    const p = el('p', dialog.querySelector('div'))
    el('b', p, '', scene)
    draw(p, text)
  }
  tip.onmousedown = (e) => e.preventDefault()
  tip.onclick = () => dialog.showModal()
  function scene(t) {
    if (t?.external) return 'conflict'
    if (pendingRestore(t)) return 'pending'
    if (t?.review) return 'exit'
    const active = document.activeElement
    if (active.matches('#aiPrompt,#aiInlinePrompt')) return 'ai'
    if (active.id === 'query') return 'search'
    if (active.id === 'fileSearch') return 'fileSearch'
    if (active.id === 'replacement')
      return !active.value
        ? 'search'
        : multiFileFind()
          ? 'batchReplace'
          : 'replace'
    if (!hasDocument(t)) return
    if (!review.hidden) return accept.disabled ? 'writing' : 'review'
    if ($('#widthGrip').matches(':hover,:active')) return 'width'
    const overBody = hovered && t.body?.contains(hovered)
    if (overBody && hovered.closest('a[href]'))
      return t.reading || t.mode === 'split' ? 'open' : 'link'
    if (t.reading && overBody && hovered.closest('.language-mermaid > svg'))
      return 'diagram'
    const s = getSelection()
    const inside = t.body?.contains(s.anchorNode)
    if (
      (inside && !s.isCollapsed) ||
      (usesSource(t) &&
        !inside &&
        t.sourceView &&
        !t.sourceView.selection().empty)
    )
      return 'selected'
    if (t.pages) return
    if (t.reading) return 'reading'
    if (
      t.mode === 'edit' &&
      inside &&
      (s.anchorNode.parentElement?.closest('td,th') ||
        s.anchorNode.matches?.('td,th'))
    )
      return 'table'
    return 'editor'
  }
  let cycle = '',
    index = 0,
    timer
  function paint() {
    frame = 0
    const key = cfg.tips ? scene(current) : null
    const options = [key]
    if (
      (key === 'editor' || key === 'selected') &&
      current.path &&
      !current.reading
    )
      options.push('create', 'compare')
    if (key === 'reading' && current.path) options.push('compare')
    if (key === 'exit' && reviewCount(current.review)) options.push('changes')
    if (key === 'pending') options.push('saveRestore')
    const context = options.join(',') + '-' + current?.id
    if (context !== cycle) {
      cycle = context
      index = 0
      clearInterval(timer)
      if (options.length > 1)
        timer = setInterval(() => {
          if (tip.matches(':hover') || dialog.open) return
          index = (index + 1) % options.length
          scheduleTip()
        }, 6000)
    }
    const text =
      (key === 'pending' ? '已恢复 ' + current.batch.index + ' 处 · ' : '') +
      (catalog[options[index]]?.[1] || '')
    if (previous !== text) {
      previous = text
      tip.replaceChildren()
      draw(tip, text)
      tip.animate([{ opacity: 0 }, { opacity: 1 }], 180)
    }
    tip.hidden = !text
    if (!text) return
    const box = footer.getBoundingClientRect()
    const center = innerWidth / 2,
      half = tip.offsetWidth / 2
    // Keep the hint centered in the window even when sidebars are open.
    const right = Array.from(footer.children).find(
      (n) => n !== tip && n.offsetWidth,
    )
    const fits =
      center - half >= box.left + 12 &&
      (!right || right.getBoundingClientRect().left > center + half + 12)
    tip.style.visibility = fits ? 'visible' : 'hidden'
    tip.style.left = center - box.left + 'px'
  }
  function scheduleTip() {
    if (!frame) frame = requestAnimationFrame(paint)
  }
  const size = new ResizeObserver(scheduleTip)
  for (const node of [footer, ...footer.children]) size.observe(node)
  const changes = new MutationObserver(scheduleTip)
  for (const node of [review, accept, document.body])
    changes.observe(node, { attributeFilter: ['hidden', 'disabled', 'class'] })
  for (const event of [
    'selectionchange',
    'focusin',
    'focusout',
    'pointerup',
    'keyup',
    'input',
  ])
    document.addEventListener(event, scheduleTip, true)
  document.addEventListener(
    'pointerover',
    (e) => {
      hovered = e.target
      scheduleTip()
    },
    true,
  )
  document.addEventListener(
    'pointerout',
    () => {
      hovered = null
      scheduleTip()
    },
    true,
  )
  window.addEventListener('resize', scheduleTip)
  return scheduleTip
})()
