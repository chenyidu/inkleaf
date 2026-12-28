function popupAt(menu, x, y) {
  menu.showPopover()
  menu.style.left =
    Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 8)) + 'px'
  menu.style.top =
    Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 8)) + 'px'
}
function versionDescription(action, value = '') {
  const dialog = $('#versionName'),
    input = dialog.querySelector('input')
  dialog.querySelector('.confirm').textContent = action
  dialog.querySelector('button').onclick = () => dialog.close('cancel')
  dialog.returnValue = ''
  input.value = value
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close('cancel')
  }
  return new Promise((resolve) => {
    dialog.onclose = () =>
      resolve(dialog.returnValue === 'accept' ? input.value.trim() : null)
    dialog.showModal()
    const rect = $('main').getBoundingClientRect()
    dialog.style.left = rect.left + (rect.width - dialog.offsetWidth) / 2 + 'px'
    dialog.style.top = rect.top + (rect.height - dialog.offsetHeight) / 2 + 'px'
    input.select()
  })
}
window.addEventListener('blur', () => {
  if ($('#versionName').open) $('#versionName').close('cancel')
})
function checkVersionSource(t) {
  if (!hasDocument(t) || !t.path) throw Error('请先保存文件')
  if (pendingRestore(t)) throw Error('请先确认并保存恢复内容，或撤销恢复')
  if (t.external) throw Error('请先核对外部修改')
  if (t.saving || t.reloading || t.review?.busy) throw Error('文件正在更新，请稍后重试')
  if (t.dirty || (!t.pages && modified(t))) throw Error('请先保存修改，再创建本地版本')
}
const createVersion = studio.guard(async () => {
  const t = current
  checkVersionSource(t)
  const { path, id, review } = t
  const description = await versionDescription('创建版本')
  if (description === null || t !== current) return
  if (t.path !== path || t.id !== id || t.review !== review)
    throw Error('文件状态已变化，请重新创建版本')
  checkVersionSource(t)
  if (t.pages) notice('正在创建完整文件版本…')
  else studio.validate(t, t.savedText)
  await call('snapshotSaved', path, id, description)
  if (review && t.review === review) await refreshLocalVersions(t, review)
  if (current === t) notice('已创建本地版本')
})
$('#reviewCreate').onclick = createVersion
function versionActions(parent, item, t, r) {
  const locked = t.batch?.revision === item.id
  function action(label, help, fn) {
    const b = studio.button(
      parent,
      label,
      async () => {
        if (current !== t || t.review !== r || t.batch?.revision === item.id)
          return
        $('#versionChoices').hidePopover()
        const id = await fn()
        if (id === undefined || t.review !== r) return
        const update = (v) => (v === item.id ? id || 'none' : v)
        await loadReview(t, update(r.revision), update(r.view), r)
      },
      'versionAction',
    )
    b.disabled = locked
    b.title = locked ? '请先确认或撤销此版本的恢复操作' : help
    return b
  }
  if (item.paged && !item.unavailable)
    action('另存副本', '将完整文件保存到新路径', async () => {
      if (await call('copyPagedVersion', item.id)) notice('已另存完整文件副本')
    })
  if (!item.manual) {
    const keep = action('保留', '保留为手动版本，不参与自动清理', async () => {
      const description = await versionDescription('保留版本', item.description)
      if (description !== null)
        return call('describeVersion', item.id, description)
    })
    if (item.unavailable) keep.disabled = true
  }
  action('删除', '删除本地版本', async () => {
    if (
      !confirm(
        '永久删除「' +
          [item.when, item.source, item.description]
            .filter(Boolean)
            .join(' · ') +
          '」？此操作无法撤销。',
      )
    )
      return
    await call('dropVersion', item.id)
    return null
  }).classList.add('deleteVersion')
}
function versionChoices(select) {
  const menu = $('#versionChoices'),
    t = current,
    r = t.review
  if (!r || r.busy) return
  menu.replaceChildren()
  const options = Array.from(select.options)
  let index = select.selectedIndex
  const rows = options.map((option, i) => {
    const item = r.options.find((o) => o[0] === option.value)?.[4]
    const line = el('div', menu, 'versionRow')
    const row = el('button', line, 'versionOption')
    row.setAttribute('aria-pressed', String(option.selected))
    row.setAttribute('aria-disabled', String(option.disabled))
    row.tabIndex = -1
    row.onfocus = () => {
      index = i
    }
    row.title = option.text
    if (item) {
      el('time', row, '', item.when)
      el(
        'span',
        row,
        'tag ' +
          (item.source === 'Git' ? 'git' : item.manual ? 'manual' : 'auto'),
        item.source,
      )
      el('span', row, 'desc', item.description)
      if (item.same) row.title = '与当前版本内容相同 · ' + option.text
      if (item.paged) row.title = '完整文件版本，可另存副本后查看'
      if (item.unavailable) row.title = '版本无法读取'
      if (item.id.endsWith('.snap')) versionActions(line, item, t, r)
    } else row.textContent = option.text
    row.onclick = () => {
      if (option.disabled || r !== t.review) return
      menu.hidePopover()
      select.focus()
      select.value = option.value
      select.dispatchEvent(new Event('change'))
    }
    return row
  })
  menu.onkeydown = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const step = e.key === 'ArrowDown' || e.key === 'Home' ? 1 : -1
    if (e.key === 'Home') index = -1
    if (e.key === 'End') index = 0
    do index = (index + step + rows.length) % rows.length
    while (options[index].disabled)
    rows[index].focus()
  }
  const box = select.getBoundingClientRect()
  popupAt(menu, box.left, box.bottom + 4)
  rows[index]?.focus()
}
for (const select of [viewSelect, baseSelect]) {
  select.onmousedown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
  }
  select.onclick = () => versionChoices(select)
  select.onkeydown = (e) => {
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      versionChoices(select)
    }
  }
}
const exportButton = $('#exportDoc')
exportButton.onmousedown = (e) => e.preventDefault()
exportButton.onclick = () => {
  const t = current,
    menu = $('#exportChoices')
  const text = documentValue(t),
    range = author.selection(t, text)
  menu.replaceChildren()
  for (const label of ['Word', 'PDF', 'HTML', 'PNG']) {
    const button = studio.button(menu, label, () => {
      menu.hidePopover()
      if (t !== current || t.review) return
      studio.validate(t, text)
      return publishDocument.open(
        label === 'Word' ? 'docx' : label.toLowerCase(),
        t,
        text,
        range,
      )
    })
    button.setAttribute('role', 'menuitem')
  }
  const rect = exportButton.getBoundingClientRect()
  popupAt(menu, rect.left - 48, rect.bottom + 4)
  menu.firstChild.focus()
}
