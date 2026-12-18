// Runs in an isolated world with no preload or Node access. Never press Enter,
// submit a form, or interact with the system clipboard.
async function fillComposer(origin, selector, text) {
  if (location.origin !== origin) return 'blocked'
  const fields = [...document.querySelectorAll(selector)].filter(
    (el) =>
      el.isContentEditable &&
      el.getClientRects().length &&
      getComputedStyle(el).visibility === 'visible',
  )
  if (fields.length !== 1) return 'waiting'
  const field = fields[0]
  if (field.dataset.placeholder?.includes('登录')) return 'login'
  const read = () => {
    const copy = field.cloneNode(true)
    copy
      .querySelectorAll('[data-slate-placeholder],[data-slate-zero-width]')
      .forEach((el) => el.remove())
    return copy.textContent.replace(/[\u200b\ufeff\r\n]/g, '')
  }
  const occupied = () =>
    read().length ||
    field.querySelector(
      'img,video,[data-slate-void], [contenteditable=false]:not([data-slate-placeholder])',
    )
  if (occupied()) return 'occupied'
  field.focus()
  if (!field.isConnected || document.activeElement !== field) return 'waiting'
  if (occupied()) return 'occupied'
  const data = new DataTransfer()
  data.setData('text/plain', text)
  const unhandled = field.dispatchEvent(
    new ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    }),
  )
  if (unhandled && !occupied() && document.activeElement === field) {
    document.execCommand('insertText', false, text)
  }
  await new Promise((resolve) => setTimeout(resolve, 220))
  return field.isConnected && read() === text.replace(/[\u200b\ufeff\r\n]/g, '')
    ? 'filled'
    : 'check'
}

const selectors = {
  yuanbao: '.ql-container .ql-editor[contenteditable="true"]',
  qianwen: '[data-slate-editor="true"][role="textbox"][contenteditable="true"]',
}
module.exports = async function fill(wc, site, origin, text) {
  if (
    !Object.hasOwn(selectors, site) ||
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > 200000
  )
    return 'blocked'
  if (wc.isLoadingMainFrame() || !wc.getURL() || wc.getURL() === 'about:blank')
    return 'waiting'
  if (new URL(wc.getURL()).origin !== origin) return 'blocked'
  const args = JSON.stringify([origin, selectors[site], text])
  return wc.executeJavaScriptInIsolatedWorld(1001, [
    { code: '(' + fillComposer.toString() + ')(...' + args + ')' },
  ])
}
