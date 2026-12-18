const assert = require('node:assert/strict')

async function toggleMarkers(app, page, selector, enabled) {
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function () {
      Menu.prototype.popup = popup
      const item = this.items.find((i) => i.label === '显示不可见字符')
      if (item?.type === 'checkbox') item.click()
    }
  })
  await page.locator(selector).first().click({ button: 'right' })
  await page.waitForFunction((expected) => cfg.invisibles === expected, enabled)
}

async function tabWidth(page, width) {
  await page.selectOption('#whitespace', 'more')
  await page.fill('#tabSize', String(width))
  await page.click('#tabWidthForm button')
  assert.ok(await page.isHidden('#spaces'))
  assert.ok(
    (await page.textContent('#whitespace option:checked')).endsWith(
      ':' + width,
    ),
  )
}
module.exports = { toggleMarkers, tabWidth }
