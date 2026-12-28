const waitForResult = require('./wait-for-result.cjs')
const fs = require('node:fs'),
  path = require('node:path'),
  { _electron } = require('playwright-core'),
  assert = require('node:assert/strict')
;(async () => {
  const root = require('../scripts/dev-temp.cjs')('ink-work-'),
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
    const originalSize = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0],
        size = win.getSize()
      win.setSize(720, 540)
      return size
    })
    await p.waitForFunction(() => innerWidth <= 720)
    assert.deepEqual(
      await p
        .locator('header [role=group]')
        .evaluateAll((groups) =>
          groups.map((group) =>
            [...group.querySelectorAll('button')].map((b) => b.id),
          ),
        ),
      [
        ['editMode', 'splitMode', 'sourceMode', 'mode'],
        ['star', 'compare', 'exportDoc'],
        ['format', 'search', 'aiToggle'],
        ['settings'],
        ['full', 'pin', 'min', 'max', 'close'],
      ],
    )
    assert.ok(
      await p.evaluate(
        () =>
          $('#close').getBoundingClientRect().right <= innerWidth &&
          $('#title').offsetWidth > 0,
      ),
    )
    await app.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()[0].setSize(...size),
      originalSize,
    )
    const btn = (text) =>
      p
        .locator('#studio button,#globalPanel button')
        .filter({ hasText: text })
        .first()
    const close = () => p.evaluate(() => studio.box.close())
    assert.equal(await p.locator('#studioOpen').count(), 0)
    await p.locator('nav button[title="所在目录"]').click()
    await app.evaluate(({ shell, dialog }, dir) => {
      global.revealed = []
      shell.showItemInFolder = (file) => global.revealed.push(file)
      shell.openPath = async (path) => {
        global.directory = path
        return ''
      }
      dialog.showOpenDialog = async () => ({ filePaths: [dir] })
    }, dir)
    await p.waitForSelector('#fileSearch')
    await p.dblclick('#directoryScope')
    assert.equal(await app.evaluate(() => global.directory), dir)
    await p.click('#directoryScope')
    await p.click('.directoryChoices [data-scope=open]')
    await p.waitForSelector('.fileResults .history')
    assert.equal(await p.locator('.fileResults button').count(), 1)
    await p.click('#directoryScope')
    await p.click('.directoryChoices [data-scope=custom]')
    await p.waitForSelector('.fileResults button[title$="other.txt"]')
    await p.keyboard.press('Control+d')
    await p.waitForSelector('#base:enabled')
    assert.equal(await p.inputValue('#base'), 'none')
    const ids = await p.evaluate(async () => {
      const text = documentValue(current)
      const snap = (value) => call('snapshot', current.path, value, '测试版本')
      return [
        await snap(text),
        await snap(text + ' '),
        await snap(text.replace(/\n/g, '\r\n')),
      ]
    })
    await p.click('#diffClose')
    await p.keyboard.press('Control+d')
    await p.waitForSelector('#base:enabled')
    for (const menu of ['#viewVersion', '#base']) {
      const values = await p
        .locator(menu + ' optgroup[label="手动创建"] option')
        .evaluateAll((opts) => opts.map((o) => o.value))
      assert.deepEqual(values, ids.slice().reverse())
      assert.deepEqual(
        await p
          .locator(menu + ' option:disabled')
          .evaluateAll((opts) => opts.map((o) => o.value)),
        [ids[2], ids[0]],
      )
    }
    await p.click('#diffClose')
    await p.evaluate(() =>
      studio.edit(
        current,
        documentValue(current),
        documentValue(current) + ' ',
      ),
    )
    await p.keyboard.press('Control+d')
    await p.waitForSelector('#base:enabled')
    assert.deepEqual(
      await p
        .locator('#base optgroup[label="手动创建"] option:enabled')
        .evaluateAll((opts) => opts.map((o) => o.value)),
      [ids[2], ids[0]],
    )
    await p.click('#diffClose')
    await p.evaluate(() =>
      studio.edit(
        current,
        documentValue(current),
        documentValue(current).slice(0, -1),
      ),
    )
    await p.evaluate(() => setMode(current, 'edit'))
    await app.evaluate(({ Menu }) => {
      const popup = Menu.prototype.popup
      Menu.prototype.popup = function () {
        Menu.prototype.popup = popup
        global.formats = this.items.some((i) => i.label === '导出')
        this.items.find((i) => i.label === '检查失效链接').click()
      }
    })
    await p.evaluate(() =>
      current.body.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
      ),
    )
    await p.getByText(/2 个本地目标 · 1 处失效/).waitFor()
    await close()
    assert.equal(await app.evaluate(() => global.formats), false)
    await p.click('#exportDoc')
    assert.deepEqual(
      await p.locator('#exportChoices button').allTextContents(),
      ['Word', 'PDF', 'HTML', 'PNG'],
    )
    await p.keyboard.press('Escape')
    await p.click('#outlineToggle')
    await p.click('#outlineTools .batchHeadings')
    assert.equal(await p.locator('dialog[open]').count(), 0)
    await p.check('.headingItem input')
    await p.getByText('降低一级', { exact: true }).click()
    assert.ok(await p.isChecked('.headingItem input'))
    await p.locator('#outlineTools').getByText('完成', { exact: true }).click()
    assert.equal(await p.evaluate(() => documentValue(current)), '#' + source)
    await p.click('#search')
    assert.equal(await p.inputValue('#findScope'), 'current')
    assert.equal(await p.locator('#globalFind').count(), 0)
    await p.click('#toggleRules')
    await p.fill('#ignorePatterns', 'other.txt')
    await p.waitForSelector('#rulesStatus:has-text("已保存")')
    await p.click('#toggleRules')
    await p.fill('#query', 'first')
    await p.selectOption('#findScope', 'open')
    await p.getByText('0 个文件 · 0 处', { exact: true }).waitFor()
    await p.selectOption('#findScope', 'choose')
    await p.waitForFunction(() => findScope.value === 'custom')
    assert.equal(await p.getAttribute('#findScope', 'title'), dir)
    await p.getByText('0 个文件 · 0 处', { exact: true }).waitFor()
    await p.click('#toggleRules')
    assert.equal(await p.inputValue('#ignorePatterns'), 'other.txt')
    await p.fill('#ignorePatterns', '')
    await p.waitForSelector('#globalPanel details')
    await p.click('#toggleRules')
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true })
    })
    await p.selectOption('#findScope', 'choose')
    await p.waitForFunction(() => findScope.value === 'custom')
    assert.ok(await p.isVisible('#globalPanel details'))
    await p.keyboard.press('Escape')
    await p.keyboard.press('Control+f')
    assert.equal(await p.inputValue('#findScope'), 'current')
    await p.keyboard.press('Control+Shift+h')
    assert.equal(await p.inputValue('#findScope'), 'folder')
    await p.waitForSelector('#globalPanel details')
    assert.equal(
      await p.locator('#globalPanel input[type=checkbox]').count(),
      0,
    )
    await p.fill('#replacement', 'changed')
    await p.waitForSelector('#globalPanel .primary')
    await p.fill('#replacement', '')
    await p.waitForSelector('#globalPanel details')
    assert.equal(await p.locator('#globalPanel .primary').count(), 0)
    await p.fill('#replacement', 'changed')
    const globalRect = await p.locator('#query').boundingBox()
    await p.selectOption('#findScope', 'current')
    assert.deepEqual(await p.locator('#query').boundingBox(), globalRect)
    assert.equal(await p.inputValue('#query'), 'first')
    await p.selectOption('#findScope', 'folder')
    assert.equal(await p.inputValue('#replacement'), 'changed')
    await p.getByText('1 个文件 · 1 处', { exact: true }).waitFor()
    const hit = p.locator('#globalPanel input[type=checkbox]').last()
    await hit.uncheck()
    await p.keyboard.press('Control+Shift+h')
    assert.equal(await hit.isChecked(), false)
    await hit.check()
    await p.click('#next')
    assert.equal(await p.innerText('#matches'), '1 / 1')
    p.on('dialog', (d) => d.accept())
    assert.ok(
      await p.evaluate(() => findBar.scrollWidth <= findBar.clientWidth),
    )
    await p.locator('nav button[title="所在目录"]').click()
    await p.fill('#fileSearch', 'other')
    await p.waitForSelector('.fileResults .history')
    await btn('替换勾选项').click()
    await p.waitForFunction(() => findBar.hidden)
    assert.equal(fs.readFileSync(other, 'utf8'), '\ufeffchanged\r\nsecond\r\n')
    assert.equal(fs.readFileSync(ignored, 'utf8'), 'first')
    await p.keyboard.press('Control+Shift+h')
    await btn('撤销上次').click()
    await p.waitForFunction(() => findBar.hidden)
    assert.equal(fs.readFileSync(other, 'utf8'), '\ufefffirst\r\nsecond\r\n')
    await p.waitForTimeout(80)
    // Inject a changed tab between the disk commit and the final buffer check.
    fs.writeFileSync(other, '测试标题')
    await p.keyboard.press('Control+Shift+h')
    await p.selectOption('#findScope', 'folder')
    await p.fill('#query', '测试标题')
    await p.fill('#replacement', '覆盖')
    await p.getByText(/2 个文件 · 3 处/).waitFor()
    await p.evaluate(() => {
      const original = studio.edit
      studio.edit = () => {
        studio.edit = original
        throw Error('模拟标签变化')
      }
    })
    await btn('替换勾选项').click()
    await p.waitForFunction(
      () => !globalBusy && $('#toast').textContent.includes('已回滚'),
    )
    assert.equal(fs.readFileSync(other, 'utf8'), '测试标题')
    assert.equal(await p.evaluate(() => documentValue(current)), '#' + source)
    await p.evaluate(() => hideFind())
    fs.writeFileSync(other, '\ufefffirst\r\nsecond\r\n')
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
    await p.waitForSelector('#fileSearch:focus')
    await p.fill('#fileSearch', 'oth')
    await p.waitForSelector('.fileResults button[title$="other.txt"]')
    await p.locator('nav button').first().click()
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
    const photo = path.join(dir, 'photo.png')
    fs.writeFileSync(
      photo,
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAwMCAO+aS9kAAAAASUVORK5CYII=',
        'base64',
      ),
    )
    const previous = await p.evaluate(() => documentValue(current))
    await p.evaluate(() => {
      const text = documentValue(current)
      studio.edit(current, text, text + '\n\n![照片](photo.png)')
      return author.links(true)
    })
    await btn('整理到资源目录').click()
    await p.waitForFunction(() => !studio.box.open)
    const dest = await p.evaluate(
      () =>
        author.destinations(documentValue(current)).find((i) => i.image).href,
    )
    assert.match(dest, /^assets\//)
    assert.deepEqual(
      fs.readFileSync(path.join(dir, decodeURIComponent(dest))),
      fs.readFileSync(photo),
    )
    await p.evaluate(
      (text) => studio.edit(current, documentValue(current), text),
      previous,
    )
    const html = await p.evaluate(async () =>
      publishDocument.render(
        current,
        documentValue(current) + '\n\n|项目|数量|\n|---|---|\n|测试|2|',
      ),
    )
    assert.match(html, /class="katex"/)
    assert.match(html, /<svg/)
    for (const fmt of ['html', 'pdf', 'png', 'docx']) {
      const dest = path.join(root, 'export.' + fmt)
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ filePath })
      }, dest)
      await p.evaluate(
        ([fmt, html]) => call('exportDoc', fmt, 'a.md', html, '正文'),
        [fmt, html],
      )
      assert.ok(fs.statSync(dest).size > 1000)
      assert.equal(await app.evaluate(() => global.revealed.at(-1)), dest)
      if (fmt === 'docx') {
        const zip = await require('unzipper').Open.file(dest)
        const xml = (
          await zip.files.find((f) => f.path === 'word/document.xml').buffer()
        ).toString()
        assert.match(xml, /测试标题/)
        assert.match(xml, /Heading2/)
        assert.match(xml, /<w:tbl>/)
        assert.ok(
          zip.files.filter((f) => /^word\/media\/.+/.test(f.path)).length >= 2,
        )
      }
    }
    await app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async () => ({ canceled: true })
    })
    await p.evaluate(() => call('exportDoc', 'html', 'cancel.md', 'cancel'))
    assert.equal(await app.evaluate(() => global.revealed.length), 4)
    await waitForResult(p, async () => {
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
        Number(document.querySelector('#versionSettings').dataset.pending),
    )
    await again.click('#settings')
    assert.equal(await again.innerText('#versionPrefs'), '本地备份')
    const diagnostics = again
      .locator('#settingsNav button')
      .filter({ hasText: '运行诊断' })
    await diagnostics.click()
    await again.waitForSelector(
      '#settingsNav [aria-current=true]:has-text("运行诊断")',
    )
    await again.click('#diagnosticFields button:has-text("查看诊断")')
    await again.waitForSelector('#diagnosticFields pre:has-text("工作集")')
    assert.equal(
      await again.locator('#versionFields button:has-text("诊断")').count(),
      0,
    )
    await again.click('#versionPrefs')
    await again.waitForSelector('#versionPrefs[aria-current=true]')
    assert.equal(await again.locator('dialog[open]').count(), 1)

    await again.getByRole('button', { name: '恢复', exact: true }).click()
    await again.waitForFunction(
      () =>
        !document.querySelector('#prefs').open &&
        current.dirty &&
        !current.path,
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
    await again.keyboard.press('Control+d')
    await again.waitForSelector('#base:enabled')
    assert.ok(await again.locator('#base optgroup[label="手动创建"]').count())
    const local = await again
      .locator('#viewVersion optgroup[label="手动创建"] option')
      .first()
      .getAttribute('value')
    await again.selectOption('#viewVersion', local)
    await again.waitForSelector('#reviewSurface article')
    assert.equal(
      await again.evaluate(() => documentValue(current)),
      '改动' + before,
    )
    assert.ok(
      await again
        .locator('#base option:checked')
        .evaluate((o) => o.value === 'none'),
    )
    assert.deepEqual(
      await again
        .locator('#base option:disabled')
        .evaluateAll((opts) => opts.map((o) => o.value)),
      [local],
    )
    await again.selectOption('#viewVersion', 'disk')
    await again.waitForSelector('#viewVersion:enabled')
    assert.equal(await again.inputValue('#base'), 'none')
    again.on('dialog', (d) => d.accept())
    await app.evaluate(({ Menu }) => {
      const popup = Menu.prototype.popup
      Menu.prototype.popup = function ({ callback }) {
        Menu.prototype.popup = popup
        global.hasRestore = this.items.some((i) => i.label.includes('恢复'))
        callback()
      }
    })
    await again.locator('#reviewSurface article').click({ button: 'right' })
    assert.equal(await app.evaluate(() => global.hasRestore), false)
    await again.selectOption('#viewVersion', 'latest')
    await again.waitForSelector('#base:enabled')
    assert.ok(await again.locator('#base option[value=disk]').isEnabled())
    await again.selectOption('#base', 'disk')
    await again.click('#reviewSplit:enabled')
    await again.click('.restoreHunk')
    await again.waitForFunction(
      () => !current.review.busy && !current.review.different,
    )
    await again.click('#diffClose')
    await again.click('#restoreConfirm .confirm')
    await again.waitForFunction(() => !current.review)
    assert.equal(await again.evaluate(() => documentValue(current)), before)
    assert.equal(fs.readFileSync(file, 'utf8'), source)
    await again.evaluate(() => {
      const text = documentValue(current)
      studio.edit(current, text, text.replace('测试标题', '临时标题'))
    })
    await again.keyboard.press('Control+d')
    await again.waitForSelector('#base:enabled')
    await again.selectOption('#base', 'disk')
    await again.waitForSelector('#annotations button')
    await again.keyboard.press('F7')
    await again.click('#note .restorePart')
    await again.waitForSelector('#base:enabled')
    await again.click('#diffClose')
    await again.click('#restoreConfirm .confirm')
    await again.waitForFunction(
      (text) => documentValue(current) === text,
      before,
    )
    assert.equal(fs.readFileSync(file, 'utf8'), source)
    const demo = path.join(root, 'versions.txt')
    fs.writeFileSync(demo, 'A')
    await again.evaluate((p) => openFiles([p]), demo)
    const list = () =>
      again.evaluate(() =>
        call('snapshots', current.path, documentValue(current)),
      )
    async function createLocal(description, button = false) {
      if (button) await again.click('#reviewCreate')
      else await again.keyboard.press('Control+Shift+d')
      await again.fill('#versionName input', description)
      await again.keyboard.press('Enter')
      await again.waitForSelector('#versionName', { state: 'hidden' })
      await again.waitForFunction(
        () => $('#toast').textContent === '已创建本地版本',
      )
      await again.evaluate(() => ($('#toast').textContent = ''))
      assert.equal((await list())[0].description, description)
    }
    const markdown = path.join(root, 'snapshot-modes.md')
    const raw = '# 版本\r\n\r\n**A**\r\n'
    fs.writeFileSync(markdown, raw)
    await again.evaluate((p) => openFiles([p]), markdown)
    for (const mode of ['reading', 'edit', 'split', 'source']) {
      await again.evaluate((m) => setMode(current, m), mode)
      await createLocal(mode)
      assert.equal(await again.evaluate(() => current.mode), mode)
      const rows = await list()
      assert.equal(rows.length, 1)
      assert.equal(
        await again.evaluate((id) => call('versionText', id), rows[0].id),
        raw.replaceAll('\r\n', '\n'),
      )
    }
    assert.equal(fs.readFileSync(markdown, 'utf8'), raw)
    await again.evaluate((p) => openFiles([p]), demo)
    await createLocal('第一版')
    const first = (await list())[0]
    await createLocal('更新说明')
    const updated = await list()
    assert.equal(updated.length, 1)
    assert.ok(updated[0].time > first.time)
    await again.evaluate(() => studio.edit(current, 'A', 'B'))
    await again.keyboard.press('Control+Shift+d')
    await again.waitForFunction(() => $('#toast').textContent.includes('请先保存修改'))
    assert.equal((await list()).length, 1)
    assert.equal(fs.readFileSync(demo, 'utf8'), 'A')
    await again.evaluate(() => save())
    await again.keyboard.press('Control+d')
    await again.waitForSelector('#viewVersion:enabled')
    await again.selectOption('#viewVersion', updated[0].id)
    await again.waitForSelector('#viewVersion:enabled')
    await createLocal('第二版', true)
    const second = (await list())[0].id
    assert.equal(await again.evaluate((id) => call('versionText', id), second), 'B')
    assert.equal(await again.inputValue('#viewVersion'), updated[0].id)
    assert.ok(await again.isDisabled('#base option[value="' + second + '"]'))
    await again.selectOption('#viewVersion', 'latest')
    await again.waitForSelector('#base:enabled')
    await again.selectOption('#base', updated[0].id)
    await again.click('#reviewSplit:enabled')
    await createLocal('第二版')
    assert.ok(await again.isChecked('#reviewSplit'))
    assert.equal(await again.inputValue('#base'), updated[0].id)
    assert.equal(await again.locator('#base option:disabled').count(), 1)
    await again.click('#diffClose')
    await again.waitForSelector('#comparison', { state: 'hidden' })
    await again.evaluate(async () => {
      studio.edit(current, 'B', 'C')
      await save()
    })
    assert.equal((await list()).length, 2)
    await again.keyboard.press('Control+d')
    await again.waitForSelector('#base:enabled')
    await again.click('#base')
    await again
      .locator('#versionChoices button')
      .filter({ hasText: '更新说明' })
      .click()
    await again.click('#reviewSplit:enabled')
    await again.click('.restoreHunk')
    await again.waitForSelector('#undoPart:enabled')
    await again.click('#reviewCreate')
    await again.waitForFunction(() => $('#toast').textContent.includes('撤销恢复'))
    assert.equal((await list()).length, 2)
    assert.equal(await again.evaluate(() => reviewText(current)), 'A')
    await again.keyboard.press('Control+w')
    await again.waitForSelector('#restoreConfirm[open]')
    await again.keyboard.press('Escape')
    await again.waitForFunction(
      () => !current.closing && pendingRestore(current),
    )
    await again.selectOption('#base', (await list())[0].id)
    await again.click('.restoreHunk')
    await again.waitForSelector('#restoreConfirm[open]')
    assert.match(await again.innerText('#confirmTitle'), /上一版本/)
    await again.keyboard.press('Escape')
    assert.equal(await again.evaluate(() => reviewText(current)), 'A')
    await again.click('.restoreHunk')
    await again.click('#restoreConfirm .confirm')
    await again.waitForFunction(
      () => current.batch?.text === 'B' && !current.review.busy,
    )
    assert.equal(fs.readFileSync(demo, 'utf8'), 'C')
    await again.keyboard.press('Control+s')
    await again.waitForSelector('#restoreConfirm[open]')
    assert.match(await again.innerText('#restoreConfirm'), /已保留在本地版本/)
    await again.click('#restoreConfirm .confirm')
    await again.waitForFunction(
      () => !current.saving && !current.batch && !current.review.busy,
    )
    assert.equal(fs.readFileSync(demo, 'utf8'), 'B')
    assert.equal((await list()).length, 2)
    await again.keyboard.press('Control+d')
    await again.waitForFunction(
      () => current.mode === 'source' && !current.review,
    )
    await again.evaluate(() => {
      studio.backupPolicy({ enabled: true, minutes: 0.005 })
      setAuto(true)
      studio.edit(current, 'B', 'D')
    })
    // Saving and creating a snapshot run on independent timers.
    await again.waitForFunction(() => !current.dirty && !current.saving)
    assert.equal(fs.readFileSync(demo, 'utf8'), 'D')
    await waitForResult(
      again,
      async () => {
        const rows = await call(
          'snapshots',
          current.path,
          documentValue(current),
        )
        return rows.length >= 3
      },
      null,
      { polling: 100 },
    )
    const afterBackup = await list()
    assert.equal(afterBackup[0].manual, false)
    assert.equal(afterBackup.length, 3)
    await again.keyboard.press('Control+d')
    await again.click('#base:enabled')
    const menu = again.locator('#versionChoices')
    assert.equal(await menu.locator('.deleteVersion').count(), 3)
    assert.equal(await menu.getByText('保留', { exact: true }).count(), 1)
    const autoRow = menu.locator('.versionRow:has(.auto)')
    assert.equal(
      await autoRow.locator('.versionOption').getAttribute('aria-disabled'),
      'true',
    )
    await autoRow.click({ button: 'right' })
    assert.equal(await again.locator('#manageVersion').count(), 0)
    await autoRow.getByText('保留', { exact: true }).click()
    await again.fill('#versionName input', '固定备份')
    await again.keyboard.press('Enter')
    await again.waitForFunction(
      () =>
        !current.review.busy &&
        current.review.options.some((row) => row[1].includes('固定备份')),
    )
    assert.equal((await list())[0].manual, true)
    assert.equal(await again.inputValue('#base'), 'none')
    await again.click('#viewVersion')
    assert.equal(await menu.getByText('保留', { exact: true }).count(), 0)
    await menu
      .locator('.versionRow:has-text("固定备份") .deleteVersion')
      .click()
    await again.waitForFunction(
      () =>
        !current.review.busy &&
        !current.review.options.some((row) => row[1].includes('固定备份')),
    )
    assert.equal((await list()).length, 2)
    assert.equal(await again.inputValue('#viewVersion'), 'latest')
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
