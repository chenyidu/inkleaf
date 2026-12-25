const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { _electron } = require('playwright-core')
const root = fs.mkdtempSync(path.resolve('dist/temp/session-'))
const state = path.join(root, 'session.json')
const files = ['一.md', '二.md', '三.txt', '四.md', '五.md', '六.md'].map((n) =>
  path.join(root, n),
)
const errors = []
let app, p
async function start(...paths) {
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + root,
      ...paths,
    ],
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(7000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
}
async function stop() {
  // Exercise the normal InkLeaf window shutdown after persisting the fixture.
  // Calling app.exit() inside the debugger can block the same connection.
  const instance = app
  app = null
  await Promise.all([
    instance.waitForEvent('close', { timeout: 12000 }),
    p
      .evaluate(() => call('action', 'exit'))
      .catch((error) => {
        if (
          !p.isClosed() &&
          !/target.*closed|context was destroyed/i.test(error.message)
        )
          throw error
      }),
  ])
}
async function run() {
  files.forEach((f, i) => {
    if (i !== 3)
      fs.writeFileSync(f, '# ' + i + '\n\n' + '正文示例\n\n'.repeat(120))
  })
  const session = files.map((path, i) => ({
    path,
    pinned: i === 0,
    mode: i === 2 ? 'source' : 'reading',
    top: 330,
    caret: { anchor: 1, head: 3 },
    indent: 'tab',
    tabSize: 6,
    ...(i === 2 ? { tabCount: 2, spaceCount: 3, indentChosen: true } : {}),
  }))
  const draft = { index: 1, name: '草稿.md', mode: 'edit', text: '临时内容' }
  const initial = {
    cfg: { restore: true, auto: true },
    session,
    active: files[1],
    drafts: [draft],
  }
  fs.writeFileSync(state, JSON.stringify(initial))
  await start()
  const opened = () =>
    p.evaluate(() => tabs.filter(hasDocument).map((t) => t.path || t.name))
  assert.deepEqual(await opened(), [files[1]])
  assert.equal(await p.locator('.tab').count(), 7)
  assert.equal(await p.locator('.tab .sleepLeaf').count(), 5)
  assert.equal(await p.locator('.tab.selected .sleepLeaf').count(), 0)
  await p.evaluate(() => settings())
  const saver = p.locator('#opt-energySaving')
  await saver.uncheck()
  assert.equal(await p.locator('.tab .sleepLeaf').count(), 0)
  await saver.check()
  assert.equal(await p.locator('.tab .sleepLeaf').count(), 5)
  await p.evaluate(() => $('#prefs').close())
  assert.deepEqual(await opened(), [files[1]])
  await p.waitForFunction(() => current.scroll?.scrollTop > 100)
  await p.evaluate(() => persist())
  const saved = JSON.parse(fs.readFileSync(state))
  assert.deepEqual(saved.session[2], session[2])
  assert.equal(saved.drafts[0].text, undefined)
  assert.ok(!fs.readFileSync(state, 'utf8').includes(draft.text))
  const blob = path.join(root, 'drafts', saved.drafts[0].draftId + '.draft')
  assert.ok(!fs.readFileSync(blob).includes(Buffer.from(draft.text)))
  const stamp = fs.statSync(blob, { bigint: true }).mtimeNs
  await p.evaluate(async () => {
    if ('text' in draftState(tabs[1])) throw Error('unnecessary draft body')
    await Promise.all([persist(), persist()])
  })
  assert.equal(fs.statSync(blob, { bigint: true }).mtimeNs, stamp)
  assert.equal(saved.active, files[1])
  fs.writeFileSync(files[2], '磁盘已更新')
  assert.equal(
    await p.evaluate(async () => (await referenceSnapshot(tabs[3])).text),
    '磁盘已更新',
  )
  await p.evaluate(() => {
    queryBox.value = '磁盘已更新'
    openGlobal(false, 'open')
  })
  await p.waitForSelector('.results button:has-text("磁盘已更新")')
  assert.deepEqual(await opened(), [files[1]])
  await p.evaluate(() => {
    window.confirm = () => true
    replaceBox.value = '已批量修改'
    queueGlobal()
  })
  await p.click('button:has-text("替换勾选项")')
  await p.waitForFunction(() => !!batchUndo)
  assert.equal(fs.readFileSync(files[2], 'utf8'), '已批量修改')
  assert.deepEqual(await opened(), [files[1]])
  await p.evaluate(() => openGlobal(false, 'open'))
  await p.click('button:has-text("撤销上次全局替换")')
  await p.waitForFunction(() => !batchUndo)
  assert.equal(fs.readFileSync(files[2], 'utf8'), '磁盘已更新')
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 2
  })
  await p.evaluate(() => closeTab(tabs[1]))
  assert.equal(await p.evaluate(() => tabs[1].draft), draft.text)
  await p.evaluate(() => hideFind())
  await p.evaluate(() => {
    activate(tabs[0])
    activate(tabs[3])
  })
  await p.waitForFunction(() => current.sourceView && !current.opening)
  assert.deepEqual(
    await p.evaluate(() => [
      current.path,
      documentValue(current),
      current.tabSize,
      indentString(current),
      sessionState(current).spaceCount,
      current.sourceView.selection().to,
    ]),
    [files[2], '磁盘已更新', 6, '\t\t', 3, 3],
  )
  assert.deepEqual(await opened(), [files[1], files[2]])
  assert.ok(
    await p.evaluate(async () => {
      const t = current,
        v = t.sourceView
      await activate(tabs[2])
      await activate(t)
      return t.sourceView === v
    }),
  )
  await p.click('.tab:has-text("四.md")')
  await p.waitForSelector('.tabLoad:has-text("文件不存在")')
  fs.writeFileSync(files[3], '已经找回')
  await p.click('.tabLoad button:has-text("重试")')
  await p.waitForFunction(
    () => current.editor && documentValue(current) === '已经找回',
  )
  await p.click('.tab:has-text("五.md") button')
  await p.waitForFunction(() => tabs.length === 6)
  assert.equal((await opened()).length, 3)
  await p.evaluate(() => activate(tabs[1]))
  await p.evaluate(() => persist())
  await stop()
  await start()
  assert.deepEqual(await opened(), [draft.name])
  assert.equal(await p.evaluate(() => documentValue(current)), draft.text)
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1
  })
  await p.evaluate(async () => {
    await closeTab(current)
    await persist()
  })
  assert.ok(!fs.existsSync(blob))
  await stop()
  fs.unlinkSync(files[3])
  fs.writeFileSync(state, JSON.stringify({ ...initial, active: files[3] }))
  await start()
  assert.deepEqual(await opened(), [files[4]])
  await stop()
  await start(files[5])
  assert.deepEqual(await opened(), [files[5]])
  assert.deepEqual(errors, [])
  console.log(
    'PASS lazy tabs, selection, drafts, search, caret, retry and shell priority',
  )
}
run()
  .catch((e) => {
    console.error(e, errors)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await stop()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  })
