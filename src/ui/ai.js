;(function () {
  const panel = $('#aiPanel'),
    provider = $('#aiProvider'),
    selectionSize = $('#aiSelectionSize'),
    prompt = $('#aiPrompt'),
    answer = $('#aiAnswer'),
    status = $('#aiStatus'),
    run = $('#aiRun'),
    web = $('#aiWeb'),
    dialog = $('#prefs')
  const tasks = {
    总结文档: '总结这份文档，列出核心观点、关键结论和待解决的问题。',
    解释选中: '用通俗的语言解释选中内容，包括术语、原理和示例。',
    扩写: '扩写以下内容，保持原意和行文风格，不编造事实。只输出扩写后的正文，保留原有 Markdown 结构。',
    缩写: '精简以下内容，保留核心信息。',
    润色: '润色以下内容，保持原意，使表达准确、清晰。',
    翻译: '将以下内容翻译成中文，若原文为中文则译成英文，保留代码和格式。',
    批注: '围绕选中文字给出简明的解释或审阅建议。',
    审阅全文:
      '按章节审阅全文，列出逻辑矛盾、术语不一致和重复描述，逐项引用原文并提出修改意见。',
    解释代码: '解释以下代码的功能、输入输出和边界条件。',
    优化代码: '在不改变行为的前提下优化代码，只输出修改后的代码并保留原格式。',
    解释图表: '解释图表表达的逻辑和关键关系。',
    优化布局: '优化 Mermaid 布局，保留原有信息和围栏格式，只输出修改结果。',
    修复语法: '修复 Mermaid 语法，只输出修复结果，保持围栏格式。',
    解释公式: '解释公式的含义、符号和适用条件。',
    推导过程: '逐步推导公式，写明假设。',
    分析数据: '分析表格数据，指出趋势与异常。',
    补充内容: '按现有结构补充表格，不编造数据，只返回完整表格。',
    解释配置: '解释配置项及其作用。',
    检查错误: '检查配置语法及潜在错误，区分确定错误和推测。',
    续写: '根据提供的上下文自然续写，不重复原文，只输出新增正文。',
    生成图表:
      '使用 Mermaid 生成图表。只输出含 mermaid 语言标识的 Markdown 代码块。',
    生成公式: '生成 LaTeX 公式。只输出用独立两行 $$ 包围的 Markdown 公式块。',
    生成表格: '只输出 Markdown 表格，包含标题和分隔行。',
    生成代码: '只输出带语言标识的 Markdown 代码块。',
    添加注释: '根据所选代码生成注释，只输出可插入的注释文本。',
  }
  const api = () => provider.value === 'api'
  const message = (e) =>
    e.message.replace(
      /^Error invoking remote method 'ink': (?:Type)?Error: /,
      '',
    )
  let info = {},
    owner,
    mode,
    range,
    result,
    last,
    request = 0,
    busy = false,
    showing = false,
    testing = false
  let pendingInfo
  const ready = () =>
    (pendingInfo ??= call('aiInfo').then((value) => {
      info = value
    }))
  let editTurn, repeat
  const editing = $('#aiEditing')
  function stopEditing(restore = false) {
    if (!editTurn) return
    if (restore) {
      const draft = editTurn.draft
      prompt.value = draft.text
      Object.assign(tools.data(prompt), draft.data)
      tools.render(prompt)
    }
    editTurn = null
    editing.hidden = true
  }
  editing.querySelector('button').onclick = () => {
    stopEditing(true)
    changed()
  }
  function editQuestion(i) {
    if (busy || loading || !turns[i]) return
    stopEditing(true)
    const turn = turns[i]
    const { text, refs } = splitQuestion(turn.prompt)
    const draft = {
      text: prompt.value,
      data: tools.data(prompt),
      t: current,
      mode: current?.mode,
    }
    tools.reset(prompt)
    const command = tools.match(text)
    prompt.value = text
    tools.data(prompt).label = command?.label || ''
    tools.data(prompt).refs = refs
    tools.render(prompt)
    editTurn = { i, draft, command: command?.label, turn }
    editing.hidden = false
    changed()
    prompt.focus()
  }
  let pinned,
    omitSelection = false
  selectionSize.onclick = () => {
    omitSelection = true
    changed()
    prompt.focus()
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (
        e.target.closest?.(
          '#aiRefCard,#aiReferences,#aiCommandDialog,#aiInline,#aiQuick,#aiPreviewPrompt,#operationGuide,#statusTip',
        )
      )
        return
      if (!inline.hidden) dismiss()
      if (e.button === 0 && current?.pane?.contains(e.target)) {
        pinned = null
        omitSelection = false
      }
    },
    true,
  )
  const inline = $('#aiInline'),
    inlinePrompt = $('#aiInlinePrompt')
  let inlineTarget
  const tools = aiTools(tasks, target, changed)
  const drafts = new WeakMap()
  function dismiss(discard = false) {
    if (inlineTarget && !discard && inlinePrompt.value.trim())
      drafts.set(inlineTarget.t, {
        value: inlinePrompt.value,
        data: tools.data(inlinePrompt),
        selected: inlineTarget.selected,
      })

    hideCommands()
    CSS.highlights.delete('aiSelection')
    inlineLayout.disconnect()
    inline.hidden = true
    inlineTarget = null
    inlinePrompt.value = ''
    tools.reset(inlinePrompt)
  }
  const hideCommands = aiComposers(
    tools,
    choose,
    (input) => {
      if (busy || loading) return
      if (input === inlinePrompt) submitInline()
      else run.click()
    },
    () => dismiss(true),
    () => inlineTarget,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      // Native select-all on a read-only pane can also select the sibling
      // source editor, line numbers and the AI conversation.
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'a' &&
        !e.isComposing &&
        current?.body?.contains(e.target) &&
        (current.reading || current.mode === 'split')
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        getSelection().selectAllChildren(current.body)
        remember()
        return
      }
      const pressed = chord(e)
      const again = pressed === actionKey('repeat')
      if (
        (!again && pressed !== actionKey('ask')) ||
        e.isComposing ||
        $('dialog[open]') ||
        !hasDocument(current)
      )
        return
      if (!current.pane.contains(e.target) && e.target !== document.body) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) showInline(again)
    },
    true,
  )
  const inlineLayout = new ResizeObserver(() => {
    placeInline()
    placePreview()
  })
  function focusBox(snap) {
    if (!snap.range) return snap.t.sourceView.caretBox(snap.head, snap.backward)
    const caret = snap.range.cloneRange()
    caret.collapse(snap.backward)
    const rect = caret.getBoundingClientRect()
    if (rect.height) return rect
    const rows = snap.range.getClientRects()
    const row = rows[snap.backward ? 0 : rows.length - 1]
    if (row)
      return {
        left: snap.backward ? row.left : row.right,
        top: row.top,
        bottom: row.bottom,
      }
    const node = caret.startContainer
    if (node.nodeType === Node.ELEMENT_NODE)
      return (
        node.childNodes[caret.startOffset] || node
      ).getBoundingClientRect?.()
  }
  function placeInline() {
    const snap = inlineTarget
    if (!snap || inline.hidden) return
    const pane = snap.viewport.getBoundingClientRect()
    const gap = 8
    inline.style.width = Math.min(360, Math.max(0, pane.width - 2 * gap)) + 'px'
    const w = inline.offsetWidth,
      h = inline.offsetHeight
    const rect = !snap.all && focusBox(snap)
    const visible =
      rect &&
      rect.bottom > pane.top &&
      rect.top < pane.bottom &&
      rect.left >= pane.left - 1 &&
      rect.left <= pane.right + 1
    const clamp = (x, min, max) => Math.max(min, Math.min(max, x))
    let x = pane.left + (pane.width - w) / 2,
      y = pane.bottom - h - 24
    if (visible) {
      x = rect.left - 12
      const above = rect.top - h - gap,
        below = rect.bottom + gap
      const fitsAbove = above >= pane.top + gap
      const fitsBelow = below + h <= pane.bottom - gap
      y = fitsAbove && (snap.backward || !fitsBelow) ? above : below
    }
    inline.style.left = clamp(x, pane.left + gap, pane.right - w - gap) + 'px'
    inline.style.top = clamp(y, pane.top + gap, pane.bottom - h - gap) + 'px'
  }
  statusTips.aiReady = () => !busy && !loading && !sendingWeb && !review.active
  statusTips.canRepeat = () =>
    !!repeat &&
    repeat.provider === provider.value &&
    tools.commands().some((c) => c.label === repeat.label)
  async function showInline(again = false) {
    if (busy || loading || sendingWeb) return
    if (review.active) {
      $('#aiReview').focus()
      return
    }
    range = pinned = null
    remember()
    const snap = target()
    const selection = getSelection()
    if (
      !snap.selected &&
      (snap.t.reading || snap.t.pages || (snap.range && usesSource(snap.t)))
    )
      return notice('请先选择要提问的内容')
    const selectedRange = selection.rangeCount
      ? selection.getRangeAt(0).cloneRange()
      : null
    if (snap.range) {
      snap.backward =
        !snap.range.collapsed && selection.direction === 'backward'
      snap.viewport = snap.t.body
    } else {
      const { anchor, head } = snap.t.sourceView.selection()
      snap.head = head
      snap.backward = head < anchor
      snap.viewport = snap.t.sourceView.scroll
    }
    snap.all =
      !!snap.selected &&
      (snap.range
        ? snap.selected === snap.text
        : snap.from === 0 && snap.to === snap.text.length)
    if (snap.all) snap.selected = snap.text
    await ready()
    if (snap.t !== current || snap.mode !== current.mode) return
    if (panel.hidden) sources()
    if (selectedRange && snap.selected)
      CSS.highlights.set('aiSelection', new Highlight(selectedRange))
    inlinePrompt.placeholder = snap.selected
      ? '问问 AI，或输入 @ 选择指令'
      : '描述要插入的内容，或输入 @ 选择指令'
    inlineTarget = snap
    const draft = drafts.get(snap.t)
    if (!again && draft && draft.selected === snap.selected) {
      inlinePrompt.value = draft.value
      Object.assign(tools.data(inlinePrompt), draft.data)
      tools.render(inlinePrompt)
      drafts.delete(snap.t)
    }
    inline.hidden = false
    inlineSources()
    placeInline()
    inlineLayout.observe(snap.viewport)
    inlineLayout.observe(inline)
    inlinePrompt.focus({ preventScroll: true })
    if (again) {
      snap.repeat = true
      if (
        !repeat ||
        repeat.provider !== provider.value ||
        !snap.selected ||
        !tools.commands().some((c) => c.label === repeat.label)
      ) {
        dismiss()
        return notice('请先对选区使用一次 AI 指令，再选择新的文字。')
      }
      tools.set(inlinePrompt, repeat.label)
      inlinePrompt.value += repeat.extra
      return submitInline()
    }
  }
  const inlineSource = $('#aiInlineSource')
  function inlineSources() {
    inlineSource.replaceChildren()
    for (const option of provider.options) {
      if (option.disabled || (option.value === 'api' && info.profiles?.length))
        continue
      inlineSource.add(option.cloneNode(true))
    }
    if (info.profiles?.length) {
      const group = el('optgroup', inlineSource)
      group.label = '自定义 API'
      info.profiles.forEach((item, i) => group.append(modelOption(item, i)))
    }
    inlineSource.value =
      api() && info.profiles?.length ? String(info.index) : provider.value
    inlineSource.title =
      inlineSource.selectedOptions[0]?.title ||
      inlineSource.selectedOptions[0]?.text ||
      ''
    const size = $('#aiInlineSize')
    size.textContent = inlineTarget.all
      ? '全文 · ' + inlineTarget.text.length.toLocaleString('zh-CN') + ' 字符'
      : inlineTarget.selected
        ? inlineTarget.selected.length + ' 字符'
        : '光标处'
    size.title = size.textContent + (api() && chatId ? ' · 继续对话' : '')
  }
  inlineSource.onchange = async () => {
    const value = inlineSource.value
    const snap = inlineTarget
    loading = true
    inlineSource.disabled = $('#aiInlineRun').disabled = true
    refresh()
    try {
      const model = /^\d+$/.test(value)
      if (model && Number(value) !== info.index) {
        info = await call('aiSwitch', Number(value))
        repeat = null
      }
      provider.value = model ? 'api' : value
      loading = false
      await changeSource()
    } catch (err) {
      notice(message(err))
    } finally {
      loading = false
      inlineSource.disabled = $('#aiInlineRun').disabled = false
      refresh()
      if (inlineTarget === snap) {
        inlineSources()
        inlinePrompt.focus({ preventScroll: true })
      }
    }
  }
  $('#aiInlineRun').onclick = submitInline
  const review = aiReview(
    (replace, raw) => applyAnswer(replace, raw),
    discardReview,
    refine,
    renderMarkdown,
  )
  function revision(snap, content) {
    const t = snap.t
    if (
      !t ||
      t !== current ||
      t.mode !== snap.mode ||
      t.reading ||
      t.pages ||
      (usesSource(t) ? snap.from == null : !snap.range)
    )
      return
    if (snap.revision) return snap.revision
    const cmd = tools.match(content)
    const mode = cmd?.mode || (snap.generate ? 'insert' : 'chat')
    if (
      mode === 'chat' ||
      (mode === 'replace' && (!snap.usesSelection || !snap.selected))
    )
      return
    return { label: cmd?.label || '生成', replace: mode === 'replace' }
  }
  function refine(text, draft) {
    if (!result || busy || loading) return
    const snap = { ...result, revision: review.operation }
    const question = '继续修改 · ' + text
    const content = withMaterial(question, '上一版建议稿：\n' + draft)
    if (content.length > 199500) return notice('建议稿过长，请缩短后再试。')
    return send(snap, content, false, true, {
      instruction:
        '请按补充要求修改上一版建议稿，只输出修改后的完整 Markdown 正文。\n',
    })
  }
  function discardReview() {
    if (!review.active) return
    review.clear()
    if (busy) call('aiStop')
    result = null
    status.textContent = '已放弃修改，正文未变。'
    refresh()
    if (usesSource(current)) current.sourceView.focus()
    else current.editor.focus()
  }
  async function submitInline() {
    const snap = inlineTarget,
      question = tools.question(inlinePrompt)
    if (!question) return inlinePrompt.focus()
    if (!snap || busy || loading || sendingWeb) return
    const { content, selected } = compose(inlinePrompt, snap)
    snap.usesSelection = selected
    rememberCommand(snap, question)
    snap.generate = !snap.selected
    tools.record(inlinePrompt)
    drafts.delete(snap.t)
    dismiss(true)
    if (
      api() &&
      info.model &&
      (revision(snap, content) || tools.match(question)?.label === '批注')
    ) {
      if (!loadedChats) await switchChat()
      if (!loadedChats || (chatId && !turns.length))
        return notice('无法读取当前会话，请打开 AI 面板检查。')
      if (snap.t !== current || snap.mode !== current.mode) return
      cancelFill()
      return send(snap, content, false, true)
    }
    if (document.body.classList.contains('fullscreen'))
      await call('action', 'leaveFull')
    await open()
    if (
      panel.hidden ||
      snap.t !== current ||
      snap.mode !== current.mode ||
      busy ||
      loading
    )
      return
    cancelFill()
    if (api() && info.model) return send(snap, content, false, true)
    if (!api()) return webPrompt(content, true)
    pinned = snap
    prompt.value = question
    tools.render(prompt)
    changed()
    await perform()
  }
  function remember() {
    if (!current?.body) return
    const s = getSelection()
    if (!s.rangeCount) return
    const r = s.getRangeAt(0)
    if (current.body.contains(r.commonAncestorContainer)) {
      range = r.cloneRange()
    }
  }
  function target() {
    const t = current
    if (pinned && pinned.t === t) return pinned
    if (!hasDocument(t)) return { selected: '' }
    const text = documentValue(t)
    const snap = {
      t,
      text,
      mode: t.mode,
      path: t.path,
      language: t.language,
      selected: '',
    }
    if (
      range &&
      t.body?.contains(range.commonAncestorContainer) &&
      (!usesSource(t) || t.mode === 'split')
    ) {
      snap.range = range.cloneRange()
      // Keep block-boundary selections inside the last paragraph. Vditor
      // otherwise merges the next heading into the replacement.
      const end = range.endContainer.childNodes[range.endOffset - 1]
      if (
        !range.collapsed &&
        range.endContainer === t.body &&
        end?.nodeName === 'P'
      )
        snap.range.setEnd(end, end.childNodes.length)
      snap.rangeText = range.toString()
      snap.selected = aiRangeMarkdown(t, snap.range, text)
    } else if (usesSource(t)) {
      const { from, to } = t.sourceView.selection()
      Object.assign(snap, { from, to, selected: text.slice(from, to) })
    }
    if (!snap.range && !usesSource(t) && !t.reading) {
      snap.rangeText = ''
      snap.range = document.createRange()
      snap.range.selectNodeContents(t.body)
      snap.range.collapse(false)
    }
    return snap
  }
  function compose(input, snap) {
    const question = tools.question(input)
    const command = tools.match(question)
    const full =
      input === prompt &&
      !editTurn &&
      (command?.label === '审阅全文' ||
        (command?.label === '总结文档' && !tools.data(input).refs.length))
    const selected =
      !full &&
      (input !== prompt || (!editTurn && !omitSelection)) &&
      !!snap?.selected &&
      !tools.data(input).refs.some((r) => r.coversSelection)
    const source =
      full && !snap?.t?.pages ? snap?.text : selected ? snap.selected : ''
    return {
      question,
      full,
      selected,
      source,
      content: withMaterial(tools.expandReferences(input), source),
    }
  }
  const thread = $('#aiThread'),
    picker = $('#aiHistory'),
    past = $('#aiPast'),
    question = $('#aiQuestion')
  let chatId = '',
    turns = [],
    entries = [],
    loadedChats = false,
    loading = false
  const manageChats = $('#chatsDialog')
  let chatSearch = 0,
    chatTimer
  async function showChats() {
    const n = ++chatSearch
    const term = $('#chatQuery').value.trim()
    const hits = term ? new Set(await call('aiSearch', term)) : null
    if (n !== chatSearch) return
    const box = $('#chatResults')
    box.replaceChildren()
    $('#deleteChats').textContent = '删除所选'
    for (const item of entries.filter((x) => !hits || hits.has(x.id))) {
      const row = el('div', box, 'aiRow')
      const check = el('input', row)
      check.type = 'checkbox'
      check.value = item.id
      const field = el('input', row)
      field.value = item.title
      field.maxLength = 100
      const update = async (pinned) => {
        try {
          Object.assign(
            item,
            await call('aiEditHistory', item.id, field.value, pinned),
          )
          renderPicker()
          showChats()
        } catch (e) {
          notice(message(e))
        }
      }
      el('button', row, '', item.pinned ? '取消置顶' : '置顶').onclick = () =>
        update(!item.pinned)
      el('button', row, '', '保存').onclick = () => update(item.pinned)
      el('button', row, '', '打开').onclick = () => {
        manageChats.close()
        switchChat(item.id)
      }
    }
  }
  $('#manageChats').onclick = () => {
    if (busy || loading) return
    showChats()
    manageChats.showModal()
  }
  $('#chatQuery').oninput = () => {
    clearTimeout(chatTimer)
    chatTimer = setTimeout(() => showChats().catch(notice), 160)
  }
  $('#closeChats').onclick = () => manageChats.close()
  $('#deleteChats').onclick = async (e) => {
    const ids = [...manageChats.querySelectorAll('input:checked')].map(
      (n) => n.value,
    )
    if (!ids.length) return
    const label = '确认删除 ' + ids.length + ' 条'
    if (e.target.textContent !== label) {
      e.target.textContent = label
      return
    }
    for (const id of ids) await call('aiDelete', id)
    entries = entries.filter((x) => !ids.includes(x.id))
    if (ids.includes(chatId)) await switchChat('')
    renderPicker()
    showChats()
  }
  function renderPicker() {
    entries.sort(
      (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.time - a.time,
    )
    picker.replaceChildren()
    if (!chatId) picker.add(new Option('新会话', ''))
    for (const entry of entries) {
      const time = entry.time ? new Date(entry.time).toLocaleString() : ''
      picker.add(
        new Option(
          (entry.pinned ? '★ ' : '') + entry.title + ' · ' + time,
          entry.id,
        ),
      )
    }
    picker.value = chatId
    picker.title = picker.selectedOptions[0]?.textContent || ''
  }
  // Allow Markdown formatting, but never execute HTML or fetch model-supplied images.
  let md
  function loadMarkdown() {
    md = markdownit({ html: false })
    md.validateLink = (url) => /^https?:\/\//i.test(url)
    md.renderer.rules.image = (tokens, i) =>
      md.utils.escapeHtml(tokens[i].content || '[图片]')
  }
  function followAnswerLink(event) {
    const link = event.target.closest('a[href]')
    if (!link) return
    event.preventDefault()
    if (current) followLink(current, link.getAttribute('href'))
  }
  thread.addEventListener('click', followAnswerLink)
  $('#aiAfter').addEventListener('click', followAnswerLink)
  function renderMarkdown(node, raw) {
    node.classList.add('aiMarkdown')
    try {
      if (!md) loadMarkdown()
      node.innerHTML = md.render(raw).trim()
    } catch {
      node.textContent = raw
    }
  }
  let stream = '',
    streamTimer
  function paintAnswer(raw, complete = false) {
    const bottom =
      thread.scrollTop + thread.clientHeight >= thread.scrollHeight - 24
    renderMarkdown(answer, raw)
    review.paint(answer, complete, raw)
    if (complete) enhance(answer)
    if (bottom) thread.scrollTop = thread.scrollHeight
  }
  const enhance = aiMessages(
    thread,
    (text) => insertMessage({ answer: text }),
    (text) => quote('回答摘录', text),
    async (text) => {
      await call('copy', text)
      status.textContent = '已复制'
    },
  )
  const notes = aiNotes(renderMarkdown, quote, insertMessage)
  readingNotes = notes
  async function quote(label, text) {
    if (busy || loading) return notice('请等待生成完成')
    await open()
    tools.add(prompt, { label, text })
    omitSelection = true
    changed()
  }
  function splitQuestion(content) {
    const refs = []
    const text = content
      .replace(
        /(?:^|\n\n)<材料>\n([\s\S]*?)\n<\/材料>(?=\n\n|$)/g,
        (_, value) => {
          const token =
            '#原始材料' + (refs.length ? '(' + (refs.length + 1) + ')' : '')
          refs.push({ token, label: '原始材料', text: value, original: true })
          return ' ' + token
        },
      )
      .trim()
    return { text, refs }
  }
  function renderQuestion(parent, content, i) {
    const { text, refs } = splitQuestion(content)
    const material = refs.map((r) => r.text).join('\n\n')
    const box = el('div', parent, 'aiQuestion', text)
    if (i != null) {
      const actions = el('div', box, 'aiEditActions')
      el('button', actions, '', '编辑').onclick = () => editQuestion(i)
      el('button', actions, '', '复制').onclick = () => call('copy', text)
    }
    if (material) {
      const details = el('details', box)
      el('summary', details, '', '已发送材料 · ' + material.length + ' 字符')
      el('div', details, '', material)
    }
  }
  function insertMessage(turn) {
    if (busy || loading || !turn || review.active) return
    if (!startEditing(current)) return notice('请先打开可编辑的文档。')
    const snap = target()
    if (
      !snap.t ||
      snap.t.reading ||
      snap.t.pages ||
      (usesSource(snap.t) && !snap.t.sourceView)
    )
      return notice('请先打开可编辑的文档。')
    if (usesSource(snap.t) && snap.range)
      return notice('请先在分屏左侧定位光标。')
    result = snap
    const node = document.createElement('div')
    renderMarkdown(node, turn.answer)
    review.start(snap, { replace: false, label: '插入光标处' })
    review.paint(node, true, turn.answer)
    refresh()
  }
  function regenerate(i) {
    const turn = turns[i]
    if (!turn || busy || loading) return
    const latest = i === turns.length - 1
    return send({}, turn.prompt, latest, true, {
      fork: latest ? undefined : i,
      instruction: turn.instruction || '',
    })
  }
  function messageActions(i) {
    const turn = turns[i]
    const actions = el('div', past, 'aiRow aiMessageTools')
    const copy = el('button', actions, '', '复制')
    copy.onclick = async () => {
      await call('copy', turn.answer)
      status.textContent = '回答已复制'
    }
    const insert = el('button', actions, '', '插入光标处')
    insert.onclick = () => insertMessage(turn)
    const retry = el('button', actions, '', '重新生成')
    retry.title = '在新会话中从这一轮重新生成，保留原对话'
    retry.onclick = () => regenerate(i)
  }
  function renderThread(pending, retry = false, fork) {
    past.replaceChildren()
    question.replaceChildren()
    const end = fork ?? turns.length - (pending && !retry ? 0 : 1)
    for (let i = 0; i < end; i++) {
      renderQuestion(past, turns[i].prompt, i)
      const body = el('div', past)
      renderMarkdown(body, turns[i].answer)
      enhance(body)
      messageActions(i)
    }
    const content = pending || turns.at(-1)?.prompt
    if (content)
      renderQuestion(question, content, pending ? null : turns.length - 1)
    renderMarkdown(answer, pending ? '' : turns.at(-1)?.answer || '')
    if (!pending) enhance(answer)
    thread.scrollTop = thread.scrollHeight
  }
  async function switchChat(id, remove = false, keepDraft = false) {
    if (busy || loading) return
    loading = true
    refresh()
    try {
      if (!loadedChats) {
        entries = await call('aiHistory')
        loadedChats = true
        id = entries[0]?.time ? entries[0].id : ''
      }
      if (remove) {
        await call('aiDelete', chatId)
        entries = entries.filter((entry) => entry.id !== chatId)
      }
      const next =
        id && entries.find((item) => item.id === id)?.time
          ? await call('aiConversation', id)
          : []
      chatId = id
      turns = next
      reset(keepDraft)
      if (id && !turns.length)
        status.textContent = '无法读取此会话，可删除或新建会话。'
    } catch (e) {
      status.textContent = message(e)
    } finally {
      loading = false
      renderPicker()
      refresh()
    }
  }
  const historyToggle = $('#aiHistoryToggle'),
    historyRow = $('#aiHistoryRow')
  function historyVisible(show) {
    historyRow.hidden = !show
    historyToggle.setAttribute('aria-expanded', String(show))
  }
  historyToggle.onclick = () => historyVisible(historyRow.hidden)
  picker.onchange = () => switchChat(picker.value)
  $('#aiNew').onclick = () => switchChat('')
  const deletion = $('#aiDeleteDialog')
  $('#aiDelete').onclick = () => {
    deletion.returnValue = ''
    deletion.showModal()
  }
  deletion.onclose = () => {
    if (deletion.returnValue === 'delete') switchChat('', true)
  }
  function refresh() {
    statusTips()
    if (panel.hidden) return
    const snap = target()
    const { selected, full, source } = compose(prompt, snap)
    selectionSize.hidden = !selected && !full
    selectionSize.disabled = busy || loading || full
    selectionSize.textContent = full
      ? '全文 · ' + (source?.length || 0) + ' 字符'
      : '选区 · ' + snap.selected.length + ' 字符 ×'
    const editable =
      result?.t &&
      result.t === current &&
      result.mode === current.mode &&
      !current.reading &&
      !current.pages &&
      (result.range ? !usesSource(current) : result.from != null)
    $('#aiInsert').hidden = $('#aiReplace').hidden = !editable || review.active
    $('#aiInsert').disabled = !editable || review.active
    $('#aiReplace').disabled = !editable || review.active || !result?.selected
    $('#aiCopy').disabled = busy || !turns.length
    $('#aiRetry').disabled = (!last && !turns.length) || busy
    $('#aiToCursor').hidden = !!editable || review.active || !turns.length
    historyToggle.disabled = busy || loading
    for (const b of question.querySelectorAll('button'))
      b.disabled = busy || loading
    editing.querySelector('button').disabled = busy || loading
    for (const b of past.querySelectorAll('button'))
      b.disabled = busy || loading
    run.textContent = busy ? '停止生成' : sendingWeb ? '取消发送' : '发送'
    models.disabled = busy || loading
    $('#aiExpand').disabled = loading || busy || sendingWeb
    provider.disabled = $('#aiConfig').disabled = busy || loading
    picker.disabled = $('#aiNew').disabled = busy || loading
    $('#aiDelete').disabled = !chatId || busy || loading
    run.disabled = loading || (!!chatId && !turns.length && api())
    prompt.disabled = busy || loading
    $('#aiCommands').disabled =
      $('#aiAttach').disabled =
      $('#aiManage').disabled =
        busy || loading
    $('#aiActions').hidden = !api() || (!turns.length && !last) || busy
  }
  function reset(keepDraft = false) {
    review.clear()
    historyVisible(false)
    if (!keepDraft) {
      stopEditing()
      dismiss()
      pinned = null
      tools.reset(prompt)
      omitSelection = false
    }
    cancelFill()
    result = last = null
    $('#aiOriginal').hidden = true
    $('#aiOriginal pre').textContent = ''
    if (api()) renderThread()
    status.textContent = api()
      ? info.model
        ? chatId
          ? '追问会携带本会话近期记录及材料。'
          : ''
        : '请点击齿轮配置 API。'
      : '输入 @ 选择指令，# 引用文档。发送后将在网页中提交。'
    listProfiles(models)
    models.hidden = !api() || !info.profiles?.length
    $('#aiWebTools').hidden = web.hidden = api()
    $('#aiActions').hidden = thread.hidden = $('#aiSessions').hidden = !api()
    if (!api() && !panel.hidden && !showing) loadWeb()
    if (api() && info.model && !loadedChats && !loading)
      return switchChat(undefined, false, keepDraft)
    if (api()) thread.scrollTop = thread.scrollHeight
    refresh()
  }
  function sync() {
    if (current !== owner || mode !== current?.mode) {
      review.clear()
      dismiss()
      pinned = null
      owner = current
      mode = current?.mode
      range = null
      omitSelection = false
      cancelFill()
      refresh()
    }
  }
  window.addEventListener('document-mode', sync)
  document.addEventListener('selectionchange', () => {
    if (panel.hidden || !current) return
    if (current.sourceBox?.contains(document.activeElement)) range = null
    remember()
    if (current.pane?.contains(document.activeElement)) {
      omitSelection = false
      queueRefresh()
    }
  })
  let refreshTimer
  function queueRefresh() {
    clearTimeout(refreshTimer)
    refreshTimer = setTimeout(refresh, 100)
  }
  window.addEventListener('resize', bounds)
  function bounds() {
    if (!showing) return
    const { x, y, width, height } = web.getBoundingClientRect()
    const hide = $('dialog[open],:popover-open') || !width || !height
    call('aiWeb', provider.value, hide ? null : [x, y, width, height]).catch(
      (e) => (status.textContent = message(e)),
    )
  }
  new ResizeObserver(bounds).observe(web)
  new MutationObserver(bounds).observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['open'],
  })
  document.addEventListener('toggle', bounds, true)
  function unload() {
    if (showing) call('aiWeb', null)
    showing = false
    web.textContent = '网页暂不可用，可重新加载。'
  }
  $('#aiLoad').onclick = () => {
    cancelFill()
    loadWeb()
  }
  function loadWeb() {
    unload()
    showing = true
    web.textContent = '正在加载…'
    $('#aiLoad').textContent = '重新加载'
    bounds()
  }
  $('#aiBrowser').onclick = () =>
    call('aiExternal', provider.value).catch(
      (e) => (status.textContent = message(e)),
    )
  function sources() {
    for (const o of provider.options)
      o.disabled = info.local && o.value !== 'api'
    provider.value = info.local ? 'api' : cfg.aiProvider || 'yuanbao'
    if (!provider.value) provider.selectedIndex = 0
  }
  provider.onchange = changeSource
  function changeSource() {
    cfg.aiProvider = provider.value
    schedule()
    unload()
    return reset(true)
  }
  function width(n) {
    document.body.style.setProperty('--aiPreferred', n + 'px')
  }
  const grip = $('#aiGrip')
  grip.onpointerdown = (e) => grip.setPointerCapture(e.pointerId)
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId))
      width(Math.min(innerWidth * 0.68, Math.max(316, innerWidth - e.clientX)))
  }
  grip.onpointerup = () => {
    cfg.aiWidth = panel.offsetWidth
    schedule()
  }
  grip.ondblclick = () => {
    width((cfg.aiWidth = 410))
    schedule()
  }
  async function open() {
    await ready()
    if (!panel.hidden) return
    sources()
    width(cfg.aiWidth || 410)
    sync()
    remember()
    panel.hidden = false
    $('#aiToggle').classList.add('on')
    $('#aiToggle').setAttribute('aria-expanded', 'true')
    unload()
    if (api() && loadedChats && !thread.hidden) {
      thread.scrollTop = thread.scrollHeight
      refresh()
    } else await reset(true)
  }
  function close() {
    dismiss()
    unload()
    panel.hidden = true
    pinned = null
    if (!api()) reset()
    range = null
    $('#aiToggle').classList.remove('on')
    $('#aiToggle').setAttribute('aria-expanded', 'false')
  }
  $('#aiToggle').onmousedown = (e) => e.preventDefault()
  $('#aiToggle').onclick = () => (panel.hidden ? open() : close())
  $('#aiClose').onclick = close
  desktop.onFull((active) => {
    if (active) close()
  })
  function changed() {
    cancelFill()
    last = null
    refresh()
  }
  prompt.oninput = changed
  function preceding(snap) {
    if (!snap?.t) return ''
    if (snap.from != null)
      return snap.text.slice(Math.max(0, snap.from - 2000), snap.from)
    if (!snap.range) return ''
    const before = snap.range.cloneRange()
    before.selectNodeContents(snap.t.body)
    before.setEnd(snap.range.startContainer, snap.range.startOffset)
    return aiRangeMarkdown(snap.t, before, snap.text).slice(-2000)
  }
  function choose(label, input) {
    if (busy || loading) return
    const snap = input === inlinePrompt ? inlineTarget : target()
    tools.set(input, label, label === '续写' ? preceding(snap) : '')
    if (input === inlinePrompt) return
    cancelFill()
    last = null
    refresh()
    status.textContent = api() && chatId ? '追问会携带近期记录及材料。' : ''
  }
  desktop.onAI((id, text) => {
    if (id === 'webNotice' && showing) status.textContent = text
    if (id === 'web') {
      if (text && showing) {
        cancelFill()
        unload()
        status.textContent = text
      }
      return
    }
    if (request !== id || !busy) return
    stream += text
    if (!streamTimer)
      streamTimer = setTimeout(() => {
        streamTimer = null
        if (request === id && busy) paintAnswer(stream)
      }, 60)
  })
  async function send(
    snap,
    content,
    retry = false,
    keepDraft = false,
    options = {},
  ) {
    if (loading || busy) return
    if (snap.repeat && !retry) {
      chatId = ''
      turns = []
      renderPicker()
      snap.repeat = false
    }
    const task = tools.match(content)?.label
    const annotate =
      !!snap.t &&
      options.fork == null &&
      (task === '批注' || task === '审阅全文')
    if (annotate) {
      if (
        snap.t.pages ||
        (task === '批注' && (!snap.selected || !snap.usesSelection))
      )
        return notice('批注需要选中正文，分页文件不支持批注。')
      if (task === '审阅全文' && !snap.full)
        return notice('请将发送范围设为文档全文。')
      snap.noteEpoch = snap.t.noteEpoch
      snap.at = task === '批注' ? aiLocation(snap) : 0
    }
    const id = ++request
    if (annotate && panel.hidden) notice('正在生成 AI 批注…')
    if (!snap.revision) review.clear()
    const label = options.fork != null ? null : revision(snap, content)
    $('#aiOriginal').hidden =
      !snap.selected ||
      content.endsWith('\n\n<材料>\n' + snap.selected + '\n</材料>')
    $('#aiOriginal pre').textContent = snap.selected
    busy = true
    const directive = options.instruction ?? instruction(content)
    last = {
      snap,
      content,
      retry,
      keepDraft,
      options: { ...options, instruction: directive },
    }
    result = null
    renderThread(content, retry, options.fork)
    status.textContent = '正在生成 · ' + info.model
    refresh()
    try {
      if (label) review.start(snap, label)
      const { answer: full, entry } = await call(
        'aiAsk',
        id,
        content,
        null,
        chatId,
        retry,
        directive,
        options.fork,
        options.original,
      )
      if (id !== request) return
      // The invoke reply can arrive before the last streaming event.
      paintAnswer(full, true)
      question.replaceChildren()
      renderQuestion(
        question,
        content,
        options.fork ?? (retry ? turns.length - 1 : turns.length),
      )
      if (annotate) notes.add(snap, full, task === '审阅全文')
      if (options.fork != null) turns = turns.slice(0, options.fork)
      else if (retry) turns.pop()
      turns.push({ prompt: content, answer: full, instruction: directive })
      if (options.original) stopEditing(true)
      delete last.options.original
      delete last.options.fork
      last.retry = true
      chatId = entry.id
      entries = [entry, ...entries.filter((item) => item.id !== chatId)]
      renderPicker()
      result = label && !review.active ? null : snap
      requestAnimationFrame(() => {
        if (
          !panel.hidden &&
          !thread.hidden &&
          thread.scrollHeight - thread.clientHeight - thread.scrollTop < 90
        )
          thread.scrollTop = thread.scrollHeight
      })
      if (!keepDraft) {
        pinned = null
        prompt.value = ''
        tools.reset(prompt)
        omitSelection = true
      }
      status.textContent = entry.temporary
        ? '生成完成 · 本次记录仅在内存中保留，无法加密保存。'
        : '生成完成'
    } catch (e) {
      if (id === request) {
        if (panel.hidden && (annotate || (label && review.active)))
          notice(message(e))
        if (snap.revision && review.restore()) result = snap
        else review.clear()
        $('#aiOriginal').hidden = true
        renderThread()
        status.textContent = message(e)
      }
    } finally {
      if (id === request) {
        clearTimeout(streamTimer)
        streamTimer = null
        stream = ''
        busy = false
        refresh()
      }
    }
  }
  let fillId = 0,
    sendingWeb = false
  function cancelFill() {
    fillId++
    if (sendingWeb) {
      sendingWeb = false
      status.textContent = '已取消等待，请检查网页输入框。'
      refresh()
    }
  }
  async function fill(content, inline) {
    if (sendingWeb) return
    if (content.length > 200000)
      return notice('内容超过 20 万字符，请缩小范围。')
    const id = ++fillId,
      site = provider.value
    const draft = prompt.value
    sendingWeb = true
    refresh()
    if (!showing) loadWeb()
    else bounds()
    status.textContent = '正在等待网页输入框…'
    const until = Date.now() + 15000
    let submit = false,
      state = 'waiting'
    try {
      while (id === fillId && Date.now() < until) {
        state = await call('aiFill', site, content, submit).catch(() => 'check')
        if (id !== fillId) return
        if (state === 'ready') {
          submit = true
          continue
        }
        if (!['pending', 'waiting'].includes(state)) break
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      if (id !== fillId) return
      if (
        ['sent', 'entered'].includes(state) &&
        !inline &&
        prompt.value === draft
      ) {
        tools.reset(prompt)
        omitSelection = true
      }
      status.textContent =
        {
          sent: '已点击网页发送，请在网页中查看回复。',
          entered: '已通过回车提交，请在网页中查看回复。',
          occupied: '网页已有输入，未覆盖。请先处理网页草稿。',
          login: '请先在网页中登录。',
          blocked: '网页地址已变化，未发送。',
          waiting: '未找到网页输入框，请登录或重新加载。',
        }[state] || '未确认发送，请检查网页输入框和发送按钮。'
    } finally {
      if (id === fillId) {
        sendingWeb = false
        refresh()
      }
    }
  }
  run.onclick = () => perform()
  async function perform() {
    if (sendingWeb) return cancelFill()
    if (busy) return call('aiStop')
    if (api() && !info.model) return configure()
    const snap = target()
    const { content, full, selected, source, question } = compose(prompt, snap)
    if (!question) return prompt.focus()
    if (full && !source?.trim())
      return notice('请打开非空文档，分页文件不支持全文。')
    if (api() && editTurn) {
      const { i, command, turn } = editTurn
      return send({}, content, false, true, {
        fork: i,
        original: turn.prompt,
        instruction:
          command === tools.match(question)?.label
            ? turn.instruction
            : undefined,
      })
    }
    tools.record(prompt)
    snap.full = full
    snap.usesSelection = selected
    rememberCommand(snap, question)
    if (api()) return send(snap, content)
    return webPrompt(content, false)
  }
  function rememberCommand(snap, question) {
    const cmd = tools.match(question)
    if (
      snap.usesSelection &&
      cmd &&
      !['总结文档', '审阅全文'].includes(cmd.label)
    )
      repeat = {
        label: cmd.label,
        extra: question.slice(cmd.label.length + 1).trim(),
        provider: provider.value,
      }
  }
  function instruction(content) {
    const command = tools.match(content)
    return command ? command.text + '\n\n' : ''
  }
  function expanded(content) {
    const cmd = tools.match(content)
    const extra = cmd ? content.slice(cmd.label.length + 1).trim() : content
    const directive =
      editTurn && cmd && cmd.label === editTurn.command
        ? editTurn.turn.instruction?.trim()
        : cmd?.text
    return [
      api() ? '' : '请使用 Markdown 格式回答，不要用代码围栏包裹整篇回答。',
      directive,
      extra,
    ]
      .filter(Boolean)
      .join('\n\n')
  }
  function webPrompt(content, inline) {
    return fill(expanded(content), inline)
  }
  const preview = $('#aiPreviewPrompt')
  const previewText = preview.querySelector('pre')
  let previewAnchor
  function placePreview() {
    if (!preview.open) return
    const rect = previewAnchor.getBoundingClientRect()
    const gap = 6,
      edge = 10
    const above = rect.top - gap - edge
    const below = innerHeight - rect.bottom - gap - edge
    const forceUp = previewAnchor.id === 'aiInlineExpand' && inlineTarget?.all
    const room = forceUp ? above : Math.max(above, below)
    preview.style.setProperty('--previewRoom', room + 'px')
    const box = preview.getBoundingClientRect()
    const up = forceUp || box.height <= above || above >= below
    preview.style.top =
      (up ? rect.top - gap - box.height : rect.bottom + gap) + 'px'
    preview.style.left =
      Math.max(
        edge,
        Math.min(
          rect.left + (rect.width - box.width) / 2,
          innerWidth - edge - box.width,
        ),
      ) + 'px'
  }
  window.addEventListener('resize', placePreview)
  preview.onclose = () => {
    if (preview.open) return
    previewText.textContent = ''
    if (document.activeElement === previewAnchor)
      previewAnchor
        .closest('.aiComposer')
        .querySelector('textarea')
        .focus({ preventScroll: true })
  }
  for (const [button, input] of [
    [$('#aiExpand'), prompt],
    [$('#aiInlineExpand'), inlinePrompt],
  ]) {
    button.onclick = () => {
      const snap = input === prompt ? target() : inlineTarget
      previewAnchor = button
      const { content, source } = compose(input, snap)
      const value = input.value.trim() ? expanded(content) : source
      preview.classList.toggle('empty', !value)
      preview.classList.toggle('long', (value?.length || 0) > 220)
      previewText.textContent = value || '无内容'
      preview.showModal()
      placePreview()
      previewText.scrollTop = 0
    }
  }
  function withMaterial(question, source) {
    return question + (source ? '\n\n<材料>\n' + source + '\n</材料>' : '')
  }
  $('#aiRetry').onclick = () =>
    last
      ? send(last.snap, last.content, last.retry, last.keepDraft, last.options)
      : regenerate(turns.length - 1)
  $('#aiCopy').onclick = async () => {
    await call('copy', turns.at(-1).answer)
    status.textContent = '回答已复制'
  }
  function applyAnswer(replace, raw) {
    const r = result,
      t = current
    if (
      !r ||
      r.t !== t ||
      t.reading ||
      t.pages ||
      t.composing ||
      t.mode !== r.mode
    )
      return
    if (
      t.external ||
      t.path !== r.path ||
      t.language !== r.language ||
      documentValue(t) !== r.text ||
      (r.range &&
        (!t.body.contains(r.range.commonAncestorContainer) ||
          r.range.toString() !== r.rangeText))
    ) {
      status.textContent = '原文或选区已变化，请重新生成或复制回答。'
      if (review.active) {
        review.clear()
        result = null
        refresh()
        if (panel.hidden) notice(status.textContent)
      }
      return
    }
    review.clear()
    const insert = raw ?? turns.at(-1).answer
    if (usesSource(t)) {
      t.sourceView.replaceMatches([
        { from: replace ? r.from : r.to, to: r.to, insert },
      ])
      t.sourceView.focus()
    } else {
      const s = getSelection()
      const saved = r.range.cloneRange()
      if (!replace) saved.collapse(false)
      t.undoProjection = { rendered: t.editor.getValue(), text: r.text }
      const undo = t.editor.vditor.undo
      undo.addToUndoStack(t.editor.vditor)
      t.body.focus()
      s.removeAllRanges()
      s.addRange(saved)
      const start = saved.startContainer
      const paragraph = (
        start.nodeType === Node.ELEMENT_NODE ? start : start.parentElement
      )?.closest('p')
      const whole =
        replace &&
        paragraph?.parentElement === t.body &&
        paragraph.textContent === r.rangeText
      t.editor.insertMD(insert)
      // Vditor places block answers after the deleted paragraph's placeholder.
      if (
        whole &&
        paragraph.innerHTML === '<br>' &&
        paragraph.nextElementSibling
      )
        paragraph.remove()
      undo.addToUndoStack(t.editor.vditor)
      dirty(t)
    }
    result = null
    status.textContent = '已写入，可按 Ctrl+Z 撤销。'
    refresh()
  }
  $('#aiToCursor').onclick = () => insertMessage(turns.at(-1))
  $('#aiInsert').onclick = () => applyAnswer(false)
  $('#aiReplace').onclick = () => applyAnswer(true)
  const profile = $('#aiProfile'),
    models = $('#aiProfiles')
  function modelOption({ model, base, alias }, i, detailed = false) {
    const duplicate = info.profiles.some(
      (item, j) => i !== j && item.model === model,
    )
    const label =
      alias ||
      (detailed || duplicate ? model + ' · ' + new URL(base).host : model)
    const option = new Option(label, String(i))
    option.title = model + ' · ' + base
    return option
  }
  function listProfiles(select, add = false) {
    select.replaceChildren()
    info.profiles?.forEach((item, i) => select.add(modelOption(item, i, add)))
    if (add) select.add(new Option('＋ 新增模型', '-1'))
    select.value = String(info.index)
    if (!add) select.title = select.selectedOptions[0]?.title || ''
  }
  function showProfile() {
    const entry = info.profiles?.[Number(profile.value)] || {}
    $('#aiRemoveProfile').hidden = !entry.model
    $('#aiRemoveProfile').textContent = '删除配置'
    $('#aiBase').value = entry.base || ''
    $('#aiAlias').value = entry.alias || ''
    $('#modelNames').replaceChildren()
    $('#aiModel').value = entry.model || ''
    $('#aiKey').value = ''
    $('#aiClear').checked = false
    $('#aiKey').placeholder = entry.hasKey
      ? '已加密保存，留空不变'
      : '本机模型可留空'
    updateHttpWarning()
  }
  profile.onchange = showProfile
  for (const [id, d] of [
    ['modelUp', -1],
    ['modelDown', 1],
  ])
    $('#' + id).onclick = async () => {
      const i = Number(profile.value)
      if (!info.profiles[i] || !info.profiles[i + d]) return
      info = await call('aiReorder', i, d)
      listProfiles(models)
      listProfiles(profile, true)
      profile.value = String(i + d)
      showProfile()
    }
  $('#fetchModels').onclick = async (e) => {
    const input = values(),
      btn = e.target
    btn.disabled = true
    $('#aiCheck').textContent = '正在查询…'
    try {
      const items = await call('aiModels', input)
      if (input.base !== $('#aiBase').value || !dialog.open) return
      $('#modelNames').replaceChildren(...items.map((x) => new Option(x, x)))
      $('#aiCheck').textContent =
        '可用模型 ' + items.length + ' 个，可在模型名称中选择或手动输入'
      $('#aiModel').focus()
      if (navigator.userActivation.isActive) $('#aiModel').showPicker?.()
    } catch (err) {
      $('#aiCheck').textContent = message(err)
    } finally {
      btn.disabled = false
    }
  }
  async function activateProfile(next) {
    if (next.base !== info.base || next.model !== info.model) repeat = null
    info = next
    dialog.close()
    cfg.aiProvider = 'api'
    schedule()
    const switching = api() && !panel.hidden && loadedChats
    await open()
    sources()
    unload()
    if (!switching) await reset()
    else {
      listProfiles(models)
      models.hidden = !info.profiles.length
      last = null
      refresh()
      status.textContent = chatId
        ? '下一次发送会将近期对话和材料一并交给所选模型。'
        : ''
    }
  }
  models.onchange = async () => {
    try {
      await activateProfile(await call('aiSwitch', Number(models.value)))
    } catch (err) {
      models.value = String(info.index)
      notice(message(err))
    }
  }
  $('#aiRemoveProfile').onclick = async (e) => {
    if (e.currentTarget.textContent !== '确认删除') {
      e.currentTarget.textContent = '确认删除'
      return
    }
    try {
      await activateProfile(
        await call('aiRemoveProfile', Number(profile.value)),
      )
    } catch (err) {
      $('#aiCheck').textContent = message(err)
    }
  }
  function values() {
    return {
      profile: Number(profile.value),
      base: $('#aiBase').value,
      alias: $('#aiAlias').value,
      model: $('#aiModel').value,
      key: $('#aiKey').value,
      clear: $('#aiClear').checked,
      local: $('#aiLocal').checked,
      allowHttp: $('#aiHttp').checked,
    }
  }
  function updateHttpWarning() {
    const base = $('#aiBase').value.trim()
    let remote = false
    try {
      const url = new URL(base)
      remote =
        url.protocol === 'http:' &&
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    } catch {}
    $('#aiHttpWarning').hidden = !remote
    $('#aiHttp').checked =
      remote && base === info.profiles?.[Number(profile.value)]?.httpBase
    $('#aiCheck').textContent = ''
  }
  $('#aiBase').oninput = updateHttpWarning
  async function configure() {
    await ready()
    cancelFill()
    if (busy || loading) return notice('请等待会话加载或停止生成')
    settings('aiSettings')
  }
  dialog.addEventListener('settingsopen', async () => {
    await ready()
    if (!dialog.open) return
    $('#aiForm').inert = !!(busy || loading)
    listProfiles(profile, true)
    showProfile()
    $('#aiLocal').checked = info.local
    if (busy || loading) $('#aiCheck').textContent = '请等待会话加载或停止生成'
  })
  $('#aiConfig').onclick = configure
  $('#aiCancel').onclick = () => dialog.close()
  dialog.onclose = () => {
    if (testing) call('aiStop')
    $('#aiKey').value = ''
  }
  $('#aiTest').onclick = async () => {
    testing = true
    $('#aiSave').disabled = $('#aiTest').disabled = true
    const start = performance.now()
    $('#aiCheck').textContent = '正在测试…'
    try {
      await call('aiAsk', 'test', '', values())
      $('#aiCheck').textContent =
        '连接成功 · ' + Math.round(performance.now() - start) + ' ms'
    } catch (e) {
      $('#aiCheck').textContent = message(e)
    } finally {
      testing = false
      $('#aiSave').disabled = $('#aiTest').disabled = false
    }
  }
  $('#aiForm').onsubmit = async (e) => {
    e.preventDefault()
    if (testing) return
    try {
      await activateProfile(await call('aiSave', values()))
    } catch (err) {
      $('#aiCheck').textContent = message(err)
    }
  }
})()
