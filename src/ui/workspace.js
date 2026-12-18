;(() => {
  const {
    box,
    panel,
    button,
    input,
    row,
    check,
    select,
    guard,
    actions,
    edit,
    validate,
  } = studio
  let undo, folder
  function workspace(mode) {
    const quick = mode === 'p',
      replace = mode === 'h'
    const p = panel(quick ? '快速打开' : replace ? '全局替换' : '全局搜索')
    const r = row(p),
      term = input(r, quick ? '输入文件名或路径' : '查找内容')
    term.className = 'grow'
    const target = replace ? input(r, '替换为（可留空）') : null
    const opts = row(p),
      scope = select(opts, [
        ['folder', '当前目录'],
        ['open', '已打开文档'],
        ['current', '当前文档'],
        ['git', 'Git 仓库'],
        ['custom', '选择文件夹…'],
      ])
    if (!current?.path) scope.value = 'open'
    const filter = input(opts, '*.md, *.yaml')
    const cs = !quick && check(opts, '区分大小写'),
      word = !quick && check(opts, '全字'),
      regex = !quick && check(opts, '正则')
    const summary = row(p),
      out = el('div', p, 'results')
    let timer,
      serial = 0,
      cursor = 0,
      links = []
    const docs = new Map()
    function capture() {
      docs.clear()
      for (const t of tabs) {
        if (
          !hasDocument(t) ||
          t.pages ||
          (scope.value === 'current' && t !== current)
        )
          continue
        const path = t.path || 'draft:' + crypto.randomUUID()
        docs.set(path.toLowerCase(), {
          t,
          text: documentValue(t),
          path,
          label: name(t),
        })
      }
      return Array.from(docs.values(), ({ t, ...d }) => d)
    }
    function cancel() {
      clearTimeout(timer)
      serial++
      call('stopSearch').catch(notice)
    }
    box.addEventListener(
      'close',
      () => {
        if (!box.open && p.isConnected) cancel()
      },
      { once: true },
    )
    async function go(item, m) {
      const d = docs.get(item.path.toLowerCase())
      box.close()
      if (d && tabs.includes(d.t)) activate(d.t)
      else await openFiles([item.path])
      if (!m || current?.pages || (!d && current.path !== item.path)) return
      const t = current
      if (!usesSource(t)) setMode(t, 'source')
      if (documentValue(t).slice(m.from, m.to) !== m.before)
        return notice('内容已变化，请重新搜索')
      t.sourceView.goto(m.line)
      t.sourceView.restoreSelection({ anchor: m.from, head: m.to })
    }
    async function run() {
      if (!p.isConnected || !box.open) return
      const n = ++serial
      out.replaceChildren()
      summary.replaceChildren()
      links = []
      cursor = 0
      if (!quick && !term.value) {
        summary.textContent = '输入查找内容' + (undo ? ' · 可撤销上次替换' : '')
        return
      }
      summary.textContent = '正在搜索…'
      button(summary, '取消', () => {
        cancel()
        summary.textContent = '搜索已取消'
      })
      const res = await call('searchFiles', {
        file: current?.path,
        scope: scope.value,
        docs: capture(),
        quick,
        term: term.value,
        replace: target?.value || '',
        case: !!cs.checked,
        word: !!word.checked,
        regex: !!regex.checked,
        filters: filter.value,
      })
      if (!res || n !== serial || !p.isConnected || !box.open) return
      summary.replaceChildren()
      el(
        'span',
        summary,
        'grow',
        res.found.length +
          ' 个文件' +
          (quick ? '' : ' · ' + res.count + ' 处') +
          (res.count >= 5000 ? ' · 仅前 5000 项' : '') +
          (res.skipped ? ' · 跳过 ' + res.skipped + ' 项' : ''),
      )
      const picks = []
      for (const [i, f] of res.found.entries()) {
        if (quick) {
          links.push(button(out, f.relative, () => go(f)))
          continue
        }
        const group = el('details', out),
          title = el('summary', group)
        group.open = res.found.length < 10
        const all =
          replace &&
          check(title, f.relative + ' (' + f.matches.length + ')', true)
        if (!replace)
          title.textContent = f.relative + ' (' + f.matches.length + ')'
        const selected = []
        for (const [j, m] of f.matches.entries()) {
          const line = row(group)
          if (replace) {
            const c = check(line, '', true)
            selected.push(c)
            c.onchange = () => {
              all.checked = selected.every((x) => x.checked)
              all.indeterminate =
                !all.checked && selected.some((x) => x.checked)
            }
          }
          const b = button(
            line,
            m.line + '  ' + m.context,
            () => go(f, m),
            'grow',
          )
          if (replace) {
            el('span', b, 'minus', '  ' + m.before.slice(0, 120))
            el('span', b, 'plus', ' → ' + m.insert.slice(0, 120))
          }
        }
        if (replace)
          all.onchange = () =>
            selected.forEach((c) => (c.checked = all.checked))
        picks[i] = selected
      }
      if (quick) links[0]?.classList.add('active')
      if (replace && res.count)
        button(
          summary,
          '替换勾选项',
          async () => {
            if (serial !== n) return
            const chosen = [],
              buffers = []
            for (const [i, checks] of picks.entries()) {
              const ids = checks.flatMap((c, j) => (c.checked ? [j] : []))
              if (!ids.length) continue
              chosen.push([i, ids])
              const f = res.found[i]
              if (!f.open) continue
              const { t, text } = docs.get(f.path.toLowerCase())
              validate(t, text)
              if (t.external || t.reading)
                throw Error('请先处理冲突或退出只读模式 ' + name(t))
              let after = text
              for (const j of [...ids].reverse()) {
                const m = f.matches[j]
                after = after.slice(0, m.from) + m.insert + after.slice(m.to)
              }
              buffers.push({ t, text, after })
            }
            if (
              !chosen.length ||
              !confirm(
                '确认替换 ' +
                  chosen.length +
                  ' 个文件中的 ' +
                  chosen.reduce((s, x) => s + x[1].length, 0) +
                  ' 处内容？未打开文件会直接保存。',
              )
            )
              return
            for (const { t, text } of buffers)
              if (t.path) await call('snapshot', t.path, text, '全局替换前')
            for (const { t, text } of buffers) validate(t, text)
            await call('applyBatch', res.id, chosen)
            for (const c of buffers) edit(c.t, c.text, c.after)
            undo = buffers
            box.close()
            notice('已替换，可在全局替换中撤销')
          },
          'primary',
        )
    }
    const queue = () => {
      cancel()
      out.replaceChildren()
      summary.replaceChildren()
      timer = setTimeout(guard(run), 200)
    }
    scope.onchange = guard(async () => {
      if (scope.value === 'custom') {
        folder = await call('chooseFolder')
        if (!folder) scope.value = 'open'
        else {
          scope.selectedOptions[0].textContent = basename(folder)
          scope.title = folder
        }
      }
      queue()
    })
    for (const n of [term, target, filter, cs, word, regex])
      if (n) n.oninput = queue
    term.onkeydown = guard((e) => {
      if (e.isComposing) return
      if (e.key === 'Enter') {
        e.preventDefault()
        if (quick && links[cursor]) links[cursor].click()
        else {
          clearTimeout(timer)
          return run()
        }
      }
      if (quick && links.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault()
        links[cursor].classList.remove('active')
        cursor =
          (cursor + (e.key === 'ArrowUp' ? -1 : 1) + links.length) %
          links.length
        links[cursor].classList.add('active')
        links[cursor].scrollIntoView({ block: 'nearest' })
      }
    })
    if (replace && undo)
      button(p, '撤销上次全局替换', async () => {
        for (const c of undo) validate(c.t, c.after)
        await call('undoBatch')
        for (const c of undo) edit(c.t, c.after, c.text)
        undo = null
        box.close()
        notice('已撤销全局替换')
      })
    term.focus()
    queue()
  }
  for (const [key, title] of [
    ['p', '快速打开   Ctrl+P'],
    ['f', '全局搜索   Ctrl+Shift+F'],
    ['h', '全局替换   Ctrl+Shift+H'],
  ])
    actions.push([title, () => workspace(key)])
  window.addEventListener(
    'keydown',
    (e) => {
      const key = e.key.toLowerCase()
      if (
        !e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        document.querySelector('dialog[open]') ||
        !(
          (key === 'p' && !e.shiftKey) ||
          (e.shiftKey && ['f', 'h'].includes(key))
        )
      )
        return
      e.stopImmediatePropagation()
      e.preventDefault()
      workspace(key)
    },
    true,
  )
})()
