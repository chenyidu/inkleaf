const waitForResult = require('./wait-for-result.cjs')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { createLogs, invoke } = require('../src/logs.cjs')
const root = require('../scripts/dev-temp.cjs')('ink-logs-')
const { _electron } = require('playwright-core')
;(async () => {
  let app
  try {
    let time = new Date(2026, 1, 28, 12)
    const logs = createLogs(root, { now: () => time, limit: 200 })
    const dir = logs.dir
    fs.writeFileSync(path.join(dir, 'other.log'), 'keep')
    for (let i = 0; i < 10; i++) logs.log('INFO', '轮转测试')
    logs.log('DEBUG', '不可见')
    const text = logs.manage('view').text
    assert.equal(text.split('\n').length, 10)
    assert(!text.includes('不可见'))
    assert(fs.readdirSync(dir).length > 2)
    for (const f of fs.readdirSync(dir))
      assert(fs.statSync(path.join(dir, f)).size <= 200)
    time = new Date(2026, 2, 13)
    logs.log('INFO', '第十四天')
    assert.match(logs.manage('view').text, /轮转测试/)
    time = new Date(2026, 2, 14)
    logs.log('WARN', '第十五天')
    assert.doesNotMatch(logs.manage('view').text, /轮转测试/)
    logs.manage('level', 'ERROR')
    assert.equal(createLogs(root).manage('status').level, 'ERROR')
    const secret = 'PRIVATE_prompt_secret'
    await assert.rejects(
      invoke(logs.log, 'reviewBaseline', [secret, secret], {
        reviewBaseline() {
          throw Error(secret)
        },
      }),
    )
    const data = logs.manage('view').text
    assert.match(data, /ERROR.*修改前基线.*失败/)
    assert(!data.includes(secret))
    logs.manage('clear')
    assert.deepEqual(fs.readdirSync(dir), ['other.log'])
    const blocked = path.join(root, 'blocked')
    fs.mkdirSync(blocked)
    fs.writeFileSync(path.join(blocked, 'logs'), 'file')
    const broken = createLogs(blocked)
    assert.equal(
      await invoke(broken.log, 'save', [], { save: () => true }),
      true,
    )
    assert(broken.manage('status').failure)
    const profile = path.join(root, 'profile')
    const file = path.join(root, secret + '.md')
    fs.writeFileSync(file, secret)
    app = await _electron.launch({
      executablePath: process.env.INK_BIN || require('electron'),
      args: [
        ...(process.env.INK_BIN ? [] : ['.']),
        '--user-data-dir=' + profile,
        file,
      ],
    })
    const p = await app.firstWindow()
    p.setDefaultTimeout(7000)
    await p.waitForFunction(
      () => typeof loaded !== 'undefined' && loaded && current?.editor,
    )
    await p.evaluate(() => settings('diagnosticSettings'))
    const cacheDir = path.join(profile, 'runtime', 'GPUCache')
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(path.join(cacheDir, 'test-cache'), Buffer.alloc(2048))
    assert(
      (await p.evaluate(() => call('cacheSettings', 'status'))).bytes >= 2048,
    )
    await p.getByRole('button', { name: '清理缓存', exact: true }).click()
    await p
      .getByText('使用中的缓存将在下次启动时清理。', { exact: true })
      .waitFor()
    assert(fs.existsSync(path.join(profile, 'runtime', '.clear-cache')))
    assert.equal(fs.readFileSync(file, 'utf8'), secret)
    await p.getByText('查看日志', { exact: true }).click()
    const tail = p.locator('.logTail')
    await tail.waitFor()
    const content = await tail.innerText()
    assert.match(content, /应用 · 启动/)
    assert.match(content, /文件 · 打开/)
    assert(!content.includes(secret))
    const level = p.getByLabel('日志级别', { exact: true })
    await level.selectOption('DEBUG')
    await waitForResult(
      p,
      async () => (await call('logSettings', 'status')).level === 'DEBUG',
    )
    await p.evaluate(() => window.dispatchEvent(new Event('blur')))
    assert(await p.isVisible('#prefs'))
    await p.keyboard.press('Escape')
    assert(await p.isVisible('#prefs'))
    await p.click('#diagnosticFields button:has-text("清理日志")')
    await p.click('#confirmRemoval [value=cancel]')
    assert(await p.isVisible('#prefs'))
    await p.click('#diagnosticFields button:has-text("清理日志")')
    await p.click('#confirmRemoval [value=remove]')
    await p.waitForFunction(
      () => document.querySelector('.logTail').textContent === '暂无日志',
    )
    await p.mouse.click(3, 3)
    await p.waitForSelector('#prefs', { state: 'hidden' })
    await p.click('#settings')
    await p.click('#done')
    assert(!(await p.isVisible('#prefs')))
    console.log(
      'PASS rotation, retention, redaction, write failure, diagnostics, blur and backdrop',
    )
  } finally {
    if (app) {
      const closed = app.waitForEvent('close')
      await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
      await closed
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
