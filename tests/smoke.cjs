const { _electron } = require('playwright-core'),
  fs = require('fs'),
  path = require('path'),
  assert = require('assert/strict')
const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ink-test-'))
const file = path.join(dir, '中文.md'),
  file2 = path.join(dir, 'other.markdown')
fs.writeFileSync(
  file,
  require('vm').runInNewContext(
    fs.readFileSync('src/ui/example.js', 'utf8') + ';example',
  ) + '\n![image](image.png)\n',
)
fs.copyFileSync('src/ui/icon.ico', path.join(dir, 'image.png'))
fs.writeFileSync(file2, '# Other\n\nhello world\n')
const executablePath = process.env.INK_BIN || require('electron')
let app, page
async function restart() {
  const closed = app.waitForEvent('close', { timeout: 12000 })
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await closed
  await launch([])
}
async function launch(args) {
  app = await _electron.launch({
    executablePath,
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(dir, 'data'),
      ...args,
    ],
    timeout: 12000,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => console.log('error', e.message.slice(0, 200)))
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type()))
      console.log(m.text().slice(0, 230))
  })
  await page.waitForTimeout(2000)
}
;(async () => {
  await launch([file, file2])
  console.log(
    await page.evaluate(() => [
      document.title,
      document.body.innerText.slice(0, 180),
      document.querySelectorAll('.tab').length,
    ]),
  )
  await page.locator('.tab').first().click()
  await page.waitForTimeout(1000)
  console.log(
    await page.evaluate(() =>
      [...document.querySelectorAll('.vditor-reset')].map((n) => [
        n.className,
        n.querySelectorAll('.katex').length,
        n.querySelectorAll('svg').length,
        n.querySelectorAll('.hljs-keyword').length,
        n.querySelector('img')?.naturalWidth,
        n.parentElement.scrollHeight,
        n.scrollHeight,
      ]),
    ),
  )
  fs.mkdirSync('.qa', { recursive: true })
  await page.screenshot({ path: '.qa/editor.png' })
  console.log(
    await page.evaluate(() => [
      current.dirty,
      current.editor?.getValue().slice(-220),
      current.body?.innerHTML.slice(0, 400),
    ]),
  )
  await page.locator('.tab').last().click()
  await page.locator('.vditor-wysiwyg:visible p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' 编辑')
  await page.waitForTimeout(500)
  await page.keyboard.press('Control+s')
  await page.waitForTimeout(500)
  console.log(fs.readFileSync(file2, 'utf8'))
  assert(fs.readFileSync(file2, 'utf8').includes('编辑'))
  await page.locator('#search').click()
  await page.fill('#query', 'world')
  await page.fill('#replacement', 'InkLeaf')
  await page.click('#replace')
  await page.click('#dismiss')
  await page.keyboard.press('Control+s')
  await page.waitForTimeout(350)
  assert(fs.readFileSync(file2, 'utf8').includes('InkLeaf'))
  await page.click('#star')
  await page.locator('nav button').nth(3).click()
  assert.equal(await page.locator('.history').count(), 1)
  await page.locator('nav button').nth(2).click()
  assert.equal(await page.locator('.history').count(), 2)
  await page.locator('nav button').nth(1).click()
  await page.locator('section button').filter({ hasText: '中文.md' }).click()
  await page.locator('nav button').first().click()
  await page.locator('section button').filter({ hasText: '阅读代码' }).click()
  await page.waitForTimeout(350)
  const metrics = await page.evaluate(() => [
    current.scroll.scrollTop,
    current.body.querySelectorAll('.katex').length,
    current.body.querySelectorAll('svg').length,
    current.body.querySelectorAll('.hljs-keyword').length,
    current.body.querySelector('img').naturalWidth,
    current.body.querySelectorAll('.vditor-copy').length,
    current.baseline === current.editor.getValue(),
  ])
  console.log('metrics', metrics)
  assert(metrics.every(Boolean))
  await page.click('#settings')
  await page.selectOption('#opt-theme', '深色')
  await page.locator('#opt-width').press('ArrowLeft')
  await page.click('#done')
  await page.waitForTimeout(300)
  await page.screenshot({ path: '.qa/dark.png' })
  console.log(
    'settings',
    await page.evaluate(() => [
      cfg.width,
      current.scroll.scrollTop,
      current.dirty,
    ]),
  )
  await page.evaluate(() => persist())
  await restart()
  const restored = await page.evaluate(() => [
    tabs.length,
    current.path,
    cfg.width,
    stars.length,
    current.scroll.scrollTop,
  ])
  console.log('restored', restored)
  assert.deepEqual(restored.slice(0, 4), [2, file, 810, 1])
  assert(restored[4] > 100)
  await page.click('#add')
  assert.deepEqual(
    await page
      .locator('#home > button')
      .allTextContents()
      .then((labels) => labels.map((s) => s.trim())),
    ['新建文档', '打开文档'],
  )
  await page.click('#create')
  await page.locator('.vditor-wysiwyg:visible .vditor-reset').click()
  await page.keyboard.insertText('新建测试')
  await page.waitForTimeout(450)
  assert(
    await page.evaluate(() => current.editor.getValue().includes('新建测试')),
  )
  await page.keyboard.press('End')
  if (!(await page.isVisible('.vditor:visible .vditor-toolbar')))
    await page.click('#format')
  await page.locator('.vditor:visible [data-type=diagram]').click()
  await page.locator('#templateList button').first().click()
  await page.waitForTimeout(800)
  console.log(
    'insert',
    await page.evaluate(() => [
      current.editor.getValue(),
      current.body.innerHTML.slice(0, 750),
    ]),
  )
  assert(
    await page.evaluate(
      () =>
        current.editor.getValue().includes('flowchart LR') &&
        current.editor.getValue().includes('新建测试'),
    ),
  )
  assert(await page.evaluate(() => !!current.body.querySelector('svg')))
  await page.locator('.vditor:visible [data-type=equation]').click()
  await page
    .locator('#templateList button')
    .filter({ hasText: '质能方程' })
    .click()
  await page.waitForTimeout(900)
  console.log(
    'math',
    await page.evaluate(() => current.body.innerHTML.slice(-400)),
  )
  assert(await page.evaluate(() => current.editor.getValue().includes('mc^2')))
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 2
  })
  await page.keyboard.press('Control+w')
  await page.waitForTimeout(200)
  assert.equal(await page.locator('.tab').count(), 3)
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1
  })
  await page.keyboard.press('Control+w')
  await page.waitForTimeout(250)
  assert.equal(await page.locator('.tab').count(), 2)
  await page.locator('.tab').first().click()
  await page.locator('section button').filter({ hasText: '阅读代码' }).click()
  await app.evaluate(({ clipboard }) => {
    clipboard.writeText = (text) => (global.copied = text)
  })
  await page
    .locator('.vditor:visible .vditor-copy span')
    .first()
    .dispatchEvent('click')
  await page.waitForTimeout(200)
  assert.equal(await page.locator('#toast').textContent(), '代码已复制')
  assert((await app.evaluate(() => global.copied)).includes('squares'))
  const backup = path.join(dir, '另存为.md')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
  }, backup)
  await page.keyboard.press('Control+Shift+s')
  await page.waitForTimeout(300)
  assert.equal(fs.readFileSync(backup, 'utf8'), fs.readFileSync(file, 'utf8'))
  await page.locator('.vditor:visible h1').first().click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('改动')
  await page.waitForTimeout(350)
  fs.writeFileSync(backup, 'external update')
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0
  })
  await page.keyboard.press('Control+s')
  await page.waitForTimeout(250)
  assert.equal(fs.readFileSync(backup, 'utf8'), 'external update')
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1
  })
  await page.keyboard.press('Control+s')
  await page.waitForTimeout(350)
  const saved = fs.readFileSync(backup, 'utf8')
  for (const token of [
    '改动',
    'flowchart LR',
    'mc^2',
    'def squares',
    '![image](image.png)',
  ])
    assert(saved.includes(token), token)
  // Check both toolbars and the native fullscreen transition in the running app.
  if (!(await page.isVisible('.vditor:visible .vditor-toolbar')))
    await page.click('#format')
  const iconWidth = () =>
    page
      .locator('.vditor:visible [data-type=bold] svg')
      .evaluate((n) => n.getBBox().width)
  assert((await iconWidth()) > 5)
  await page.click('#full')
  await page.waitForSelector('body.fullscreen')
  assert(
    await page.evaluate(
      () =>
        ['header', 'aside', '#strip', 'footer', '.vditor-toolbar'].every(
          (s) => !document.querySelector(s).getClientRects().length,
        ) &&
        $('#work').clientHeight === innerHeight &&
        $('#work').clientWidth === innerWidth,
    ),
  )
  await page.keyboard.press('Escape')
  await page.waitForSelector('body:not(.fullscreen)')
  assert((await iconWidth()) > 5)
  async function drag(selector, delta) {
    const r = await page.locator(selector).boundingBox()
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    await page.mouse.down()
    await page.mouse.move(r.x + r.width / 2 + delta, r.y + r.height / 2, {
      steps: 5,
    })
    await page.mouse.up()
  }
  await drag('#grip', 30)
  assert.equal(await page.evaluate(() => $('aside').offsetWidth), 289)
  assert(
    await page.evaluate(
      () => Number(getComputedStyle($('#widthGrip'), '::after').opacity) > 0,
    ),
  )
  await drag('#widthGrip', -70)
  assert.equal(
    await page.evaluate(() => current.body.querySelector('p').offsetWidth),
    670,
  )
  await page.click('#mode')
  await page.dblclick('#widthGrip')
  assert(await page.evaluate(() => cfg.wide))
  const wideGrip = await page.locator('#widthGrip').boundingBox()
  const xGrip = wideGrip.x + wideGrip.width / 2,
    yGrip = wideGrip.y + wideGrip.height / 2
  await page.mouse.click(xGrip, yGrip)
  await page.mouse.down({ clickCount: 2 })
  await page.mouse.move(xGrip - 1, yGrip)
  await page.mouse.up({ clickCount: 2 })
  assert.deepEqual(
    await page.evaluate(() => [
      cfg.wide,
      cfg.width,
      current.body.querySelector('p').offsetWidth,
    ]),
    [false, 670, 670],
  )
  await page.dblclick('#widthGrip')
  await drag('#widthGrip', -30)
  assert(
    await page.evaluate(
      () =>
        !cfg.wide &&
        Math.abs(current.node.clientWidth - current.body.offsetWidth - 60) <= 1,
    ),
  )
  await page.click('#splitMode')
  await drag('#widthGrip', -24)
  assert(
    await page.evaluate(
      () =>
        Math.abs(current.node.clientWidth - current.body.offsetWidth - 48) <= 1,
    ),
  )
  await page.click('#sourceMode')
  assert(await page.isHidden('#widthGrip'))
  await page.click('#editMode')
  await page.click('#settings')
  await page.fill('#opt-width-number', '600')
  await page.mouse.click(100, 220)
  await page.waitForSelector('#prefs', { state: 'hidden' })
  assert.equal(
    await page.evaluate(() => current.body.querySelector('p').offsetWidth),
    600,
  )
  await page.click('#settings')
  await page.check('#opt-wide')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForSelector('#prefs', { state: 'hidden' })
  assert.equal(
    await page.evaluate(() => current.body.offsetWidth),
    await page.evaluate(() => $('#work').clientWidth),
  )
  await page.click('#autosave')
  const append = async (text) => {
    await page.locator('.vditor:visible h1').first().click()
    await page.keyboard.press('End')
    await page.keyboard.insertText(text)
  }
  await append('自动保存测试')
  await page.waitForFunction(() => current.saved)
  assert(fs.readFileSync(backup, 'utf8').includes('自动保存测试'))
  await append('切换保存')
  await page.locator('.tab').last().click()
  await page.waitForTimeout(200)
  assert(fs.readFileSync(backup, 'utf8').includes('切换保存'))
  await page.keyboard.press('Control+n')
  await page.locator('.vditor-wysiwyg:visible .vditor-reset').click()
  await page.keyboard.insertText('草稿重启测试')
  await page.waitForFunction(() => current.draft)
  await page.waitForTimeout(200)
  await restart()
  assert(
    await page.evaluate(
      () =>
        current.editor.getValue().includes('草稿重启测试') &&
        cfg.auto &&
        cfg.wide &&
        cfg.width === 600,
    ),
  )
  assert((await iconWidth()) > 5)
  console.log('PASS')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  })
