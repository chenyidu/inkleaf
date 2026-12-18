// This surface is a sibling of the editors. A partial answer must never be
// serialized into a file or added to either editor's undo history.
function aiReview(accept, discard, refine, render) {
  const box = $('#aiReview'),
    after = $('#aiAfter'),
    before = $('#aiBefore'),
    title = $('#aiReviewTitle'),
    apply = $('#aiAccept')
  const diff = $('#aiChanges'),
    toggle = $('#aiDiff'),
    form = $('#aiRefine'),
    field = $('#aiRefineText')
  let snap,
    frame,
    operation,
    draft,
    parts = []
  const versions = $('#aiVersions'),
    prev = $('#aiPrevVersion'),
    nextVersion = $('#aiNextVersion')
  let candidates = [],
    index = -1
  function switchVersion(i) {
    if (!candidates[i]) return
    const candidate = candidates[i]
    index = i
    draft = candidate.raw
    versions.hidden = candidates.length < 2
    versions.querySelector('span').textContent =
      index + 1 + ' / ' + candidates.length
    prev.disabled = index === 0
    nextVersion.disabled = index === candidates.length - 1
    field.value = ''
    form.hidden = false
    apply.disabled = false
    parts = []
    diff.replaceChildren()
    if (operation.replace) {
      compare(snap.selected, draft)
      toggle.hidden = false
      for (const [i, button] of [...diff.querySelectorAll('.aiKeep')].entries())
        if (candidate.skipped.has(i)) button.click()
      display(true)
    } else display(false)
    layout()
  }
  function move(offset) {
    candidates[index].skipped = new Set(
      [...diff.querySelectorAll('.aiKeep')].flatMap((b, i) =>
        b.getAttribute('aria-pressed') === 'false' ? [i] : [],
      ),
    )
    if (offset) switchVersion(index + offset)
  }
  prev.onclick = () => move(-1)
  nextVersion.onclick = () => move(1)
  function selected() {
    if (parts.every((row) => row.use)) return draft
    return parts
      .map((row) => (row.use ? row.next : row.old))
      .filter((x) => x != null)
      .join('\n\n')
  }
  function display(compare) {
    toggle.textContent = compare ? '看效果' : '看差异'
    diff.hidden = !compare
    after.hidden = compare
    before.hidden = true
    if (!compare) {
      render(after, selected())
    }
    layout()
  }
  function compare(original, raw) {
    const old = original.split(/\n{2,}/),
      next = raw.split(/\n{2,}/)
    if (old.length + next.length > 600) {
      old.splice(0, old.length, original)
      next.splice(0, next.length, raw)
    }
    const edits = Diff.diffArrays(old, next, { maxEditLength: 650 }) || [
      { removed: true, value: old },
      { added: true, value: next },
    ]
    let pending = []
    for (const edit of edits) {
      if (edit.removed) {
        pending = edit.value.slice()
        continue
      }
      if (edit.added) {
        for (const value of edit.value)
          parts.push({ old: pending.shift(), next: value, use: true })
      }
      for (const value of pending) parts.push({ old: value, use: true })
      pending = []
      if (!edit.added)
        for (const value of edit.value)
          parts.push({ old: value, next: value, use: true })
    }
    for (const value of pending) parts.push({ old: value, use: true })
    const count = parts.filter((p) => p.old !== p.next).length
    for (const row of parts) {
      const line = el('div', diff, 'aiDiffRow')
      const body = el('div', line, 'aiDiffText')
      if (row.old === row.next) {
        body.textContent = row.old
        continue
      }
      const a = row.old || '',
        b = row.next || ''
      const spans = (a.length + b.length < 20000 &&
        Diff.diffChars(a, b, { maxEditLength: 300, timeout: 12 })) || [
        { removed: true, value: a },
        { added: true, value: b },
      ]
      for (const span of spans)
        if (span.value)
          el(
            span.added ? 'ins' : span.removed ? 'del' : 'span',
            body,
            '',
            span.value,
          )
      if (count > 1) {
        const button = el('button', line, 'aiKeep', '已采用')
        button.title = '切换此段是否采用'
        button.setAttribute('aria-pressed', 'true')
        button.onclick = () => {
          row.use = !row.use
          line.classList.toggle('skip', !row.use)
          button.textContent = row.use
            ? '已采用'
            : row.old == null
              ? '已跳过'
              : '保留原文'
          button.setAttribute('aria-pressed', String(row.use))
          apply.disabled =
            !parts.some((p) => p.use && p.old !== p.next) || !selected().trim()
        }
      }
    }
  }
  toggle.onclick = () => display(diff.hidden)
  form.onsubmit = (e) => {
    e.preventDefault()
    if (field.value.trim()) refine(field.value.trim(), selected())
  }

  function clear() {
    candidates = []
    index = -1
    versions.hidden = true
    snap = operation = draft = null
    parts = []
    diff.hidden = toggle.hidden = form.hidden = true
    diff.replaceChildren()
    field.value = ''
    after.hidden = false
    box.hidden = true
    CSS.highlights.delete('aiOriginalText')
    before.textContent = after.textContent = ''
  }
  function layout() {
    if (!snap) return
    const { t, range, from, to } = snap
    const host = (range ? t.pane : t.sourceBox).getBoundingClientRect()
    const anchor = range
      ? range.getBoundingClientRect()
      : t.sourceView.rangeBox(from, to)
    const width = Math.min(620, Math.max(238, host.width - 16))
    box.style.width = width + 'px'
    const left = anchor?.left ?? host.left
    box.style.left =
      Math.min(
        innerWidth - width - 8,
        Math.max(host.left + 8, Math.min(left, host.right - width - 8)),
      ) + 'px'
    const height = box.offsetHeight
    const above = (anchor?.top ?? host.top) - height - 8
    const below = (anchor?.bottom ?? host.bottom) + 8
    // Pin to the nearest edge if the selection scrolls out of view.
    const y =
      below + height <= host.bottom - 8 || above < host.top + 8 ? below : above
    box.style.top =
      Math.max(host.top + 8, Math.min(y, host.bottom - height - 8)) + 'px'
  }
  function scheduleLayout() {
    if (!snap || frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      layout()
    })
  }
  const resize = new ResizeObserver(scheduleLayout)
  resize.observe(box)
  resize.observe($('#work'))
  window.addEventListener('resize', scheduleLayout)
  document.addEventListener(
    'scroll',
    (e) => {
      if (snap?.t.pane.contains(e.target)) scheduleLayout()
    },
    true,
  )
  function start(target, task) {
    const keep = target.revision && index >= 0
    if (keep) move(0)
    const history = keep ? candidates : []
    clear()
    candidates = history
    snap = target
    operation = task
    title.textContent = 'AI · ' + task.label
    before.hidden = !task.replace
    before.textContent = snap.selected
    apply.disabled = true
    box.hidden = false
    if (snap.range && task.replace)
      CSS.highlights.set('aiOriginalText', new Highlight(snap.range))
    layout()
    box.focus({ preventScroll: true })
  }
  function paint(answer, complete, raw) {
    if (!snap) return
    const bottom =
      after.scrollTop + after.clientHeight >= after.scrollHeight - 24
    after.classList.add('aiMarkdown')
    after.replaceChildren(
      ...Array.from(answer.childNodes, (node) => node.cloneNode(true)),
    )
    if (bottom) after.scrollTop = after.scrollHeight
    apply.disabled = !complete
    if (complete) {
      candidates.push({ raw, skipped: new Set() })
      switchVersion(candidates.length - 1)
    }
  }
  apply.onclick = () => accept(operation.replace, selected())
  $('#aiDiscard').onclick = discard
  box.onkeydown = (e) => {
    if (
      e.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey ||
      !['Tab', 'Escape'].includes(e.key)
    )
      return
    e.preventDefault()
    e.stopPropagation()
    if (e.repeat) return
    if (e.key === 'Escape') discard()
    else if (!apply.disabled) apply.click()
  }
  return {
    start,
    paint,
    clear,
    restore() {
      if (!snap || !candidates.length) return false
      switchVersion(candidates.length - 1)
      return true
    },
    get operation() {
      return operation
    },
    get active() {
      return !!snap
    },
  }
}
