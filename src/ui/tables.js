// Vditor serializes every table with column padding, even when the edit
// was elsewhere. Only inspect real table blocks, not pipes inside fences.
const tableParser = markdownit({ html: true })
function tableBlocks(text) {
  if (!text || !text.includes('|')) return []
  const tokens = []
  tableParser.block.parse(text, tableParser, {}, tokens)
  const lines = text.split('\n')
  return tokens
    .filter((token) => token.type === 'table_open')
    .map(({ map: [start, end] }) => ({
      start,
      end,
      raw: lines.slice(start, end).join('\n'),
    }))
}

function compactTable(raw) {
  const lines = raw.split('\n')
  const result = []
  for (const [index, line] of lines.entries()) {
    // Only rewrite Vditor pipe rows. Keep indentation and quote markers.
    const match = /^([ \t>]*\|)(.*)\|[ \t]*$/.exec(line)
    if (!match) return raw
    const cells = match[2]
      .split(/(?<!\\)\|/)
      .map((cell) => cell.replace(/^[ \t]+|[ \t]+$/g, ''))
    if (index === 1) {
      if (!cells.every((cell) => /^:?-+:?$/.test(cell))) return raw
      result.push(
        match[1] +
          cells.map((cell) => cell.replace(/-+/, '---')).join('|') +
          '|',
      )
    } else result.push(match[1] + cells.join('|') + '|')
  }
  return result.join('\n')
}

function serializeTables(value, baseline = '', source) {
  if (value === baseline && source !== undefined) return source
  const blocks = tableBlocks(value)
  if (!blocks.length) return value
  const originals = tableBlocks((source || '').replace(/\r\n?/g, '\n'))
  const previous = tableBlocks(baseline)
  const preserved = new Map()
  // Compare against the previous editor snapshot, not the source spelling.
  // Queue duplicate tables separately so distinct original layouts survive.
  if (previous.length === originals.length) {
    previous.forEach(({ raw }, i) => {
      if (!preserved.has(raw)) preserved.set(raw, [])
      preserved.get(raw).push(originals[i].raw)
    })
  }
  const lines = value.split('\n')
  let cursor = 0
  const out = []
  for (const { start, end, raw } of blocks) {
    if (start > cursor) out.push(lines.slice(cursor, start).join('\n'))
    out.push(preserved.get(raw)?.shift() ?? compactTable(raw))
    cursor = end
  }
  if (cursor < lines.length) out.push(lines.slice(cursor).join('\n'))
  return out.join('\n')
}

function constrainTableToolbar(editor) {
  const panel = editor.vditor.wysiwyg.popover
  // Vditor writes inline offsets on every scroll, as low as -8px.
  const update = () => {
    if (
      panel.style.display === 'none' ||
      !panel.querySelector('[data-type="insertRow"]')
    )
      return
    const parent = panel.offsetParent
    if (!parent) return
    const top = Math.max(
      4,
      Math.min(
        parseFloat(panel.style.top) || 0,
        parent.clientHeight - panel.offsetHeight - 4,
      ),
    )
    const left = Math.max(
      4,
      Math.min(
        parseFloat(panel.style.left) || 0,
        parent.clientWidth - panel.offsetWidth - 4,
      ),
    )
    if (panel.style.top !== top + 'px') panel.style.top = top + 'px'
    if (panel.style.left !== left + 'px') panel.style.left = left + 'px'
  }
  const observer = new MutationObserver(update)
  observer.observe(panel, {
    attributes: true,
    attributeFilter: ['style'],
    childList: true,
  })
  const resize = new ResizeObserver(update)
  resize.observe(panel.parentElement)
  return () => {
    observer.disconnect()
    resize.disconnect()
  }
}
