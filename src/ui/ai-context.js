// Keep the live Range untouched for write-back. Only serialize a detached
// copy, including the Markdown wrappers omitted by Range.cloneContents().
function aiRangeMarkdown(t, range, text) {
  if (!range || range.collapsed) return ''
  const r = range.cloneRange()
  const element = (n) => (n.nodeType === Node.TEXT_NODE ? n.parentElement : n)
  const blockAt = (n) => element(n)?.closest('.vditor-wysiwyg__block')
  const first = blockAt(r.startContainer),
    last = blockAt(r.endContainer)
  // A rendered diagram or formula is atomic. Highlighted code, however,
  // can be selected from the middle, including across paragraph boundaries.
  function codeEdge(block, start) {
    if (block?.dataset.type !== 'code-block') return
    const origin = block.querySelector(':scope > pre:first-child > code')
    const edge = start ? range.startContainer : range.endContainer
    const code = element(edge)?.closest('pre > code')
    if (!origin || !code || code.querySelector('svg,.katex')) return
    const portion = range.cloneRange()
    if (first !== last) {
      if (start) portion.setEnd(code, code.childNodes.length)
      else portion.setStart(code, 0)
    }
    const part = portion.toString()
    const raw = origin.textContent
    if (part.trimEnd() === raw.trimEnd()) return
    if (raw.includes(part)) return part
  }
  const prefix = codeEdge(first, true)
  if (first && first === last && prefix != null) return prefix
  const suffix = codeEdge(last, false)
  if (first) {
    if (prefix != null) r.setStartAfter(first)
    else r.setStartBefore(first)
  }
  if (last) {
    if (suffix != null) r.setEndBefore(last)
    else r.setEndAfter(last)
  }
  for (const start of [true, false]) {
    let node = start ? r.startContainer : r.endContainer
    while (node !== t.body && node.parentNode) {
      const offset = start ? r.startOffset : r.endOffset
      const length =
        node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length
      if (offset !== (start ? 0 : length)) break
      if (start) r.setStartBefore(node)
      else r.setEndAfter(node)
      node = node.parentNode
    }
  }
  // Full selections must preserve verbatim source, including blank lines
  // and Markdown constructs that the visual editor normalizes.
  if (
    prefix == null &&
    suffix == null &&
    r.startContainer === t.body &&
    r.startOffset === 0 &&
    r.endContainer === t.body &&
    r.endOffset === t.body.childNodes.length &&
    (t.mode !== 'split' || t.raw === text)
  )
    return text
  const lute = t.editor.vditor.lute
  const holder = document.createElement('div')
  holder.append(r.cloneContents())
  holder
    .querySelectorAll('.vditor-wysiwyg__preview,.vditor-copy,svg,.katex')
    .forEach((n) => n.remove())
  const md = lute.VditorDOM2Md(holder.innerHTML).replace(/\n$/, '')
  if (prefix != null || suffix != null)
    return [prefix?.replace(/\n$/, ''), md, suffix].filter(Boolean).join('\n\n')
  if (!md || text.includes(md)) return md
  // Resolve an unambiguous canonical fragment inside the actual selected blocks,
  // retaining original delimiters only when they round-trip independently.
  const topNode = (node) => {
    while (node && node.parentNode !== t.body) node = node.parentNode
    return node
  }
  const children = [...t.body.children]
  const a = children.indexOf(topNode(range.startContainer)),
    b = children.indexOf(topNode(range.endContainer))
  if (a >= 0 && b >= a && text.length < 1000000) {
    const blocks = editorBlocks(text)
    if (blocks.length === children.length) {
      const raw = text
        .split('\n')
        .slice(blocks[a].map[0], blocks[b].map[1])
        .join('\n')
      if (!raw.includes(md) && raw.length < 32000) {
        const canonical = (x) =>
          lute.VditorDOM2Md(lute.Md2VditorDOM(x)).trimEnd()
        const full = canonical(raw),
          start = full.indexOf(md)
        if (start >= 0 && start === full.lastIndexOf(md)) {
          const delta = Diff.diffChars(full, raw, { maxEditLength: 512 })
          if (delta) {
            let x = 0,
              y = 0,
              lo,
              hi
            for (const d of delta) {
              const n = d.value.length
              if (!d.added && !d.removed) {
                if (start >= x && start < x + n) lo = y + start - x
                if (start + md.length > x && start + md.length <= x + n)
                  hi = y + start + md.length - x
              }
              if (!d.added) x += n
              if (!d.removed) y += n
            }
            if (lo != null && hi != null)
              for (let i = 0; i <= 3; i++)
                for (let j = 0; j <= 3; j++) {
                  const part = raw.slice(Math.max(0, lo - i), hi + j)
                  if (part.trim() === part && canonical(part) === md.trimEnd())
                    return part
                }
          }
        }
      }
    }
  }
  // Preserve original fence delimiters, table spacing and blank lines when
  // a complete block range round-trips to the same Markdown.
  if (r.startContainer === t.body && r.endContainer === t.body) {
    const nodes = [...t.body.children]
    const blocks = editorBlocks(text)
    const from = nodes.indexOf(t.body.childNodes[r.startOffset])
    const to = nodes.indexOf(t.body.childNodes[r.endOffset - 1])
    if (from >= 0 && to >= from && blocks.length === nodes.length) {
      const raw = text
        .split('\n')
        .slice(blocks[from].map[0], blocks[to].map[1])
        .join('\n')
      if (lute.VditorDOM2Md(lute.Md2VditorDOM(raw)).trimEnd() === md.trimEnd())
        return raw
    }
  }
  return md
}

// Resolve the current location without sending any surrounding text implicitly.
function aiChapters(text) {
  const lines = text.split('\n'),
    offsets = [0]
  for (const line of lines) offsets.push(offsets.at(-1) + line.length + 1)
  const heads = positionParser
    .parse(text, {})
    .filter((t) => t.type === 'heading_open' && t.map)
  return heads.map((h, i) => {
    let end = i + 1
    while (heads[end] && heads[end].tag > h.tag) end++
    const start = h.map[0]
    return {
      label: lines[start].replace(/^#+\s*/, ''),
      from: offsets[start],
      to: offsets[heads[end]?.map[0]] ?? text.length,
    }
  })
}
function aiLocation(snap) {
  if (snap.from != null) return snap.from
  if (!snap.range) return -1
  const before = snap.range.cloneRange()
  before.selectNodeContents(snap.t.body)
  before.setEnd(snap.range.startContainer, snap.range.startOffset)
  const prefix = before.toString()
  if (snap.selected) {
    const found = snap.text.indexOf(snap.selected)
    if (found !== -1 && found === snap.text.lastIndexOf(snap.selected))
      return found
  }
  const headings = [...snap.t.body.querySelectorAll('h1,h2,h3,h4,h5,h6')]
  const i = headings.filter((h) => before.intersectsNode(h)).length - 1
  const start = i < 0 ? 0 : (aiChapters(snap.text)[i]?.from ?? 0)
  const needle = snap.selected || prefix.slice(-24)
  const pos = snap.text.indexOf(needle, start)
  return pos < 0 ? start : pos + (snap.selected ? 0 : needle.length)
}
function aiContext(snap, mode) {
  if (!snap.t || mode === 'none') return ''
  if (mode === 'document') return snap.text
  if (mode === 'selection') return snap.selected
  if (snap.t.pages) return ''
  const { text, selected } = snap
  if (mode === 'around') {
    if (!selected) return ''
    if (snap.from != null)
      return text.slice(Math.max(0, snap.from - 500), snap.to + 500)
    if (!snap.range) return ''
    const a = snap.range.cloneRange(),
      b = a.cloneRange()
    a.selectNodeContents(snap.t.body)
    a.setEnd(snap.range.startContainer, snap.range.startOffset)
    b.selectNodeContents(snap.t.body)
    b.setStart(snap.range.endContainer, snap.range.endOffset)
    const at = aiLocation(snap)
    if (at >= 0 && text.startsWith(selected, at))
      return text.slice(Math.max(0, at - 500), at + selected.length + 500)
    return (
      aiRangeMarkdown(snap.t, a, text).slice(-500) +
      selected +
      aiRangeMarkdown(snap.t, b, text).slice(0, 500)
    )
  }
  if (snap.t.language || text.length > 1000000) return ''
  const at = aiLocation(snap)
  const chapter = aiChapters(text).findLast((h) => h.from <= at)
  return chapter ? text.slice(chapter.from, chapter.to) : ''
}
function aiRecommended(snap) {
  if (!snap?.selected) return []
  const text = snap.selected.slice(0, 4000),
    lang = snap.t.language || ''
  const node = snap.range?.startContainer
  const block = (node?.nodeType === 1 ? node : node?.parentElement)?.closest(
    'pre:not(.vditor-reset),table,.vditor-wysiwyg__block',
  )
  const prefix = snap.from == null ? '' : snap.text.slice(0, snap.from)
  const fence = prefix.match(/^ *(?:~~~|```)[^\n]*/gm) || []
  const type =
    (fence.length % 2 ? fence.at(-1) : '') +
    ' ' +
    (block?.querySelector('code')?.className || '')
  if (
    /mermaid/i.test(type) ||
    /^(?:```mermaid|flowchart |sequenceDiagram|graph [A-Z])/m.test(text)
  )
    return ['解释图表', '优化布局', '修复语法']
  if (
    /math|latex/.test(type) ||
    /^\$|\\(?:frac|sum|int|sqrt)\b/.test(text) ||
    prefix.split('$$').length % 2 === 0
  )
    return ['解释公式', '推导过程']
  if (block?.matches('table') || /^\s*\|.+\|/m.test(text))
    return ['分析数据', '补充内容']
  if (
    /json|yaml|yml|toml|xml|ini/i.test(lang + type) ||
    /^\s*[{[]\s*"/.test(text)
  )
    return ['解释配置', '检查错误']
  if (
    block ||
    type.trim() ||
    /^(?:```|def |function |const |class |import )/m.test(text)
  )
    return ['解释代码', '添加注释', '优化代码']
  return (text.match(/[a-z]/gi)?.length || 0) >
    (text.match(/[\u4e00-\u9fff]/g)?.length || 0)
    ? ['翻译', '解释选中', '润色']
    : ['润色', '扩写', '缩写']
}
