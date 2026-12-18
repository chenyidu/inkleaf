// Only store the quote, its offset and the answer. Never modify editor DOM.
function aiNotes(render, quote, insert) {
  const rail = el('div', $('#work'), 'aiNoteRail')
  const card = el('div', document.body, 'aiNoteCard aiMarkdown')
  card.hidden = true
  let opened, frame
  async function load(t) {
    if (!t || t.home || t.pages) return
    if (!t.aiNotes || t.aiNotesPath !== t.path) {
      t.aiNotesPath = t.path
      t.aiNotes = t.path ? call('aiNotes', t.path) : Promise.resolve([])
    }
    const items = await t.aiNotes
    if (t === current) schedule()
    return items
  }
  function close() {
    card.hidden = true
    opened = null
    card.replaceChildren()
  }
  async function save(t, items) {
    try {
      if (t.path) await call('aiNotes', t.path, items)
      else notice('草稿批注暂存在本页签，关闭页签后清除。')
    } catch (e) {
      notice('批注仅在本次会话中保留：' + e.message)
    }
  }
  async function add(snap, answer, full) {
    const t = snap.t
    if (!t || t.pages || !tabs.includes(t) || t.path !== snap.path)
      return notice('原文档已关闭或变更，请在会话中查看回答。')
    try {
      const items = await load(t)
      const item = {
        text: full ? '' : snap.selected,
        visible: full ? undefined : snap.rangeText,
        at: full ? 0 : snap.at,
        answer,
      }
      items.push(item)
      await save(t, items)
      if (t === current) {
        show(item, t, items)
        schedule()
      }
    } catch (e) {
      notice(e.message)
    }
  }
  function show(item, t, items) {
    if (opened === item) return close()
    opened = item
    card.replaceChildren()
    const head = el('div', card, 'aiRow')
    el('strong', head, '', item.text ? 'AI 批注' : '全文审阅')
    el('button', head, '', '‹').onclick = () =>
      show(
        items[(items.indexOf(item) + items.length - 1) % items.length],
        t,
        items,
      )
    el('small', head, '', items.indexOf(item) + 1 + ' / ' + items.length)
    el('button', head, '', '›').onclick = () =>
      show(items[(items.indexOf(item) + 1) % items.length], t, items)
    el('button', head, '', '收起').onclick = close
    const body = el('div', card, 'aiNoteBody')
    if (item.text) el('blockquote', body, '', item.text)
    render(el('div', body), item.answer)
    const actions = el('div', card, 'aiRow')
    el('button', actions, '', '引用追问').onclick = () => {
      close()
      quote('AI 批注', [item.text, item.answer].join('\n'))
    }
    const write = el('button', actions, '', '插入正文')
    write.disabled = t.reading
    write.onclick = () => {
      close()
      insert({ answer: item.answer })
    }
    el('button', actions, '', '删除').onclick = async (e) => {
      if (e.currentTarget.textContent === '删除') {
        e.currentTarget.textContent = '确认删除'
        return
      }
      close()
      items.splice(items.indexOf(item), 1)
      await save(t, items)
      schedule()
    }
    card.hidden = false
    place()
  }
  function place() {
    const box = $('#work').getBoundingClientRect()
    card.style.right = innerWidth - box.right + 40 + 'px'
    card.style.top = box.top + 12 + 'px'
    card.style.maxHeight = Math.max(100, box.height - 24) + 'px'
    card.style.width = Math.min(360, box.width - 50) + 'px'
  }
  function anchor(t, item) {
    if (!item.text) return null
    if (usesSource(t)) {
      const text = t.sourceView.text()
      let pos = item.at
      if (pos < 0 || !text.startsWith(item.text, pos)) {
        pos = text.indexOf(item.text)
        if (pos < 0 || pos !== text.lastIndexOf(item.text)) return null
      }
      return () => t.sourceView.rangeBox(pos, pos)
    }
    const walker = document.createTreeWalker(t.body, NodeFilter.SHOW_TEXT)
    const nodes = []
    let text = ''
    while (walker.nextNode()) {
      const node = walker.currentNode
      if (node.parentElement.closest('svg,.katex,.vditor-wysiwyg__preview'))
        continue
      nodes.push({ start: text.length, node })
      text += node.data
    }
    const needle = (item.visible || item.text).replace(/\n\n/g, '')
    const at = text.indexOf(needle)
    if (at < 0 || at !== text.lastIndexOf(needle)) return null
    const { node, start } = nodes.findLast((x) => x.start <= at)
    const r = document.createRange()
    r.setStart(node, at - start)
    r.setEnd(node, Math.min(node.length, at - start + 1))
    return () => r.getBoundingClientRect()
  }
  let markers = []
  async function draw() {
    const t = current
    rail.replaceChildren()
    markers = []
    if (!hasDocument(t) || t.pages || !t.aiNotes) return
    const items = await t.aiNotes.catch(() => [])
    if (current !== t || !items.length) return
    const all = el('button', rail, 'aiNoteAll', 'AI ' + items.length)
    all.title = '查看全部 AI 批注'
    all.onclick = () => show(items[0], t, items)
    for (const [i, item] of items.entries()) {
      const locate = anchor(t, item)
      const button = el('button', rail, 'aiNoteMark', String(i + 1))
      button.title =
        (!locate && item.text ? '未定位 · ' : '') +
        (item.text || '全文审阅').slice(0, 60)
      button.onclick = () => show(item, t, items)
      markers.push({ locate, button, item })
    }
    layout()
  }
  function layout() {
    if (!markers.length) return
    const box = rail.getBoundingClientRect()
    const occupied = []
    for (const { locate, button, item } of markers) {
      const rect = locate?.()
      const y = rect?.top - box.top
      button.hidden =
        !rect ||
        y < 34 ||
        y > box.height - 24 ||
        occupied.some((v) => Math.abs(v - y) < 24)
      if (!button.hidden) {
        button.style.top = y + 'px'
        occupied.push(y)
      }
      if (opened === item)
        card.querySelector('strong').textContent =
          !locate && item.text
            ? 'AI 批注 · 未定位'
            : item.text
              ? 'AI 批注'
              : '全文审阅'
    }
    if (opened) place()
  }
  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(draw)
  }
  let active, mode
  function sync() {
    if (
      active === current &&
      mode === current?.mode &&
      current?.aiNotesPath === current?.path
    ) {
      schedule()
      return
    }
    active = current
    mode = current?.mode
    close()
    rail.replaceChildren()
    markers = []
    load(current).catch((e) => notice('批注读取失败：' + e.message))
  }
  window.addEventListener('document-mode', sync)
  document.addEventListener(
    'scroll',
    (e) => {
      if (current?.pane?.contains(e.target)) layout()
    },
    true,
  )
  new ResizeObserver(layout).observe($('#work'))
  let timer
  document.addEventListener(
    'input',
    (e) => {
      if (!markers.length || !current?.pane?.contains(e.target)) return
      clearTimeout(timer)
      timer = setTimeout(schedule, 300)
    },
    true,
  )
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && opened) close()
  })
  return { add }
}
