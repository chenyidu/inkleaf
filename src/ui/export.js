const publishDocument = (() => {
  const { actions, panel, button, select, box, row } = studio
  function clean(root) {
    root
      .querySelectorAll(
        'script,iframe,object,embed,form,base,link,meta,video,audio,source,template,style',
      )
      .forEach((n) => n.remove())
    for (const n of root.querySelectorAll('*'))
      for (const a of [...n.attributes]) {
        if (
          /^on|^(?:style|srcset|srcdoc|action|formaction|poster|background)$/i.test(
            a.name,
          ) ||
          (/href$/i.test(a.name) && !/^(https?:|mailto:|#)/i.test(a.value))
        )
          n.removeAttribute(a.name)
      }
  }
  async function render(t, text) {
    const tmp = document.createElement('template')
    if (t.language) {
      el('pre', tmp.content, '', text)
      return tmp.innerHTML
    }
    tmp.innerHTML = t.editor.vditor.lute.Md2HTML(text)
    clean(tmp.content)
    for (const img of tmp.content.querySelectorAll('img')) {
      const src = img.getAttribute('src') || ''
      if (/^data:image\//i.test(src)) continue
      if (/^(https?:|\/\/)/i.test(src)) {
        img.replaceWith(document.createTextNode(img.alt || src))
        continue
      }
      img.src = await call('imageData', t.path, src)
    }
    const node = el('div', document.body)
    node.style.cssText =
      'position:fixed;top:0;left:-5000px;width:920px;background:white;color:black;pointer-events:none'
    try {
      node.append(tmp.content)
      for (const code of node.querySelectorAll(
        'pre > code.language-mermaid,pre > code.language-math',
      )) {
        const div = document.createElement('div')
        div.className = code.className
        div.textContent = code.textContent
        code.parentNode.replaceWith(div)
      }
      if (node.querySelector('.language-math'))
        Vditor.mathRender(node, { cdn, math: { engine: 'KaTeX' } })
      if (node.querySelector('.language-mermaid'))
        Vditor.mermaidRender(node, cdn, 'classic')
      const start = performance.now()
      while (
        [...node.querySelectorAll('.language-mermaid,.language-math')].some(
          (n) => !n.querySelector('svg,.katex'),
        )
      ) {
        if (performance.now() - start > 20000)
          throw Error('图表或公式渲染失败，请检查语法')
        await new Promise((r) => setTimeout(r, 60))
      }
      node
        .querySelectorAll('script,iframe,object,embed')
        .forEach((n) => n.remove())
      for (const n of node.querySelectorAll('*'))
        for (const a of [...n.attributes])
          if (
            /^on/i.test(a.name) ||
            (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value))
          )
            n.removeAttribute(a.name)
      return node.innerHTML
    } finally {
      node.remove()
    }
  }
  function open() {
    const t = current,
      text = documentValue(t),
      { selected } = studio.selection(t, text)
    const chapters = t.language ? [] : aiChapters(text)
    const p = panel('导出与复制'),
      r = row(p)
    const scope = select(r, [
      ['all', '全文'],
      ...(selected ? [['selection', '选区']] : []),
      ...chapters.map((h, i) => [String(i), '章节 · ' + h.label]),
    ])
    if (selected) scope.value = 'selection'
    const format = select(r, [
      ['pdf', 'PDF'],
      ['html', '离线 HTML'],
      ['png', '长图 PNG'],
      ['copy', '复制富文本'],
    ])
    el(
      'span',
      p,
      '',
      '浅色排版 · 本地图片内嵌，远程图片仅保留说明 · 长图自动分段',
    )
    const run = button(
      r,
      '开始',
      async () => {
        const h = chapters[scope.value]
        const raw = h
          ? text.slice(h.from, h.to)
          : scope.value === 'selection'
            ? selected
            : text
        const type = format.value
        run.disabled = true
        run.textContent = '生成中…'
        try {
          const html = await render(t, raw)
          if (!p.isConnected || !box.open) return
          const result = await call('exportDoc', type, name(t), html, raw)
          if (result) {
            box.close()
            notice(result)
          }
        } finally {
          run.disabled = false
          run.textContent = '开始'
        }
      },
      'primary',
    )
  }
  actions.push(['导出与复制', open, (t) => hasDocument(t) && !t.pages])
  return { render }
})()
