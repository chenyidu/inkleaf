const { _electron } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ink-mode-'))
const file = path.join(temp, '原文.md')
const source = '正文\n\n末尾'
const bytes = (s) => '\ufeff' + s.replaceAll('\n', '\r\n')
fs.writeFileSync(file, bytes(source))
fs.mkdirSync('.qa', { recursive: true })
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
  const toolbar = p.locator('#sourceToolbar')
  const command = (type) =>
    toolbar.locator('[data-type="' + type + '"]').click()
  const value = () => p.evaluate(() => documentValue(current))
  const select = async () => {
    await p.locator('.cm-content').click()
    await p.keyboard.press('Control+Home')
    await p.keyboard.press('Shift+End')
  }
  await p.click('#splitMode')
  assert(await p.isEnabled('#format'))
  await p.click('#format')
  await toolbar.waitFor({ state: 'visible' })
  await select()
  await command('bold')
  assert.equal(await value(), '**正文**\n\n末尾')
  await p.waitForSelector('.vditor:visible strong')
  await p.screenshot({ path: '.qa/tools-split.png' })
  await command('italic')
  assert.equal(await value(), '***正文***\n\n末尾')
  await command('undo')
  await command('undo')
  assert.equal(await value(), source)
  await command('redo')
  assert.equal(await value(), '**正文**\n\n末尾')
  await command('bold')
  assert.equal(await value(), source)
  await p.click('#format')
  assert(!(await toolbar.isVisible()))
  await p.click('#sourceMode')
  await p.click('#format')
  await toolbar.waitFor({ state: 'visible' })
  await select()
  await command('headings')
  await p.screenshot({ path: '.qa/tools-source.png' })
  await command('h3')
  assert.equal(await value(), '### 正文\n\n末尾')
  await command('undo')
  for (const [op, expected] of Object.entries({
    italic: '*正文*',
    strike: '~~正文~~',
    list: '- 正文',
    'ordered-list': '1. 正文',
    quote: '> 正文',
    check: '- [ ] 正文',
    'inline-code': '`正文`',
    code: '```\n正文\n```',
    link: '[正文](https://)',
  })) {
    await select()
    await command(op)
    assert.equal(await value(), expected + '\n\n末尾', op)
    await command('undo')
    assert.equal(await value(), source)
  }
  await p.keyboard.press('Control+a')
  await command('ordered-list')
  assert.equal(await value(), '1. 正文\n\n2. 末尾')
  await command('undo')
  await p.keyboard.press('Control+End')
  await command('table')
  assert((await value()).includes('|---|---|'))
  await command('undo')
  await command('line')
  assert((await value()).endsWith('\n\n---'))
  await command('undo')
  await command('diagram')
  await p.waitForSelector('#templatePreview svg')
  await p.locator('#templateList button').first().click()
  assert((await value()).includes('flowchart LR'))
  await command('undo')
  assert.equal(await value(), source)
  await p.click('#splitMode')
  await command('equation')
  await p.waitForSelector('#templatePreview .katex')
  await p.locator('#templateList button').first().click()
  await p.waitForSelector('.vditor:visible .katex')
  await p.click('#mode')
  assert(await p.isDisabled('#format'))
  assert(!(await toolbar.isVisible()))
  await p.click('#editMode')
  assert(await p.isVisible('.vditor:visible .vditor-toolbar'))
  assert(!(await toolbar.isVisible()))
  assert(!errors.length)
  console.log('PASS source and split toolbar')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await stop()
  })
