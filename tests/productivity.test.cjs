const waitForResult = require('./wait-for-result.cjs')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { _electron } = require('playwright-core')
;(async () => {
  const root = require('../scripts/dev-temp.cjs')('ink-productivity-')
  const file = path.join(root, 'sample.md'),
    txt = path.join(root, 'other.txt')
  fs.writeFileSync(
    file,
    '# Alpha\n\nfirst\n\n## Beta\n\nsecond\n\n' + '~~~js\nlet num = 1\n~~~\n',
  )
  fs.writeFileSync(txt, 'first first\n\nleft\nlast\n')
  const app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(root, 'data'),
      file,
    ],
  })
  try {
    const p = await app.firstWindow(),
      errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e)
    })
    p.setDefaultTimeout(8000)
    await p.waitForFunction(
      () => typeof loaded !== 'undefined' && loaded && current.editor,
    )

    await p.keyboard.press('F1')
    await p.waitForSelector('#operationGuide:visible')
    assert.equal(await p.locator('#guideNav button').count(), 8)
    if (process.env.INK_SCREENSHOTS)
      await p
        .locator('#operationGuide')
        .screenshot({ path: 'dist/temp/guide-preview.png' })
    await p.click('[data-topic=math] button.guideLink')
    await p.waitForSelector('#library:visible')
    assert(await p.isDisabled('#insertTemplate'))
    await p.click('#hideLibrary')
    await p.fill('#guideSearch', '撤回')
    assert(await p.isVisible('[data-topic=restore]'))
    await p.fill('#guideSearch', '批量修改')
    await p.click('[data-topic="next"] button.keyJump')
    await p.waitForSelector('#prefs:visible')
    const keyBox = p.locator('[data-action="next"] input')
    await keyBox.press('Control+j')
    assert.equal(await keyBox.inputValue(), 'Ctrl+J')
    if (process.env.INK_SCREENSHOTS)
      await p
        .locator('#prefs')
        .screenshot({ path: 'dist/temp/keys-preview.png' })
    await p.fill('#keySearch', 'ctrl+j')
    assert.equal(await p.locator('.keyRow:visible').count(), 1)
    await p.click('[data-action="next"] .keyHelp')
    await p.fill('#guideSearch', 'Ctrl+J')
    assert.equal(
      await p.innerText('[data-topic="next"] button.keyJump'),
      'Ctrl+J',
    )
    await p.click('#guideClose')
    await p.uncheck('#opt-tips')
    await p.click('#guideEntry')
    await p.waitForSelector('#operationGuide:visible')
    await p.click('[data-topic="backups"] .guideLink')
    await p.waitForFunction(
      () =>
        $('#versionSettings').getBoundingClientRect().top <
        $('#prefs').getBoundingClientRect().bottom,
    )
    await p.check('#opt-tips')
    await p.click('#done')
    assert.equal(await p.locator('nav button').count(), 5)
    await p.hover('#readingProgress')
    await p.waitForSelector('#inkHint:visible')
    assert.match(await p.innerText('#inkHint'), /当前章节 Alpha/)
    assert(await p.isHidden('#outlinePanel'))
    const previousWidth = await p.evaluate(() => {
      const old = cfg.width
      cfg.width = 320
      apply()
      return old
    })
    await p.waitForSelector('#outlineDock.room')
    const dock = p.locator('#outlineDock')
    const anchor = p.locator('#outlineToggle')
    const work = await p.locator('#work').boundingBox()
    const origin = await dock.boundingBox()
    assert.equal(origin.x, work.x + 4)
    assert.equal(origin.y, work.y + 8)
    await p.click('#format')
    await p.waitForFunction(() => {
      const bar = current.node
        .querySelector('.vditor-toolbar')
        .getBoundingClientRect()
      return (
        bar.height > 0 &&
        Math.abs(
          $('#outlineDock').getBoundingClientRect().top - bar.bottom - 8,
        ) < 1
      )
    })
    await p.click('#format')
    await p.waitForFunction(
      (y) => $('#outlineDock').getBoundingClientRect().top === y,
      origin.y,
    )
    const before = await anchor.boundingBox()
    const x = before.x + 15,
      y = before.y + 10
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x + 3, y + 4)
    await p.mouse.up()
    await p.waitForSelector('#outlinePanel:visible')
    await p.fill('#outlineSearch', 'beta')
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x + 130, work.y + work.height - 1, { steps: 6 })
    await p.waitForSelector('#outlineDock.dragging')
    assert(await p.isHidden('#outlinePanel'))
    const dragged = await anchor.boundingBox()
    assert.equal(dragged.x, before.x)
    await p.mouse.up()
    await p.waitForSelector('#outlineDock.above #outlinePanel:visible')
    assert.deepEqual(await anchor.boundingBox(), dragged)
    assert.equal(await p.inputValue('#outlineSearch'), 'beta')
    const up = await dock.boundingBox()
    assert.equal(up.y + up.height, work.y + work.height - 8)
    assert(up.y < dragged.y)
    await anchor.click({ button: 'right' })
    await p.click('#resetOutline')
    assert(await p.isVisible('#outlinePanel'))
    await p.fill('#outlineSearch', '')
    assert.deepEqual(await p.locator('#outlineToggle').boundingBox(), before)
    for (const id of ['#outlineSearch', '.batchHeadings']) {
      const box = await p.locator(id).boundingBox()
      assert(
        Math.abs(box.y + box.height / 2 - before.y - before.height / 2) < 1,
      )
    }
    await p.click('nav button[title="打开历史"]')
    await p.waitForSelector('#outlineToggle[aria-pressed=true]')
    assert(await p.isVisible('#outlinePanel'))
    assert(
      await p.evaluate(
        () =>
          $('#outlinePanel').getBoundingClientRect().right <=
          current.body.querySelector('h1').getBoundingClientRect().left,
      ),
    )
    await p.click('nav button[title="所在目录"]')
    await p.fill('#outlineSearch', 'beta')
    assert.equal(await p.locator('#outlineList .label').count(), 1)
    await p.click('#outlinePlacement')
    await p.waitForSelector('nav > #outlineToggle:first-child #readingProgress')
    assert.equal(await p.locator('nav button').count(), 6)
    const side = await p.evaluate(() => cfg.side)
    for (const width of [170, 340, side]) {
      await p.evaluate((value) => {
        cfg.side = value
        apply()
      }, width)
      const aligned = await p.evaluate(() => {
        const sidebar = $('aside')
        const dock = $('#outlineDock')
        const search = $('#outlineSearch').getBoundingClientRect()
        const list = $('#outlineList').getBoundingClientRect()
        const restore = $('#outlinePlacement').getBoundingClientRect()
        return (
          dock.offsetWidth === sidebar.clientWidth &&
          getComputedStyle(dock).boxShadow === 'none' &&
          search.left === list.left &&
          search.right === list.right &&
          restore.right <= list.right + 1
        )
      })
      assert(aligned, 'docked outline fits the sidebar at width ' + width)
    }
    assert.equal(await p.inputValue('#outlineSearch'), 'beta')
    await p.click('#splitMode')
    await p.waitForSelector('aside #outlinePanel:visible')
    await p.click('nav button[title="打开历史"]')
    assert(await p.isVisible('nav #readingProgress'))
    assert(await p.isHidden('#outlinePanel'))
    await p.click('#outlineToggle')
    assert.equal(await p.inputValue('#outlineSearch'), 'beta')
    await p.click('#outlineList > button')
    assert(await p.isVisible('aside #outlinePanel'))
    await p.click('#editMode')
    await p.click('#outlinePlacement')
    await p.waitForSelector('#work #outlinePanel:visible')
    assert.equal(await p.locator('nav button').count(), 5)
    assert.equal(await p.inputValue('#outlineSearch'), 'beta')
    await p.click('nav button[title="所在目录"]')
    await p.fill('#outlineSearch', '')
    assert.equal(
      await p
        .locator(
          '#outlineList .chapterAction, #outlineList button:has-text("全部")',
        )
        .count(),
      0,
    )
    await p.evaluate((width) => {
      cfg.width = width
      cfg.wide = true
      apply()
    }, previousWidth)
    await p.waitForSelector('#outlinePanel', { state: 'hidden' })
    await p.evaluate(() => {
      cfg.wide = false
      apply()
    })
    const bodyToggle = p.locator('.chapterAction').first()
    const original = await p.evaluate(() => documentValue(current))
    await bodyToggle.click()
    assert((await p.locator('.chapterHidden').count()) > 0)
    assert.equal(await p.locator('#outlineList .label').count(), 2)
    await bodyToggle.click()
    assert.equal(await p.locator('.chapterHidden').count(), 0)
    assert.equal(await p.evaluate(() => documentValue(current)), original)
    await p.click('#mode')
    await bodyToggle.click()
    assert.equal(await p.locator('#outlineList .label').count(), 2)
    await p.click('#outlineToggle')
    await p.click('#outlineTools .batchHeadings')
    await p.waitForSelector('.headingTools')
    assert.equal(await p.evaluate(() => current.mode), 'edit')
    await p.fill('#outlineSearch', 'beta')
    await p.check('.headingTools input')
    await p.click('.headingTools button:has-text("降低一级")')
    assert.equal(await p.innerText('.headingItem:visible small'), 'H3')
    await p.click('.headingTools button:has-text("提升一级")')
    await p.fill('#outlineSearch', '')
    assert.equal(await p.locator('.headingItem input:checked').count(), 1)
    await p.click('#outlineTools button:has-text("完成")')
    assert.equal(await p.evaluate(() => documentValue(current)), original)
    await p.click('#mode')
    if (await p.isHidden('#outlinePanel')) await p.click('#outlineToggle')
    await p.click('#outlineList button[title=Beta]')
    assert.equal(await p.locator('.chapterHidden').count(), 0)
    // Capture the main-process write without replacing the user's clipboard.
    await app.evaluate(({ clipboard }) => {
      const write = clipboard.writeText
      clipboard.writeText = (text) => {
        clipboard.writeText = write
        global.copiedBlock = text
      }
    })
    await p.click('.blockCopy')
    await p.waitForSelector('#toast:has-text("代码已复制")')
    assert.equal(
      (await app.evaluate(() => global.copiedBlock)).trim(),
      'let num = 1',
    )
    await p.click('#sourceMode')
    const chapter = p.locator('.cm-foldGutter span:visible').first()
    await chapter.click()
    await p.waitForSelector('.cm-foldPlaceholder')
    await chapter.click()
    assert.equal(await p.locator('.cm-foldPlaceholder').count(), 0)
    const pasteImage = () =>
      p.evaluate(() => {
        const dt = new DataTransfer()
        dt.items.add(
          new File([new Uint8Array([137, 80, 78, 71])], 'paste.png', {
            type: 'image/png',
          }),
        )
        current.pane.querySelector('.cm-content').dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          }),
        )
      })
    await pasteImage()
    await p.waitForFunction(() =>
      documentValue(current).includes('assets/sample/'),
    )
    assert.equal(fs.readdirSync(path.join(root, 'assets', 'sample')).length, 1)
    await p.click('#settings')
    assert.deepEqual(await p.locator('.settingsLabel').allTextContents(), [
      '常规',
      '外观与阅读',
      '编辑与管理',
      '智能辅助',
      '系统',
    ])
    assert.equal(
      await p.locator('#settingsNav button:has-text("搜索")').count(),
      0,
    )
    assert.equal(await p.locator('#windowOptions #opt-restore').count(), 1)
    assert.equal(await p.locator('#options #opt-auto').count(), 1)
    await p.fill('#settingsSearch', '智能辅助')
    assert.deepEqual(
      await p.locator('#settingsNav button:visible').allTextContents(),
      ['Agent 协作'],
    )
    await p.fill('#settingsSearch', 'AI 模型')
    assert.deepEqual(
      await p.locator('#settingsNav button:visible').allTextContents(),
      [],
    )
    await p.fill('#settingsSearch', '粘贴图片')
    assert.deepEqual(
      await p.locator('.settingsLabel:visible').allTextContents(),
      ['常规'],
    )
    assert.equal(
      await p.textContent('#settingsNav [aria-current=true]'),
      '文件与保存',
    )
    await p.fill('#pasteFolder', '图 片/{name}')
    await p.click('#done')
    await pasteImage()
    await p.waitForFunction(() =>
      documentValue(current).includes(encodeURIComponent('图 片') + '/sample/'),
    )
    await pasteImage()
    await p.waitForFunction(
      () =>
        documentValue(current).split(encodeURIComponent('图 片')).length === 3,
    )
    assert.equal(fs.readdirSync(path.join(root, '图 片', 'sample')).length, 1)
    const fixed = path.join(root, 'fixed #1')
    fs.mkdirSync(fixed)
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [dir],
      })
    }, fixed)
    await p.click('#settings')
    assert.equal(await p.inputValue('#pasteFolder'), '图 片/{name}')
    await p.selectOption('#pasteMode', 'fixed')
    await p.waitForFunction((dir) => cfg.pasteFolder === dir, fixed)
    await p.click('#done')
    await pasteImage()
    await p.waitForFunction(() =>
      documentValue(current).includes('fixed%20%231/'),
    )
    assert.equal(fs.readdirSync(fixed).length, 1)
    assert.equal(
      await p.evaluate(() =>
        call('saveAsset', current.path, 'png', [1], '../outside').then(
          () => false,
          () => true,
        ),
      ),
      true,
    )
    await p.evaluate((p) => openFiles([p]), txt)
    await p.keyboard.press('Alt+ArrowLeft')
    await p.waitForFunction((x) => current.path === x, file)
    await p.keyboard.press('Alt+ArrowRight')
    await p.waitForFunction((x) => current.path === x, txt)
    await p.keyboard.press('Control+Shift+p')
    await p.fill('.commandPalette input', '跳转到行')
    await p.keyboard.press('Enter')
    await p.fill('#studio input', '3')
    await p.keyboard.press('Enter')
    await p.waitForFunction(() => current.sourceView.cursorStats().line === 3)
    await p.keyboard.press('Control+w')
    await p.keyboard.press('Control+Shift+t')
    await p.waitForFunction(
      () => current.language && current.sourceView.cursorStats().line === 3,
    )
    await p.evaluate(() => {
      current.sourceView.focus()
      current.sourceView.restoreSelection({ anchor: 0, head: 5 })
    })
    await p.waitForSelector('#statusTip:has-text("加选下一个相同内容")')
    assert.match(await p.innerText('#statusTip'), /Ctrl\+J/)
    await p.click('#statusTip')
    await p.waitForSelector('#operationGuide:visible')
    await p.keyboard.press('Escape')
    await p.keyboard.press('Control+j')
    assert.equal(
      await p.evaluate(() => current.sourceView.cursorStats().chars),
      10,
    )
    await p.keyboard.insertText('new')
    assert.equal(
      await p.evaluate(() => documentValue(current)),
      'new new\n\nleft\nlast\n',
    )
    await p.click('#count')
    await p.waitForSelector('#studio:has-text("预计阅读")')
    await p.keyboard.press('Escape')
    await p.locator('.tab.selected').click({ button: 'right' })
    await p.click('#pinTab')
    assert.equal(await p.locator('.tab').first().getAttribute('title'), txt)
    await p.click('#star')
    await p.click('nav button[title="关注的文件"]')
    await p.locator('.history .remove').first().click()
    await p.fill('#studio input', '设计')
    await p.keyboard.press('Enter')
    assert.equal(await p.innerText('.bucketLabel'), '设计')
    await p.locator('nav button[title="所在目录"]').click()
    await p.click('.dirView')
    await p.waitForSelector('.fileResults .history')
    await p.locator('nav button[title="打开历史"]').click()
    await p.waitForSelector('.bucketLabel:has-text("今天")')
    const old = await p.evaluate(async () => {
      const file = current.path
      await call('snapshot', file, 'old backup', null)
      await call('snapshot', file, 'older backup', null)
      return call('snapshot', file, 'NEW    new\nright\nlast\n', '基准')
    })
    await p.keyboard.press('Control+d')
    await p.waitForSelector('#base:enabled')
    await p.selectOption('#base', old)
    await p.waitForSelector('#diffRail button')
    assert.equal(await p.locator('#ignoreOptions input:visible').count(), 3)
    for (const key of ['case', 'blank', 'space']) {
      await p.check('#ignoreOptions input[value=' + key + ']')
      await p.waitForFunction(() => !current.review.busy)
    }

    await p.click('#diffRail button')
    await p.waitForSelector('#note .restorePart')
    await p.click('#note .restorePart')
    await p.waitForFunction(() => current.batch && !current.review.busy)
    assert.equal(
      await p.evaluate(() => current.batch.text),
      'new new\n\nright\nlast\n',
    )
    await p.click('#undoAll')
    await p.waitForSelector('#base:enabled')
    await p.click('#reviewSplit')
    assert.equal(await p.locator('#diffRail button').count(), 1)
    await p.click('#diffRail button')
    assert.equal(await p.locator('.focusedChange').count(), 1)
    assert((await p.locator('.pairRow mark').count()) >= 2)
    await p.click('.restoreHunk')
    await p.waitForFunction(() => current.batch && !current.review.busy)
    assert.equal(
      await p.evaluate(() => current.batch.text),
      'new new\n\nright\nlast\n',
    )
    await p.click('#undoAll')
    await p.waitForSelector('#base:enabled')
    await p.click('#diffClose')
    await p.click('#settings')
    await p.fill('#settingsSearch', '备份')
    assert(await p.isHidden('#appearance'))
    await p.click('#versionFields button:has-text("清理备份")')
    await p.waitForSelector('.spaceUsage small')
    assert.equal(await p.locator('.spaceUsage small').count(), 3)
    await p.waitForSelector('.backupRows details')
    await p.selectOption('[aria-label="文件排序"]', 'size')
    assert.equal(await p.locator('.backupRows details').count(), 1)
    await p.click('#currentAutoBackup')
    await waitForResult(
      p,
      async () => !(await call('backupFile', current.path)),
    )
    await p.click('#currentAutoBackup')
    await waitForResult(p, async () => await call('backupFile', current.path))
    if (await p.isHidden('.backupPicker'))
      await p.click('#versionFields button:has-text("清理备份")')
    const boxes = p.locator('.backupRows input')
    await p.waitForSelector('.backupRows input')
    assert.equal(await boxes.count(), 3)
    await p.selectOption('[aria-label="备份时间"]', '7')
    assert.equal(await boxes.count(), 0)
    await p.selectOption('[aria-label="备份时间"]', '0')
    await p.fill('.backupPicker input[type=search]', 'unrelated')
    assert.equal(await boxes.count(), 0)
    await p.fill('.backupPicker input[type=search]', 'other.txt')
    await p.selectOption('[aria-label="备份类型"]', 'auto')
    assert.equal(await boxes.count(), 2)
    await p.click('.backupPicker button:has-text("全选匹配项")')
    await p.click('.backupPicker button:has-text("删除所选")')
    await p.evaluate(() => window.dispatchEvent(new Event('blur')))
    await p.click('#confirmRemoval [value=cancel]')
    assert(await p.isVisible('#prefs'))
    assert.equal(await boxes.count(), 2)
    await p.click('.backupPicker button:has-text("删除所选")')
    await p.click('#confirmRemoval [value=remove]')
    await p.waitForFunction(() => !document.querySelector('.backupRows input'))
    assert(await p.isVisible('#prefs'))
    assert.equal(
      await p.evaluate((id) => call('versionText', id), old),
      'NEW    new\nright\nlast\n',
    )
    await p.selectOption('[aria-label="备份类型"]', 'manual')
    await boxes.first().check()
    await p.click('.backupPicker button:has-text("删除所选")')
    await p.click('#confirmRemoval [value=remove]')
    await waitForResult(p, async () => !(await call('backupPage')).items.length)
    assert(await p.isVisible('#prefs'))
    await app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async (win) => {
        await win.webContents.executeJavaScript(
          "window.dispatchEvent(new Event('blur')); true",
        )
        return { canceled: true }
      }
    })
    await p.fill('#settingsSearch', '诊断')
    await p.click('#diagnosticFields button:has-text("导出诊断信息")')
    await p.waitForFunction(() => pendingSettingsAction === 0)
    assert(await p.isVisible('#prefs'))
    await p.fill('#settingsSearch', '快捷键')
    const binding = p.locator('#bindings input[aria-label="跳转到行"]')
    await binding.press('Control+s')
    assert.match(await binding.inputValue(), /冲突/)
    await binding.press('Control+Shift+g')
    await p.click('#done')
    await p.keyboard.press('Control+Shift+g')
    await p.waitForSelector('#studio input')
    await p.keyboard.press('Escape')
    await p.click('#settings')
    await p.click('#resetPrefs')
    await p.click('#confirmDefaults button[value=reset]')
    await p.waitForFunction(() => shortcutFor('Ctrl+G') === 'Ctrl+G')
    if (await p.isVisible('#prefs')) await p.click('#done')
    const moving = path.join(root, 'move.md'),
      moved = path.join(root, 'moved.md')
    fs.writeFileSync(moving, '# A\n\nhello\n\n# B\n\n' + 'line\n\n'.repeat(90))
    await p.evaluate((p) => openFiles([{ path: p, mode: 'reading' }]), moving)
    await p.locator('.chapterAction:visible').first().click()
    await p.evaluate(() => {
      current.scroll.scrollTop = 120
      stars.push(current.path)
    })
    await p.keyboard.press('Control+w')
    await p.waitForFunction((x) => current.path !== x, moving)
    await p.evaluate((p) => openFiles([p]), moving)
    await p.waitForFunction(
      () =>
        current.reading &&
        current.body.querySelector('.chapterFold') &&
        current.scroll.scrollTop > 50,
    )
    fs.renameSync(moving, moved)
    await p.waitForFunction(
      (x) => current.path === x && stars.includes(x) && recent.includes(x),
      moved,
    )
    assert.deepEqual(errors, [])
    console.log(
      'PASS productivity, filtered recovery, batch backups and settings',
    )
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await app.close().catch(() => {})
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
