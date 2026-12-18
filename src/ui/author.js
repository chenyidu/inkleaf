const author = (() => {
  const { actions, panel, row, button, box, select, edit, validate, guard } =
    studio
  const md = (t) => hasDocument(t) && !t.language && !t.pages
  const editable = (t) => md(t) && !t.reading
  function selection(t, text) {
    if (
      usesSource(t) &&
      !(
        t.mode === 'split' &&
        t.body.contains(getSelection().anchorNode) &&
        !getSelection().isCollapsed
      )
    ) {
      const { from, to } = t.sourceView.selection()
      return { from, to, selected: text.slice(from, to) }
    }
    const s = getSelection()
    if (
      !s.rangeCount ||
      !t.body.contains(s.anchorNode) ||
      !t.body.contains(s.focusNode)
    )
      return { from: 0, to: 0, selected: '' }
    const range = s.getRangeAt(0).cloneRange(),
      selected = aiRangeMarkdown(t, range, text)
    const from = aiLocation({ t, text, range, selected })
    return { from, to: from + selected.length, selected }
  }
  function headings() {
    const t = current,
      text = documentValue(t),
      sel = studio.selection(t, text)
    const p = panel('批量调整标题层级')
    const rows = positionParser
      .parse(text, {})
      .filter((x) => x.type === 'heading_open' && x.map)
    const lines = text.split('\n'),
      offsets = [0]
    for (const line of lines) offsets.push(offsets.at(-1) + line.length + 1)
    const r = row(p),
      list = el('div', p, 'results'),
      items = rows.map((x) => {
        const i = x.map[0]
        return studio.check(
          list,
          lines[i],
          !sel.selected || (offsets[i] < sel.to && offsets[i + 1] > sel.from),
        )
      })
    if (!items.length) {
      el('span', p, '', '没有标题')
      return
    }
    button(r, '全部', () => items.forEach((n) => (n.checked = true)))
    button(r, '全不选', () => items.forEach((n) => (n.checked = false)))
    for (const d of [-1, 1])
      button(r, d < 0 ? '提升一级' : '降低一级', () => {
        rows.forEach((x, j) => {
          if (!items[j].checked) return
          const i = x.map[0],
            level = Number(x.tag[1]) + d
          if (level < 1 || level > 6) return
          const marker = '#'.repeat(level)
          if (x.map[1] === i + 2 && !/^\s*#/.test(lines[i])) {
            lines[i] = marker + ' ' + lines[i].trim()
            lines[i + 1] = null
          } else
            lines[i] = lines[i].replace(/^(.*?)(#{1,6})(?=\s|$)/, '$1' + marker)
        })
        edit(t, text, lines.filter((x) => x !== null).join('\n'))
        box.close()
      })
  }
  function anchors(text) {
    const seen = new Map(),
      list = [],
      tokens = positionParser.parse(text, {})
    tokens.forEach((h, i) => {
      if (h.type !== 'heading_open') return
      const label = tokens[i + 1].children
        .filter((t) => ['text', 'code_inline'].includes(t.type))
        .map((t) => t.content)
        .join('')
        .trim()
      const slug = label
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
        .replace(/\s+/g, '-')
      const n = seen.get(slug) || 0
      seen.set(slug, n + 1)
      list.push({ label, id: slug + (n ? '-' + n : '') })
    })
    return list
  }
  function destinations(text) {
    const items = [],
      env = {}
    const parsed = positionParser.parse(text, env),
      lines = text.split('\n'),
      offsets = [0]
    lines.forEach((l) => offsets.push(offsets.at(-1) + l.length + 1))
    for (const t of parsed) {
      if (t.type !== 'inline' || !t.map) continue
      const start = offsets[t.map[0]],
        raw = text.slice(start, offsets[t.map[1]])
      for (const m of raw.matchAll(
        /(!?)\[[^\]\n]*\]\(\s*(<[^>\n]+>|(?:[^\s()\\]|\\.|[(][^()\n]*[)])+)/g,
      )) {
        const href = m[2].replace(/^<|>$/g, '')
        if (
          !t.children.some((c) =>
            [c.attrGet('href'), c.attrGet('src')].includes(
              positionParser.normalizeLink(href),
            ),
          )
        )
          continue
        const from = start + m.index + m[0].length - m[2].length
        items.push({ href, from, to: from + m[2].length, image: !!m[1] })
      }
    }
    for (const ref of Object.values(env.references || {})) {
      const i = offsets[ref.map[0]],
        raw = text.slice(i, offsets[ref.map[1]]),
        at = raw.indexOf(ref.href)
      if (at >= 0)
        items.push({
          href: ref.href,
          from: i + at,
          to: i + at + ref.href.length,
          image: /\.(png|gif|svg|avif|webp|bmp|jpe?g)$/i.test(ref.href),
        })
    }
    return items.sort((a, b) => a.from - b.from)
  }
  async function links(images) {
    const t = current,
      text = documentValue(t),
      p = panel(images ? '图片资源' : '本地链接检查')
    const summary = row(p),
      list = el('div', p, 'results'),
      used = new Set(),
      changes = []
    let broken = 0,
      total = 0
    for (const item of destinations(text)) {
      const { href, from, to, image } = item
      if ((images && !image) || /^(?:https?:|data:|mailto:|\/\/)/i.test(href))
        continue
      total++
      let found = false,
        target
      try {
        target = await call('linkTarget', t.path, href)
        const fragment = decodeURIComponent(href.split('#')[1] || '')
        found =
          target.exists &&
          (!fragment ||
            anchors(target.text ?? text).some(
              (h) => h.id === fragment || h.label === fragment,
            ))
      } catch {}
      if (!found) broken++
      if (found && !images) continue
      const line = row(list)
      if (image && found) {
        used.add(target.href.toLowerCase())
        const thumb = el('img', line, 'thumb')
        thumb.src =
          'inkimg://' +
          t.id +
          '/?file=' +
          encodeURIComponent(decodeURIComponent(target.href))
        if (href !== target.href && !/[?#]/.test(href))
          changes.push({ ...item, next: target.href })
      }
      el('span', line, 'grow', (found ? '' : '失效 · ') + href)
      button(line, '定位', () => {
        validate(t, text)
        box.close()
        setMode(t, 'source')
        t.sourceView.goto(text.slice(0, from).split('\n').length)
        t.sourceView.restoreSelection({ anchor: from, head: to })
      })
      button(line, '重新选择', async () => {
        const next = await call('chooseLink', t.path)
        if (next) {
          edit(t, text, text.slice(0, from) + next + text.slice(to))
          box.close()
        }
      })
    }
    el(
      'span',
      summary,
      'grow',
      '已检查 ' + total + ' 个本地目标 · ' + broken + ' 处失效',
    )
    if (!images) return
    if (changes.length)
      button(summary, '统一为相对路径', () => {
        let next = text
        for (const c of changes.reverse())
          next = next.slice(0, c.from) + c.next + next.slice(c.to)
        edit(t, text, next)
        box.close()
      })
    for (const href of await call('assets', t.path)) {
      if (used.has(href.toLowerCase())) continue
      const r = row(list)
      el('span', r, 'grow', '本篇未引用 · ' + href)
      button(r, '移到回收站', async () => {
        validate(t, text)
        if (
          confirm('其他文档可能仍在使用这张图片。确认移到回收站？\n' + href)
        ) {
          await call('trashAsset', t.path, href)
          r.remove()
        }
      })
    }
  }
  const pop = el('div', document.body, 'linkComplete')
  pop.hidden = true
  let seq = 0,
    index = 0
  function hide() {
    seq++
    pop.hidden = true
    pop.replaceChildren()
  }
  async function complete() {
    hide()
    const t = current
    if (!editable(t)) return
    let head, buffer, range
    if (usesSource(t)) {
      if (
        !t.sourceBox.contains(document.activeElement) ||
        !t.sourceView.selection().empty
      )
        return
      head = t.sourceView.selection().head
      buffer = documentValue(t)
    } else {
      const s = getSelection()
      if (
        !s.rangeCount ||
        !s.isCollapsed ||
        !t.body.contains(s.focusNode) ||
        s.focusNode.nodeType !== 3 ||
        s.focusNode.parentElement.closest('pre,code')
      )
        return
      range = s.getRangeAt(0).cloneRange()
      head = s.focusOffset
      buffer = s.focusNode.data
    }
    const m = /\]\(([^()\n]*)$/.exec(
      buffer.slice(Math.max(0, head - 400), head),
    )
    if (!m) return
    const text = range ? documentValue(t) : buffer
    const rect = range
        ? range.getBoundingClientRect()
        : t.sourceView.caretBox(head, false),
      query = m[1],
      n = seq
    if (!rect || /^[a-z]+:/i.test(query)) return
    const [file, anchor] = query.split('#')
    let choices
    if (anchor != null) {
      const raw = file
        ? (await call('linkTarget', t.path, file + '#')).text
        : text
      if (!raw) return
      choices = anchors(raw).map((h) => file + '#' + h.id)
    } else if (t.path)
      choices = await call(
        'paths',
        t.path,
        file.slice(0, file.lastIndexOf('/') + 1),
      )
    else choices = anchors(text).map((h) => '#' + h.id)
    if (n !== seq || current !== t || box.open) return
    const display = (value) => {
      try {
        return decodeURIComponent(value)
      } catch {
        return value
      }
    }
    for (const value of choices
      .filter((x) =>
        display(x).toLowerCase().includes(display(query).toLowerCase()),
      )
      .slice(0, 30)) {
      button(pop, display(value), () => {
        validate(t, text)
        hide()
        const insert =
          value + (value.endsWith('/') || buffer[head] === ')' ? '' : ')')
        if (range) {
          if (!t.body.contains(range.startContainer)) return
          range.setStart(range.startContainer, head - query.length)
          getSelection().removeAllRanges()
          getSelection().addRange(range)
          document.execCommand('insertText', false, insert)
          return
        }
        t.sourceView.replaceMatches([
          { from: head - query.length, to: head, insert },
        ])
        t.sourceView.focus()
        if (value.endsWith('/')) complete().catch(hide)
      }).onmousedown = (e) => e.preventDefault()
    }
    if (!pop.children.length) return
    index = 0
    pop.firstChild.classList.add('active')
    pop.hidden = false
    pop.style.left = Math.max(4, Math.min(rect.left, innerWidth - 330)) + 'px'
    pop.style.top =
      (rect.bottom + 230 < innerHeight
        ? rect.bottom + 4
        : Math.max(5, rect.top - pop.offsetHeight - 4)) + 'px'
  }
  document.addEventListener('input', (e) => {
    if (!e.isComposing && e.target.closest('.cm-content,.vditor-wysiwyg'))
      requestAnimationFrame(() => complete().catch(hide))
  })
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!pop.contains(e.target)) hide()
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (pop.hidden || e.isComposing) return
      if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
        hide()
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.key === 'Escape') return hide()
      if (e.key === 'Enter' || e.key === 'Tab')
        return pop.children[index].click()
      pop.children[index].classList.remove('active')
      index =
        (index + (e.key === 'ArrowDown' ? 1 : -1) + pop.children.length) %
        pop.children.length
      pop.children[index].classList.add('active')
      pop.children[index].scrollIntoView({ block: 'nearest' })
    },
    true,
  )
  function incoming(e) {
    const t = current
    if (
      !editable(t) ||
      !t.pane.contains(e.target) ||
      (t.mode === 'split' && t.body.contains(e.target))
    )
      return
    const files = Array.from((e.dataTransfer || e.clipboardData).files)
    if (
      !files.length ||
      (e.type === 'paste' && !files[0].type.startsWith('image/'))
    )
      return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!t.path) return notice('请先保存文档，再插入本地资源')
    const text = documentValue(t)
    let s = usesSource(t) ? t.sourceView.selection() : null
    let range =
      !s && getSelection().rangeCount
        ? getSelection().getRangeAt(0).cloneRange()
        : null
    if (e.type === 'drop') {
      if (s) {
        const at = t.sourceView.atCoords({ x: e.clientX, y: e.clientY })
        if (at != null) s = { from: at, to: at }
      } else range = document.caretRangeFromPoint(e.clientX, e.clientY) || range
    }
    const insert = (raw) => {
      validate(t, text)
      if (t !== current || t.reading) throw Error('请返回原文档重试')
      if (s)
        t.sourceView.replaceMatches([{ from: s.from, to: s.to, insert: raw }])
      else {
        if (!range || !t.body.contains(range.startContainer)) {
          range = document.createRange()
          range.selectNodeContents(t.body)
          range.collapse(false)
        }
        t.body.focus()
        getSelection().removeAllRanges()
        getSelection().addRange(range)
        t.editor.insertMD(raw)
        dirty(t)
        updateImages(t)
      }
    }
    guard(async () => {
      const parts = []
      for (const file of files) {
        const target = desktop.path(file)
        const href = target
          ? await call('relativePath', t.path, target)
          : await call(
              'saveAsset',
              t.path,
              file.type.split('/')[1],
              new Uint8Array(await file.arrayBuffer()),
            )
        const label = file.name.replace(/[[\]]/g, '')
        if (files.length === 1 && /\.md(?:own|arkdown)?$/i.test(target)) {
          const chapters = anchors(
            (await call('linkTarget', t.path, href + '#')).text || '',
          )
          if (chapters.length) {
            const p = panel('插入文档链接')
            const choices = select(p, [
              ['', label + ' · 全文'],
              ...chapters.map((h) => ['#' + h.id, h.label]),
            ])
            button(p, '插入', () => {
              box.close()
              insert(
                '[' +
                  (choices.value
                    ? choices.selectedOptions[0].textContent
                    : label) +
                  '](' +
                  href +
                  choices.value +
                  ')',
              )
            })
            return
          }
        }
        parts.push(
          (file.type.startsWith('image/') ? '!' : '') +
            '[' +
            label +
            '](' +
            href +
            ')',
        )
      }
      insert(parts.join('\n'))
    })()
  }
  window.addEventListener('drop', incoming, true)
  window.addEventListener('paste', incoming, true)
  actions.push(
    ['批量调整标题层级', headings, editable],
    ['检查失效链接', () => links(false), (t) => md(t) && t.path],
    ['图片资源与相对路径', () => links(true), (t) => md(t) && t.path],
  )
  return { selection, anchors, destinations }
})()
