import { undo, redo, isolateHistory } from '@codemirror/commands'

// Each toolbar action is a single undoable transaction on the Markdown source.
function apply(view, changes, anchor, head = anchor) {
  view.dispatch({
    changes,
    selection: { anchor, head },
    scrollIntoView: true,
    annotations: isolateHistory.of('full'),
    userEvent: 'input.format',
  })
  view.focus()
}

export function insertMarkdown(
  view,
  markdown,
  inline = false,
  start = markdown.length,
  end = start,
  append = false,
) {
  const { doc, selection } = view.state
  const { to } = selection.main
  const from = append ? to : selection.main.from
  const before = doc.sliceString(Math.max(0, from - 2), from)
  const after = doc.sliceString(to, to + 2)
  const prefix =
    inline || !before ? '' : '\n\n'.slice(before.match(/\n*$/)[0].length)
  const suffix =
    inline || !after ? '' : '\n\n'.slice(after.match(/^\n*/)[0].length)
  const offset = from + prefix.length
  apply(
    view,
    { from, to, insert: prefix + markdown + suffix },
    offset + start,
    offset + end,
  )
}

const prefixes = {
  list: '- ',
  'ordered-list': '1. ',
  check: '- [ ] ',
  quote: '> ',
}
function formatLines(view, command) {
  const { doc, selection } = view.state
  const { from, to } = selection.main
  const first = doc.lineAt(from).number
  const last = doc.lineAt(Math.max(from, to - 1)).number
  const heading = command.startsWith('h')
  const pattern = heading
    ? /^#{1,6}(?:[ \t]+|$)/
    : command === 'quote'
      ? /^> ?/
      : /^(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/
  const edits = []
  for (let i = first; i <= last; i++) {
    const line = doc.line(i)
    if (first !== last && !line.text.trim()) continue
    const indent = line.text.match(/^\s*/)[0].length
    const at = line.from + indent
    const old = line.text.slice(indent).match(pattern)?.[0] || ''
    const prefix = heading
      ? '#'.repeat(Number(command[1])) + ' '
      : command === 'ordered-list'
        ? edits.length + 1 + '. '
        : prefixes[command]
    const active =
      command === 'check'
        ? /\[[ xX]\]/.test(old)
        : command === 'ordered-list'
          ? /^\d+[.)]\s+$/.test(old)
          : command === 'list'
            ? /^[-+*]\s+$/.test(old)
            : old === prefix
    edits.push({ from: at, to: at + old.length, insert: prefix, active })
  }
  if (!edits.length) return
  const remove = edits.every((e) => e.active)
  const changes = view.state.changes(
    edits.map(({ from, to, insert }) => ({
      from,
      to,
      insert: remove ? '' : insert,
    })),
  )
  apply(view, changes, changes.mapPos(from, 1), changes.mapPos(to, 1))
}

export function formatSource(view, command) {
  const { doc, selection } = view.state
  const { from, to } = selection.main
  const selected = doc.sliceString(from, to)
  if (command === 'undo' || command === 'redo') {
    view.focus()
    return (command === 'undo' ? undo : redo)(view)
  }
  if (command in prefixes || /^h[1-6]$/.test(command))
    return formatLines(view, command)
  if (command === 'line') return insertMarkdown(view, '---', false, 3, 3, true)
  if (command === 'table')
    return insertMarkdown(
      view,
      '|列一|列二|\n|---|---|\n|内容|内容|',
      false,
      1,
      3,
      true,
    )
  if (command === 'link') {
    const label = selected || '链接文字'
    const start = selected ? label.length + 3 : 1
    return insertMarkdown(
      view,
      '[' + label + '](https://)',
      true,
      start,
      start + (selected ? 8 : label.length),
    )
  }
  let longest = 0
  if (command === 'code' || command === 'inline-code') {
    for (const run of selected.matchAll(/`+/g))
      longest = Math.max(longest, run[0].length)
  }
  if (command === 'code') {
    const fence = '`'.repeat(Math.max(3, longest + 1))
    const code = selected || '代码'
    const start = fence.length + 1
    return insertMarkdown(
      view,
      fence + '\n' + code + '\n' + fence,
      false,
      start,
      start + code.length,
    )
  }
  const markers = {
    bold: '**',
    italic: '*',
    strike: '~~',
    'inline-code': '`'.repeat(longest + 1),
  }
  let marker = markers[command]
  if (!marker) return
  if (command === 'inline-code' && /^`|`$/.test(selected)) marker += ' '
  const close = marker.trimEnd() === marker ? marker : ' ' + marker.trimEnd()
  const onlyBold =
    command === 'italic' &&
    doc.sliceString(Math.max(0, from - 3), from).match(/(?:^|[^*])\*\*$/) &&
    doc.sliceString(to, to + 2) === '**'
  const wrapped =
    !onlyBold &&
    from >= marker.length &&
    doc.sliceString(from - marker.length, from) === marker &&
    doc.sliceString(to, to + close.length) === close
  if (
    selected.length > marker.length + close.length &&
    selected.startsWith(marker) &&
    selected.endsWith(close) &&
    !(
      command === 'italic' &&
      selected.startsWith('**') &&
      !selected.startsWith('***')
    )
  ) {
    const inner = selected.slice(marker.length, -close.length)
    return apply(view, { from, to, insert: inner }, from, from + inner.length)
  }
  if (wrapped) {
    const start = from - marker.length
    return apply(
      view,
      { from: start, to: to + close.length, insert: selected },
      start,
      start + selected.length,
    )
  }
  const text = selected || (command === 'inline-code' ? '代码' : '文字')
  insertMarkdown(
    view,
    marker + text + close,
    true,
    marker.length,
    marker.length + text.length,
  )
}
