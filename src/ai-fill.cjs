// Runs in an isolated world. Only the renderer can authorize the second
// stage after checking that the document/provider has not changed.
async function webComposer(origin, site, text, submit) {
  if (location.origin !== origin) return 'blocked'
  const selectors = {
    yuanbao:
      '.ql-container .ql-editor[contenteditable="true"],.agent-chat__input-box [contenteditable="true"]',
    qianwen:
      '[data-slate-editor="true"][role="textbox"][contenteditable="true"],#chat-input',
    deepseek: 'textarea#chat-input,textarea[placeholder*="DeepSeek"]',
    doubao:
      'textarea[data-testid="chat_input_input"],[data-testid="chat_input_input"] [contenteditable="true"],textarea[placeholder*="豆包"],.ProseMirror[contenteditable="true"]',
  }
  const visible = (n) =>
    n.getClientRects().length &&
    getComputedStyle(n).visibility === 'visible' &&
    getComputedStyle(n).display !== 'none'
  const fields = [...document.querySelectorAll(selectors[site])].filter(
    (n) =>
      visible(n) && (n.isContentEditable || n instanceof HTMLTextAreaElement),
  )
  if (fields.length !== 1) return submit ? 'check' : 'waiting'
  const field = fields[0]
  if (
    field.disabled ||
    field.readOnly ||
    /登录/.test(field.dataset.placeholder || field.placeholder || '')
  )
    return 'login'
  const normalize = (s) => s.replace(/[\u200b\ufeff\r\n]/g, '')
  const read = () => {
    if (field instanceof HTMLTextAreaElement) return normalize(field.value)
    const copy = field.cloneNode(true)
    copy
      .querySelectorAll('[data-slate-placeholder],[data-slate-zero-width]')
      .forEach((n) => n.remove())
    return normalize(copy.textContent)
  }
  const rich = () =>
    field.querySelector(
      'img,video,[data-slate-void],[contenteditable=false]:not([data-slate-placeholder])',
    )
  if (submit) {
    if (
      globalThis.inkPrepared?.field !== field ||
      read() !== normalize(text) ||
      rich()
    )
      return 'check'
    // A DOM click alone does not establish that the site accepted the prompt.
    async function confirm(state) {
      for (let i = 0; i < 12; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        if (!field.isConnected) return 'check'
        if (!read()) return state
      }
      return 'check'
    }
    // Some providers use a clickable wrapper around an unlabelled SVG.
    const candidates =
      'button,[role=button],[data-testid*="send" i],[data-action="send"],[class*="send" i],[id*="send" i]'
    const send = (n) =>
      [
        n.title,
        n.getAttribute('aria-label'),
        n.textContent,
        n.dataset.testid,
        n.dataset.action,
        n.getAttribute('data-tooltip'),
        n.querySelector('svg title')?.textContent,
        n.id,
        n.className,
      ].some(
        (v) =>
          typeof v === 'string' &&
          (/^(发送(消息|信息|问题)?|send( message)?)(\s*[（(].*?[)）])?$/i.test(
            v.trim(),
          ) ||
            /(^|[ _-])(send[-_]?(btn|button)|btn[-_]?send|chat_input_send_button|agent-chat__input-box__send|send[-_]?(message|question)[-_]?(btn|button))(?:[ _-]|$)/i.test(
              v,
            )),
      )
    for (let node = field.parentElement; node; node = node.parentElement) {
      const buttons = [
        ...new Set(
          [...node.querySelectorAll(candidates)]
            .filter(
              (n) =>
                !field.contains(n) &&
                !n.contains(field) &&
                visible(n) &&
                send(n),
            )
            .map((n) => n.closest('button,[role=button]') || n),
        ),
      ]
      if (!buttons.length) continue
      if (buttons.length !== 1) return 'check'
      const button = buttons[0]
      if (
        button.disabled ||
        button.closest('[inert]') ||
        /(?:^|[ _-])disabled(?:$|[ _-])/i.test(button.className) ||
        button.getAttribute('aria-disabled') === 'true' ||
        getComputedStyle(button).pointerEvents === 'none'
      )
        return 'pending'
      globalThis.inkPrepared = null
      button.click()
      return confirm('sent')
    }
    // Allow time for delayed controls. Never press Enter after a click or
    // when a visible button is disabled or ambiguous.
    if (Date.now() - globalThis.inkPrepared.time < 850) return 'pending'
    if (document.activeElement !== field || !field.isConnected) return 'check'
    globalThis.inkPrepared = null
    field.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true,
        composed: true,
      }),
    )
    return confirm('entered')
  }
  if (read() || rich()) return 'occupied'
  field.focus()
  if (!field.isConnected || document.activeElement !== field) return 'waiting'
  if (read() || rich()) return 'occupied'
  if (field instanceof HTMLTextAreaElement) {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    ).set.call(field, text)
    field.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        inputType: 'insertText',
        data: text,
      }),
    )
  } else {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    const unhandled = field.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    )
    if (unhandled && !read() && document.activeElement === field)
      document.execCommand('insertText', false, text)
  }
  await new Promise((resolve) => setTimeout(resolve, 220))
  if (!field.isConnected || read() !== normalize(text)) return 'check'
  globalThis.inkPrepared = { field, time: Date.now() }
  return 'ready'
}

module.exports = async function fill(wc, site, origin, text, submit) {
  if (
    !['yuanbao', 'qianwen', 'deepseek', 'doubao'].includes(site) ||
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > 200000
  )
    return 'blocked'
  if (wc.isLoadingMainFrame() || !wc.getURL() || wc.getURL() === 'about:blank')
    return submit ? 'check' : 'waiting'
  if (new URL(wc.getURL()).origin !== origin) return 'blocked'
  const args = JSON.stringify([origin, site, text, submit])
  return wc.executeJavaScriptInIsolatedWorld(1001, [
    { code: '(' + webComposer.toString() + ')(...' + args + ')' },
  ])
}
