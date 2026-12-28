// Read-only content explorer. Keep interactive markup outside the editor.
const inspector = (() => {
  const modal = $('#diagramViewer'),
    dock = $('#contentDock'),
    bar = $('#diagramControls'),
    tools = $('#inspectTools'),
    body = $('#inspectBody'),
    stage = $('#diagramStage'),
    open = $('#inspectOpen'),
    type = $('#outlineType'),
    grip = $('#contentGrip')
  const selector =
    'img,table,.vditor-wysiwyg__block[data-type="code-block"],.vditor-wysiwyg__block[data-type="math-block"],.language-mermaid,.language-math,pre'
  const block = '.vditor-wysiwyg__block'
  const parser = markdownit({ html: false })
  let items = [],
    index = 0,
    serial = 0,
    scale = 1,
    hover,
    sourceMode,
    rotation,
    owner,
    textView
  const pinned = () => !dock.hidden
  const root = () => current?.review?.body || current?.body
  const command = (title, fn) => studio.button(tools, title, fn)
  function target(n) {
    if (!n?.closest || !root()?.contains(n)) return
    const container = n.closest(block)
    const node = container?.matches(selector)
      ? container
      : n.closest('table') || n.closest(selector)
    if (
      !node ||
      node.closest('svg,[data-type="math-inline"]') ||
      node.matches('span.language-math')
    )
      return
    return node
  }
  function kind(n) {
    if (n.matches('img')) return '图片'
    if (n.matches('table')) return '表格'
    if (n.matches('.language-mermaid') || n.querySelector('.language-mermaid'))
      return 'Mermaid'
    if (
      n.matches('.language-math,[data-type="math-block"]') ||
      n.querySelector('.language-math')
    )
      return '数学公式'
    return '代码块'
  }
  function catalogue() {
    const t = current
    const text = t.review?.viewText ?? documentValue(t)
    const lines = text.split('\n'),
      result = [],
      nodes = new Map()
    const rendered =
      root() && !t.review?.split && (t.mode !== 'source' || t.review)
    if (rendered) {
      const unique = new Set([...root().querySelectorAll(selector)].map(target))
      for (const n of unique)
        if (n) {
          const key = kind(n)
          if (!nodes.has(key)) nodes.set(key, [])
          nodes.get(key).push(n)
        }
    }
    for (const group of nodes.values()) group.reverse()
    const tokens = parser.parse(text, {})
    let section = '',
      skip = 0
    function add(type, start, raw, label, more = {}) {
      const node = nodes.get(type)?.pop()
      const title = label || section || type
      result.push({ type, line: start + 1, raw, node, title, ...more })
    }
    for (const [i, token] of tokens.entries()) {
      if (!token.map) continue
      const [a, b] = token.map
      if (a < skip) continue
      if (token.type === 'heading_open') section = tokens[i + 1]?.content || ''
      if (token.type === 'table_open') {
        add('表格', a, lines.slice(a, b).join('\n'))
        skip = b
      } else if (['fence', 'code_block'].includes(token.type)) {
        const lang = token.info.trim().split(/\s/)[0].toLowerCase()
        const raw = token.content.replace(/\n$/, '')
        const type =
          lang === 'mermaid'
            ? 'Mermaid'
            : lang === 'math'
              ? '数学公式'
              : '代码块'
        const title =
          type === 'Mermaid' && raw.match(/^\s*title\s*:?\s+(.+)$/im)?.[1]
        add(type, a, raw, title, { lang })
      } else if (token.type === 'inline') {
        for (const child of token.children || [])
          if (child.type === 'image')
            add(
              '图片',
              a +
                token.content
                  .slice(
                    0,
                    Math.max(
                      0,
                      token.content.indexOf('![' + child.content + ']'),
                    ),
                  )
                  .split('\n').length -
                1,
              child.attrGet('src'),
              child.content || child.attrGet('title'),
            )
        if (token.content.includes('$$')) {
          for (const match of token.content.matchAll(/\$\$([\s\S]+?)\$\$/g))
            add(
              '数学公式',
              a + token.content.slice(0, match.index).split('\n').length - 1,
              match[1].trim(),
            )
        }
      }
    }
    for (const [type, list] of nodes)
      for (const node of list.reverse()) {
        const raw =
          node.getAttribute('src') ||
          node.querySelector('code,annotation')?.textContent ||
          node.textContent
        result.push({ type, title: node.alt || type, node, raw })
      }
    return result
  }
  function locate(item) {
    if (owner && owner !== current) return
    current.position = null
    const t = current
    if (item.node?.isConnected) {
      if (item.node.closest('.chapterHidden')) expandChapters(t)
      item.node.scrollIntoView({ block: 'center' })
    } else if (t.review?.split) {
      const row = [...observed.children].find(
        (x) => +x.dataset.end >= item.line,
      )
      row?.scrollIntoView({ block: 'center' })
    } else if (usesSource(t)) t.sourceView.goto(item.line)
    else if (item.line) {
      const projection = { body: root() }
      indexPreview(projection, t.review?.viewText ?? documentValue(t), false)
      placePosition(projection, projection.body, item.line - 1)
    }
  }
  function navigation(t, search, list) {
    type.value = t.contentType || '标题'
    type.onchange = () => {
      t.contentType = type.value
      t.itemFilter = ''
      author.finishHeadings()
      outline()
    }
    const active = type.value !== '标题'
    search.placeholder = active ? '搜索' + type.value : '搜索标题'
    if (!active) return false
    search.value = t.itemFilter || ''
    const catalog = catalogue().filter((x) => x.type === type.value)
    search.oninput = () => {
      t.itemFilter = search.value
      list.replaceChildren()
      const term = search.value.trim().toLowerCase()
      for (const item of catalog) {
        if (!(item.title + ' ' + item.raw).toLowerCase().includes(term))
          continue
        const row = el('div', list, 'inspectEntry')
        const jump = studio.button(row, item.title, () => {
          locate(item)
          if (!outlinePinned) closeOutline()
        })
        jump.title = item.title
        studio.button(
          row,
          item.line ? '第 ' + item.line + ' 行 ↗' : '放大 ↗',
          () => show(catalog, item),
        ).title = '独立查看'
      }
      if (!list.children.length) el('p', list, '', '没有匹配的内容')
    }
    search.oninput()
    return true
  }
  function view(n) {
    const group = catalogue().filter((x) => x.type === kind(n))
    const item = group.find((x) => x.node === n)
    if (item) show(group, item)
  }
  function clicked(e) {
    const n = target(e.target)
    if (
      !n ||
      e.ctrlKey ||
      e.shiftKey ||
      !getSelection().isCollapsed ||
      e.target.closest('a,button,input')
    )
      return false
    e.preventDefault()
    e.stopImmediatePropagation()
    view(n)
    return true
  }
  document.addEventListener('pointerover', (e) => {
    if (e.target === open || e.target.closest('#inspectOpen')) return
    hover = target(e.target)
    open.hidden = !hover || current?.reading
    if (open.hidden) return
    const r = hover.getBoundingClientRect()
    const w = open.offsetWidth
    const h = open.offsetHeight
    // Keep small inline images and editable text fully clickable.
    const left =
      r.right + w <= innerWidth
        ? r.right
        : r.left >= w
          ? r.left - w
          : Math.min(r.right - w, innerWidth - w)
    open.style.left = Math.max(0, left) + 'px'
    open.style.top =
      Math.min(
        innerHeight - h,
        Math.max(r.top, $('#work').getBoundingClientRect().top),
      ) + 'px'
  })
  document.addEventListener(
    'scroll',
    () => {
      open.hidden = true
    },
    true,
  )
  open.onmousedown = (e) => e.preventDefault()
  open.onclick = () => {
    if (hover) view(hover)
  }
  function show(group, item) {
    items = group
    owner = current
    index = group.indexOf(item)
    open.hidden = true
    if (!pinned() && !modal.open) modal.showModal()
    display()
  }
  function close() {
    open.hidden = true
    hover = null
    if (!owner) return
    serial++
    modal.close()
    dock.hidden = true
    modal.append(bar, tools, body, stage)
    items = []
    owner = null
    body.replaceChildren()
    tools.replaceChildren()
    openDiagram.clear()
  }
  modal.onclose = () => {
    if (!modal.open && !pinned()) close()
  }
  $('#diagramClose').onclick = close
  $('#inspectPin').onclick = () => {
    if (!pinned()) {
      if (!$('#claudePanel').hidden) $('#aiToggle').click()
      dock.hidden = false
      dock.append(bar, tools, body, stage)
      modal.close()
    } else {
      dock.hidden = true
      modal.append(bar, tools, body, stage)
      modal.showModal()
    }
    $('#inspectPin').textContent = pinned() ? '居中查看' : '固定到右侧'
    fit()
  }
  $('#aiToggle').addEventListener(
    'click',
    () => {
      if (pinned()) close()
    },
    true,
  )
  grip.onpointerdown = (e) => grip.setPointerCapture(e.pointerId)
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId))
      document.body.style.setProperty(
        '--inspectWidth',
        innerWidth - e.clientX + 'px',
      )
  }
  $('#inspectLocate').onclick = () => {
    const item = items[index]
    if (!pinned()) close()
    locate(item)
  }
  function move(step) {
    index = (index + step + items.length) % items.length
    display()
  }
  $('#inspectNext').onclick = () => move(1)
  $('#inspectPrev').onclick = () => move(-1)
  function zoom(n) {
    if (!textView) return openDiagram.zoom(n)
    if (!body.firstElementChild) return
    scale = Math.min(4, Math.max(0.25, scale * n))
    body.firstElementChild.style.zoom = scale
    $('#diagramScale').value = Math.round(scale * 100) + '%'
  }
  function fit() {
    if (!owner) return
    if (!textView) return openDiagram.fit()
    if (!body.firstElementChild) return
    scale = 1
    body.firstElementChild.style.zoom = 1
    zoom(Math.min(1, body.clientWidth / Math.max(body.scrollWidth, 1)))
  }
  $('#diagramIn').onclick = () => zoom(1.25)
  $('#diagramOut').onclick = () => zoom(0.8)
  $('#diagramFit').onclick = fit
  new ResizeObserver(() => {
    if (owner && !textView) openDiagram.fit()
  }).observe(stage)
  for (const shell of [modal, dock])
    shell.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        close()
        return
      }
      if (e.target.matches('input,select')) return
      const action = {
        ArrowLeft: () => move(-1),
        ArrowRight: () => move(1),
        '+': () => zoom(1.25),
        '=': () => zoom(1.25),
        '-': () => zoom(0.8),
        0: fit,
      }[e.key]
      if (action) {
        e.preventDefault()
        e.stopPropagation()
        action()
      }
    })
  body.onwheel = (e) => {
    if (e.ctrlKey) {
      e.preventDefault()
      zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15)
    }
  }

  function display() {
    sourceMode = false
    rotation = 0
    draw()
  }
  function draw() {
    const token = ++serial
    body.scrollTop = body.scrollLeft = 0
    const item = items[index]
    const { type, raw, node } = item
    openDiagram.clear()
    bar.querySelector('strong').textContent = type
    modal.ariaLabel = type + '预览'
    $('#inspectPin').textContent = pinned() ? '居中查看' : '固定到右侧'
    $('#inspectIndex').textContent = index + 1 + ' / ' + items.length
    $('#inspectNext').disabled = $('#inspectPrev').disabled = items.length < 2
    $('#diagramIn').disabled = $('#diagramOut').disabled = false
    tools.replaceChildren()
    body.replaceChildren()
    scale = 1
    $('#diagramScale').value = '100%'
    textView = sourceMode || type === '表格' || type === '代码块'
    body.hidden = !textView
    stage.hidden = textView
    if (type !== '图片') {
      command('复制源码', () => call('copy', raw))
      if (type !== '代码块')
        command(sourceMode ? '查看效果' : '查看源码', () => {
          sourceMode = !sourceMode
          draw()
        })
    }
    if (textView) {
      if (type === '表格' && !sourceMode) grid(item)
      else code(item, token)
      return
    }
    const img = new Image()
    const status = el('small', tools, '', '载入中…')
    const capture = async (copy) => {
      const r = stage.getBoundingClientRect()
      const rect = {
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.floor(r.width),
        height: Math.floor(r.height),
      }
      if (
        await call('saveContent', {
          rect,
          copy,
          src: img.src || undefined,
          type: !copy && img.src.startsWith('inkimg:') ? 'original' : 'png',
        })
      )
        status.textContent = copy ? '已复制' : '已导出'
    }
    command('复制图片', () => capture(true))
    command(type === '图片' ? '另存为' : '导出 PNG', () =>
      capture(false),
    ).title = '图表和公式按当前可见区域导出'
    async function render() {
      if (type === '图片') {
        const path = raw.replaceAll('\\', '/')
        img.src =
          node?.currentSrc ||
          (/^(https?:|data:)/.test(path)
            ? path
            : 'inkimg://' +
              owner.id +
              '/?file=' +
              encodeURIComponent(decodeURIComponent(path)))
        await img.decode()
        if (serial !== token) return
        const w = img.naturalWidth,
          h = img.naturalHeight
        const rotate = () => {
          const box = document.createElement('div')
          box.className = 'inspectImage'
          box.append(img)
          const odd = rotation % 180
          img.style.width = odd ? (h / w) * 100 + '%' : '100%'
          img.style.height = odd ? (w / h) * 100 + '%' : '100%'
          img.style.transform =
            'translate(-50%,-50%) rotate(' + rotation + 'deg)'
          openDiagram.media(box, odd ? h : w, odd ? w : h)
        }
        rotate()
        command('原始尺寸', openDiagram.originalSize)
        command('旋转', () => {
          rotation += 90
          rotate()
        })
        status.textContent = w + ' × ' + h
        if (img.src.startsWith('inkimg:')) {
          const bytes = await call('imageInfo', img.src)
          if (serial !== token || bytes == null) return
          status.textContent += ' · ' + (bytes / 1024).toFixed(1) + ' KiB'
          command('所在目录', () => call('imageInfo', img.src, true))
        }
      } else if (type === 'Mermaid') {
        let svg = node?.querySelector('svg')
        if (!svg) {
          const xml = await call('layoutDiagram', raw, dark())
          if (token !== serial) return
          svg = new DOMParser()
            .parseFromString(xml, 'text/html')
            .querySelector('svg')
        }
        if (!svg) throw Error('无法载入图表')
        openDiagram.diagram(svg)
        status.textContent = ''
      } else {
        const host = el('div', stage, 'inspectMath')
        const existing = node?.querySelector('.katex-display,.katex')
        if (existing) host.append(existing.cloneNode(true))
        else {
          el('div', host, 'language-math', raw)
          Vditor.mathRender(host, { cdn, math: { engine: 'KaTeX' } })
          for (
            let i = 0;
            i < 50 && !host.querySelector('.katex') && token === serial;
            i++
          )
            await new Promise((r) => setTimeout(r, 40))
        }
        if (token !== serial) {
          host.remove()
          return
        }
        const w = host.scrollWidth + 12,
          h = host.scrollHeight + 12
        host.style.width = w + 'px'
        host.style.height = h + 'px'
        const wrapper = document.createElement('div')
        wrapper.append(host)
        openDiagram.media(wrapper, w, h)
        host.dataset.naturalWidth = w
        openDiagram.fit()
        status.textContent = ''
      }
    }
    render().catch(() => {
      if (token === serial) status.textContent = '预览失败，请检查来源'
    })
  }
  function search(elements) {
    const input = studio.input(tools, '搜索内容', '', 'search')
    const count = el('small', tools)
    let matches = [],
      at = 0
    const select = () => {
      for (const n of matches) n.classList.remove('focused')
      const cell = matches[at]
      if (cell) {
        cell.classList.add('focused')
        cell.scrollIntoView({ block: 'center', inline: 'center' })
      }
      count.textContent = input.value
        ? (cell ? at + 1 : 0) + ' / ' + matches.length
        : ''
    }
    input.oninput = () => {
      at = 0
      matches = elements().filter((n) => {
        n.classList.remove('focused')
        const match =
          !!input.value &&
          n.textContent.toLowerCase().includes(input.value.toLowerCase())
        n.classList.toggle('found', match)
        return match
      })
      select()
    }
    const step = (d) => {
      if (matches.length) {
        at = (at + d + matches.length) % matches.length
        select()
      }
    }
    input.onkeydown = (e) => {
      if (e.key === 'Enter') step(e.shiftKey ? -1 : 1)
    }
    command('上一处', () => step(-1))
    command('下一处', () => step(1))
  }
  const wrap = () => {
    body.classList.remove('wrap')
    command('换行', (e) =>
      e.currentTarget.classList.toggle('on', body.classList.toggle('wrap')),
    )
  }
  function code(item, token) {
    const { raw, type } = item
    const pre = el('pre', body, 'inspectCode hljs')
    const lines = raw.split('\n')
    const language = studio.select(
      tools,
      [
        ...new Set([
          item.lang || 'text',
          'text',
          'javascript',
          'typescript',
          'python',
          'json',
          'yaml',
          'xml',
          'bash',
          'sql',
          'cpp',
          'java',
          'go',
          'rust',
          'markdown',
        ]),
      ].map((k) => [k, k]),
    )
    language.ariaLabel = '临时高亮语言'
    let from, to
    function paint() {
      pre.replaceChildren()
      let parts
      if (window.hljs?.getLanguage(language.value)) {
        const html = hljs.highlight(raw, {
          language: language.value,
          ignoreIllegals: true,
        }).value
        const doc = document.createElement('div')
        doc.innerHTML = html
        const range = document.createRange()
        range.setStart(doc, 0)
        parts = []
        const it = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT)
        for (let n = it.nextNode(); n; n = it.nextNode())
          for (
            let pos = n.data.indexOf('\n');
            pos >= 0;
            pos = n.data.indexOf('\n', pos + 1)
          ) {
            range.setEnd(n, pos)
            parts.push(range.cloneContents())
            range.setStart(n, pos + 1)
          }
        range.setEnd(doc, doc.childNodes.length)
        parts.push(range.cloneContents())
      }
      lines.forEach((s, i) => {
        const row = el('div', pre)
        const number = el('button', row, '', String(i + 1))
        number.title = '单击选行，Shift+单击选择范围'
        number.onclick = (e) => {
          if (!e.shiftKey || from == null) from = i
          to = i
          for (const [j, line] of [...pre.children].entries())
            line.classList.toggle(
              'chosen',
              j >= Math.min(from, to) && j <= Math.max(from, to),
            )
          copy.disabled = false
        }
        el('span', row).append(parts?.[i] || s)
      })
    }
    const copy = command('复制选中行', () =>
      call(
        'copy',
        lines.slice(Math.min(from, to), Math.max(from, to) + 1).join('\n'),
      ),
    )
    copy.disabled = true
    paint()
    if (!window.hljs) {
      const script = el('script', document.head)
      script.onload = () => {
        if (token === serial) paint()
      }
      script.src = cdn + '/dist/js/highlight.js/highlight.min.js'
    }
    language.onchange = paint
    command('行号', (e) =>
      e.currentTarget.classList.toggle('on', !pre.classList.toggle('noNum')),
    ).classList.add('on')
    wrap()
    command('导出', () =>
      call('saveContent', {
        text: raw,
        type:
          type === 'Mermaid'
            ? 'mmd'
            : type === '数学公式'
              ? 'tex'
              : type === '表格'
                ? 'md'
                : 'txt',
      }),
    )
    search(() => [...pre.querySelectorAll('div>span')])
  }
  function grid(item) {
    const table = el('table', body, 'inspectTable stickyTop')
    const source =
      item.node ||
      new DOMParser()
        .parseFromString(parser.render(item.raw), 'text/html')
        .querySelector('table')
    if (!source) return
    const rows = [...source.rows].map((row) =>
      [...row.cells].map((c) => c.innerText || c.textContent),
    )
    if (!rows.length) return
    const head = el('tr', el('thead', table))
    const data = el('tbody', table)
    let anchor,
      chosen = [],
      dragging
    function select(end) {
      const bounds = (k) => [
        Math.min(end[k], anchor[k]),
        Math.max(end[k], anchor[k]),
      ]
      const [a, b] = bounds('row'),
        [x, y] = bounds('col')
      chosen = []
      for (const [i, row] of [...table.rows].entries()) {
        for (const cell of row.cells)
          cell.classList.toggle(
            'chosen',
            i >= a && i <= b && cell.cellIndex >= x && cell.cellIndex <= y,
          )
        if (i >= a && i <= b) chosen.push(rows[i].slice(x, y + 1))
      }
    }
    function paint() {
      chosen = []
      data.replaceChildren()
      for (const row of rows.slice(1)) {
        const tr = el('tr', data)
        for (const cell of row) el('td', tr, '', cell)
      }
    }
    rows[0].forEach((title, i) => {
      const th = el('th', head, '', title)
      th.title = '点击排序，拖动右边缘调整列宽'
      let direction = 1
      th.onclick = (e) => {
        if (e.target !== th) return
        rows.splice(
          1,
          rows.length - 1,
          ...rows
            .slice(1)
            .sort(
              (a, b) =>
                direction *
                a[i].localeCompare(b[i], undefined, { numeric: true }),
            ),
        )
        for (const cell of head.cells) cell.removeAttribute('aria-sort')
        th.ariaSort = direction > 0 ? 'ascending' : 'descending'
        direction *= -1
        paint()
      }
      const handle = el('i', th)
      handle.onpointerdown = (e) => {
        const w = th.offsetWidth
        handle.setPointerCapture(e.pointerId)
        handle.onpointermove = (m) => {
          if (handle.hasPointerCapture(m.pointerId))
            th.style.width = th.style.minWidth =
              Math.max(45, w + m.clientX - e.clientX) + 'px'
        }
      }
    })
    paint()
    const coord = (n) => ({ row: n.parentElement.rowIndex, col: n.cellIndex })
    data.onpointerdown = (e) => {
      if (e.button || !e.target.matches('td')) return
      table.focus({ preventScroll: true })
      dragging = true
      anchor = coord(e.target)
      select(anchor)
    }
    data.onpointerover = (e) => {
      if (!e.buttons) dragging = false
      if (dragging && e.target.matches('td')) select(coord(e.target))
    }
    // Spreadsheet apps interpret user-provided values as formulas on paste/import.
    const safe = (s) =>
      /^\s*[=+@-]/.test(s) && !/^-?\d+(?:\.\d+)?$/.test(s) ? "'" + s : s
    const copy = () =>
      call(
        'copy',
        (chosen.length ? chosen : rows)
          .map((r) =>
            r.map((s) => safe(s.replace(/[\r\n\t]+/g, ' '))).join('\t'),
          )
          .join('\r\n'),
      )
    table.tabIndex = 0
    table.onkeydown = (e) => {
      if (e.ctrlKey && e.key === 'c') {
        e.preventDefault()
        copy()
      }
    }
    for (const [key, title] of [
      ['stickyTop', '冻结首行'],
      ['stickyCol', '冻结首列'],
    ])
      command(title, (e) =>
        e.currentTarget.classList.toggle('on', table.classList.toggle(key)),
      ).classList.toggle('on', table.classList.contains(key))
    wrap()
    command('复制到 Excel', copy)
    command('导出 CSV', () =>
      call('saveContent', {
        type: 'csv',
        text: rows
          .map((r) =>
            r.map((x) => '"' + safe(x).replaceAll('"', '""') + '"').join(','),
          )
          .join('\r\n'),
      }),
    )
    search(() => [...table.querySelectorAll('th,td')])
  }
  return { close, clicked, navigation }
})()
