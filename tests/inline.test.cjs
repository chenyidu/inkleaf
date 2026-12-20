const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { _electron } = require('playwright-core')
const dir = fs.mkdtempSync(
  path.join(require('node:os').tmpdir(), 'ink-inline-'),
)
const doc = path.join(dir, 'inline.md')
const md =
  [
    '这是**A***B*测试',
    '__粗体__ _斜体_ ~~删除~~ ==高亮== H~2~ X^2^ `code` $A$',
    '**[嵌套](target.md)** [链接](target.md "说明") ![图片](a.png)',
    '重复 **相同** 和 **相同** 结束',
    '普通文字',
    '| 左 | 右 |\n|-------|-------|\n| 值 | **表格** |',
  ].join('\n\n') + '\n'
fs.writeFileSync(doc, md)
fs.writeFileSync(path.join(dir, 'target.md'), '# target')
fs.copyFileSync('src/ui/icon.ico', path.join(dir, 'a.png'))
;(async () => {
  const app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(dir, 'profile'),
      doc,
    ],
  })
  try {
    const p = await app.firstWindow(),
      errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.stack)
    })
    p.setDefaultTimeout(5000)
    await p.waitForFunction(
      () =>
        typeof loaded !== 'undefined' &&
        loaded &&
        current?.body?.querySelector('.katex'),
    )
    const body = p.locator('.vditor:visible .vditor-wysiwyg .vditor-reset')
    const field = p.locator('.inkInline .inlineSource')
    const key = (k) => p.keyboard.press(k)
    const raw = () => p.evaluate(() => documentValue(current))
    const caret = () => p.evaluate(() => current.inline?.caret()?.head)
    const undo = () =>
      p.evaluate(() => current.editor.vditor.undo.wysiwyg.undoStack.length)
    await p.waitForFunction(
      () => current.editor.vditor.undo.wysiwyg.undoStack.length > 0,
    )
    const count = await undo()
    const a = body.locator('strong').first()
    for (const [fraction, offset] of [
      [0.2, 2],
      [0.8, 3],
    ]) {
      const b = await a.boundingBox()
      await p.mouse.click(b.x + b.width * fraction, b.y + b.height / 2)
      assert.equal(await field.textContent(), '**A**')
      assert.equal(await caret(), offset)
      await key('Escape')
    }
    await p.evaluate(() =>
      getSelection().collapse(current.body.firstChild.firstChild, 2),
    )
    for (const expect of [2, 3, undefined, 1, 2, undefined]) {
      await key('ArrowRight')
      assert.equal(await caret(), expect)
    }
    await key('ArrowLeft')
    assert.equal(await caret(), 2)
    await key('Escape')
    for (const [sel, source] of [
      ['strong[data-marker="__"]', '__粗体__'],
      ['em[data-marker="_"]', '_斜体_'],
      ['s', '~~删除~~'],
      ['mark', '==高亮=='],
      ['sub', '~2~'],
      ['sup', '^2^'],
      ['code[data-marker]', '`code`'],
      ['.katex', '$A$'],
      ['strong a', '**[嵌套](target.md)**'],
      ['a[title]', '[链接](target.md "说明")'],
      ['img', '![图片](a.png)'],
      ['td strong', '**表格**'],
    ]) {
      await body.locator(sel).first().click()
      assert.equal(await field.textContent(), source, sel)
      assert.equal(await raw(), md)
      await key('Escape')
    }
    assert.equal(await undo(), count)
    assert.equal(await p.evaluate(() => current.dirty), false)
    const b = await body.locator('s').boundingBox()
    await p.mouse.move(b.x + 1, b.y + b.height / 2)
    await p.mouse.down()
    await p.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 6 })
    await p.mouse.up()
    assert.equal(await field.count(), 0)
    assert(await p.evaluate(() => !getSelection().isCollapsed))
    await body.locator('strong').filter({ hasText: '相同' }).last().click()
    await field.fill('**改后**')
    const changed = md.replace('**相同** 结束', '**改后** 结束')
    assert.equal(await raw(), changed)
    await key('Escape')
    assert.equal(await raw(), changed)
    await key('Control+z')
    await p.waitForFunction(() => !current.dirty)
    assert.equal(await raw(), md)
    await key('Control+y')
    await p.waitForFunction(() => current.dirty)
    assert.equal(await raw(), changed)
    await body.locator('s').click()
    await field.fill('~~不完整')
    await key('Control+s')
    await p.waitForFunction(() => !current.dirty && !current.saving)
    assert.equal(
      fs.readFileSync(doc, 'utf8'),
      changed.replace('~~删除~~', '~~不完整'),
    )
    await body.locator('a[title]').click()
    await field.fill('[链接](tar')
    await p.waitForSelector('.linkComplete button')
    await p.locator('.linkComplete button').first().click()
    assert.equal(await field.textContent(), '[链接](target.md)')
    await p.click('#sourceMode')
    assert.equal(await field.count(), 0)
    assert((await raw()).includes('[链接](target.md)'))
    await p.click('#editMode')
    const plain = body.getByText('普通文字', { exact: true })
    await plain.click()
    await key('End')
    await p.keyboard.insertText('前文')
    await a.click()
    await p.waitForFunction(
      () =>
        current.inline?.pendingUndo ||
        current.editor.vditor.undo.wysiwyg.lastText.includes('前文'),
    )
    assert.equal(
      await p.evaluate(() =>
        current.editor.vditor.undo.wysiwyg.lastText.includes('inkInline'),
      ),
      false,
    )
    await p.keyboard.insertText('内')
    assert((await raw()).includes('内A') || (await raw()).includes('A内'))
    await key('Escape')
    await key('Control+z')
    await p.waitForFunction(
      () =>
        documentValue(current).includes('**A**') &&
        documentValue(current).includes('前文'),
    )
    assert.equal(await field.count(), 0)
    await body.locator('mark').click()
    await field.evaluate((n) =>
      n.dispatchEvent(
        new CompositionEvent('compositionstart', { bubbles: true }),
      ),
    )
    await field.evaluate((n) =>
      n.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          isComposing: true,
        }),
      ),
    )
    assert.equal(await field.count(), 1)
    assert(await p.evaluate(() => current.composing))
    await field.evaluate((n) =>
      n.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true }),
      ),
    )
    await key('Escape')
    await p.click('#autosave')
    await a.click()
    await field.fill('**自动保存**')
    await p.waitForFunction(
      () => current.savedText.includes('**自动保存**') && !current.saving,
    )
    assert.equal(await field.count(), 1)
    assert.equal(fs.readFileSync(doc, 'utf8'), await raw())
    await key('Escape')
    assert.equal(await p.evaluate(() => current.dirty), false)
    assert.deepEqual(errors, [])
    console.log(
      'PASS inline Markdown caret, selection, source preservation, undo, save and completion',
    )
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
