const { _electron } = require('playwright-core')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const temp = require('../scripts/dev-temp.cjs')('ink-tabs-')
const files = ['a.txt', '配置 2.测试.yaml', 'c.md'].map((name) =>
  path.join(temp, name),
)
for (const file of files) fs.writeFileSync(file, 'value: 1')
let app
;(async () => {
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(temp, 'profile'),
      ...files,
    ],
  })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6000)
  await page.waitForFunction(
    () => typeof loaded !== 'undefined' && loaded && tabs.length === 3,
  )
  const checkTitle = async (expected) => {
    assert.equal(await page.textContent('#title'), expected + ' - InkLeaf')
    assert.equal(await page.title(), expected + ' - InkLeaf')
  }
  await checkTitle(files[2])
  assert.ok(
    await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('#tabs .tab')]
      for (const i of [1, 0, 2]) {
        buttons[i].click()
        if (
          !buttons[i].isConnected ||
          !buttons[i].classList.contains('selected') ||
          current !== tabs[i] ||
          !current.pane.clientHeight
        )
          return false
      }
      return true
    }),
  )
  assert.equal(
    await page.textContent('#tabs .selected span'),
    path.basename(files[2]),
  )
  assert.ok(!(await page.textContent('footer')).includes(temp))
  await page.click('#settings')
  await page.uncheck('#opt-fullPath')
  await checkTitle(path.basename(files[2]))
  await page.check('#opt-fullPath')
  await checkTitle(files[2])
  await page.click('#done')
  const menu = async (index) => {
    await page.locator('#tabs .tab').nth(index).click({ button: 'right' })
    await page.waitForSelector('#tabMenu')
  }
  const close = async (index, action) => {
    await menu(index)
    await page.click('[data-close="' + action + '"]')
  }
  const paths = () => page.evaluate(() => tabs.map((t) => t.path))
  const waitCount = (n) => page.waitForFunction((n) => tabs.length === n, n)
  await app.evaluate(({ clipboard, shell }) => {
    global.revealed = []
    shell.showItemInFolder = (file) => global.revealed.push(file)
    global.copied = []
    clipboard.writeText = (value) => global.copied.push(value)
  })
  for (const index of [1, 2]) {
    await menu(index)
    await page.click('#revealFile')
    await page.waitForSelector('#tabMenu', { state: 'hidden' })
    assert.equal(await page.evaluate(() => current.path), files[2])
  }
  assert.deepEqual(await app.evaluate(() => global.revealed), files.slice(1))
  for (const type of ['path', 'name']) {
    await menu(1)
    await page.click('[data-copy="' + type + '"]')
    await page.waitForFunction(() =>
      document.querySelector('#toast').textContent.includes('已复制'),
    )
    assert.equal(await page.evaluate(() => current.path), files[2])
  }
  assert.deepEqual(await app.evaluate(() => global.copied), [
    files[1],
    path.basename(files[1]),
  ])
  await menu(2)
  assert.ok(await page.isDisabled('[data-close="right"]'))
  await page.keyboard.press('Escape')
  await close(1, 'right')
  await waitCount(2)
  await checkTitle(files[1])
  assert.deepEqual(await paths(), files.slice(0, 2))
  await close(0, 'others')
  await waitCount(1)
  assert.deepEqual(await paths(), [files[0]])
  await page.click('#star')
  await page.locator('.cm-content').click()
  await page.keyboard.insertText('local')
  await page.evaluate((paths) => openFiles(paths), files.slice(1))
  const history = () => page.evaluate((p) => call('snapshots', p), files[0])
  await page.evaluate(async (p) => {
    await call('snapshot', p, 'early', '旧文件')
    await call('snapshot', p, 'later')
  }, files[0])
  assert.equal((await history()).length, 2)
  // Stub the OS dialog and trash API. Never send a real file to the recycle bin.
  await app.evaluate(({ dialog, shell }) => {
    global.dialogs = []
    global.trashed = []
    global.answer = 2
    dialog.showMessageBoxSync = (_window, options) => {
      global.dialogs.push(options)
      return global.answer
    }
    shell.trashItem = async (file) => {
      if (global.failTrash) throw Error('test trash failure')
      global.trashed.push(file)
    }
  })
  await close(0, 'all')
  await page.waitForFunction(() => !tabs[0].closing)
  assert.deepEqual(await paths(), files)
  assert.ok(await page.evaluate(() => tabs[0].dirty))
  await app.evaluate(() => {
    global.answer = 0
  })
  await menu(0)
  await page.click('#deleteFile')
  await page.waitForFunction(() => !tabs[0].trashing)
  const prompt = await app.evaluate(() => global.dialogs.at(-1))
  assert.equal(prompt.defaultId, 0)
  assert.ok(
    prompt.detail.includes(files[0]) && prompt.detail.includes('未保存'),
  )
  assert.deepEqual(await app.evaluate(() => global.trashed), [])
  assert.equal((await history()).length, 2)
  await app.evaluate(() => {
    global.answer = 1
    global.failTrash = true
  })
  await menu(0)
  await page.click('#deleteFile')
  await page.waitForFunction(() =>
    document.querySelector('#toast').textContent.includes('删除失败'),
  )
  assert.deepEqual(await paths(), files)
  assert.equal((await history()).length, 2)
  await app.evaluate(() => {
    global.failTrash = false
  })
  await menu(0)
  await page.click('#deleteFile')
  await waitCount(2)
  assert.deepEqual(await app.evaluate(() => global.trashed), [files[0]])
  assert.ok(
    await page.evaluate(
      ([file, , active]) =>
        current.path === active &&
        !stars.includes(file) &&
        !recent.includes(file),
      files,
    ),
  )
  fs.renameSync(files[0], files[0] + '.trashed')
  fs.writeFileSync(files[0], 'value: 1')
  await page.evaluate((p) => openFiles([p]), files[0])
  assert.deepEqual(await history(), [])
  await page.keyboard.press('Control+d')
  await page.waitForSelector('#base:enabled')
  assert.equal(
    await page.locator('#comparison option[value$=".snap"]').count(),
    0,
  )
  await page.keyboard.press('Control+d')
  await page.keyboard.press('Control+w')
  await waitCount(2)
  await close(0, 'current')
  await waitCount(1)
  assert.deepEqual(await paths(), [files[2]])
  await close(0, 'all')
  await page.waitForFunction(() => tabs.length === 1 && current.home)
  await menu(0)
  assert.ok(await page.isHidden('#revealFile'))
  assert.ok(await page.isHidden('#deleteFile'))
  assert.equal(await page.locator('#tabMenu [data-copy]:visible').count(), 0)
  assert.ok(await page.isDisabled('[data-close="others"]'))
  assert.deepEqual(errors, [])
  console.log(
    'PASS tab menu, reveal file, copy path/name, batch close, cancel and trash handling',
  )
})()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  })
