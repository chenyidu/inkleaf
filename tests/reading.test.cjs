const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ink-reading-'))
const file = path.join(dir, 'index.md'),
  other = path.join(dir, '子目录', '目标 A.md')
fs.mkdirSync(path.dirname(other))
fs.writeFileSync(
  file,
  `# 首页

[打开文档](./子目录/目标%20A.md#第二章) [页内](#附录) [不存在](none.md) [网页](https://example.org/) [附件](test.pdf)

- [ ] 状态

` +
    '正文\n\n'.repeat(50) +
    '## 附录\n',
)
fs.writeFileSync(
  other,
  '# 目标\n\n[返回](../index.md)\n\n' + '内容\n\n'.repeat(50) + '## 第二章\n',
)
fs.writeFileSync(path.join(dir, 'test.pdf'), 'fixture')
let app
;(async () => {
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(dir, 'data'),
      file,
    ],
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => {
      global.web = url
    }
    shell.openPath = async (file) => {
      global.attachment = file
      return ''
    }
  })

  const click = (name, options) =>
    page.locator('.vditor:visible a', { hasText: name }).first().click(options)
  const num = () => page.locator('.tab').count()
  await page.waitForSelector('.vditor-reset a')
  const appearance = () =>
    page.evaluate(() => {
      const body = current.body
      const style = getComputedStyle(body)
      return [
        style.opacity,
        style.color,
        style.backgroundColor,
        style.font,
        style.cursor,
        getComputedStyle(body.querySelector('p')).cursor,
        body.clientWidth,
      ]
    })
  for (const theme of ['浅色', '深色']) {
    await page.click('#settings')
    await page.selectOption('#opt-theme', theme)
    await page.click('#done')
    const edit = await appearance()
    await page.click('#mode')
    const read = await appearance()
    assert.deepEqual(read, edit)
    assert.equal(read[0], '1')
    assert(!read.includes('not-allowed'))
    assert.equal(
      await page.evaluate(
        () => getComputedStyle(current.body.querySelector('a')).cursor,
      ),
      'pointer',
    )
    assert(
      await page.evaluate(() =>
        [current.body, $('section'), $('#tabs')].every(
          (el) => getComputedStyle(el).scrollbarWidth === 'none',
        ),
      ),
    )
    await page.keyboard.press('PageDown')
    await page.waitForFunction(() => current.scroll.scrollTop > 100)
    await page.evaluate(() => (current.scroll.scrollTop = 0))
    await page.locator('.vditor-reset:visible').hover()
    await page.mouse.wheel(0, 500)
    await page.waitForFunction(() => current.scroll.scrollTop > 100)
    await page.click('#editMode')
    await page.evaluate(() => (current.scroll.scrollTop = 0))
  }
  await page.click('#format')
  await page.click('#mode')
  assert.equal(await page.evaluate(() => current.body.isContentEditable), false)
  assert(!(await page.isVisible('.vditor-toolbar')))
  await page.click('.vditor-reset input[type=checkbox]')
  assert(!(await page.isChecked('.vditor-reset input[type=checkbox]')))
  await page.keyboard.press('Control+f')
  await page.fill('#query', '正文')
  assert.equal(await page.evaluate(() => results.length), 50)
  assert(!(await page.isVisible('#replace')))
  await page.keyboard.press('Escape')
  await click('页内')
  assert(await page.evaluate(() => current.scroll.scrollTop > 200))
  await click('不存在')
  await page.waitForFunction(() => $('#toast').textContent.includes('none.md'))
  await click('网页')
  await click('附件')
  assert.equal(await app.evaluate(() => global.web), 'https://example.org/')
  assert.equal(
    await app.evaluate(() => global.attachment),
    path.join(dir, 'test.pdf'),
  )
  await click('打开文档')
  await page.waitForFunction(
    () => current.path.endsWith('目标 A.md') && current.scroll?.scrollTop > 200,
  )
  assert.equal(await num(), 2)
  assert(
    await page.evaluate(
      () => current.reading && !current.body.isContentEditable,
    ),
  )
  await click('返回')
  await page.waitForFunction(() => current.path.endsWith('index.md'))
  assert.equal(await num(), 2)
  await page.click('#editMode')
  assert(await page.evaluate(() => current.body.isContentEditable))
  await click('打开文档')
  assert(await page.evaluate(() => current.path.endsWith('index.md')))
  await page.keyboard.press('Escape')
  await page.locator('.tab').last().locator('button').click()
  await page.waitForFunction(() => tabs.length === 1)
  await page.locator('.vditor:visible h1').click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('改动')
  await click('打开文档', { modifiers: ['Control'] })
  await page.waitForFunction(
    () => current.path.endsWith('目标 A.md') && current.editor,
  )
  assert.equal(await num(), 2)
  assert(await page.evaluate(() => current.body.isContentEditable))
  await page.locator('.tab').first().click()
  assert(await page.evaluate(() => current.editor.getValue().includes('改动')))
  assert(!fs.readFileSync(file, 'utf8').includes('改动'))
  console.log('PASS reading and editing links')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  })
