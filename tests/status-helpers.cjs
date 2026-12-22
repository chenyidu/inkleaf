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

async function spacingSettings(page, values) {
  await page.selectOption('#whitespace', 'more')
  for (const [key, n] of Object.entries(values))
    await page.fill('#' + key, String(n))
  await page.waitForFunction(
    (expected) =>
      Object.entries(expected).every(([key, n]) => current[key] === n),
    values,
  )
  await page.keyboard.press('Escape')
  assert.ok(await page.isHidden('#spaces'))
}
module.exports = { toggleMarkers, spacingSettings }
