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
  function parse(input) {
    const text = input.value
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
    const command = match(text.trimStart())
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
      item.label = match(input.value.trim())?.label || ''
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
      list.add(new Option('@' + label, String(i))),
    )
    populate()
    dialog.showModal()
    title.focus()
  }
  $('#aiCommandCancel').onclick = () => dialog.close()
  function save(item) {
    const previous = custom()[list.value]
    cfg.aiCommands = custom().filter((x) => x !== previous)
    if (item) cfg.aiCommands.push(item)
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
    save({ label, text: body.value.trim(), mode: mode.value })
  }
  const files = $('#aiReferences'),
    items = $('#aiFiles')
  function documents(filter = '') {
    const chars = Array.from(filter.toLowerCase())
    return tabs.filter((t) => {
      if (!hasDocument(t) || t.pages || t.loading) return false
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
    function option(parent, label, description, text, coversSelection = false) {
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
        add(input, { label, text, coversSelection })
      }
    }
    for (const tab of tabs) {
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
  return {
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
