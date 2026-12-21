// Both inputs share a single command list. Keep focus on the textarea for IME.
function aiComposers(tools, choose, submit, dismiss, inlineSnapshot) {
  const menu = $('#aiQuick')
  let back, forward
  let active,
    index = 0
  function hide() {
    back = forward = null
    if (!active) return
    active.removeAttribute('aria-activedescendant')
    active.setAttribute('aria-expanded', 'false')
    active = null
    menu.hidePopover()
  }
  function highlight(next) {
    const items = menu.children
    index = (next + items.length) % items.length
    for (const item of items) {
      const on = item === items[index]
      item.classList.toggle('on', on)
      item.setAttribute('aria-selected', String(on))
    }
    active.setAttribute('aria-activedescendant', items[index].id)
    items[index].scrollIntoView({ block: 'nearest' })
  }
  function show(input, filter = '', start = input.value.length) {
    hide()
    const inline = input.id === 'aiInlinePrompt'
    menu.replaceChildren()
    const order = aiRecommended(inline ? inlineSnapshot() : tools.target())
    const rank = (c) => (order.includes(c.label) ? order.indexOf(c.label) : 100)
    for (const { label, mode, group } of tools
      .commands()
      .sort((a, b) => rank(a) - rank(b))) {
      const full = ['总结文档', '审阅全文'].includes(label)
      if (
        (inline &&
          (full ||
            (!inlineSnapshot()?.selected && label === '批注') ||
            (!inlineSnapshot()?.selected &&
              (mode === 'replace' || label === '解释选中')))) ||
        (!label.includes(filter) && !group?.includes(filter))
      )
        continue
      const item = el('button', menu)
      item.id = 'aiOption' + menu.children.length
      item.setAttribute('role', 'option')
      item.tabIndex = -1
      el('span', item, '', label)
      if (group) el('small', item, '', group)
      el(
        'small',
        item,
        '',
        full
          ? '全文'
          : mode === 'insert'
            ? '插入'
            : mode === 'replace'
              ? '改写'
              : '对话',
      )
      item.onmousedown = (e) => e.preventDefault()
      item.onmouseenter = () => highlight([...menu.children].indexOf(item))
      item.onclick = () => {
        hide()
        input.focus()
        // Keep the user's question when adding or changing a command.
        const rest = (
          input.value.slice(0, start) +
          input.value.slice(
            start + (input.value[start] === '@' ? filter.length + 1 : 0),
          )
        ).trim()
        const previous = tools.match(rest)
        input.value = previous
          ? rest.slice(previous.label.length + 1).trim()
          : rest
        input.setSelectionRange(input.value.length, input.value.length)
        choose(label, input)
        if (
          start > 0 &&
          !previous &&
          filter !== undefined &&
          rest &&
          start < rest.length
        ) {
          const token = '@' + label + ' '
          const at = Math.min(start, rest.length)
          input.value =
            rest.slice(0, at) +
            token +
            rest.slice(at) +
            input.value.slice(token.length + rest.length)
          input.setSelectionRange(at + token.length, at + token.length)
          input.dispatchEvent(new Event('input', { bubbles: true }))
        }
      }
    }
    position(input)
  }
  function reference(input, filter, start, tab, snapshot) {
    const previous = index
    hide()
    menu.replaceChildren()
    const item = (name, hint, action) => {
      const b = el('button', menu)
      b.tabIndex = -1
      b.id = 'aiOption' + menu.children.length
      b.setAttribute('role', 'option')
      el('span', b, '', name)
      el('small', b, '', hint)
      b.onmousedown = (e) => e.preventDefault()
      b.onmouseenter = () => highlight([...menu.children].indexOf(b))
      b.onclick = action
    }
    if (tab) {
      back = () => {
        reference(input, filter, start)
        if (active) highlight(previous)
      }
      const text = snapshot?.text ?? documentValue(tab)
      const pick = (label, value, chapter) => {
        hide()
        const tail = input.value.slice(start + filter.length + 1)
        input.value = input.value.slice(0, start)
        tools.add(input, { label, text: value, tab, chapter })
        const at = input.value.length
        input.value += tail
        input.setSelectionRange(at, at)
        tools.render(input)
      }
      item(name(tab), '全文', () => pick(name(tab), text))
      if (!(snapshot || tab).language && text.length <= 1000000)
        for (const h of aiChapters(text))
          item(h.label, '章节', () =>
            pick(
              name(tab) + ' · ' + h.label,
              text.slice(h.from, h.to),
              h.label,
            ),
          )
    } else {
      forward = () => menu.children[index].click()
      for (const t of tools.documents(filter))
        item(name(t), t.language ? '全文' : '全文 / 章节 ›', async (event) => {
          const button = event.currentTarget
          const value = input.value
          const snapshot = t.lazy ? await referenceSnapshot(t) : null
          if (
            (t.lazy && !snapshot) ||
            active !== input ||
            value !== input.value ||
            !menu.contains(button)
          )
            return
          reference(input, filter, start, t, snapshot)
          if ((snapshot || t).language) menu.firstChild.click()
        })
    }
    position(input)
  }
  function position(input) {
    if (!menu.children.length) return
    active = input
    input.setAttribute('aria-expanded', 'true')
    const box = input.closest('.aiComposer').getBoundingClientRect()
    const up = box.top > innerHeight - box.bottom
    menu.style.maxHeight =
      Math.max(50, (up ? box.top : innerHeight - box.bottom) - 14) + 'px'
    menu.showPopover()
    menu.style.top =
      (up ? box.top - menu.offsetHeight - 5 : box.bottom + 5) + 'px'
    menu.style.left =
      Math.min(box.left, innerWidth - menu.offsetWidth - 6) + 'px'
    highlight(0)
  }
  function bind(input, trigger) {
    input.setAttribute('aria-controls', menu.id)
    input.setAttribute('aria-haspopup', 'listbox')
    input.setAttribute('aria-expanded', 'false')
    trigger.onmousedown = (e) => e.preventDefault()
    trigger.onclick = () => {
      input.focus()
      if (active === input) hide()
      else show(input)
    }
    function filter(e) {
      const before = input.value.slice(0, input.selectionStart)
      const file = /#([^#\s]*)$/.exec(before)
      if (file && !e.isComposing) return reference(input, file[1], file.index)
      const command = /@([^\s@]*)$/.exec(before)
      if (!e.isComposing && command) show(input, command[1], command.index)
      else hide()
    }
    input.addEventListener('input', filter)
    input.addEventListener('compositionend', filter)
    input.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (
        !active &&
        !e.shiftKey &&
        ['ArrowUp', 'ArrowDown'].includes(e.key) &&
        tools.recall(input, e.key === 'ArrowUp' ? 1 : -1)
      ) {
        e.preventDefault()
        return
      }
      if (
        active === input &&
        !e.shiftKey &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        (forward || back)
      ) {
        e.preventDefault()
        if (e.key === 'ArrowRight') forward?.()
        else back?.()
        return
      }
      if (
        e.key === 'Backspace' &&
        input.selectionStart === input.selectionEnd &&
        input.selectionEnd === input.value.length
      ) {
        const ref = tools
          .data(input)
          .refs.find((r) => input.value.trimEnd().endsWith(r.token))
        if (ref) {
          e.preventDefault()
          input.value = input.value.trimEnd().slice(0, -ref.token.length)
          input.dispatchEvent(new Event('input', { bubbles: true }))
          return
        }
        if (
          tools.data(input).label &&
          input.value.trim() === '@' + tools.data(input).label
        ) {
          e.preventDefault()
          tools.set(input, '')
          hide()
          return
        }
      }
      if (
        active === input &&
        ['ArrowDown', 'ArrowUp', 'Escape', 'Enter', 'Tab'].includes(e.key) &&
        !e.shiftKey
      ) {
        e.preventDefault()
        if (e.key === 'Escape') hide()
        else if (e.key.startsWith('Arrow'))
          highlight(index + (e.key === 'ArrowDown' ? 1 : -1))
        else if (!e.repeat) menu.children[index].click()
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        if (!e.repeat) submit(input)
      } else if (e.key === 'Escape') dismiss()
    }
    input.onblur = hide
  }
  bind($('#aiPrompt'), $('#aiCommands'))
  bind($('#aiInlinePrompt'), $('#aiInlineCommands'))
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (active && !menu.contains(e.target) && !e.target.closest('.aiMention'))
        hide()
    },
    true,
  )
  window.addEventListener('resize', hide)
  return hide
}
