;(function () {
  const panel = $('#aiPanel'),
    provider = $('#aiProvider'),
    scope = $('#aiScope'),
    prompt = $('#aiPrompt'),
    answer = $('#aiAnswer'),
    status = $('#aiStatus'),
    run = $('#aiRun'),
    web = $('#aiWeb'),
    dialog = $('#aiSettings')
  const consent = $('#aiConsent')
  const canFill = () => ['yuanbao', 'qianwen'].includes(provider.value)
  const tasks = {
    总结文档: '总结这份文档，列出核心观点、关键结论和待解决的问题。',
    解释选中: '用通俗的语言解释选中内容，包括术语、原理和示例。',
    扩写: '扩写以下内容，保持原意和行文风格，不编造事实。',
    缩写: '精简以下内容，保留核心信息。',
    润色: '润色以下内容，保持原意，使表达准确、清晰。',
    翻译: '将以下内容翻译成中文，若原文为中文则译成英文，保留代码和格式。',
  }
  const api = () => provider.value === 'api'
  const autoKey = () => 'autofill_' + provider.value
  const autoEnabled = () => canFill() && cfg[autoKey()] === true
  function reflectAuto() {
    const button = $('#aiAuto')
    button.hidden = !canFill()
    button.classList.toggle('on', autoEnabled())
    button.setAttribute('aria-pressed', String(autoEnabled()))
    button.textContent = autoEnabled() ? '自动填入 ✓' : '自动填入'
  }
  $('#aiAuto').onclick = () => {
    if (!autoEnabled()) return fill(null)
    cancelFill()
    cfg[autoKey()] = false
    schedule()
    reflectAuto()
    status.textContent = '已关闭自动填入，快捷指令只准备提示词。'
  }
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
  const ready = call('aiInfo').then((value) => {
    info = value
  })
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
    if (!hasDocument(t)) return { selected: '' }
    const text = documentValue(t)
    const snap = { t, text, mode: t.mode, selected: '' }
    if (
      range &&
      t.body?.contains(range.commonAncestorContainer) &&
      (!usesSource(t) || t.mode === 'split')
    ) {
      snap.range = range.cloneRange()
      snap.selected = range.toString()
    } else if (usesSource(t)) {
      const { from, to } = t.sourceView.selection()
      Object.assign(snap, { from, to, selected: text.slice(from, to) })
    }
    if (!snap.range && !usesSource(t) && !t.reading) {
      snap.range = document.createRange()
      snap.range.selectNodeContents(t.body)
      snap.range.collapse(false)
    }
    return snap
  }
  function context(snap) {
    if (scope.value === 'none') return ''
    if (scope.value === 'document') return snap.text || ''
    return snap.selected
  }
  function refresh() {
    if (panel.hidden) return
    const snap = target()
    const full = scope.querySelector('[value=document]')
    full.disabled = !snap.t || !!snap.t.pages
    if (full.disabled && scope.value === 'document')
      scope.value = snap.t ? 'selection' : 'none'
    $('#aiSize').textContent =
      scope.value === 'none' ? '' : context(snap).length + ' 字符'
    const editable =
      result?.t &&
      result.t === current &&
      !current.reading &&
      !current.pages &&
      (result.range ? !usesSource(current) : result.from != null)
    $('#aiInsert').disabled = !editable
    $('#aiReplace').disabled = !editable || !result?.selected
    $('#aiCopy').disabled = !answer.textContent
    $('#aiRetry').disabled = !last || busy
    run.textContent = busy
      ? '停止生成'
      : api()
        ? '发送'
        : canFill()
          ? '填入网页'
          : '复制提示词'
    $('#aiManual').hidden = !canFill()
    reflectAuto()
    provider.disabled = busy
    $('#aiConfig').disabled = busy
  }
  function reset() {
    cancelFill()
    if (busy) {
      call('aiStop')
      request++
      busy = false
    }
    result = last = null
    $('#aiOriginal').hidden = true
    $('#aiOriginal pre').textContent = ''
    answer.textContent = ''
    prompt.value = ''
    for (const b of $('#aiQuick').children) b.classList.remove('on')
    scope.value = hasDocument(current) ? 'selection' : 'none'
    status.textContent = api()
      ? info.model
        ? info.model +
          ' · ' +
          new URL(info.base).host +
          '，仅在发送时提交所选范围。'
        : '请点击齿轮配置 API。'
      : canFill()
        ? cfg[autoKey()] === false
          ? '快捷指令只准备提示词，可手动填入。'
          : '选择快捷指令自动填入，检查后在网页中手动发送。'
        : '复制后在网页输入框粘贴并发送。登录及额度由网站管理。'
    $('#aiWebTools').hidden = web.hidden = api()
    $('#aiActions').hidden = answer.hidden = !api()
    refresh()
  }
  function sync() {
    if (current !== owner || mode !== current?.mode) {
      owner = current
      mode = current?.mode
      range = null
      if (!panel.hidden) reset()
    }
  }
  window.addEventListener('document-mode', sync)
  document.addEventListener('selectionchange', () => {
    if (panel.hidden || !current) return
    if (current.sourceBox?.contains(document.activeElement)) range = null
    remember()
    if (current.pane?.contains(document.activeElement)) queueRefresh()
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
    web.textContent = '点击「加载网页」在此使用网页版，或在默认浏览器中打开。'
    $('#aiLoad').textContent = '加载网页'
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
  provider.onchange = () => {
    cfg.aiProvider = provider.value
    schedule()
    unload()
    reset()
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
    await ready
    if (!panel.hidden) return
    sources()
    width(cfg.aiWidth || 410)
    sync()
    remember()
    panel.hidden = false
    $('#aiToggle').classList.add('on')
    $('#aiToggle').setAttribute('aria-expanded', 'true')
    unload()
    reset()
  }
  function close() {
    unload()
    panel.hidden = true
    reset()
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
  scope.onchange = changed
  prompt.oninput = changed
  function choose(label) {
    cancelFill()
    last = null
    prompt.value = tasks[label]
    scope.value = label === '总结文档' ? 'document' : 'selection'
    for (const b of $('#aiQuick').children)
      b.classList.toggle('on', b.textContent === label)
    refresh()
    if (!hasDocument(current)) status.textContent = '请先打开一份文档。'
    else if (current.pages && label === '总结文档')
      status.textContent = '大文件按页读取，请先选中需要总结的部分。'
    else if (canFill() && cfg[autoKey()] !== false) run.click()
    else if (canFill())
      status.textContent = '提示词已准备好，点击「填入网页」继续。'
    else
      status.textContent = api()
        ? info.model
          ? info.model + ' · ' + new URL(info.base).host
          : '请先配置 API。'
        : '复制后在网页输入框粘贴并发送。'
  }
  for (const label of Object.keys(tasks)) {
    const b = el('button', $('#aiQuick'), '', label)
    b.onmousedown = (e) => e.preventDefault()
    b.onclick = () => choose(label)
  }
  desktop.onAIAction(async (label) => {
    if (document.body.classList.contains('fullscreen'))
      await call('action', 'leaveFull')
    await open()
    remember()
    choose(label)
  })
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
    const bottom =
      answer.scrollTop + answer.clientHeight >= answer.scrollHeight - 24
    answer.append(text)
    if (bottom) answer.scrollTop = answer.scrollHeight
  })
  async function send(snap, content) {
    const id = ++request
    $('#aiOriginal').hidden = !snap.selected
    $('#aiOriginal pre').textContent = snap.selected
    busy = true
    last = { snap, content }
    result = null
    answer.textContent = ''
    status.textContent = '正在生成 · ' + info.model
    refresh()
    try {
      const full = await call('aiAsk', id, content)
      if (id !== request) return
      // The invoke reply can arrive before the last streaming event.
      answer.textContent = full
      result = snap
      status.textContent = '生成完成 · 请核对回答后再写入正文'
    } catch (e) {
      if (id === request) status.textContent = message(e)
    } finally {
      if (id === request) {
        busy = false
        refresh()
      }
    }
  }
  let fillId = 0
  function cancelFill() {
    fillId++
    if (consent.open) consent.close()
  }
  async function fill(content) {
    cancelFill()
    const id = fillId,
      site = provider.value,
      key = autoKey()
    if (content?.length > 200000) {
      status.textContent = '内容超过 20 万字符，请缩小范围或手动复制。'
      return
    }
    if (!cfg[key]) {
      const name = provider.selectedOptions[0].textContent.split(' · ')[0]
      $('#aiConsentText').textContent =
        '允许将指令和所选范围的内容填入' +
        name +
        '？即使尚未点击发送，网站也可能读取输入框内容。以后选择快捷指令会直接填入，仍需你手动发送。'
      $('#aiConsent button[value=allow]').textContent = content
        ? '允许并填入'
        : '允许'
      consent.returnValue = ''
      consent.showModal()
      await new Promise((resolve) =>
        consent.addEventListener('close', resolve, { once: true }),
      )
      if (id !== fillId) return
      if (consent.returnValue !== 'allow') {
        cfg[key] = false
        schedule()
        status.textContent = '未填入，可使用「复制提示词」。'
        return
      }
      cfg[key] = true
      reflectAuto()
      schedule()
    }
    if (content === null) {
      status.textContent = '已开启快捷指令自动填入。'
      return
    }
    if (!showing) loadWeb()
    else bounds()
    status.textContent = '正在等待网页输入框…'
    const until = Date.now() + 15000
    while (id === fillId && Date.now() < until) {
      const state = await call('aiFill', site, content).catch(() => 'check')
      if (id !== fillId) return
      if (state !== 'waiting') {
        status.textContent = {
          filled: '已填入，请检查内容并在网页中手动发送。',
          occupied: '网页已有输入，未覆盖。清空后可再次填入。',
          login: '请先在网页中登录，然后点击「填入网页」。',
          blocked: '当前页面无法填入，请使用「复制提示词」。',
          check: '未能确认填入结果，请检查输入框或使用「复制提示词」。',
        }[state]
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    if (id === fillId)
      status.textContent =
        '未找到可用输入框，请登录后重试或使用「复制提示词」。'
  }
  run.onclick = () => perform(false)
  $('#aiManual').onclick = () => perform(true)
  async function perform(manual) {
    cancelFill()
    if (busy) return call('aiStop')
    if (api() && !info.model) return configure()
    const snap = target()
    const source = context(snap)
    if (!prompt.value.trim()) return prompt.focus()
    if (scope.value !== 'none' && !source.trim()) {
      status.textContent = '请先选择正文，或切换发送范围。'
      return
    }
    const content =
      prompt.value.trim() +
      (source ? '\n\n<材料>\n' + source + '\n</材料>' : '')
    if (api()) return send(snap, content)
    if (canFill() && !manual) return fill(content)
    await call('copy', content)
    status.textContent = '已复制，请在网页中按 Ctrl+V 粘贴并发送。'
  }
  prompt.onkeydown = (e) => {
    if (e.ctrlKey && e.key === 'Enter' && !e.isComposing) run.click()
  }
  $('#aiRetry').onclick = () => send(last.snap, last.content)
  $('#aiCopy').onclick = async () => {
    await call('copy', answer.textContent)
    status.textContent = '回答已复制'
  }
  function applyAnswer(replace) {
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
      documentValue(t) !== r.text ||
      (r.range &&
        (!t.body.contains(r.range.commonAncestorContainer) ||
          r.range.toString() !== r.selected))
    ) {
      status.textContent = '原文或选区已变化，请重新生成或复制回答。'
      return
    }
    const insert = answer.textContent
    if (usesSource(t)) {
      t.sourceView.replaceMatches([
        { from: replace ? r.from : r.to, to: r.to, insert },
      ])
      t.sourceView.focus()
    } else {
      const s = getSelection()
      const saved = r.range.cloneRange()
      if (!replace) saved.collapse(false)
      const undo = t.editor.vditor.undo
      undo.addToUndoStack(t.editor.vditor)
      t.body.focus()
      s.removeAllRanges()
      s.addRange(saved)
      if (!document.execCommand('insertText', false, insert)) {
        status.textContent = '此处无法写入，请复制回答。'
        return
      }
      undo.addToUndoStack(t.editor.vditor)
      dirty(t)
    }
    result = null
    status.textContent = '已写入，可按 Ctrl+Z 撤销。'
    refresh()
  }
  $('#aiInsert').onclick = () => applyAnswer(false)
  $('#aiReplace').onclick = () => applyAnswer(true)
  function values() {
    return {
      base: $('#aiBase').value,
      model: $('#aiModel').value,
      key: $('#aiKey').value,
      clear: $('#aiClear').checked,
      local: $('#aiLocal').checked,
    }
  }
  async function configure() {
    await ready
    cancelFill()
    if (busy) return notice('请先停止生成')
    $('#prefs').close()
    $('#aiBase').value = info.base || ''
    $('#aiModel').value = info.model || ''
    $('#aiLocal').checked = info.local
    $('#aiKey').placeholder = info.hasKey
      ? '已加密保存，留空不变'
      : '本机模型可留空'
    $('#aiClear').checked = false
    $('#aiCheck').textContent = ''
    dialog.showModal()
  }
  $('#aiPrefs').onclick = $('#aiConfig').onclick = configure
  $('#aiCancel').onclick = () => dialog.close()
  dialog.onclose = () => {
    if (testing) call('aiStop')
    $('#aiKey').value = ''
  }
  $('#aiTest').onclick = async () => {
    testing = true
    $('#aiSave').disabled = $('#aiTest').disabled = true
    $('#aiCheck').textContent = '正在测试…'
    try {
      await call('aiAsk', 'test', '', values())
      $('#aiCheck').textContent = '连接成功'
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
      info = await call('aiSave', values())
      dialog.close()
      cfg.aiProvider = 'api'
      schedule()
      await open()
      sources()
      unload()
      reset()
    } catch (err) {
      $('#aiCheck').textContent = message(err)
    }
  }
})()
