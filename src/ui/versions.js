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
const createVersion = studio.guard(async () => {
  const t = current
  if (t.review || t.reading || t.pages) return notice('请在编辑模式下创建版本')
  if (!hasDocument(t) || !t.path) return notice('请先保存文件')
  const text = documentValue(t),
    path = t.path
  const description = await versionDescription('创建版本')
  if (description === null || t !== current || t.path !== path) return
  if (t.saving) await t.saving
  if (t.path !== path) return notice('文件路径已变更，请重新创建版本')
  studio.validate(t, text)
  await call('snapshot', path, text, description)
  notice('已创建本地版本')
})
function manageVersion(e, item, t, r) {
  e.preventDefault()
  e.stopPropagation()
  if (!item.id.endsWith('.snap')) return
  if (t.batch?.revision === item.id)
    return notice('请先确认或撤销此版本的恢复操作')
  const menu = $('#manageVersion')
  menu.replaceChildren()
  const refresh = async (id) => {
    if (t.review !== r) return
    const update = (v) => (v === item.id ? id || 'none' : v)
    await loadReview(t, update(r.revision), update(r.view), r)
  }
  studio.button(menu, item.manual ? '修改说明' : '保留为手动版本', async () => {
    menu.hidePopover()
    const description = await versionDescription(
      item.manual ? '保存说明' : '保留版本',
      item.description,
    )
    if (description !== null)
      await refresh(await call('describeVersion', item.id, description))
  }).disabled = item.unavailable
  studio.button(menu, '删除版本', async () => {
    menu.hidePopover()
    if (!confirm('永久删除该本地版本？此操作无法撤销。')) return
    await call('dropVersion', item.id)
    await refresh()
  })
  popupAt(menu, e.clientX, e.clientY)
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
    const row = el('button', menu)
    row.setAttribute('role', 'option')
    row.setAttribute('aria-selected', String(option.selected))
    row.setAttribute('aria-disabled', String(option.disabled))
    row.tabIndex = -1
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
      if (item.unavailable) row.title = '版本无法读取'
      row.oncontextmenu = (e) => manageVersion(e, item, t, r)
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
