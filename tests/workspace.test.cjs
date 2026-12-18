const fs = require('node:fs'),
  path = require('node:path'),
  { _electron } = require('playwright-core'),
  assert = require('node:assert/strict')
;(async () => {
  const root = fs.mkdtempSync(
      path.join(require('node:os').tmpdir(), 'ink-work-'),
    ),
    dir = path.join(root, 'docs')
  fs.mkdirSync(dir)
  const file = path.join(dir, '文章.md'),
    other = path.join(dir, 'other.txt'),
    ignored = path.join(dir, 'secret.txt')
  const source =
    '# 测试标题\n\n__原样__ 检查 [内部](#测试标题) [错误](missing.md)\n\n$$\nx^2\n$$\n\n```mermaid\nflowchart LR\nA-->B\n```\n'
  fs.writeFileSync(file, source)
  fs.writeFileSync(other, '\ufefffirst\r\nsecond\r\n')
  fs.writeFileSync(ignored, 'first')
  fs.writeFileSync(path.join(dir, '.gitignore'), 'secret.txt\n')
  const start = () =>
    _electron.launch({
      executablePath: process.env.INK_BIN || require('electron'),
      args: [
        ...(process.env.INK_BIN ? [] : ['.']),
        '--user-data-dir=' + path.join(root, 'data'),
        file,
      ],
    })
  let app = await start()
  try {
    const p = await app.firstWindow(),
      errors = []
    p.on('pageerror', (e) => {
      console.error(e)
      errors.push(e.message)
    })
    p.setDefaultTimeout(10000)
    await p.waitForFunction(
      () => typeof loaded !== 'undefined' && loaded && current.editor,
    )
    await p.evaluate(() => {
      cfg.auto = false
    })
    const btn = (text) =>
      p.locator('#studio button').filter({ hasText: text }).first()
    const open = async (label) => {
      await p.click('#studioOpen')
      await btn(label).click()
    }
    const close = () => p.evaluate(() => studio.box.close())
    await open('本地版本与恢复')
    await btn('创建版本').click()
    await p.waitForFunction(
      () => document.querySelector('#studio select')?.options.length === 3,
    )
    await close()
    await open('检查失效链接')
    await p.getByText(/2 个本地目标 · 1 处失效/).waitFor()
    await close()
    await open('批量调整标题')
    await btn('降低一级').click()
    assert.equal(await p.evaluate(() => documentValue(current)), '#' + source)
    await p.keyboard.press('Control+Shift+h')
    await p.getByPlaceholder('查找内容', { exact: true }).fill('first')
    await p.getByPlaceholder('替换为（可留空）').fill('changed')
    await p.getByText('1 个文件 · 1 处', { exact: true }).waitFor()
    p.on('dialog', (d) => d.accept())
    await btn('替换勾选项').click()
    await p.waitForFunction(() => !studio.box.open)
    assert.equal(fs.readFileSync(other, 'utf8'), '\ufeffchanged\r\nsecond\r\n')
    assert.equal(fs.readFileSync(ignored, 'utf8'), 'first')
    await p.keyboard.press('Control+Shift+h')
    await btn('撤销上次').click()
    await p.waitForFunction(() => !studio.box.open)
    assert.equal(fs.readFileSync(other, 'utf8'), '\ufefffirst\r\nsecond\r\n')
    await p.waitForTimeout(80)
    const stale = await p.evaluate(() =>
      call('searchFiles', {
        scope: 'folder',
        file: current.path,
        docs: [],
        term: 'first',
        replace: 'next',
      }),
    )
    fs.writeFileSync(other, 'external')
    await assert.rejects(
      p.evaluate((id) => call('applyBatch', id, [[0, [0]]]), stale.id),
      /已变更/,
    )
    assert.equal(fs.readFileSync(other, 'utf8'), 'external')
    await p.keyboard.press('Control+p')
    await p.getByPlaceholder('输入文件名或路径').fill('oth')
    await btn('other.txt').waitFor()
    await close()
    await p.evaluate(() => {
      setMode(current, 'source')
      current.sourceView.goto(1)
    })
    await p.keyboard.press('Control+End')
    await p.keyboard.insertText(' [测试](#')
    await p.waitForSelector('.linkComplete button')
    await p.keyboard.press('Enter')
    assert.ok(
      (await p.evaluate(() => documentValue(current))).includes(
        '[测试](#测试标题)',
      ),
    )
    const assets = await p.evaluate(async () => {
      const save = () =>
        call('saveAsset', current.path, 'png', new Uint8Array([1, 2, 3]))
      return [await save(), await save(), await call('assets', current.path)]
    })
    assert.equal(assets[0], assets[1])
    assert.equal(assets[2].length, 1)
    const html = await p.evaluate(async () =>
      publishDocument.render(current, documentValue(current)),
    )
    assert.match(html, /class="katex"/)
    assert.match(html, /<svg/)
    for (const fmt of ['html', 'pdf', 'png', 'copy']) {
      const dest = path.join(root, 'export.' + fmt)
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ filePath })
      }, dest)
      await p.evaluate(
        ([fmt, html]) => call('exportDoc', fmt, 'a.md', html, '正文'),
        [fmt, html],
      )
      if (fmt === 'copy')
        assert.match(
          await app.evaluate(async ({ clipboard }) =>
            (await (await clipboard.read())[0].getType('text/html')).text(),
          ),
          /katex/,
        )
      else assert.ok(fs.statSync(dest).size > 1000)
    }
    await p.waitForFunction(async () => {
      const records = await call('recoveries', true)
      return records.length === 1 && records[0].text === documentValue(current)
    })
    assert.equal(fs.readFileSync(file, 'utf8'), source)
    assert.deepEqual(errors, [])
    // Simulate a process interruption without going through the app's quit flow.
    const saved = await p.evaluate(() => documentValue(current))
    const closed = app.waitForEvent('close')
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await closed
    app = await start()
    const again = await app.firstWindow()
    again.setDefaultTimeout(10000)
    await again.waitForFunction(
      () =>
        typeof loaded !== 'undefined' &&
        loaded &&
        studio.actions.some(([label]) => label === '恢复草稿'),
    )
    await again.click('#studioOpen')
    await again.getByRole('button', { name: '恢复草稿', exact: true }).click()
    await again.getByRole('button', { name: '恢复', exact: true }).click()
    await again.waitForFunction(
      () => !studio.box.open && current.dirty && !current.path,
    )
    assert.equal(await again.evaluate(() => documentValue(current)), saved)
    assert.equal(fs.readFileSync(file, 'utf8'), source)
    await again.evaluate(() => activate(tabs.find((t) => t.path)))
    const before = await again.evaluate(() => documentValue(current))
    await again.evaluate(() =>
      studio.edit(
        current,
        documentValue(current),
        '改动' + documentValue(current),
      ),
    )
    await again.click('#studioOpen')
    await again.getByRole('button', { name: '本地版本与恢复' }).click()
    await again.locator('#studio select').first().selectOption('disk')
    again.on('dialog', (d) => d.accept())
    await again.getByRole('button', { name: '恢复此处' }).first().click()
    await again.waitForFunction(() => !studio.box.open)
    assert.equal(await again.evaluate(() => documentValue(current)), before)
    assert.equal(fs.readFileSync(file, 'utf8'), source)
    console.log(
      'PASS versions, recovery, headings, links, workspace search, ignore, batch undo, conflicts, image deduplication and exports',
    )
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
