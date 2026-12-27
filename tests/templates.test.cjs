const { _electron } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const temp = require('../scripts/dev-temp.cjs')('ink-mode-')
const file = path.join(temp, '原文.md')
const source = '正文\n\n末尾'
const bytes = (s) => '\ufeff' + s.replaceAll('\n', '\r\n')
fs.writeFileSync(file, bytes(source))
let app, p
const errors = []
async function start() {
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(temp, 'data'),
      file,
    ],
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => {
    console.error(e.message)
    errors.push(e.message)
  })
  await p.waitForFunction(
    () => typeof current !== 'undefined' && !!current?.editor && loaded,
  )
}
async function stop() {
  const closed = app.waitForEvent('close', { timeout: 12000 })
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await closed
  app = null
}
;(async () => {
  await start()
  await p.locator('.vditor-wysiwyg p').first().click()
  await p.keyboard.press('End')
  await p.click('#format')
  const chartButton = '.vditor:visible [data-type=diagram]'
  const mathButton = '.vditor:visible [data-type=equation]'
  await p.click(chartButton)
  await p.waitForSelector('#templatePreview svg')
  const before = await p.evaluate(() => documentValue(current))
  const hover = async (b) => {
    const label = await b.innerText()
    await b.hover()
    await p.waitForFunction(
      (label) => $('#templateTitle').textContent === label,
      label,
    )
    assert((await p.locator('#syntaxNotes dt').count()) >= 3)
    assert.equal(await p.evaluate(() => documentValue(current)), before)
  }
  if (process.env.INK_SCREENSHOTS)
    await p.screenshot({ path: 'dist/temp/charts.png' })
  const n = await p.locator('#templateList button').count()
  assert(n >= 32)
  // Reopen under a stationary pointer. A layout-only pointerenter must
  // not replace the first choice while the user is using the keyboard.
  const underPointer = await p
    .locator('#templateList button')
    .nth(3)
    .boundingBox()
  await p.keyboard.press('Escape')
  await p.waitForSelector('#library', { state: 'hidden' })
  await p.mouse.move(underPointer.x + 12, underPointer.y + 12)
  await p.keyboard.press('Control+Shift+m')
  await p.waitForSelector('#templatePreview svg')
  // Observe through the hover delay, including when the preview is cached.
  await p.waitForTimeout(160)
  assert.equal(await p.innerText('#templateTitle'), '流程图')
  await p.press('#templateQuery', 'ArrowDown')
  assert.equal(await p.innerText('#templateTitle'), '时序图')
  await p.press('#templateQuery', 'ArrowUp')
  assert.equal(await p.innerText('#templateTitle'), '流程图')
  for (let i = 0; i < n; i++) {
    const b = p.locator('#templateList button').nth(i)
    await hover(b)
    const label = await b.innerText()
    await p.waitForSelector('#templatePreview svg')
    assert(!(await p.locator('#templatePreview .error-icon').count()), label)
  }
  await p.keyboard.press('Escape')
  await p.click(mathButton)
  await p.waitForSelector('#templatePreview .katex')
  const m = await p.locator('#templateList button').count()
  assert(m >= 22)
  for (let i = 0; i < m; i++) {
    const b = p.locator('#templateList button').nth(i)
    await hover(b)
    await p.waitForSelector('#templatePreview .katex')
  }
  await p.fill('#templateQuery', 'pmatrix')
  assert.equal(await p.innerText('#templateTitle'), '矩阵')
  await p.fill('#templateQuery', '矩阵')
  await p.waitForSelector('#templatePreview .katex')
  if (process.env.INK_SCREENSHOTS)
    await p.screenshot({ path: 'dist/temp/math.png' })
  await p.selectOption('#mathStyle', 'inline')
  await p
    .locator('#templateList button')
    .filter({ hasText: /^矩阵$/ })
    .click()
  await p.waitForFunction(() => documentValue(current).includes('正文$A='))
  const value = () => p.evaluate(() => documentValue(current))
  console.log(await value())
  assert(
    (await value()).includes('正文$A=') && (await value()).includes('末尾'),
  )
  await p.waitForSelector('.vditor-wysiwyg .katex')
  await p.click('#sourceMode')
  await p.keyboard.press('Control+End')
  await p.keyboard.press('Control+Shift+m')
  await p.click('#showCharts')
  await p.fill('#templateQuery', 'sequence')
  await p.press('#templateQuery', 'Enter')
  assert((await value()).includes('```mermaid\nsequenceDiagram'))
  await p.click('#splitMode')
  await p.waitForSelector('.vditor-wysiwyg svg')
  await p.keyboard.press('Control+End')
  await p.click('#sourceToolbar [data-type=equation]')
  await p.selectOption('#mathStyle', 'block')
  await p.fill('#templateQuery', '积分')
  await p.click('#insertTemplate')
  assert((await value()).includes('$$\n\\int'))
  await p.waitForFunction(
    () => current.body.querySelectorAll('.katex').length >= 2,
  )
  await p.click('#mode')
  assert.equal(
    await p.locator('header [aria-label="图表与公式模板"]').count(),
    0,
  )
  await p.keyboard.press('Control+Shift+m')
  assert(await p.isEnabled('#insertTemplate'))
  await app.evaluate(({ clipboard }) => {
    clipboard.writeText = (value) => (global.copied = value)
  })
  await p.click('#copyTemplate')
  await p.waitForFunction(
    () => document.querySelector('#copyTemplate').textContent === '已复制',
  )
  assert.equal(
    await app.evaluate(() => global.copied),
    await p.locator('#templateCode').textContent(),
  )
  assert.equal(await p.evaluate(() => current.mode), 'reading')
  await p.click('#insertTemplate')
  assert.equal(await p.evaluate(() => current.mode), 'edit')
  await p.locator('.vditor-wysiwyg p').first().click()
  await p.keyboard.press('End')
  await p.click(chartButton)
  await p.locator('#templateList button').filter({ hasText: '饼图' }).click()
  await p.waitForFunction(
    () => current.body.querySelectorAll('svg').length >= 2,
  )
  assert((await value()).includes('pie showData'))
  const all = path.join(temp, '全部模板.md')
  fs.writeFileSync(
    all,
    await p.evaluate(() =>
      [
        ...diagrams.map(([, , code]) => '```mermaid\n' + code + '\n```'),
        ...formulas.map(([, , code]) => '$$\n' + code + '\n$$'),
      ].join('\n\n'),
    ),
  )
  await p.evaluate((path) => openFiles([path]), all)
  // Both renderers must leave work pending outside the initial viewport.
  assert.ok(
    await p.evaluate(() =>
      ['code-block', 'math-block'].every((type) =>
        [
          ...current.body.querySelectorAll(
            '[data-type="' + type + '"] > .vditor-wysiwyg__preview',
          ),
        ].some((n) => n.style.minHeight),
      ),
    ),
  )
  // Exercise the viewport scheduler before checking every rendered template.
  await p.evaluate(async () => {
    for (const preview of current.body.querySelectorAll(
      '.vditor-wysiwyg__preview',
    )) {
      if (
        !preview.style.minHeight &&
        !preview.querySelector('[data-ink-reserved]')
      )
        continue
      preview.scrollIntoView({ block: 'center' })
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      )
    }
  })
  // A fling cancels queued work far from the final viewport. Read the
  // skipped blocks again and require every one to finish when visible.
  const previews = p.locator('.vditor:visible .vditor-wysiwyg__preview')
  for (const preview of await previews.all()) {
    if (await preview.locator('svg,.katex').count()) continue
    await preview.evaluate((n) => n.scrollIntoView({ block: 'center' }))
    await preview
      .locator('.language-mermaid svg,.katex')
      .first()
      .waitFor({ state: 'attached' })
  }
  await p.waitForFunction(
    ([n, m]) =>
      current.body.querySelectorAll('.language-mermaid svg').length >= n &&
      current.body.querySelectorAll('.katex').length >= m,
    [n, m],
  )
  assert.equal(
    await p
      .locator(
        '.vditor:visible .vditor-reset--error,.vditor:visible .error-icon',
      )
      .count(),
    0,
  )

  assert(!errors.length)
  console.log('PASS templates', n, m)
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await stop()
  })
