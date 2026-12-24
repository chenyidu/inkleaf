const discussions = (() => {
  let query = ''
  async function open(path, reading = true) {
    await openFiles([{ path, reading, mode: reading ? 'reading' : 'edit' }])
    const t = current
    if (
      t?.path?.toLowerCase() !== path.toLowerCase() ||
      !hasDocument(t) ||
      t.pages
    )
      throw Error('文件未能打开')
    return t
  }
  function dialog(title, label, submit) {
    const d = el('dialog', document.body, 'discussionDialog')
    d.setAttribute('aria-label', title)
    el('h3', d, '', title)
    const content = el('div', d)
    const error = el('p', d, 'issue')
    const actions = el('div', d, 'aiRow')
    el('button', actions, '', '取消').onclick = () => d.close()
    const ok = el('button', actions, 'primary', label)
    ok.onclick = async () => {
      ok.disabled = true
      try {
        if (await submit()) d.close()
      } catch (e) {
        error.textContent = e.message.split('Error: ').pop()
      } finally {
        ok.disabled = false
      }
    }
    d.onclose = () => d.remove()
    d.showModal()
    return { content, ok }
  }
  function check(t, p) {
    if (
      t !== current ||
      t.path !== p ||
      t.saving ||
      t.review ||
      t.reloading ||
      t.closing ||
      t.external ||
      t.composing ||
      modified(t)
    )
      throw Error('请先保存讨论稿，处理外部变更并退出版本对比')
  }
  function titleDialog(t) {
    const p = t?.path
    const { content, ok } = dialog(
      t ? '重命名讨论稿' : '新建讨论稿',
      t ? '重命名' : '创建',
      async () => {
        const title = input.value.trim().replace(/\.md$/i, '')
        if (!title) throw Error('请输入标题')
        if (!t) {
          const file = await call(
            'discussionCreate',
            title,
            '# ' + title + '\n\n',
          )
          query = ''
          await open(file, false)
        } else {
          check(t, p)
          t.pane.inert = true
          try {
            const file = await call('discussionRename', p, title)
            t.path = file
            if (t.aiNotesPath === p) {
              t.aiNotesPath = file
              await call('aiNotes', file, undefined, t.noteIdentity)
            }
            const moved = (x) => (x === p ? file : x)
            recent = recent.map(moved)
            stars = stars.map(moved)
            for (const map of [cfg.groups, cfg.carets, cfg.openedAt, cfg.views])
              if (map && p in map) {
                map[file] = map[p]
                delete map[p]
              }
            for (const row of [
              ...previousLocations,
              ...nextLocations,
              ...recentlyClosed,
            ])
              if (row.path === p) row.path = file
            query = ''
            drawTabs()
            renderNav()
            schedule()
          } finally {
            t.pane.inert = false
          }
        }
        return true
      },
    )
    const input = el('input', content)
    input.placeholder = '讨论稿标题'
    input.maxLength = 100
    input.value = t ? basename(p).slice(0, -3) : ''
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) ok.click()
    }
    input.focus()
    input.select()
  }
  function archive(t, proposal, target) {
    const p = t.path
    check(t, p)
    if ($('.discussionDialog[open]')) throw Error('请先处理当前讨论稿窗口')
    const base = documentValue(t)
    const { content } = dialog('归档为正式文档', '选择保存位置', async () => {
      check(t, p)
      if (documentValue(t) !== base) throw Error('讨论稿已变化，请重新归档')
      const result = await call('discussionArchive', p, editor.value, target)
      if (!result) return false
      await open(result)
      notice('已归档，原讨论稿及批注已保留')
      return true
    })
    el('strong', content, '', basename(p))
    el(
      'p',
      content,
      '',
      (proposal
        ? '请核对 Agent 整理的正式稿。'
        : '请整理正式内容，移除临时假设与未决事项。') +
        '原稿、批注和历史将保留。请核对相对链接，附件不会自动复制。',
    )
    if (target) el('small', content, '', '建议位置 · ' + target)
    const editor = el('textarea', content)
    editor.setAttribute('aria-label', '正式稿内容')
    editor.value = proposal ?? base
    editor.spellcheck = false
    editor.focus()
  }
  async function list() {
    const input = el('input', section)
    input.placeholder = '搜索讨论稿'
    input.value = query
    const create = el('button', section, 'newDiscussion', '＋ 新建讨论稿')
    create.onclick = () => titleDialog()
    const box = el('div', section)
    const rows = await call('discussionList').catch((e) => {
      notice(e.message)
      return []
    })
    if (!box.isConnected) return
    function paint() {
      box.replaceChildren()
      let bucket
      for (const row of rows) {
        if (!row.title.toLowerCase().includes(query.toLowerCase())) continue
        const when = historyBucket(row.time)
        if (when !== bucket) {
          bucket = when
          el('strong', box, 'bucketLabel', bucket)
        }
        const r = el('div', box, 'discussionRow')
        const b = el(
          'button',
          r,
          'discussionTitle' + (current.path === row.path ? ' on' : ''),
          row.title,
        )
        b.title = row.path
        const source = row.source
        if (source) {
          const label = source.harness === 'codex' ? 'Codex' : 'Claude Code'
          const restore = el(
            'button',
            r,
            'discussionResume',
            source.id ? '恢复会话' : label,
          )
          restore.title = [
            label,
            source.project,
            source.id || '选择原会话',
          ].join(' · ')
          restore.onclick = studio.guard(async () => {
            await open(row.path)
            window.inkAgent.resume(source)
          })
        }
        b.onclick = studio.guard(() => open(row.path))
        const menu = el('button', r, 'discussionMenu', '···')
        menu.title = '管理讨论稿'
        const actions = el('div', r, 'discussionActions')
        actions.hidden = true
        menu.onclick = () => {
          actions.hidden = !actions.hidden
        }
        el('button', actions, '', '关联会话').onclick = studio.guard(
          async () => {
            await open(row.path)
            window.inkAgent.link(row.path)
          },
        )
        for (const [label, fn] of [
          ['重命名', titleDialog],
          ['归档', (t) => archive(t)],
          ['删除', trashDocument],
        ]) {
          el('button', actions, '', label).onclick = studio.guard(async () => {
            const t = await open(row.path)
            if (fn !== trashDocument) check(t, row.path)
            await fn(t)
            if (panel === 5 && !tabs.includes(t)) renderNav()
          })
        }
      }
      if (!box.children.length)
        el(
          'p',
          box,
          '',
          query ? '没有匹配的讨论稿' : '讨论稿保存在本机，可编辑、批注和归档。',
        )
    }
    input.oninput = () => {
      query = input.value
      paint()
    }
    paint()
  }
  return { list, open, archive }
})()
