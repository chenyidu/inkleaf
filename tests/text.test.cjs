const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const iconv = require('iconv-lite')
const { load, encode, language, readPage } = require('../src/files.cjs')
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ink-text-'))
const file = (name) => path.join(root, name)
const sample = 'app:\r\n  name: 你好  \r\n  port: 8080\r\n\r\n'
const yaml = file('设置.YML'),
  large = file('events.log')
fs.writeFileSync(yaml, '\ufeff' + sample)
const fixtures = {
  'raw.txt': '# literal **bold**\n<script>alert(1)</script>\t \n\n',
  'server.json': '{"name":"user", "id": 123}',
  'server.toml': '[server]\nname = "demo"',
  'settings.ini': '[app]\nsize=12',
  'test.xml': '<root attr="1">hello</root>',
  'list.csv': 'a,"b,c"\n1,2',
  'list.tsv': 'a\tb\n1\t2',
  'build.log': '2026-01-01 ERROR log',
  'notes.mdx': '# heading\n<Component />',
  LICENSE: 'license',
  'read.md': '[设置](设置.YML)',
}
for (const [k, v] of Object.entries(fixtures)) fs.writeFileSync(file(k), v)
for (const codec of ['utf8', 'UTF-16LE', 'UTF-16BE', 'gb18030']) {
  const name = file(codec + '.txt')
  const data = iconv.encode('中文\r\né\n\tthree\r尾行  ', codec, {
    addBOM: codec.startsWith('UTF'),
  })
  fs.writeFileSync(name, data)
  const old = load(name)
  assert.deepEqual(encode(old.text, old).bytes, data)
  assert.deepEqual(
    encode(old.text.replace('中文', '文本'), old).bytes,
    iconv.encode('文本\r\né\n\tthree\r尾行  ', codec, {
      addBOM: codec.startsWith('UTF'),
    }),
  )
}
fs.writeFileSync(file('binary.txt'), Buffer.from([65, 0, 66]))
assert.throws(() => load(file('binary.txt')), /二进制/)
const chunk = 256 * 1024
fs.writeFileSync(large, 'INFO log entry 0000\n'.repeat(450000))
const fd = fs.openSync(large, 'r+')
// Write ASCII padding before and after a multi-byte character crossing a page boundary.
fs.writeSync(
  fd,
  Buffer.from('x'.repeat(14) + '🌲hello\n' + 'x'.repeat(8)),
  0,
  32,
  chunk - 16,
)
fs.closeSync(fd)
const log = load(large)
assert.ok(log.pages > 1)
assert.ok(readPage(large, log, 1).startsWith('🌲hello'))
assert.ok(!log.text.endsWith('\ufffd'))
assert.throws(() => readPage(large, log, -1))
let app, p
const errors = []
async function start(args = []) {
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + file('profile'),
      ...args,
    ],
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(6500)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
}
async function stop() {
  if (!app) return
  const closed = app.waitForEvent('close', { timeout: 12000 })
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await closed
  app = null
}
const text = () => p.evaluate(() => documentValue(current))
const open = async (name) => {
  await p.evaluate((p) => openFiles([p]), file(name))
  assert.equal(await p.evaluate(() => current.path), file(name))
}
const saveTo = async (name) => {
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
  }, file(name))
  assert.ok(await p.evaluate(() => save(current, true)))
}
async function checkTypography() {
  await p.click('#settings')
  await p.selectOption('#opt-font', 'Noto Serif SC Variable')
  await p.selectOption('#opt-latin', 'Georgia')
  const rows = ['width', 'side', 'size', 'lh', 'gap', 'code']
  for (const key of rows)
    assert.ok(await p.isVisible('#opt-' + key + '-number'), key)
  const positions = await p.evaluate(
    (keys) =>
      keys.map((key) => {
        const slider = $('#opt-' + key)
        const number = $('#opt-' + key + '-number')
        return [
          slider.getBoundingClientRect().x,
          number.getBoundingClientRect().x,
        ]
      }),
    rows,
  )
  assert.ok(
    positions.every((pair) =>
      pair.every((x, i) => Math.abs(x - positions[0][i]) < 1),
    ),
  )
  for (const [key, value] of Object.entries({
    size: '20',
    lh: '1.68',
    gap: '0',
    width: '500',
  })) {
    await p.fill('#opt-' + key + '-number', value)
    assert.equal(await p.inputValue('#opt-' + key), value)
  }
  await p.press('#opt-gap', 'ArrowRight')
  assert.equal(await p.inputValue('#opt-gap-number'), '1')
  await p.fill('#opt-gap-number', '12')
  await p.fill('#opt-size-number', '99')
  await p.press('#opt-size-number', 'Tab')
  assert.equal(await p.inputValue('#opt-size-number'), '20')
  await p.fill('#opt-lh-number', '')
  await p.press('#opt-lh-number', 'Tab')
  assert.equal(await p.inputValue('#opt-lh-number'), '1.68')
  const check = async () => {
    const style = await p.evaluate(() => {
      const box = current.sourceBox
      const line = box.querySelector('.cm-line')
      const css = getComputedStyle(line)
      return [
        css.fontFamily,
        css.fontSize,
        css.lineHeight,
        box.clientWidth,
        getComputedStyle(box.querySelector('.cm-line:has(>br:only-child)'))
          .paddingBottom,
        getComputedStyle(line).paddingBottom,
      ]
    })
    assert.match(style[0], /Georgia.*Noto Serif SC Variable/)
    assert.deepEqual(style.slice(1), ['20px', '33.6px', 588, '12px', '0px'])
    assert.equal(await text(), sample.replaceAll('\r\n', '\n'))
    assert.equal(await p.evaluate(() => current.dirty), false)
  }
  await check()
  await p.click('#done')
  await p.click('#mode')
  await check()
  await p.dblclick('#widthGrip')
  assert.ok(await p.evaluate(() => current.sourceBox.clientWidth > 588))
  await p.dblclick('#widthGrip')
  const grip = await p.locator('#widthGrip').boundingBox()
  await p.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await p.mouse.down()
  await p.mouse.move(grip.x + grip.width / 2 - 30, grip.y + grip.height / 2)
  await p.mouse.up()
  assert.equal(await p.evaluate(() => current.sourceBox.clientWidth), 528)
  await p.click('#settings')
  await p.fill('#opt-width-number', '500')
  await p.click('#done')
  await p.click('#sourceMode')
  await check()
}
;(async () => {
  await start([yaml])
  assert.equal(await p.inputValue('#language'), 'yaml')
  assert.equal(await p.innerText('#encoding'), 'UTF-8 BOM · CRLF')
  assert.equal(await p.locator('.vditor').count(), 0)
  assert.deepEqual(
    await p.locator('#modes button:visible span').allTextContents(),
    ['源码', '阅读'],
  )
  assert.equal(await text(), sample.replaceAll('\r\n', '\n'))
  await p.waitForSelector('.cm-line span[class]')
  await checkTypography()
  await p.keyboard.press('Control+e')
  const content = () => p.locator('.cm-content:visible')
  assert.equal(await content().getAttribute('contenteditable'), 'false')
  await content().click()
  await p.keyboard.type('bad')
  await p.keyboard.press('Control+h')
  await p.fill('#query', '8080')
  assert.equal(await p.innerText('#matches'), '1 / 1')
  assert.ok(!(await p.isVisible('#replacement')))
  await p.keyboard.press('Control+e')
  await p.fill('#replacement', '9000')
  await p.click('#all')
  await p.keyboard.press('Escape')
  assert.equal(
    await text(),
    sample.replaceAll('\r\n', '\n').replace('8080', '9000'),
  )
  await p.click('#autosave')
  await p.waitForFunction(() => !current.dirty && !current.saving)
  assert.equal(
    fs.readFileSync(yaml, 'utf8'),
    '\ufeff' + sample.replace('8080', '9000'),
  )
  await p.click('#autosave')
  await p.click('#star')
  await p.click('nav button:nth-child(2)')
  await p.waitForSelector('section button[title$="server.json"]')
  await p.click('section button[title$="server.json"]')
  await p.waitForFunction(() => current.language === 'json')
  for (const [name, value] of Object.entries(fixtures)) {
    if (name === 'read.md') continue
    await open(name)
    assert.equal(await p.inputValue('#language'), language(name))
    assert.equal(await text(), value)
    if (language(name) !== 'plain')
      await p.waitForSelector('.textFile:not([hidden]) .cm-line span[class]')
    assert.ok(await p.evaluate(() => save()))
    assert.equal(fs.readFileSync(file(name), 'utf8'), value)
  }
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 0
  })
  await open('gb18030.txt')
  await p.click('#sourceMode')
  await p.keyboard.press('Control+Home')
  await p.keyboard.insertText('保存')
  assert.ok(await p.evaluate(() => save()))
  assert.equal(
    iconv.decode(fs.readFileSync(file('gb18030.txt')), 'gb18030'),
    '保存中文\r\né\n\tthree\r尾行  ',
  )
  await p.click('#autosave')
  await p.locator('.textFile:visible .cm-content').focus()
  const beforeConflict = await text()
  await p.keyboard.insertText('本地')
  const local = await text()
  fs.writeFileSync(file('gb18030.txt'), 'external edit')
  await p.waitForFunction(() => current.external)
  assert.equal(await text(), local)
  await p.evaluate(() => flushAuto(current))
  assert.ok(await p.isVisible('#diskStatus'))
  assert.equal(await p.textContent('#autosave'), '自动保存已暂停')
  await p.click('#autosave')
  assert.equal(await p.evaluate(() => save()), false)
  assert.equal(fs.readFileSync(file('gb18030.txt'), 'utf8'), 'external edit')
  assert.equal(await text(), local)
  await p.locator('.textFile:visible .cm-content').press('Control+a')
  await p.keyboard.insertText(beforeConflict)
  await p.waitForFunction(
    () => documentValue(current) === 'external edit' && !current.external,
  )
  assert.ok(await p.isHidden('#diskStatus'))
  await open('raw.txt')
  assert.equal(await p.locator('.cm-content script').count(), 0)
  await p.selectOption('#language', 'yaml')
  assert.equal(await p.innerText('.tab.selected span'), 'raw.txt')
  assert.equal(await p.evaluate(() => current.path), file('raw.txt'))
  await p.click('#mode')
  await open('read.md')
  assert.equal(await p.locator('#modes button:visible').count(), 4)
  await p.click('#mode')
  await p.locator('.vditor:visible a').first().click()
  await p.waitForFunction(() => current.language === 'yaml')
  assert.equal(
    await p.evaluate(() => tabs.filter((t) => t.language === 'yaml').length),
    1,
  )
  const md = file('read.md')
  fs.writeFileSync(md + '.tmp', '# Updated')
  fs.renameSync(md + '.tmp', md)
  await p.waitForFunction(() =>
    tabs.some(
      (t) =>
        t.path?.endsWith('read.md') &&
        t.body?.querySelector('h1')?.textContent === 'Updated',
    ),
  )
  assert.equal(await p.evaluate(() => current.language), 'yaml')
  await open('read.md')
  for (const mode of ['reading', 'split', 'source', 'edit']) {
    await p.evaluate((mode) => setMode(current, mode), mode)
    const value = '# ' + mode
    fs.writeFileSync(md, value)
    await p.waitForFunction((value) => documentValue(current) === value, value)
    assert.ok(
      await p.evaluate((mode) => current.mode === mode && !current.dirty, mode),
    )
  }
  const txt = file('live.txt')
  fs.writeFileSync(txt, 'first')
  await open('live.txt')
  fs.unlinkSync(txt)
  await p.waitForFunction(() => current.external)
  assert.equal(await text(), 'first')
  fs.writeFileSync(txt, 'other')
  await p.waitForFunction(() => documentValue(current) === 'other')
  fs.writeFileSync(txt, 'third')
  await p.waitForFunction(() => documentValue(current) === 'third')
  assert.ok(await p.evaluate(() => save()))
  await open('events.log')
  const size = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const size = win.getSize()
    win.setSize(720, 540)
    return size
  })
  await p.waitForFunction(() => innerWidth <= 720)
  assert.ok(await p.isVisible('#whitespace'))
  assert.ok(await p.isVisible('#language'))
  assert.ok(
    await p
      .locator('footer')
      .evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.scrollHeight <= el.clientHeight,
      ),
  )
  await app.evaluate(({ BrowserWindow }, size) => {
    BrowserWindow.getAllWindows()[0].setSize(...size)
  }, size)
  assert.ok(await p.isDisabled('#save'))
  assert.equal(await content().getAttribute('contenteditable'), 'false')
  await p.click('#nextPage')
  await p.waitForFunction(() => current.page === 1)
  assert.ok((await text()).startsWith('🌲hello'))
  await p.click('#prevPage')
  await p.waitForFunction(() => current.page === 0)
  await p.fill('#pageNumber', String(log.pages))
  await p.press('#pageNumber', 'Enter')
  await p.waitForFunction(() => current.page === current.pages - 1)
  assert.ok(await p.isDisabled('#nextPage'))
  assert.equal(await p.evaluate(() => save()), false)
  assert.equal(fs.statSync(large).size, log.size)
  fs.appendFileSync(large, 'latest entry')
  await p.waitForFunction(() => documentValue(current).endsWith('latest entry'))
  assert.equal(await p.inputValue('#pageNumber'), String(log.pages))
  const spacing = file('spacing.txt')
  fs.writeFileSync(spacing, '\ufeff    a  b\r\n  c\nd\r')
  await open('spacing.txt')
  const spacingBytes = fs.readFileSync(spacing)
  assert.equal(await p.innerText('#indentStyle'), '空格缩进')
  await p.click('#whitespace')
  await p.check('#showSpaces')
  await p.click('#closeSpaces')
  await p.waitForSelector('.textFile:visible .cm-highlightSpace')
  await p.click('#mode')
  assert.ok(await p.isVisible('.textFile:visible .cm-highlightSpace'))
  await p.click('#whitespace')
  assert.ok(await p.isDisabled('[data-eol="CR"]'))
  assert.ok(await p.isDisabled('[data-space="tabs"]'))
  await p.keyboard.press('Escape')
  assert.ok(await p.isHidden('#textToolbar'))
  await p.click('#sourceMode')
  assert.ok(await p.evaluate(() => !current.dirty))
  assert.ok(await p.evaluate(() => save()))
  assert.deepEqual(fs.readFileSync(spacing), spacingBytes)
  await p.click('#whitespace')
  await p.click('[data-space="tabs"]')
  assert.equal(await text(), '\t\ta  b\n\tc\nd\n')
  assert.equal(await p.innerText('#indentStyle'), 'Tab 缩进')
  await p.waitForSelector('.textFile:visible .cm-highlightTab')
  await p.click('#settings')
  assert.equal(
    await p.locator('#opt-invisibles').evaluate((input) => {
      let row = input.closest('label')
      while (row && !row.matches('h3')) row = row.previousElementSibling
      return row?.textContent
    }),
    '阅读排版',
  )
  await p.uncheck('#opt-invisibles')
  await p.click('#done')
  assert.equal(
    await p.locator('.cm-highlightTab,.cm-highlightSpace').count(),
    0,
  )
  await p.click('#whitespace')
  await p.selectOption('#tabSize', '4')
  await p.click('[data-space="spaces"]')
  assert.equal(await text(), '        a  b\n    c\nd\n')
  await p.click('[data-action="undo"]')
  await p.click('[data-action="undo"]')
  assert.equal(await text(), '    a  b\n  c\nd\n')
  await p.click('#whitespace')
  await p.click('[data-eol="LF"]')
  assert.ok(await p.evaluate(() => current.dirty))
  await p.click('#whitespace')
  await p.click('#resetEol')
  assert.ok(await p.evaluate(() => !current.dirty))
  for (const [style, separator] of Object.entries({
    CRLF: '\r\n',
    CR: '\r',
    LF: '\n',
  })) {
    await p.click('#whitespace')
    await p.click('[data-eol="' + style + '"]')
    assert.ok(await p.evaluate(() => current.dirty))
    assert.ok(await p.evaluate(() => save()))
    assert.equal(
      fs.readFileSync(spacing, 'utf8'),
      '\ufeff' + (await text()).replaceAll('\n', separator),
    )
    assert.ok(await p.evaluate(() => !current.dirty))
  }
  await p.click('#autosave')
  await p.click('#whitespace')
  await p.click('[data-eol="CRLF"]')
  await p.waitForFunction(
    () => current.saved && !current.dirty && !current.saving,
  )
  assert.equal(
    fs.readFileSync(spacing, 'utf8'),
    '\ufeff    a  b\r\n  c\r\nd\r\n',
  )
  await p.click('#autosave')
  const newType = async (type) => {
    await p.keyboard.press('Control+t')
    await p.click('#create')
    await p.selectOption('#language', type)
    assert.equal(await p.inputValue('#language'), type)
    assert.ok(await p.isHidden('#sourceToolbar'))
    assert.equal(
      await p.locator('#sourceToolbar [data-type=diagram]').count(),
      0,
    )
    assert.ok(await p.isVisible('#textToolbar'))
  }
  const input = async (value) => {
    await content().focus()
    await p.keyboard.press('Control+a')
    await p.keyboard.insertText(value)
  }
  await newType('json')
  await p.click('#format')
  assert.ok(await p.isHidden('#textToolbar'))
  await p.click('#format')
  const json = '{"id":9007199254740993,"values":[true,{},",:"],"id":2}'
  await input(json)
  await p.click('#pretty')
  assert.ok((await text()).startsWith('{\n  "id": 9007199254740993,'))
  await p.click('[data-action="undo"]')
  assert.equal(await text(), json)
  await p.keyboard.press('Alt+Shift+f')
  await p.waitForFunction(() => documentValue(current).includes('\n'))
  await p.click('#compact')
  assert.equal(await text(), json)
  await input('{\n  "id": }')
  await p.waitForSelector('#syntaxStatus.error')
  await p.click('#syntaxStatus')
  assert.equal(
    await p.evaluate(() => current.sourceView.selection().head),
    (await text()).length - 1,
  )
  await input('{\n  "id": 2,\n}')
  await p.waitForSelector('#syntaxStatus.error')
  await p.click('#pretty')
  assert.equal(await text(), '{\n  "id": 2,\n}')
  assert.match(await p.innerText('#syntaxStatus'), /第 3 行/)
  assert.equal(
    await p.evaluate(() => current.sourceView.selection().head),
    (await text()).length - 1,
  )
  await p.click('#mode')
  assert.ok(await p.isHidden('#textToolbar'))
  await newType('yaml')
  assert.ok(await p.isHidden('#compact'))
  await input('tags: [one,two] # keep')
  await p.click('#pretty')
  await p.waitForFunction(() =>
    documentValue(current).includes('[one, two] # keep'),
  )
  await input('tags: [one,')
  await p.click('#validate')
  await p.waitForSelector('#syntaxStatus.error')
  assert.equal(await text(), 'tags: [one,')
  await p.selectOption('#language', 'xml')
  await input('<root><a>keep <b/> text</a><c/></root>')
  await p.click('#pretty')
  assert.equal(await text(), '<root>\n  <a>keep <b/> text</a>\n  <c/>\n</root>')
  await input('<root><a></root>')
  await p.click('#validate')
  await p.waitForSelector('#syntaxStatus.error')
  await p.keyboard.press('Control+t')
  await p.click('#create')
  await p.selectOption('#language', 'plain')
  assert.ok(await p.isHidden('#pretty'))
  assert.ok(await p.isHidden('#syntaxStatus'))
  await p.keyboard.insertText('name: test')
  await saveTo('draft.yaml')
  assert.equal(await p.inputValue('#language'), 'yaml')
  assert.equal(fs.readFileSync(file('draft.yaml'), 'utf8'), 'name: test')
  await saveTo('draft.md')
  assert.ok(await p.isVisible('.vditor:visible'))
  await saveTo('again.txt')
  assert.equal(await text(), 'name: test')
  await open('raw.txt')
  await p.evaluate(() => persist())
  await stop()
  await start()
  assert.deepEqual(
    await p.evaluate(() => [
      cfg.size,
      cfg.lh,
      cfg.gap,
      cfg.width,
      current.sourceBox.clientWidth,
      getComputedStyle(current.scroll).fontSize,
    ]),
    [20, 1.68, 12, 500, 588, '20px'],
  )
  assert.equal(await p.inputValue('#language'), 'yaml')
  assert.equal(await content().getAttribute('contenteditable'), 'false')
  assert.ok(
    await p.evaluate(() => stars.length === 1 && recent.includes(current.path)),
  )
  assert.equal(await text(), fixtures['raw.txt'])
  await open('events.log')
  assert.equal(await p.inputValue('#pageNumber'), String(log.pages))
  assert.deepEqual(errors, [])
  console.log(
    'PASS text formats, encoding, autosave, external changes, read-only, paging, save as and session',
  )
})()
  .catch(async (e) => {
    console.error(e, errors)
    if (p)
      console.error(
        await p
          .evaluate(() => [current?.path, current?.mode, $('#toast').innerText])
          .catch(() => null),
      )
    process.exitCode = 1
  })
  .finally(stop)
