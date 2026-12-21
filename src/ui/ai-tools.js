// Attachments are explicit snapshots, local to one composer and one request.
function aiTools(builtins, target, changed) {
  const side = $('#aiPrompt'),
    inline = $('#aiInlinePrompt')
  const dialog = $('#aiCommandDialog'),
    list = $('#aiCommandList'),
    title = $('#aiCommandName'),
    body = $('#aiCommandText'),
    mode = $('#aiCommandMode'),
    error = $('#aiCommandError')
  const custom = () => cfg.aiCommands || []
  const commands = () => [
    ...Object.entries(builtins).map(([label, text]) => ({
      label,
      text,
      mode: [
        '扩写',
        '缩写',
        '润色',
        '翻译',
        '优化代码',
        '优化布局',
        '修复语法',
        '补充内容',
      ].includes(label)
        ? 'replace'
        : ![
              '生成表格',
              '生成图表',
              '生成公式',
              '生成代码',
              '续写',
              '添加注释',
            ].includes(label)
          ? 'chat'
          : 'insert',
    })),
    ...custom(),
  ]
  function match(text) {
    return commands().find(
      (c) =>
        text === '@' + c.label ||
        (text.startsWith('@' + c.label) && /\s/.test(text[c.label.length + 1])),
    )
  }
  const state = new Map(
    [side, inline].map((input) => [input, { refs: [], label: '' }]),
  )
  const data = (input) => state.get(input)
  // References remain bound to their local snapshot only while the literal
  // token is present. Typing an arbitrary file name never reads from disk.
  function render(input) {
    const item = data(input)
    for (const ref of item.refs) {
      if (ref.token) continue
      const base = '#' + ref.label
      let token = base,
        i = 2
      while (
        item.refs.some((r) => r.token === token) ||
        input.value.includes(token)
      )
        token = base + '(' + i++ + ')'
      ref.token = token
      input.value = (input.value.trimEnd() + ' ' + token + ' ').trimStart()
    }
    decorate(input)
  }
  function reset(input) {
    state.set(input, { refs: [], label: '' })
    input.value = ''
    decorate(input)
  }
  function set(input, label, context = '') {
    const item = data(input)
    const old = match(input.value.trimStart())?.label || item.label
    let rest = input.value.trim()
    if (old && rest.startsWith('@' + old))
      rest = rest.slice(old.length + 1).trim()
    for (const ref of item.refs)
      if (ref.auto) rest = rest.replace(ref.token, '').trim()
    item.refs = item.refs.filter((r) => !r.auto)
    item.label = label
    input.value = (label ? '@' + label + ' ' : '') + rest
    if (label === '续写' && context.trim())
      item.refs.push({
        label: '光标前文',
        text: context.slice(-2000),
        auto: true,
      })
    render(input)
    if (input === side) changed(label)
  }
  function inlineCommand(text) {
    return commands().find((c) => {
      const i = text.indexOf('@' + c.label)
      return (
        i >= 0 &&
        (!i || !/[a-z0-9_.+-]/i.test(text[i - 1])) &&
        /^($|\s)/.test(text.slice(i + c.label.length + 1))
      )
    })
  }
  function parse(input) {
    const cmd = inlineCommand(input.value)
    const text =
      cmd && !match(input.value.trimStart())
        ? '@' +
          cmd.label +
          ' ' +
          input.value.replace('@' + cmd.label, '').trim()
        : input.value
    // Locate snapshots in the original input. Never search inside inserted documents.
    const spans = data(input)
      .refs.map((ref) => ({
        ref,
        start: text.indexOf(ref.token),
      }))
      .filter(
        ({ ref, start }) =>
          start >= 0 && /^($|\s)/.test(text.slice(start + ref.token.length)),
      )
      .sort(
        (a, b) => a.start - b.start || b.ref.token.length - a.ref.token.length,
      )
    let offset = 0
    const refs = [],
      parts = []
    for (const { ref, start } of spans) {
      if (start < offset) continue
      parts.push(text.slice(offset, start))
      refs.push(ref)
      offset = start + ref.token.length
    }
    parts.push(text.slice(offset))
    return {
      text: parts
        .map((part, i) => (i ? part.trimStart() : part))
        .join('')
        .trim(),
      parts,
      refs,
    }
  }
  // Paint backgrounds only. Native text, caret, selection and IME stay in the textarea.
  function decorate(input) {
    const layer = input.previousElementSibling
    const text = input.value
    const tokens = []
    const command = inlineCommand(text)
    if (command) tokens.push(['@' + command.label, 'command'])
    for (const ref of data(input).refs) tokens.push([ref.token, 'reference'])
    const pending = /(?<![a-zA-Z0-9_.+-])(@[^\s@]*|#[^#\s]*)$/.exec(text)
    const spans = tokens
      .map(([token, type]) => ({
        start: text.indexOf(token),
        token,
        type,
      }))
      .sort((a, b) => a.start - b.start || b.token.length - a.token.length)
    if (pending)
      spans.push({
        start: pending.index,
        token: pending[0],
        type: pending[0][0] === '@' ? 'command' : 'reference',
      })
    layer.replaceChildren()
    let offset = 0
    for (const { start, token, type } of spans) {
      if (start < offset) continue
      layer.append(text.slice(offset, start))
      el('mark', layer, type, token)
      offset = start + token.length
    }
    layer.append(text.slice(offset) + (text.endsWith('\n') ? '\n' : ''))
    layer.scrollTop = input.scrollTop
  }
  for (const input of state.keys()) {
    const box = document.createElement('div')
    box.className = 'aiInputBox'
    input.before(box)
    const layer = el('div', box, 'aiHighlights')
    layer.setAttribute('aria-hidden', 'true')
    box.append(input)
    input.addEventListener('scroll', () => (layer.scrollTop = input.scrollTop))
    input.addEventListener('input', () => {
      const item = data(input)
      item.refs = parse(input).refs
      item.label = inlineCommand(input.value)?.label || ''
      decorate(input)
    })
  }
  function question(input) {
    return parse(input).text
  }
  function expandReferences(input) {
    const { parts, refs } = parse(input)
    return parts
      .map((part, i) => {
        const ref = refs[i]
        if (!ref) return part
        const value = ref.original
          ? ref.text
          : '【引用：' + ref.label + '】\n' + ref.text
        return part.trimEnd() + '\n\n<材料>\n' + value + '\n</材料>\n\n'
      })
      .join('')
      .trim()
  }
  function populate() {
    const item = custom()[list.value]
    $('#cmdGroup').value = item?.group || ''
    title.value = item?.label || ''
    body.value = item?.text || ''
    mode.value = item?.mode || 'chat'
    error.textContent = ''
    $('#aiCommandDelete').hidden = !item
    $('#aiCommandDelete').textContent = '删除'
  }
  list.onchange = populate
  $('#aiManage').onclick = () => {
    list.replaceChildren(new Option('＋ 新建指令', ''))
    custom().forEach(({ label }, i) =>
      list.add(
        new Option(
          (custom()[i].group ? '[' + custom()[i].group + '] ' : '') +
            '@' +
            label,
          String(i),
        ),
      ),
    )
    populate()
    dialog.showModal()
    title.focus()
  }
  $('#aiCommandCancel').onclick = () => dialog.close()
  function save(item) {
    const previous = custom()[list.value]
    if (previous && item)
      cfg.aiCommands = custom().map((x) => (x === previous ? item : x))
    else if (item) cfg.aiCommands = [...custom(), item]
    else cfg.aiCommands = custom().filter((x) => x !== previous)
    for (const input of state.keys())
      if (previous && data(input).label === previous.label)
        set(input, item?.label || '')
    schedule()
    dialog.close()
  }
  $('#aiCommandDelete').onclick = (e) => {
    if (e.currentTarget.textContent === '确认删除') save(null)
    else e.currentTarget.textContent = '确认删除'
  }
  $('#aiCommandForm').onsubmit = (e) => {
    e.preventDefault()
    const label = title.value.trim().replace(/^@/, '')
    if (!label || /[\s@]/.test(label) || !body.value.trim())
      return (error.textContent = '请填写提示词，名称中不能包含空格或 @。')
    if (commands().some((c) => c.label === label && c !== custom()[list.value]))
      return (error.textContent = '这个名称已被使用。')
    save({
      label,
      group: $('#cmdGroup').value.trim(),
      text: body.value.trim(),
      mode: mode.value,
    })
  }
  for (const [id, d] of [
    ['cmdUp', -1],
    ['cmdDown', 1],
  ])
    $('#' + id).onclick = () => {
      if (list.value === '') return
      const i = Number(list.value),
        items = custom()
      if (!items[i + d]) return
      ;[items[i], items[i + d]] = [items[i + d], items[i]]

      const options = items.map(
        (c, i) =>
          new Option(
            (c.group ? '[' + c.group + '] ' : '') + '@' + c.label,
            String(i),
          ),
      )
      list.replaceChildren(new Option('＋ 新建指令', ''), ...options)
      list.value = String(i + d)
      schedule()
    }
  $('#cmdExport').onclick = () => call('exportCommands', custom())
  $('#cmdImport').onclick = () => $('#cmdFile').click()
  $('#cmdFile').onchange = async (e) => {
    try {
      const file = e.target.files[0]
      if (!file || file.size > 1000000) throw Error()
      const items = JSON.parse(await file.text())
      if (
        !Array.isArray(items) ||
        !items.every(
          (c) =>
            typeof c.label === 'string' &&
            /^[^\s@]{1,24}$/.test(c.label) &&
            typeof c.text === 'string' &&
            c.text.trim() &&
            c.text.length <= 10000 &&
            ['replace', 'chat', 'insert'].includes(c.mode),
        )
      )
        throw Error()
      let count = 0
      for (const { label, text, mode, group } of items) {
        if (commands().some((x) => x.label === label)) continue
        cfg.aiCommands = [
          ...custom(),
          {
            label,
            text,
            mode,
            group: typeof group === 'string' ? group.slice(0, 24) : '',
          },
        ]
        count++
      }
      schedule()
      dialog.close()
      notice('已导入 ' + count + ' 条指令，重名项已跳过')
    } catch {
      error.textContent = '请选择有效的指令 JSON 文件'
    }
    e.target.value = ''
  }
  const files = $('#aiReferences'),
    items = $('#aiFiles')
  function documents(filter = '') {
    const chars = Array.from(filter.toLowerCase())
    return tabs.filter((t) => {
      if ((!hasDocument(t) && !t.lazy) || t.pages || t.loading) return false
      const file = name(t).toLowerCase()
      let i = 0
      return chars.every((c) => {
        i = file.indexOf(c, i) + 1
        return !!i
      })
    })
  }
  function add(input, ref) {
    if (!ref.text?.trim() || ref.text.length > 200000)
      return notice('引用内容为空或超过 20 万字符')
    const refs = data(input).refs
    if (!refs.some((r) => r.label === ref.label && r.text === ref.text))
      refs.push(ref)
    render(input)
    input.focus()
    if (input === side) changed()
  }
  function attach(input) {
    const refs = data(input).refs
    items.replaceChildren()
    function option(
      parent,
      label,
      description,
      text,
      coversSelection = false,
      tab,
      chapter,
    ) {
      if (!text?.trim()) return
      const b = el('button', parent, 'aiFile')
      el('span', b, '', description)
      const selected = refs.some((r) => r.label === label && r.text === text)
      const tooLarge = text.length > 200000
      el(
        'small',
        b,
        '',
        selected
          ? '已引用'
          : tooLarge
            ? '超出 20 万字符'
            : text.length + ' 字符',
      )
      b.disabled = selected || tooLarge
      b.onclick = () => {
        files.close()
        add(input, { label, text, coversSelection, tab, chapter })
      }
    }
    for (const tab of tabs) {
      if (tab.lazy) {
        const row = el('div', items, 'aiReference')
        const load = el('button', row, 'aiFile', name(tab) + ' · 读取内容')
        load.onclick = async () => {
          const snapshot = await referenceSnapshot(tab)
          if (!snapshot || !row.isConnected) return
          row.replaceChildren()
          option(row, name(tab), name(tab), snapshot.text, false, tab)
          if (!snapshot.language && snapshot.text.length <= 1000000)
            for (const h of aiChapters(snapshot.text))
              option(
                row,
                name(tab) + ' · ' + h.label,
                h.label,
                snapshot.text.slice(h.from, h.to),
                false,
                tab,
                h.label,
              )
          if (!row.children.length) el('small', row, '', '文档内容为空')
        }
        continue
      }
      if (!hasDocument(tab) || tab.pages || tab.loading) continue
      const file = name(tab),
        text = documentValue(tab)
      if (!text.trim()) continue
      const row = el('div', items, 'aiReference')
      option(
        row,
        file,
        file +
          (tab === current ? ' · 当前' : '') +
          (tab.dirty ? ' · 未保存' : ''),
        text,
        false,
        tab,
      )
      const selection =
        tab === current
          ? target().selected
          : usesSource(tab)
            ? (() => {
                const { from, to } = tab.sourceView.selection()
                return text.slice(from, to)
              })()
            : ''
      option(row, file + ' · 选区', '选中文字', selection, tab === current)
      if (tab === current) {
        const snap = target()
        option(
          row,
          file + ' · 选区及上下文',
          '选区及上下文',
          aiContext(snap, 'around'),
          true,
        )
        option(
          row,
          file + ' · 当前章节',
          '当前章节',
          aiContext(snap, 'chapter'),
          true,
        )
      }
      if (tab.language || text.length > 1000000) continue
      const sections = el('details', row)
      el('summary', sections, '', '按章节引用')
      sections.ontoggle = () => {
        if (!sections.open || sections.childElementCount > 1) return
        const headings = aiChapters(text)
        if (!headings.length) el('p', sections, '', '没有可引用的标题')
        for (const h of headings)
          option(
            sections,
            file + ' · ' + h.label,
            h.label,
            text.slice(h.from, h.to),
            false,
            tab,
            h.label,
          )
      }
    }
    if (!items.children.length) el('p', items, '', '没有可引用的非空文档。')
    files.showModal()
  }
  $('#aiFilesClose').onclick = () => files.close()
  files.onclose = () => items.replaceChildren()
  $('#aiAttach').onclick = () => attach(side)
  $('#aiInlineAttach').onclick = () => attach(inline)
  const sent = [],
    cursor = new WeakMap()
  function record(input) {
    const value = question(input)
    if (value && value !== sent[0]) sent.unshift(value)
    sent.length = Math.min(sent.length, 50)
    cursor.delete(input)
  }
  function recall(input, d) {
    const i = cursor.get(input) ?? -1
    if (!sent.length || (input.value && (i < 0 || input.value !== sent[i])))
      return false
    const next = Math.max(-1, Math.min(sent.length - 1, i + d))
    reset(input)
    input.value = sent[next] || ''
    cursor.set(input, next)
    render(input)
    return true
  }
  const popup = el('div', document.body, 'refCard')
  popup.id = 'aiRefCard'
  popup.popover = 'auto'
  let timer
  popup.onmouseenter = () => clearTimeout(timer)
  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(() => popup.hidePopover(), 300)
  }
  popup.onmouseleave = later
  for (const input of [inline, side]) {
    input.addEventListener('mouseleave', later)
    input.addEventListener('input', () => popup.hidePopover())
    input.addEventListener('mousemove', (e) => {
      const mark = [
        ...input.previousElementSibling.querySelectorAll('mark.reference'),
      ].find((m) =>
        [...m.getClientRects()].some(
          (r) =>
            r.left <= e.clientX &&
            r.right >= e.clientX &&
            r.top <= e.clientY &&
            r.bottom >= e.clientY,
        ),
      )
      const ref = data(input).refs.find((r) => r.token === mark?.textContent)
      if (!ref) return later()
      clearTimeout(timer)
      popup.replaceChildren()
      el('strong', popup, '', ref.label)
      const body = el('pre', popup, '', ref.text)
      if (ref.tab)
        el('button', popup, '', '刷新引用').onclick = async () => {
          if (!tabs.includes(ref.tab) || ref.tab.pages)
            return notice('原文档不可用')
          const snapshot = await referenceSnapshot(ref.tab)
          if (!snapshot) return
          let text = snapshot.text
          if (ref.chapter) {
            const chapters = aiChapters(text).filter(
              (h) => h.label === ref.chapter,
            )
            if (chapters.length !== 1)
              return notice('无法唯一定位章节，请重新引用')
            text = text.slice(chapters[0].from, chapters[0].to)
          }
          if (!text.trim()) return notice('引用已为空')
          body.textContent = ref.text = text
          changed()
        }
      el('button', popup, '', '移除').onclick = () => {
        input.value = input.value.replace(ref.token, '')
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.focus()
      }
      popup.showPopover()
      const r = mark.getBoundingClientRect()
      popup.style.left =
        Math.max(6, Math.min(innerWidth - popup.offsetWidth - 6, r.left)) + 'px'
      popup.style.top =
        (r.top > popup.offsetHeight + 6
          ? r.top - popup.offsetHeight - 5
          : r.bottom + 5) + 'px'
    })
  }
  return {
    record,
    recall,
    target,
    documents,
    add,
    render,
    commands,
    match,
    reset,
    set,
    question,
    expandReferences,
    data,
  }
}
