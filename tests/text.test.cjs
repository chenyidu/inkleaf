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
  fs.writeFileSync(file('gb18030.txt'), 'external edit')
  assert.equal(await p.evaluate(() => save()), false)
  assert.equal(fs.readFileSync(file('gb18030.txt'), 'utf8'), 'external edit')
  await open('raw.txt')
  assert.equal(await p.locator('.cm-content script').count(), 0)
  await p.selectOption('#language', 'yaml')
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
  await open('events.log')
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
  await p.keyboard.press('Control+t')
  await p.click('#newText')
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
    'PASS text formats, encoding, autosave, read-only, paging, save as and session',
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
