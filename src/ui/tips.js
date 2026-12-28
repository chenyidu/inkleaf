// Status tips only advertise actions with discovery or memorization cost.
const statusTips = (() => {
  const tip = $('#statusTip'),
    footer = $('footer')
  const catalog = {
    ask: ['ask', '唤起 AI'],
    modes: ['modes', '切换编辑模式'],
    create: ['create', '创建版本'],
    compare: ['compare', '版本对比'],
    next: ['next', '加选下一个相同内容'],
    annotate: ['annotate', '添加批注或高亮'],
    selected: ['ask', '复制选区到剪贴板并打开 AI'],
    cursors: [null, '添加光标', 'Alt+单击'],
    templates: ['templates', '插入图表或公式模板'],
    images: [null, '在设置中更改粘贴图片保存位置'],
    format: ['format', '格式化文档'],
    links: [null, '检查失效链接、管理图片', '右键'],
    spaces: [null, '显示不可见字符', '右键'],
    exit: ['compare', '退出版本对比'],
    backups: [null, '批量清理备份', '设置 → 本地备份'],
  }
  let frame,
    cycle,
    index = 0,
    timer,
    active
  function candidates(t) {
    if (
      !cfg.tips ||
      !hasDocument(t) ||
      !findBar.hidden ||
      document.activeElement.closest('#claudePanel,aside,dialog,#globalPanel')
    )
      return []
    if (t.review)
      return [
        'exit',
        t.review.options.some(([id]) => id.endsWith('.snap')) && 'backups',
      ]
    const edit = !t.reading && !t.pages,
      ai = !t.pages
    const saved = !!t.path
    const preview =
      t.mode === 'split' && t.body?.contains(getSelection().anchorNode)
    if (guide.hasSelection(t))
      return [
        edit && !preview && 'next',
        !t.pages && 'annotate',
        ai && 'selected',
      ]
    if (t.pages) return [saved && 'compare', saved && 'create']
    if (!edit)
      return [
        !t.language && 'modes',
        saved && 'compare',
        saved && 'create',
        saved && !t.language && 'links',
      ]
    if (t.language)
      return [!pretty.hidden && 'format', ai && 'ask', 'cursors', 'spaces']
    if (cfg.tools) return [ai && 'ask', 'templates', saved ? 'images' : 'modes']
    if (usesSource(t))
      return [
        ai && 'ask',
        'cursors',
        t.mode === 'split' ? 'templates' : 'spaces',
      ]
    return [ai && 'ask', 'modes', saved ? 'create' : 'templates']
  }
  function paint() {
    frame = 0
    const options = candidates(current).filter(Boolean).slice(0, 3)
    const scene = options.join('/') + '-' + current?.id
    if (scene !== cycle) {
      cycle = scene
      index = 0
      clearInterval(timer)
      if (options.length > 1)
        timer = setInterval(() => {
          if (tip.matches(':hover') || $('dialog[open]')) return
          index = (index + 1) % options.length
          scheduleTip()
        }, 6000)
    }
    const id = options[index]
    if (!id) {
      if (tip.hidden) return
      tip.hidden = true
      active = null
      tip.replaceChildren()
      return
    }
    if (tip.hidden) tip.hidden = false
    const [command, label, gesture] = catalog[id],
      key = command ? actionKey(command) : gesture
    if (active !== id || tip.dataset.key !== (key || '')) {
      active = id
      tip.dataset.key = key || ''
      tip.replaceChildren()
      if (key) el('kbd', tip, '', key)
      tip.append(label)
      tip.animate([{ opacity: 0 }, { opacity: 1 }], 160)
    }
  }
  // ResizeObserver runs after layout and includes the new text dimensions.
  // Measuring here avoids a forced reflow on each selection or mode change.
  function placeTip() {
    if (tip.hidden) return
    const box = footer.getBoundingClientRect(),
      half = tip.offsetWidth / 2
    const right = [...footer.children].find((n) => n !== tip && n.offsetWidth)
    const min = box.left + 12 + half,
      max = (right?.getBoundingClientRect().left ?? box.right) - half - 12
    tip.style.visibility = max >= min ? 'visible' : 'hidden'
    tip.style.left =
      Math.min(max, Math.max(min, innerWidth / 2)) - box.left + 'px'
  }
  function scheduleTip() {
    if (!frame) frame = requestAnimationFrame(paint)
  }
  tip.onmousedown = (e) => e.preventDefault()
  tip.onclick = () => {
    if (active) {
      const id = catalog[active][0]
      guide.open(id ? actions.get(id).topic : active)
    }
  }
  const size = new ResizeObserver(placeTip)
  for (const n of [footer, ...footer.children]) size.observe(n)
  const state = new MutationObserver(scheduleTip)
  for (const n of [$('#find'), $('#pretty'), document.body])
    state.observe(n, { attributeFilter: ['hidden', 'disabled', 'class'] })
  for (const event of [
    'selectionchange',
    'focusin',
    'focusout',
    'pointerup',
    'keyup',
    'input',
    'close',
  ])
    document.addEventListener(event, scheduleTip, true)
  window.addEventListener('resize', scheduleTip)
  window.addEventListener('document-mode', scheduleTip)
  return scheduleTip
})()

// Never attach UI text to editable content. Controls with native titles keep them.
;(() => {
  const hint = $('#inkHint')
  let timer, anchor
  function hide() {
    clearTimeout(timer)
    anchor = null
    hint.hidden = true
  }
  function message(node) {
    if (node.id === 'readingProgress') {
      const chapter = $('#outlineToggle').dataset.chapter
      return node.dataset.hint && (chapter ? '当前章节 ' + chapter + '\n' : '') + node.dataset.hint
    }
    if (node.matches('a[href]'))
      return current.reading || current.mode === 'split'
        ? node.getAttribute('href')
        : '单击编辑链接，Ctrl+单击打开'
    if (node.matches('.language-mermaid svg') && current.reading)
      return '单击放大查看图表'
    if (node.matches('.history') && panel === 3) return '拖动排序或移动分组'
  }
  document.addEventListener('pointerover', (e) => {
    const target = e.target.closest?.(
      '#work .vditor-reset a[href],#work .language-mermaid svg,section .history,#readingProgress',
    )
    if (target === anchor) return
    hide()
    if (!target || !message(target) || $('dialog[open]')) return
    anchor = target
    const { clientX: x, clientY: y } = e
    timer = setTimeout(
      () => {
        if (
          !target.isConnected ||
          !target.matches(':hover') ||
          !message(target)
        )
          return
        hint.textContent = message(target)
        hint.hidden = false
        if (target.id === 'readingProgress') {
          const rect = target.getBoundingClientRect()
          hint.style.left = Math.min(innerWidth - hint.offsetWidth - 6, rect.right + 8) + 'px'
          hint.style.top = Math.max(6, Math.min(rect.top, innerHeight - hint.offsetHeight - 6)) + 'px'
          return
        }
        hint.style.left =
          Math.max(6, Math.min(x + 10, innerWidth - hint.offsetWidth - 6)) +
          'px'
        hint.style.top =
          (y + 24 + hint.offsetHeight < innerHeight
            ? y + 20
            : y - hint.offsetHeight - 8) + 'px'
      },
      target.id === 'readingProgress' ? 400 : 500,
    )
  })
  document.addEventListener('pointerout', (e) => {
    if (anchor?.id === 'readingProgress' && !anchor.contains(e.relatedTarget))
      hide()
  })
  for (const event of ['scroll', 'pointerdown', 'keydown', 'mouseleave'])
    document.addEventListener(event, hide, event === 'scroll')
  window.addEventListener('document-mode', hide)
  window.addEventListener('blur', hide)
})()
