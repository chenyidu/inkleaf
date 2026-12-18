const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  http = require('node:http')
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ink-ai-'))
const file = path.join(root, 'demo.md'),
  profile = path.join(root, 'user')
const text = '选中的文字\n\n不要发送这段'
fs.writeFileSync(file, text)
let app,
  requests = [],
  errors = []
const server = http.createServer(async (req, res) => {
  let data = ''
  for await (const chunk of req) data += chunk
  const body = JSON.parse(data)
  const content = body.messages.at(-1).content
  requests.push({ content, url: req.url, key: req.headers.authorization })
  if (content === '等待') return
  if (content === '失败') {
    res.writeHead(401)
    res.end()
    return
  }
  if (content === '请仅回答 OK')
    return res.end(
      JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
    )
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const s of ['新的', '回答']) {
    const bytes = Buffer.from(
      'data: ' +
        JSON.stringify({ choices: [{ delta: { content: s } }] }) +
        '\r\n\r\n',
    )
    res.write(bytes.subarray(0, bytes.length - 13))
    res.write(bytes.subarray(bytes.length - 13))
  }
  res.end('data: [DONE]\n\n')
})
;(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port + '/v1'
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + profile,
      file,
    ],
  })
  const p = await app.firstWindow()
  p.setDefaultTimeout(6500)
  p.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  await p.waitForFunction(
    () => typeof loaded !== 'undefined' && loaded && current.editor,
  )
  const click = (id) => p.click('#' + id)
  const quick = (label) =>
    p.locator('#aiQuick').getByText(label, { exact: true }).click()
  const expectStatus = (s, id = 'aiStatus') =>
    p.waitForFunction(
      ([id, s]) => document.getElementById(id).textContent.includes(s),
      [id, s],
    )
  const generate = async () => {
    await click('aiRun')
    await expectStatus('生成完成')
  }
  const value = () => p.evaluate(() => documentValue(current))
  const select = () =>
    p.evaluate(() => {
      current.body.focus()
      const node = current.body.querySelector('p').firstChild
      getSelection().setBaseAndExtent(node, 0, node, 5)
    })
  await select()
  await click('aiToggle')
  const grip = await p.locator('#aiGrip').boundingBox()
  const initial = await p.locator('#aiPanel').boundingBox()
  await p.mouse.move(grip.x + 4, grip.y + 20)
  await p.mouse.down()
  await p.mouse.move(grip.x - 60, grip.y + 20)
  await p.mouse.up()
  assert.ok(
    (await p.locator('#aiPanel').boundingBox()).width > initial.width + 40,
  )
  await select()
  await app.evaluate(({ session, clipboard }) => {
    clipboard.writeText = (text) => {
      global.aiCopied = text
    }
    for (const site of ['yuanbao', 'qianwen']) {
      const tag =
        site === 'yuanbao'
          ? '<div class="ql-container"><div class="ql-editor" contenteditable="true"><p><br></p></div></div>'
          : '<div data-slate-editor="true" role="textbox" contenteditable="true"><span data-slate-zero-width="z">&#65279;</span></div>'
      session
        .fromPartition('persist:ai-' + site)
        .protocol.handle(
          'https',
          () =>
            new Response(
              '<title>isolated</title>' +
                tag +
                '<button>发送</button><script>window.sent=0;document.onclick=()=>sent++;document.onkeydown=()=>sent++;document.onpaste=e=>{e.preventDefault();e.target.textContent=e.clipboardData.getData("text/plain")}</script>',
              { headers: { 'content-type': 'text/html' } },
            ),
        )
    }
  })
  const composer = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]
        .contentView.children.find(
          (v) => v.webContents?.getTitle() === 'isolated',
        )
        .webContents.executeJavaScript(
          '[document.querySelector("[contenteditable]").textContent,window.sent]',
        ),
    )
  await quick('解释选中')
  await p.click('#aiConsent [value=cancel]')
  await expectStatus('未填入')
  assert.equal(await p.textContent('#aiSize'), '5 字符')
  await click('aiManual')
  await expectStatus('已复制')
  const copied = await app.evaluate(() => global.aiCopied)
  assert.ok(copied.includes('选中的文字') && !copied.includes('不要发送'))
  await app.evaluate(() => {
    global.aiCopied = 'preserve'
  })
  await click('aiRun')
  await p.click('#aiConsent [value=allow]')
  await expectStatus('已填入')
  assert.deepEqual(await composer(), [copied, 0])
  await quick('扩写')
  await expectStatus('已有输入')
  assert.deepEqual(await composer(), [copied, 0])
  await p.selectOption('#aiProvider', 'qianwen')
  await click('aiClose')
  await select()
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function () {
      Menu.prototype.popup = popup
      this.items
        .find((i) => i.label === 'AI')
        .submenu.items.find((i) => i.label === '润色')
        .click()
    }
  })
  await p.evaluate(() =>
    current.body.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    ),
  )
  await p.click('#aiConsent [value=allow]')
  await expectStatus('已填入')
  const [draft, sent] = await composer()
  assert.ok(
    draft.includes('润色') &&
      draft.includes('选中的文字') &&
      !draft.includes('不要发送'),
  )
  assert.equal(sent, 0)
  assert.equal(await app.evaluate(() => global.aiCopied), 'preserve')
  assert.equal(requests.length, 0)
  const view = () =>
    app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0]
      return w.contentView.children
        .find((v) => v.webContents?.getTitle() === 'isolated')
        ?.getBounds()
    })
  await p.waitForFunction(
    () => document.querySelector('#aiLoad').textContent === '重新加载',
  )
  for (let i = 0; i < 25 && !(await view()); i++) await p.waitForTimeout(100)
  assert.ok((await view())?.width > 260)
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]
        .contentView.children.find(
          (v) => v.webContents?.getTitle() === 'isolated',
        )
        .webContents.executeJavaScript('typeof desktop+":"+typeof require'),
    ),
    'undefined:undefined',
  )
  await click('aiAuto')
  await quick('扩写')
  await expectStatus('提示词已准备好')
  assert.deepEqual(await composer(), [draft, 0])
  await p.selectOption('#aiProvider', 'yuanbao')
  await click('aiLoad')
  await p.waitForFunction(
    () => document.querySelector('#aiLoad').textContent === '重新加载',
  )
  for (let i = 0; i < 25 && !(await view()); i++) await p.waitForTimeout(100)
  const webEdit = (code) =>
    app.evaluate(
      ({ BrowserWindow }, js) =>
        BrowserWindow.getAllWindows()[0]
          .contentView.children.find(
            (v) => v.webContents?.getTitle() === 'isolated',
          )
          .webContents.executeJavaScript(js),
      code,
    )
  await webEdit("document.querySelector('.ql-editor').className='loading'")
  await select()
  await quick('缩写')
  await expectStatus('正在等待')
  await click('add')
  await webEdit("document.querySelector('.loading').className='ql-editor'")
  await p.waitForTimeout(550)
  assert.deepEqual(await composer(), ['', 0])
  await p.locator('#tabs .tab').filter({ hasText: 'demo.md' }).click()
  await click('aiConfig')
  await p.fill('#aiBase', base)
  await p.fill('#aiModel', 'test')
  await p.fill('#aiKey', 'dummy-key-ai')
  await click('aiTest')
  await expectStatus('连接成功', 'aiCheck')
  assert.equal(requests[0].content, '请仅回答 OK')
  await click('aiSave')
  await p.waitForSelector('#aiSettings', { state: 'hidden' })
  assert.equal(await view(), undefined)
  assert.ok(
    !fs
      .readFileSync(path.join(profile, 'ai.json'), 'utf8')
      .includes('dummy-key-ai'),
  )
  await click('aiConfig')
  await p.fill('#aiBase', base + '/changed')
  await click('aiSave')
  await expectStatus('更换地址', 'aiCheck')
  await p.check('#aiLocal')
  await p.fill('#aiBase', 'https://example.org/v1')
  await click('aiSave')
  await expectStatus('仅本机', 'aiCheck')
  await p.fill('#aiBase', base)
  await click('aiSave')
  await p.waitForSelector('#aiSettings', { state: 'hidden' })
  assert.ok(await p.isDisabled('#aiProvider option[value=yuanbao]'))
  await select()
  await quick('扩写')
  await generate()
  assert.equal(await p.innerText('#aiAnswer'), '新的回答')
  assert.equal(requests.at(-1).url, '/v1/chat/completions')
  assert.equal(requests.at(-1).key, 'Bearer dummy-key-ai')
  assert.ok(
    requests.at(-1).content.includes('选中的文字') &&
      !requests.at(-1).content.includes('不要发送'),
  )
  assert.equal(await value(), text)
  await click('aiReplace')
  assert.ok((await value()).startsWith('新的回答'))
  await p.keyboard.press('Control+z')
  await p.waitForFunction(() => documentValue(current).startsWith('选中的文字'))
  await click('sourceMode')
  await p.evaluate(() =>
    current.sourceView.restoreSelection({ anchor: 0, head: 5 }),
  )
  await quick('润色')
  await generate()
  await click('aiInsert')
  assert.ok((await value()).startsWith('选中的文字新的回答'))
  await p.keyboard.press('Control+z')
  await click('splitMode')
  await p.evaluate(() =>
    current.sourceView.restoreSelection({ anchor: 0, head: 5 }),
  )
  await quick('翻译')
  await generate()
  await p.evaluate(() =>
    current.sourceView.replaceMatches([{ from: 0, to: 1, insert: '改' }]),
  )
  await click('aiReplace')
  await expectStatus('已变化')
  assert.ok((await value()).startsWith('改'))
  await click('mode')
  await quick('总结文档')
  await generate()
  assert.ok(requests.at(-1).content.includes('不要发送'))
  assert.ok(
    (await p.isDisabled('#aiReplace')) && (await p.isDisabled('#aiInsert')),
  )
  await p.selectOption('#aiScope', 'none')
  await p.fill('#aiPrompt', '失败')
  await click('aiRun')
  await expectStatus('401')
  await p.fill('#aiPrompt', '等待')
  await click('aiRun')
  await expectStatus('正在生成')
  await click('aiRun')
  await expectStatus('已停止')
  await click('add')
  assert.equal(await p.innerText('#aiAnswer'), '')
  await click('create')
  await p.selectOption('#language', 'plain')
  await p.waitForFunction(() => current.language && current.sourceView)
  await p.evaluate(() => {
    current.sourceView.replaceMatches([{ from: 0, to: 0, insert: '测试内容' }])
    current.sourceView.restoreSelection({ anchor: 0, head: 2 })
  })
  await quick('缩写')
  await generate()
  assert.ok(
    requests.at(-1).content.includes('测试') &&
      !requests.at(-1).content.includes('测试内容'),
  )
  await click('aiReplace')
  assert.equal(await value(), '新的回答内容')
  await click('aiClose')
  assert.equal(fs.readFileSync(file, 'utf8'), text)
  assert.deepEqual(errors, [])
  console.log(
    'PASS isolated AI web, manual send, draft protection, encrypted API, selection, stream, insert, undo, conflicts and cancellation',
  )
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    server.closeAllConnections()
    server.close()
  })
