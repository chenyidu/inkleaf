function reviewStatus(item) {
  if (!item.manual || (!item.answer && !item.replies?.some((r) => !r.codex)))
    return ''
  if (item.resolved) return '已解决'
  if (item.decision && !item.replies?.length) return '待决策'
  const last = item.replies?.at(-1)
  if (!last?.codex || item.pending) return '待处理'
  return '已回复'
}
function reviewPhase(item) {
  const state = reviewStatus(item)
  if (!state) return noteKind(item)
  if (item.resolved)
    return item.awaitingChange
      ? '待修改'
      : item.acceptance
        ? '待验收'
        : '已完成'
  return state === '待处理' ? '待回复' : state === '已回复' ? '讨论中' : state
}
function reopenNote(item) {
  if (item.acceptance) {
    const reply = item.replies?.find((r) => r.change?.round === item.acceptance)
    if (reply) reply.change.outcome = '重新讨论'
    delete item.acceptance
  }
  item.pending = true
  item.resolved = false
  delete item.awaitingChange
  item.updated = Date.now()
  for (const r of item.replies || [])
    if (r.edits?.length && !r.status) r.status = '已重新讨论'
}
const noteScopes = {
  current: '当前文件',
  opened: '已打开文件',
  directory: '当前目录',
  all: '全部文件',
}
function noteMatch(item, filter) {
  if (filter === '全部') return true
  if (filter === '待 Agent 处理')
    return !!(item.resolved && item.awaitingChange)
  if (filter === '仅高亮')
    return item.manual && !item.answer && !item.replies?.length
  return reviewPhase(item) === filter || reviewStatus(item) === filter
}
function noteSearch(item, path, query) {
  return (
    !query ||
    [
      path,
      item.text,
      item.visible,
      item.answer,
      ...(item.replies || []).flatMap((r) => [r.text, r.topic]),
    ].some((v) => v?.toLowerCase().includes(query))
  )
}
function noteTab(id) {
  return tabs.find(
    (t) =>
      t.noteIdentity &&
      'file-' + t.noteIdentity + '.notes' === id &&
      !t.lazy &&
      hasDocument(t),
  )
}
function reviewIds(items, revision) {
  for (const [index, item] of items.entries())
    if (item.manual) item.reviewId ??= revision + ':' + index
}
async function noteGroups(scope, directoryFile) {
  const active = current?.path
  const groups = await call(
    'noteGroups',
    scope,
    scope === 'directory' ? (directoryFile ?? active) : active,
    tabs.map((t) => t.path).filter(Boolean),
  )
  if (
    (scope === 'current' || scope === 'directory') &&
    current?.path !== active
  )
    throw Error('当前目录已变化，请重新查询')
  for (const group of groups) {
    if (group.status !== 'linked') continue
    const t = noteTab(group.id)
    if (t?.aiNotes && t.aiNotesIdentity === t.noteIdentity) {
      const live = await t.aiNotes
      group.live = t
      group.items = live
    }
    reviewIds(group.items, group.revision)
  }
  return groups
}
let lastCatalogPage
async function noteCatalogPage({
  scope,
  status,
  query = '',
  offset = 0,
  limit = 50,
  latest,
}) {
  if (
    !Number.isInteger(offset) ||
    offset < 0 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    typeof query !== 'string'
  )
    throw Error('分页或搜索参数无效')
  if (['directory', 'current'].includes(scope) && !current?.path)
    throw Error('请先打开已保存的文档')
  const term = query.trim().toLowerCase()
  const groups = await noteGroups(scope)
  // File status can change outside the app. Validate the view before reusing
  // its sort order, including in-memory changes not persisted to disk yet.
  const key = JSON.stringify([
    scope,
    term,
    status,
    groups.map((g) => [
      g.id,
      g.revision,
      g.status,
      g.path,
      g.live ? g.items : null,
    ]),
  ])
  let rows = lastCatalogPage?.key === key ? lastCatalogPage.rows : null
  if (!rows) {
    rows = []
    for (const group of groups) {
      for (const item of group.items) {
        if (
          !(status
            ? noteMatch(item, status)
            : reviewStatus(item) === '待处理' ||
              (item.resolved && item.awaitingChange)) ||
          !noteSearch(item, group.path, term)
        )
          continue
        const linked = group.status === 'linked'
        rows.push({
          documentId: linked ? group.id : undefined,
          file: group.path || '旧版批注',
          availability: group.status,
          id: item.reviewId,
          status: reviewPhase(item),
          round: item.acceptance,
          awaitingChange: !!(item.resolved && item.awaitingChange),
          time: item.updated || item.time || 0,
          version: item.version?.label,
          topic: item.replies?.at(-1)?.topic,
          quote: (item.visible || item.text || '').slice(0, 300),
          comment: (item.answer || '').slice(0, 500),
          replies: item.replies?.length || 0,
        })
      }
    }
    rows.sort((a, b) => b.time - a.time)
    lastCatalogPage =
      rows.length <= 10000 && key.length < 2000000 ? { key, rows } : null
  }
  const end = offset + (latest ? 1 : limit)
  return {
    scope,
    total: rows.length,
    comments: rows.slice(offset, end),
    nextOffset: !latest && end < rows.length ? end : null,
  }
}
function attachReview(load, refresh) {
  let inspection
  function inspect(t, items, doc = t.detached ? t.doc : documentValue(t)) {
    const comments = [],
      threads = [],
      locate = quoteLookup(t.detached ? t : items, doc)
    for (const [index, item] of items.entries()) {
      const status = reviewStatus(item)
      if (!status) continue
      item.reviewId ??= crypto.randomUUID()
      const thread = {
        status: reviewPhase(item),
        round: item.acceptance,
        awaitingChange: !!(item.resolved && item.awaitingChange),
        id: item.reviewId,
        quote: item.text,
        at: item.version ? -1 : locate(item, item.text, item.origin),
        comment: item.version
          ? '[历史版本 · ' + item.version.label + '] ' + item.answer
          : item.answer,
        decision: !!item.decision,
        time: item.updated || item.time || index,
        discussion: (item.replies || []).map((r) => ({
          role: r.codex ? 'Agent' : '用户',
          text: r.text,
          topic: r.topic,
          status: r.status,
        })),
      }
      threads.push(thread)
      if (status === '待处理' || thread.awaitingChange) comments.push(thread)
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
      if (kind === 'catalog')
        return call('reviewResponse', id, await noteCatalogPage(data))
      const target = data?.documentId
      let t = current
      if (target) {
        t = noteTab(target)
        if (!t) {
          t =
            kind === 'deliver' || kind === 'baseline'
              ? inspection?.t
              : await call('reviewTarget', target)
          if (
            !t?.detached ||
            noteTab(target) ||
            'file-' + t.noteIdentity + '.notes' !== target
          )
            throw Error('文件状态已变化，请重新读取')
          reviewIds(t.items, t.revision)
        }
      }
      const active = () =>
        target
          ? t.detached
            ? !noteTab(target)
            : t === noteTab(target)
          : t === current
      // The comparison is a projection. Only the live source can be updated.
      const checkTarget = () => {
        if (!active() || !t?.path) throw Error('请打开已保存的目标文档')
        if (t.detached) return
        if (
          !hasDocument(t) ||
          t.pages ||
          t.reloading ||
          t.external ||
          t.acceptingReview ||
          t.saving
        )
          throw Error('请等待文档加载或保存完成，并处理外部变更')
        if (!t.review) return
        if (t.review.busy) throw Error('版本对比正在加载，请稍后重试')
        if (pendingRestore(t))
          throw Error('请先确认或撤销待恢复的内容，再审阅批注')
        if (!['inspect', 'deliver', 'baseline'].includes(kind))
          throw Error('新增决策或归档前请先退出版本对比')
      }
      // Atomic saves can briefly trigger a redundant file watcher check.
      const until = performance.now() + 1500
      while (
        active() &&
        (t?.reloading || t?.review?.busy) &&
        performance.now() < until
      )
        await new Promise((resolve) => setTimeout(resolve, 25))
      checkTarget()
      if (t.reviewPending) {
        await call('retryReview', t.path)
        t.reviewPending = false
      }
      const items = t.detached ? t.items : await load(t)
      if (target && !t.detached && items.some((n) => n.manual && !n.reviewId)) {
        const row = await call('reviewTarget', target)
        reviewIds(items, row.revision)
      }
      checkTarget()
      if (
        !items ||
        (!t.detached &&
          (t.aiNotesPath !== t.path || t.aiNotesIdentity !== t.noteIdentity))
      )
        throw Error('活动文件已变化')
      const value = inspect(t, items)
      if (kind === 'inspect') {
        const nonce = crypto.randomUUID()
        if (data.keep) {
          inspection = { nonce, t, items, value }
          setTimeout(() => {
            if (inspection?.nonce === nonce) inspection = null
          }, 20000)
        }
        return call('reviewResponse', id, { ...value, nonce })
      }
      if (
        !['deliver', 'baseline', 'decision', 'archive'].includes(kind) ||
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
      const writable = () =>
        t.detached ||
        (t.path === value.p &&
          t.noteIdentity === value.identity &&
          !t.review?.busy &&
          !pendingRestore(t) &&
          !t.confirming &&
          !t.composing &&
          !t.dirty &&
          !modified(t) &&
          t.savedText === value.doc &&
          !t.saving &&
          !t.reloading &&
          !t.external &&
          !t.trashing &&
          !t.switchingLanguage &&
          documentValue(t) === value.doc)
      if (kind === 'baseline') {
        if (!writable()) throw Error('请先保存当前正文并重新审阅')
        const result = t.detached
          ? await call('reviewTarget', target, t.revision, {
              doc: value.doc,
              prepareOnly: true,
            })
          : await call('reviewBaseline', t.path, value.doc, data.revision)
        if (t.review) await refreshLocalVersions(t, t.review)
        return call('reviewResponse', id, {
          ...result,
          when: studio.versionTime(result.time),
        })
      }
      const round = crypto.randomUUID()
      const changes = data.results.map((r) => {
        const item = items.find((n) => n.reviewId === r.id)
        if (!item) throw Error('批注已删除')
        return {
          item,
          reply: {
            text: r.reply,
            ...(data.applying && r.edits.length
              ? {
                  change: {
                    round,
                    baselineId: data.baselineId,
                    edits: r.edits.map(({ before, after }) => ({
                      before,
                      after,
                    })),
                  },
                }
              : {}),
            topic: data.topic,
            codex: true,
            unread: true,
            time: Date.now(),
          },
        }
      })
      if (data.applying) {
        // All offsets refer to the same source, even when replacements change length.
        const edits = data.results
          .flatMap((r) => r.edits)
          .sort((a, b) => a.from - b.from)
        const base = value.doc
        const parts = []
        let end = 0
        for (const e of edits) {
          if (e.from < end || !base.startsWith(e.before, e.from))
            throw Error('原文已变更')
          parts.push(base.slice(end, e.from), e.after)
          end = e.from + e.before.length
        }
        const next = parts.join('') + base.slice(end)
        if (edits.length && base === next)
          throw Error('修改互相抵消，请重新核对')
        const check = () => {
          if (
            !active() ||
            changes.some(
              (c) =>
                !items.includes(c.item) ||
                !c.item.resolved ||
                !c.item.awaitingChange,
            ) ||
            !writable() ||
            (!t.detached &&
              JSON.stringify(inspect(t, items).threads) !==
                JSON.stringify(value.threads))
          )
            throw Error('请先保存正文、处理待恢复内容并重新核对批注')
        }
        check()
        const locate = quoteLookup(t.detached ? t : items, base)
        const revised = items.map((item) => {
          const change = changes.find((c) => c.item === item)
          const patch = {}
          if (change)
            Object.assign(patch, {
              awaitingChange: false,
              acceptance: change.reply.change?.round,
              updated: change.reply.time,
              pending: false,
              replies: [...(item.replies || []), change.reply],
            })
          if (edits.length && item.text && !item.version) {
            const at = locate(item, item.text, item.origin)
            const exact = edits.find(
              (e) => e.from === at && e.before === item.text,
            )
            if (exact?.after)
              Object.assign(patch, {
                text: exact.after,
                visible: undefined,
                visual: undefined,
              })
            const pos = edits.reduce(
              (p, e) =>
                p + (e.from < at ? e.after.length - e.before.length : 0),
              at,
            )
            const text = patch.text || item.text
            if (at >= 0 && pos >= 0 && next.startsWith(text, pos))
              patch.origin = noteContext(next, pos, text.length)
          }
          return patch
        })
        let baseline
        if (t.detached) {
          baseline = await call('reviewTarget', target, t.revision, {
            doc: base,
            baselineId: data.baselineId,
            next: edits.length ? next : undefined,
            items: items.map((item, i) => ({ ...item, ...revised[i] })),
          })
        } else {
          t.acceptingReview = true
          try {
            if (edits.length) {
              if (t.review && !data.baselineId)
                throw Error('请先创建并核验修改前基线')
              baseline = await call(
                'reviewBaseline',
                t.path,
                base,
                data.results[0].revision,
                data.baselineId,
              )
              check()
              const comparing = !!t.review
              if (!comparing) studio.edit(t, base, next)
              if (
                (!comparing && documentValue(t) !== next) ||
                !(await window.save(
                  t,
                  false,
                  true,
                  items.map((item, i) => ({ ...item, ...revised[i] })),
                  comparing ? next : undefined,
                ))
              )
                throw Error('已创建基线，保存未完成，请核对正文，勿重复执行')
            }
            if (
              t.path !== value.p ||
              documentValue(t) !== next ||
              JSON.stringify(inspect(t, items, base).threads) !==
                JSON.stringify(value.threads)
            )
              throw Error('文档已变更，请核对保存结果')
            if (!edits.length)
              await call(
                'aiNotes',
                t.path,
                items.map((item, i) => ({ ...item, ...revised[i] })),
                t.noteIdentity,
              )
            items.forEach((item, i) => Object.assign(item, revised[i]))
            if (t.reviewPending) {
              refresh(t, items)
              throw Error('正文已保存，批注同步失败。重新读取时仅重试同步批注')
            }
          } finally {
            delete t.acceptingReview
          }
        }
        if (t.detached && noteTab(target)) readingNotes.invalidate([t.path])
        refresh(t, items)
        notice(
          edits.length
            ? '已保留修改前版本并保存 Agent 修改'
            : '已处理讨论，无需修改正文',
        )
        return call('reviewResponse', id, {
          received: changes.length,
          saved: !!edits.length,
          round: edits.length ? round : undefined,
          awaitingAcceptance: changes.filter((c) => c.reply.change).length,
          baselineId: baseline?.baselineId,
        })
      }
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
      const writing = t.detached
        ? call('reviewTarget', target, t.revision, { doc: t.doc, items: copy })
        : call('aiNotes', t.path, copy, t.noteIdentity)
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
      if (t.detached) {
        const tab = noteTab(target)
        if (tab) readingNotes.invalidate([tab.path])
      }
      refresh(t, items)
      notice('已收到 ' + changes.length + ' 条 Agent 回复')
      await call('reviewResponse', id, { received: changes.length })
    } catch (e) {
      await call('reviewResponse', id, null, e.message)
    }
  })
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
        '允许已配置的客户端按范围查询本机批注，读取待审正文及讨论稿。安装 MCP 自动开启。关闭常驻服务不影响本次终端的临时协作。',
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
