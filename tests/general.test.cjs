const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { _electron } = require('playwright-core')
const { language, load } = require('../src/files.cjs')
const root = fs.mkdtempSync(
  path.join(require('node:os').tmpdir(), 'ink-general-'),
)
const dir = path.join(root, 'docs')
fs.mkdirSync(dir)
function write(name, bytes) {
  const p = path.join(dir, name)
  fs.writeFileSync(p, bytes)
  return p
}
const md = write(
  '说明.md',
  '\ufeff# 文档\r\n\r\n[工具](my%20tool.cjs)\n\n原样  \r\n',
)
const js = write('my tool.cjs', 'module.exports = 42\r\n')
const custom = write('custom.weird', '\ufeffbatchToken\r\n')
const noext = write('BUILD', 'batchToken')
const bat = write('demo.bat', 'echo ok')
const dotfile = write('.gitignore', 'ignored.weird\n')
write('ignored.weird', 'batchToken')
const bin = write('hidden.unknown', Buffer.from('batchToken\0binary'))
const exe = write('unsafe.exe', 'batchToken')
const pdf = write('test.pdf', '%PDF-')
const examples = {
  jsx: 'const a=<a/>',
  tsx: 'const a:number=2',
  ts: 'let a:number',
  py: 'def test(): pass',
  c: 'int a;',
  cpp: 'int i;',
  java: 'class Test {}',
  go: 'package main',
  rs: 'fn main() {}',
  sh: 'echo "ok"',
  sql: 'SELECT * FROM a',
  html: '<h1>Title</h1>',
  css: 'a{color:red}',
}
const sample = Object.entries(examples).map(([ext, text]) =>
  write('sample.' + ext, text),
)
assert.throws(() => load(bin), /二进制/)
assert.equal(language('x.MTS'), 'typescript')
assert.equal(language('file.PYI'), 'python')
assert.equal(language('file.mjs'), 'javascript')
assert.equal(language('.gitignore'), 'plain')
const original = fs.readFileSync(md)
;(async () => {
  const app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(root, 'profile'),
      md,
    ],
  })
  try {
    const p = await app.firstWindow(),
      errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    p.setDefaultTimeout(8000)
    await p.waitForFunction(
      () => typeof loaded !== 'undefined' && loaded && current.editor,
    )
    await p.evaluate(() => {
      cfg.auto = false
    })
    const open = async (file) => {
      await p.evaluate((f) => openFiles([f]), file)
      assert.equal(await p.evaluate(() => current.path), file)
    }
    const change = async (value) => {
      await p.selectOption('#language', value)
      await p.waitForFunction(
        () => !current.switchingLanguage && hasDocument(current),
      )
    }
    const text = () => p.evaluate(() => documentValue(current))
    const initial = await text()
    const stamp = fs.statSync(md).mtimeMs
    await p.evaluate(() => {
      cfg.auto = true
    })
    await change('plain')
    await change('auto')
    assert.equal(await text(), initial)
    await p.waitForTimeout(1200)
    assert.equal(fs.statSync(md).mtimeMs, stamp)
    await p.evaluate(() => {
      cfg.auto = false
    })
    await p.click('#sourceMode')
    await p.evaluate(() =>
      current.sourceView.restoreSelection({ anchor: 4, head: 7 }),
    )
    await change('json')
    assert.equal(await p.inputValue('#language'), 'json')
    assert.equal(await text(), initial)
    assert.deepEqual(
      await p.evaluate(() => [
        current.dirty,
        current.sourceView.selection().from,
        current.sourceView.selection().to,
      ]),
      [false, 4, 7],
    )
    await change('auto')
    assert.equal(await p.inputValue('#language'), 'md')
    assert.equal(await p.evaluate(() => current.mode), 'source')
    assert.deepEqual(fs.readFileSync(md), original)
    await p.click('#editMode')
    await p
      .locator('.vditor:visible a')
      .first()
      .click({ modifiers: ['Control'] })
    await p.waitForFunction((f) => current.path === f, js)
    assert.equal(await p.inputValue('#language'), 'javascript')
    assert.match(await p.getAttribute('#language', 'title'), /\.cjs/)
    await change('plain')
    await change('md')
    assert.ok(await p.isVisible('.vditor:visible'))
    await change('auto')
    assert.equal(await p.inputValue('#language'), 'javascript')
    await open(md)
    await change('plain')
    await p.keyboard.press('Control+End')
    await p.keyboard.insertText('end')
    await change('md')
    assert.equal(await text(), initial + 'end')
    assert.ok(await p.evaluate(() => current.dirty))
    await change('yaml')
    assert.ok(await p.evaluate(() => save()))
    assert.equal(await p.inputValue('#language'), 'yaml')
    assert.deepEqual(
      fs.readFileSync(md),
      Buffer.concat([original, Buffer.from('end')]),
    )
    fs.appendFileSync(md, '!')
    await p.waitForFunction(() => documentValue(current).endsWith('end!'))
    assert.equal(await p.inputValue('#language'), 'yaml')
    await change('auto')
    assert.equal(await p.inputValue('#language'), 'md')
    await change('json')
    await p.evaluate(() => closeTab(current))
    await open(md)
    assert.equal(await p.inputValue('#language'), 'md')
    await p.click('#mode')
    await p.locator('.vditor:visible a').first().click()
    await p.waitForFunction((f) => current.path === f, js)
    await app.evaluate(({ shell, dialog }) => {
      globalThis.launched = []
      shell.openPath = async (file) => {
        globalThis.launched.push(file)
        return ''
      }
      shell.showItemInFolder = (file) =>
        globalThis.launched.push('reveal:' + file)
      dialog.showMessageBox = async () => ({ response: 1 })
      dialog.showSaveDialog = async (_, opts) => {
        globalThis.suggest = opts
        return { canceled: true }
      }
    })
    await p.evaluate(() => save(current, true))
    const opts = await app.evaluate(() => globalThis.suggest)
    assert.equal(opts.defaultPath, js)
    assert.deepEqual(opts.filters[0].extensions, ['*'])
    await p.evaluate((files) => openFiles(files), [exe, pdf, bin])
    assert.deepEqual(await app.evaluate(() => globalThis.launched), [
      'reveal:' + exe,
      pdf,
      'reveal:' + bin,
    ])
    const utf16 = write('utf16.abc', Buffer.from('utf16 text', 'utf16le'))
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 2 })
    })
    await open(utf16)
    assert.equal(await text(), 'utf16 text')
    assert.equal(await p.inputValue('#encoding'), 'UTF-16LE')
    const search = (quick) =>
      p.evaluate(
        (quick) =>
          call('searchFiles', {
            scope: 'folder',
            file: current.path,
            docs: [],
            quick,
            term: quick ? '' : 'batchToken',
            replace: 'replaced',
          }),
        quick,
      )
    const quick = (await search(true)).found.map((f) => f.path)
    for (const item of [custom, noext, bat, dotfile, js])
      assert.ok(quick.includes(item), item)
    for (const item of [exe, bin, pdf]) assert.ok(!quick.includes(item))
    const batch = await search(false)
    assert.deepEqual(
      batch.found.map((f) => f.path).sort(),
      [custom, noext].sort(),
    )
    await p.evaluate(
      async (id) =>
        call(
          'finishBatch',
          await call('applyBatch', id, [
            [0, [0]],
            [1, [0]],
          ]),
          true,
        ),
      batch.id,
    )
    assert.equal(fs.readFileSync(custom, 'utf8'), '\ufeffreplaced\r\n')
    await p.evaluate(async () =>
      call('finishBatch', await call('undoBatch'), true),
    )
    assert.equal(fs.readFileSync(custom, 'utf8'), '\ufeffbatchToken\r\n')
    for (const file of [bat, noext, dotfile, custom]) {
      await open(file)
      assert.equal(await p.inputValue('#language'), 'plain')
    }
    for (const file of sample) {
      await open(file)
      assert.equal(await p.inputValue('#language'), language(file))
      await p.waitForSelector('.textFile:visible .cm-line span[class]')
    }
    assert.deepEqual(errors, [])
    console.log(
      'PASS general files, language switches, links, saved bytes, auto detection, safe routing, quick open, batch replace and highlighting',
    )
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
