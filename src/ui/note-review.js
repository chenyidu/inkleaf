function reviewStatus(item) {
  if (!item.manual || (!item.answer && !item.replies?.some((r) => !r.codex)))
    return ''
  if (item.resolved) return '已解决'
  if (item.decision && !item.replies?.length) return '待决策'
  const last = item.replies?.at(-1)
  if (!last?.codex || item.pending) return '待处理'
  if (last.edits.length && !last.status) return '待确认'
  return '已回复'
}
function reopenNote(item) {
  item.pending = true
  item.resolved = false
  item.updated = Date.now()
  for (const r of item.replies || [])
    if (r.edits?.length && !r.status) r.status = '已重新讨论'
}
function attachReview(load, refresh) {
  let inspection
  function inspect(t, items) {
    const doc = documentValue(t)
    const comments = [],
      threads = []
    for (const [index, item] of items.entries()) {
      const status = reviewStatus(item)
      if (!status) continue
      item.reviewId ??= crypto.randomUUID()
      const thread = {
        status,
        id: item.reviewId,
        quote: item.text,
        at: findQuote(doc, item.text, item.origin),
        comment: item.answer,
        decision: !!item.decision,
        time: item.updated || item.time || index,
        discussion: (item.replies || []).map((r) => ({
          role: r.codex ? 'Agent' : '用户',
          text: r.text,
          status: r.status,
        })),
      }
      threads.push(thread)
      if (status === '待处理') comments.push(thread)
    }
    return { doc, comments, threads, p: t.path, identity: t.noteIdentity }
  }
  desktop.onReview(async (id, kind, data) => {
    try {
      if (kind === 'open') {
        if ($('dialog[open]')) throw Error('请先关闭 InkLeaf 中的对话框')
        await discussions.open(data)
        return call('reviewResponse', id, true)
      }
      const t = current
      // Atomic saves can briefly trigger a redundant file watcher check.
      const until = performance.now() + 1500
      while (t === current && t?.reloading && performance.now() < until)
        await new Promise((resolve) => setTimeout(resolve, 25))
      if (
        t !== current ||
        !canStartEdit(t) ||
        !t.path ||
        t.reloading ||
        t.external ||
        t.acceptingReview ||
        t.saving
      )
        throw Error('请打开已保存的目标文档，退出版本对比并处理外部变更')
      const items = await load(t)
      if (!items || t !== current || t.aiNotesPath !== t.path || t.review)
        throw Error('活动文件已变化')
      const value = inspect(t, items)
      if (kind === 'inspect') {
        const nonce = crypto.randomUUID()
        if (data) {
          inspection = { nonce, t, items, value }
          setTimeout(() => {
            if (inspection?.nonce === nonce) inspection = null
          }, 20000)
        }
        return call('reviewResponse', id, { ...value, nonce })
      }
      if (
        !['deliver', 'decision', 'archive'].includes(kind) ||
        inspection?.nonce !== data.nonce ||
        inspection.t !== t ||
        inspection.items !== items ||
        inspection.value.doc !== value.doc ||
        JSON.stringify(inspection.value.threads) !==
          JSON.stringify(value.threads) ||
        inspection.value.identity !== t.noteIdentity ||
        inspection.value.p !== t.path
      )
        throw Error('批注或文档已变更，请重新读取')
      inspection = null
      if (kind === 'archive') {
        discussions.archive(t, data.content, data.target)
        return call('reviewResponse', id, {
          status: 'pending_user_confirmation',
        })
      }
      if (kind === 'decision') {
        const { quote, question } = data
        if (
          !items.some(
            (n) =>
              n.decision &&
              !n.resolved &&
              n.text === quote &&
              n.answer === question,
          )
        ) {
          const item = {
            manual: true,
            decision: true,
            answer: question,
            text: quote,
            origin: noteContext(
              value.doc,
              value.doc.indexOf(quote),
              quote.length,
            ),
            updated: Date.now(),
          }
          items.push(item)
          try {
            await call('aiNotes', t.path, items, t.noteIdentity)
          } catch (e) {
            const i = items.indexOf(item)
            if (i >= 0) items.splice(i, 1)
            throw e
          }
          refresh(t, items)
          notice('已添加待决策批注')
        }
        return call('reviewResponse', id, { status: 'awaiting_user_reply' })
      }
      const changes = data.results.map((r) => {
        const item = items.find((n) => n.reviewId === r.id)
        if (!item) throw Error('批注已删除')
        return {
          item,
          reply: {
            text: r.reply,
            edits: r.edits,
            revision: r.revision,
            batch: data.batch,
            codex: true,
            unread: true,
            time: Date.now(),
          },
        }
      })
      const copy = items.map((item) => {
        const change = changes.find((c) => c.item === item)
        return change
          ? {
              ...item,
              pending: false,
              replies: [...(item.replies || []), change.reply],
            }
          : item
      })
      const writing = call('aiNotes', t.path, copy, t.noteIdentity)
      for (const { item, reply } of changes) {
        item.pending = false
        ;(item.replies ??= []).push(reply)
      }
      try {
        await writing
      } catch (e) {
        for (const { item, reply } of changes) {
          item.pending = true
          item.replies = item.replies.filter((r) => r !== reply)
        }
        throw e
      }
      refresh(t, items)
      notice('已收到 ' + changes.length + ' 条 Agent 回复')
      await call('reviewResponse', id, { received: changes.length })
    } catch (e) {
      await call('reviewResponse', id, null, e.message)
    }
  })
}
function proposal(row, t, item, reply, items, valid, refresh) {
  if (!reply.edits.length) return
  for (const { from, before, after } of reply.edits) {
    el('small', row, '', '原文 · 字符位置 ' + (from + 1))
    el('pre', row, 'noteBefore', before)
    el('small', row, '', '建议')
    el('pre', row, 'noteAfter', after || '（删除）')
  }
  if (reply.status) {
    el('small', row, '', reply.status)
    return
  }
  const batch = () =>
    items.flatMap((n) =>
      (n.replies || [])
        .filter((r) => r.batch === reply.batch && r.edits?.length && !r.status)
        .map((r) => ({ item: n, reply: r })),
    )
  const actions = el('div', row, 'aiRow')
  el('button', actions, '', '预览修改').onclick = () => apply(false, true)
  if (batch().length > 1)
    el('button', actions, '', '预览本批').onclick = () => apply(true, true)
  const accept = el('button', actions, 'primary', '接受并保存')
  const reject = el('button', actions, '', '拒绝')
  reject.onclick = () => {
    if (!t.acceptingReview) {
      reply.status = '已拒绝'
      refresh()
    }
  }
  accept.title = '创建本地基线后应用建议并保存全文'
  accept.onclick = () => apply(false)
  if (batch().length > 1)
    el('button', actions, '', '接受本批全部').onclick = () => apply(true)
  async function apply(all, preview = false) {
    if (t.acceptingReview) return
    t.acceptingReview = true
    try {
      const group = batch()
      const selected = all ? group : group.filter((c) => c.reply === reply)
      if (!selected.length) return
      function check() {
        if (
          t !== current ||
          !valid() ||
          !canStartEdit(t) ||
          t.external ||
          t.saving ||
          t.saveError ||
          t.composing ||
          t.reloading ||
          t.switchingLanguage ||
          t.trashing ||
          group.some(
            (c) =>
              !items.includes(c.item) ||
              !c.item.replies.includes(c.reply) ||
              c.reply.status ||
              c.reply.revision !== reply.revision,
          )
        )
          throw Error('文档或批注变化，请重新核对')
      }
      check()
      const edits = selected
        .flatMap((c) => c.reply.edits)
        .sort((a, b) => a.from - b.from)
      if (
        !preview &&
        all &&
        !confirm(
          '接受本批 ' +
            selected.length +
            ' 条建议并保存全文？\n\n' +
            edits
              .map((e) => e.before + ' → ' + (e.after || '（删除）'))
              .join('\n\n'),
        )
      )
        return
      if (
        !preview &&
        t.dirty &&
        !confirm('接受后将一并保存当前未保存的编辑，是否继续？')
      )
        return
      const base = documentValue(t)
      let next = base
      for (const { from, before, after } of [...edits].reverse()) {
        if (!base.startsWith(before, from))
          throw Error('原文已变更，请重新审阅')
        next = next.slice(0, from) + after + next.slice(from + before.length)
      }
      if (preview) {
        const hash = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(base),
        )
        if (
          Array.from(new Uint8Array(hash), (v) =>
            v.toString(16).padStart(2, '0'),
          ).join('') !== reply.revision
        )
          throw Error('文档已变化，请重新审阅')
        check()
        return previewProposal(base, next)
      }
      const revision = Array.from(
        new Uint8Array(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(next)),
        ),
        (v) => v.toString(16).padStart(2, '0'),
      ).join('')
      check()
      const baseline = await call(
        'reviewBaseline',
        t.path,
        base,
        reply.revision,
        reply.baseline,
      )
      check()
      studio.edit(t, base, next)
      const shift = (at) =>
        at +
        edits
          .filter((e) => e.from < at)
          .reduce((d, e) => d + e.after.length - e.before.length, 0)
      for (const c of group) {
        const at = findQuote(base, c.item.text, c.item.origin)
        const edit = edits.find(
          (e) => e.from === at && e.before === c.item.text,
        )
        if (edit?.after) {
          c.item.text = edit.after
          delete c.item.visible
          delete c.item.visual
        }
        if (at >= 0 && next.startsWith(c.item.text, shift(at)))
          c.item.origin = noteContext(next, shift(at), c.item.text.length)
        if (selected.includes(c)) {
          c.item.resolved = true
          c.reply.status = '已应用，待保存'
        } else {
          for (const e of c.reply.edits) e.from = shift(e.from)
          Object.assign(c.reply, { revision, baseline })
        }
      }
      const saved =
        documentValue(t) === next && (await window.save(t, false, true))
      for (const c of selected)
        c.reply.status = saved ? '已接受并保存' : '已应用，请核对并手动保存'
      notice(saved ? '已保留批次基线并保存' : '自动保存未完成，请核对文件变化')
      if (valid()) refresh()
    } catch (e) {
      notice(e.message)
    } finally {
      delete t.acceptingReview
    }
  }
}

;(() => {
  const box = $('#reviewFields'),
    prefs = $('#prefs'),
    scroll = $('#settingsScroll')
  const clients = { codex: 'Codex', claude: 'Claude Code' }
  const components = { mcp: 'MCP', skill: '审阅', writing: '写作' }
  let state,
    busy = false,
    hideTimer,
    anchor,
    observing = false
  const card = el('div', prefs, 'agentCard')
  card.hidden = true
  function button(host, label, fn) {
    const b = el('button', host, '', label)
    b.type = 'button'
    b.onclick = fn
    return b
  }
  function close() {
    clearTimeout(hideTimer)
    card.hidden = true
    anchor = null
  }
  function later() {
    clearTimeout(hideTimer)
    hideTimer = setTimeout(close, 240)
  }
  card.onmouseenter = card.onfocusin = () => clearTimeout(hideTimer)
  card.onmouseleave = card.onfocusout = later
  prefs.addEventListener('close', close)
  scroll.addEventListener('scroll', close)
  window.addEventListener('resize', close)
  prefs.addEventListener(
    'keydown',
    (e) => {
      if (!card.hidden && e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        close()
      }
    },
    true,
  )
  function popup(cell, heading, render) {
    function show() {
      if (busy) return
      clearTimeout(hideTimer)
      if (anchor === cell) return
      anchor = cell
      card.replaceChildren()
      el('strong', card, '', heading)
      render()
      card.hidden = false
      const rect = cell.getBoundingClientRect(),
        w = card.offsetWidth,
        height = card.offsetHeight
      card.style.left =
        Math.max(
          8,
          Math.min(innerWidth - w - 8, rect.left + (rect.width - w) / 2),
        ) + 'px'
      card.style.top =
        Math.max(
          8,
          rect.bottom + height + 6 < innerHeight
            ? rect.bottom + 4
            : rect.top - height - 4,
        ) + 'px'
    }
    cell.onmouseenter = cell.onfocusin = show
    cell.onmouseleave = cell.onfocusout = later
  }
  function line(text) {
    el('div', card, '', text)
  }
  async function open(key) {
    try {
      await settingsAction('agentFolder', key)
    } catch (e) {
      notice(e.message)
    }
  }
  function path(label, value, key) {
    const row = el('div', card, 'agentPath')
    el('span', row, '', label)
    button(row, '复制路径', async () => {
      await call('copy', value)
      notice('已复制路径')
    })
    button(row, '打开目录', () => open(key))
    el('div', card, 'agentValue', value)
  }
  function component(row, h, k) {
    const c = state[h],
      value = c[k],
      label = components[k],
      cell = el('td', row)
    const checked = ['已复用', '已安装', '可更新'].includes(value)
    const locked =
      !c.ready ||
      !['未安装', '已安装', '可更新'].includes(value) ||
      (!state.node && k === 'mcp' && !checked)
    const mismatch = ['同名冲突', '检查失败'].includes(value)
    const id = h + '-' + k
    const control = el('input', cell)
    control.type = 'checkbox'
    control.id = 'agent-' + id
    control.checked = checked
    control.disabled = locked
    control.setAttribute('aria-label', clients[h] + ' ' + label + ' · ' + value)
    if (locked) cell.tabIndex = 0
    control.onchange = () => {
      control.checked = checked
      run(checked ? 'remove' : 'install', k, h, cell)
    }
    if (mismatch) el('span', cell, 'agentWarn', '⚠')
    if (value === '可更新') {
      const update = button(cell, '⟳', () => run('install', k, h, cell))
      update.title = '更新 ' + label + ' 到随应用提供的版本'
      update.disabled = locked
    }
    const last =
      state.connected[h] || (h === 'codex' ? state.connected.legacy : null)
    const name = k === 'skill' ? 'review' : 'writing'
    popup(cell, clients[h] + ' · ' + label + ' · ' + value, () => {
      if (c.checked) line('上次检测 ' + new Date(c.checked).toLocaleString())
      if (value === '可更新')
        line('可更新到应用附带的' + label + '，点击 ⟳ 更新。')
      if (!c.ready) line('请先点击版本检测客户端。')
      else if (checked)
        line('安装来源 · ' + (value === '已复用' ? '外部配置' : 'InkLeaf'))
      if (value === '已复用') line('已有相同配置，InkLeaf 仅复用，不会卸载。')
      if (mismatch)
        line(
          value === '同名冲突'
            ? '存在同名或修改过的内容，已保留原配置。'
            : '无法读取配置，请检查文件和客户端后重新检测。',
        )
      if (k === 'mcp') {
        if (!state.node) line('需要 Node.js 20 或更高版本。')
        if (checked) {
          line(
            last
              ? '最近连接 ' + new Date(last).toLocaleString()
              : '暂无连接记录',
          )
          const check = button(card, '测试连接', async () => {
            check.disabled = true
            try {
              check.textContent = await settingsAction('agentProbe', h)
            } catch (e) {
              check.textContent = e.message
            } finally {
              check.disabled = false
            }
          })
        }
        path('配置文件', c.file, h + 'Config')
        if (!mismatch)
          path(
            checked ? '服务入口' : '计划安装位置',
            c.script,
            c.script.endsWith('inkleaf-review-client.cjs')
              ? 'legacy'
              : h + 'Script',
          )
      } else {
        line(
          k === 'skill'
            ? '读取文档批注，回复并提出修改建议。'
            : '创建讨论稿，标注待决策问题并申请归档。',
        )
        if (!['已安装', '可更新', '已复用'].includes(c.mcp))
          line('文档协作需要 MCP，可单独勾选安装。')
        const cmd = (h === 'codex' ? '$' : '/') + 'inkleaf-' + name
        const r = el('div', card, 'agentPath')
        el('span', r, '', cmd)
        button(r, '复制指令', async () => {
          await call('copy', cmd)
          notice('已复制指令')
        })
        path(checked ? '安装位置' : '目标位置', c[k + 'File'], h + k)
      }
      if (!locked)
        line(checked ? '取消勾选即可卸载。' : '勾选后永久安装，新会话生效。')
    })
  }
  function draw() {
    close()
    box.replaceChildren()
    const header = el('div', box, 'agentBar')
    el('strong', header, '', '本地协作服务')
    el(
      'span',
      header,
      '',
      state.enabled ? '已开启' : state.temporary ? '仅本次' : '已关闭',
    )
    const toggle = el('input', header)
    toggle.type = 'checkbox'
    toggle.id = 'agentService'
    toggle.setAttribute('role', 'switch')
    toggle.setAttribute('aria-label', '常驻本地协作服务')
    toggle.checked = state.enabled
    toggle.onchange = () => {
      toggle.checked = state.enabled
      run(state.enabled ? 'off' : 'on', 'both', 'codex', header)
    }
    popup(header, '本地协作服务', () =>
      line(
        '允许已配置的客户端访问待审正文、批注及讨论稿。安装 MCP 自动开启。关闭常驻服务不影响本次终端的临时协作。',
      ),
    )
    const table = el('table', box, 'agentMatrix'),
      head = el('thead', table),
      first = el('tr', head)
    for (const title of ['Harness', '版本', 'MCP'])
      el('th', first, '', title).rowSpan = 2
    el('th', first, '', 'Skill').colSpan = 2
    const second = el('tr', head)
    for (const title of ['审阅', '写作']) el('th', second, '', title)
    const body = el('tbody', table)
    for (const [h, title] of Object.entries(clients)) {
      const c = state[h],
        row = el('tr', body)
      el('th', row, '', title).scope = 'row'
      const cell = el('td', row)
      const version = button(cell, (c.version || '未安装') + ' ↻', () =>
        run('detect', 'both', h, cell),
      )
      version.id = 'agent-' + h + '-version'
      version.setAttribute(
        'aria-label',
        '重新检测 ' + title + ' ' + (c.version || '未安装'),
      )
      popup(cell, title + ' · ' + (c.version || '未安装'), () => {
        line(
          c.ready
            ? '点击版本重新检测。'
            : c.cli
              ? '无法读取版本，请检查可执行文件后重试。'
              : '未找到命令行客户端，请安装后点击检测。',
        )
        if (c.checked) line('上次检测 ' + new Date(c.checked).toLocaleString())
        if (c.cli) path('可执行文件', c.cli, h + 'Cli')
      })
      for (const k of Object.keys(components)) component(row, h, k)
    }
    if (state.dsh) {
      const r = el('tr', body)
      el('th', r, '', 'DSH')
      el('td', r, '', '暂不支持').colSpan = 4
    }
    const foot = el('div', box, 'agentBar')
    el('span', foot, '', 'InkLeaf 资源目录')
    button(foot, '打开目录', () => open('base')).title = state.dirs.base
  }
  async function run(action = 'status', part = 'both', h = 'codex', cell) {
    if (busy) return
    busy = true
    close()
    box.inert = true
    box.querySelector('.agentError')?.remove()
    if (!state) {
      const pending = {
        version: '检测中…',
        mcp: '检测中',
        skill: '检测中',
        writing: '检测中',
      }
      state = {
        codex: pending,
        claude: pending,
        connected: {},
        dirs: { base: '' },
      }
      draw()
      state = null
    }
    if (cell) cell.dataset.pending = action === 'detect' ? '检测中…' : '处理中…'
    try {
      state = await settingsAction('reviewConfig', action, part, h)
      draw()
    } catch (e) {
      try {
        state = await settingsAction('reviewConfig', 'status')
      } catch {}
      if (state) draw()
      else box.replaceChildren()
      const msg = el(
        'div',
        box,
        'agentError',
        clients[h] + ' · ' + (components[part] || '检测') + ' · ' + e.message,
      )
      msg.setAttribute('role', 'alert')
      button(msg, '重试', () => run('detect', 'both', h))
    } finally {
      box.inert = false
      busy = false
    }
  }
  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries.at(-1).isIntersecting && prefs.open
      if (visible && !observing) run()
      observing = visible
    },
    { root: scroll },
  )
  observer.observe($('#reviewSettings'))
})()
