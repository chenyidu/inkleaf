const author = (() => {
  const { panel, row, button, box, select, edit, validate, guard } = studio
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
  let adjusting
  function headings(t, parent, toolbar, search) {
    if (!t.editor || t.language || t.pages) {
      adjusting = null
      return false
    }
    if (
      adjusting &&
      (t !== adjusting.tab || t.reading || documentValue(t) !== adjusting.text)
    )
      adjusting = null
    if (!adjusting) {
      const start = button(
        toolbar,
        '层级',
        () => {
          if (!startEditing(t)) return
          const text = documentValue(t)
          adjusting = { tab: t, text, selection: selection(t, text) }
          outline()
        },
        'batchHeadings',
      )
      start.title = '批量调整标题层级'
      start.onmousedown = (e) => e.preventDefault()
      if (t.reading) start.title = '切换到即时模式并调整标题层级'
      return false
    }
    const { text, selection: sel } = adjusting
    const tokens = positionParser.parse(text, {})
    const lines = text.split('\n'),
      offsets = [0]
    for (const line of lines) offsets.push(offsets.at(-1) + line.length + 1)
    const rows = []
    tokens.forEach((tok, i) => {
      if (tok.type !== 'heading_open' || !tok.map) return
      const [from, to] = tok.map
      rows.push({
        from,
        to,
        level: Number(tok.tag[1]),
        label: tokens[i + 1].content,
        atx: tok.markup.startsWith('#'),
      })
    })
    const tools = el('div', parent.parentElement, 'headingTools')
    parent.before(tools)
    const finish = () => {
      adjusting = null
      outline()
    }
    const all = studio.check(tools, '全选')
    button(toolbar, '完成', finish, 'batchHeadings')
    const up = button(tools, '提升一级', () => shift(-1))
    const down = button(tools, '降低一级', () => shift(1))
    const base = Math.min(6, ...rows.map((r) => r.level))
    const checked = (adjusting.checked ??= rows.map(
      (r) =>
        !!sel?.selected && offsets[r.from] < sel.to && offsets[r.to] > sel.from,
    ))
    const inputs = rows.map(({ level, label }, i) => {
      const l = el('label', parent, 'headingItem')
      l.style.paddingLeft = (level - base) * 10 + 4 + 'px'
      const c = el('input', l)
      c.type = 'checkbox'
      c.checked = !!checked[i]
      c.onchange = () => {
        checked[i] = c.checked
        sync()
      }
      el('small', l, '', 'H' + level)
      el('span', l, 'label', label || '无标题')
      l.title = label
      return c
    })
    const empty = el(
      'p',
      parent,
      '',
      rows.length ? '没有匹配的标题' : '暂无标题',
    )
    function filter() {
      const term = search.value.trim().toLowerCase()
      inputs.forEach((c, i) => {
        c.parentElement.hidden = !rows[i].label.toLowerCase().includes(term)
      })
      sync()
    }
    search.oninput = () => {
      t.outlineFilter = search.value
      filter()
    }
    const visible = (i) => !inputs[i].parentElement.hidden
    function sync() {
      const matches = inputs.filter((_, i) => visible(i))
      const n = matches.filter((c) => c.checked).length
      empty.hidden = matches.length > 0
      all.disabled = !matches.length
      all.checked = n > 0 && n === matches.length
      all.indeterminate = n > 0 && !all.checked
      up.disabled = !rows.some(
        (r, i) => visible(i) && checked[i] && r.level > 1,
      )
      down.disabled = !rows.some(
        (r, i) => visible(i) && checked[i] && r.level < 6,
      )
    }
    all.onchange = () => {
      inputs.forEach((c, i) => {
        if (visible(i)) checked[i] = c.checked = all.checked
      })
      sync()
    }
    filter()
    function shift(step) {
      if (t !== current || !editable(t)) return
      validate(t, text)
      const scroll = parent.scrollTop
      const next = lines.slice()
      rows.forEach(({ from, to, level, atx }, i) => {
        level += step
        if (!visible(i) || !checked[i] || level < 1 || level > 6) return
        const marker = '#'.repeat(level)
        if (atx)
          next[from] = lines[from].replace(
            /^(.*?)(#{1,6})(?=\s|$)/,
            '$1' + marker,
          )
        else if (level <= 2)
          next[to - 1] = lines[to - 1].replace(/[=-]+(?=\s*$)/, (m) =>
            (level === 1 ? '=' : '-').repeat(m.length),
          )
        else {
          next[from] = lines[from].replace(
            /^((?:\s*>\s*)*\s*)/,
            '$1' + marker + ' ',
          )
          next[to - 1] = null
        }
      })
      const result = next.filter((x) => x !== null).join('\n')
      edit(t, text, result)
      adjusting = { tab: t, text: result, checked }
      outline()
      parent.scrollTop = scroll
    }
    return true
  }
  function finishHeadings() {
    if (!adjusting) return false
    adjusting = null
    return true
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
  const absolute = (href) => /^(?:[a-z]:[\\/]|\/(?!\/))/i.test(href)
  function imageAt(t, text, img) {
    const src = img.getAttribute('src')
    if (!src || /^(?:data:|https?:|\/\/)/i.test(src)) return
    const matches = destinations(text).filter(
      (d) =>
        d.image &&
        positionParser.normalizeLink(d.href) ===
          positionParser.normalizeLink(src),
    )
    const index = [...t.body.querySelectorAll('img')]
      .filter((n) => n.getAttribute('src') === src)
      .indexOf(img)
    return matches[index]
  }
  async function imageAction(t, text, item, key) {
    if (!item) return
    const { href, from, to } = item
    if (key === 'openImage' || key === 'showImage')
      return call('imageAction', t.path, href, key)
    if (!editable(t)) return
    const next =
      key === 'changeImage'
        ? await call('chooseLink', t.path)
        : (await call('linkTarget', t.path, href)).href
    if (key === 'relativeImage' && absolute(next))
      throw Error('跨盘图片请使用「整理到资源目录」')
    if (next) edit(t, text, text.slice(0, from) + next + text.slice(to))
  }
  async function links(images, readOnly = false) {
    const t = current,
      text = documentValue(t),
      p = panel(images ? '管理图片' : '检查失效链接')
    const summary = row(p),
      list = el('div', p, 'results'),
      used = new Set(),
      changes = [],
      collect = []
    const filter =
      images &&
      select(summary, [
        ['all', '全部'],
        ['missing', '失效'],
        ['absolute', '绝对路径'],
        ['unused', '本篇未引用'],
      ])
    if (images) filter.disabled = true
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
      line.classList.toggle('missing', !found)
      line.classList.toggle('absolute', absolute(href))
      if (image && found) {
        if (!/[?#]/.test(href) && !collect.some((c) => c.from === item.from))
          collect.push(item)
        used.add(target.href.toLowerCase())
        const thumb = el('img', line, 'thumb')
        thumb.src =
          'inkimg://' +
          t.id +
          '/?file=' +
          encodeURIComponent(decodeURIComponent(target.href))
        if (
          absolute(href) &&
          !absolute(target.href) &&
          href !== target.href &&
          !/[?#]/.test(href)
        )
          changes.push({ ...item, next: target.href })
      }
      el(
        'span',
        line,
        'grow',
        (found ? (absolute(href) ? '绝对路径 · ' : '正常 · ') : '失效 · ') +
          href,
      )
      button(line, '定位', () => {
        validate(t, text)
        box.close()
        setMode(t, 'source')
        t.sourceView.goto(text.slice(0, from).split('\n').length)
        t.sourceView.restoreSelection({ anchor: from, head: to })
      })
      if (images && found)
        button(line, '显示', () =>
          call('imageAction', t.path, href, 'showImage'),
        )
      if (!readOnly)
        button(line, found ? '更换' : '修复', async () => {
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
    if (!readOnly && changes.length)
      button(summary, '转换为相对路径', () => {
        let next = text
        for (const c of changes.reverse())
          next = next.slice(0, c.from) + c.next + next.slice(c.to)
        edit(t, text, next)
        box.close()
      })
    if (!readOnly && collect.length)
      button(summary, '整理到资源目录', async (e) => {
        if (
          !confirm('将本地图片复制到 assets/文档名/ 并更新引用？原图将保留。')
        )
          return
        const control = e.currentTarget
        control.disabled = true
        try {
          let next = text
          for (const item of [...collect].reverse()) {
            if (!p.isConnected || !box.open) return
            const href = await call('imageAction', t.path, item.href, 'collect')
            next = next.slice(0, item.from) + href + next.slice(item.to)
          }
          if (!p.isConnected || !box.open) return
          edit(t, text, next)
          box.close()
        } finally {
          control.disabled = false
        }
      })
    for (const href of await call('assets', t.path)) {
      if (used.has(href.toLowerCase())) continue
      const r = row(list)
      r.classList.add('unused')
      el('span', r, 'grow', '本篇未引用 · ' + href)
      if (!readOnly)
        button(r, '移到回收站', async () => {
          validate(t, text)
          if (
            confirm('其他文档可能仍在使用这张图片。确认移到回收站？\n' + href)
          ) {
            await call('trashAsset', t.path, href)
            r.remove()
            filter.onchange?.()
          }
        })
    }
    filter.disabled = false
    const empty = el('p', p, '', '没有符合条件的图片')
    filter.onchange = () => {
      for (const line of list.children)
        line.hidden =
          filter.value !== 'all' && !line.classList.contains(filter.value)
      empty.hidden = !!list.querySelector('.row:not([hidden])')
    }
    filter.onchange()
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
    const inline = t.inline
    if (inline) {
      const point = inline.caret()
      if (!point?.range.collapsed) return
      range = point.range
      head = point.head
      buffer = inline.currentText()
    } else if (usesSource(t)) {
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
          if (inline) {
            if (t.inline !== inline) return
            const sel = inline.host.shadowRoot.getSelection()
            sel.setBaseAndExtent(
              range.startContainer,
              range.startOffset - query.length,
              range.startContainer,
              range.startOffset,
            )
            document.execCommand('insertText', false, insert)
            return
          }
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
        const href =
          target && !(e.type === 'paste' && file.type.startsWith('image/'))
            ? await call('relativePath', t.path, target)
            : await call(
                'saveAsset',
                t.path,
                file.type.split('/')[1],
                new Uint8Array(await file.arrayBuffer()),
                cfg.pasteFolder,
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
  return {
    selection,
    anchors,
    destinations,
    complete,
    hideCompletion: hide,
    headings,
    finishHeadings,
    links,
    imageAt,
    imageAction,
    absolute,
  }
})()
