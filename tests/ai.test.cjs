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
const markdown =
  '## 示例\n\n**重点**\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```js\nconst n = 1\n```\n\n<img src=x onerror=alert(1)> ![说明](https://example.invalid/x)'
let finishRevision,
  finishStream,
  streamReleased = false
let app,
  requests = [],
  errors = []
const server = http.createServer(async (req, res) => {
  let data = ''
  for await (const chunk of req) data += chunk
  const body = JSON.parse(data)
  const content = body.messages.at(-1).content
  requests.push({
    messages: body.messages,
    stream: body.stream,
    content,
    url: req.url,
    key: req.headers.authorization,
  })
  if (content === '等待' || content.includes('暂停预览')) return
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
  const chunks =
    content === '公式与流程'
      ? ['$x^2$\n\n```mermaid\nflowchart LR\nA-->B\n```']
      : content.includes('再精简一次')
        ? ['精简甲\n\n精简乙']
        : content.includes('替换为两个新段落')
          ? ['新版甲\n\n新版乙']
          : content.includes('分成两段')
            ? ['第一段\n\n第二段']
            : content === '跨文档流式追问'
              ? ['**新的**', '回答']
              : content.startsWith('扩写以下内容') ||
                  content.startsWith('精简以下内容')
                ? ['**新的', '回答**']
                : content.startsWith('润色')
                  ? [markdown]
                  : ['新的', '回答']
  for (const s of chunks) {
    const bytes = Buffer.from(
      'data: ' +
        JSON.stringify({ choices: [{ delta: { content: s } }] }) +
        '\r\n\r\n',
    )
    res.write(bytes.subarray(0, bytes.length - 13))
    res.write(bytes.subarray(bytes.length - 13))
    if (
      s === '**新的' &&
      content.startsWith('扩写以下内容') &&
      !finishRevision
    ) {
      await new Promise((resolve) => {
        finishRevision = resolve
      })
    }
    if (s === '**新的**' && content === '跨文档流式追问' && !streamReleased) {
      await new Promise((resolve) => {
        finishStream = resolve
      })
      streamReleased = true
    }
  }
  res.end('data: [DONE]\n\n')
})
;(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port + '/v1'
  const launch = () =>
    _electron.launch({
      executablePath: process.env.INK_BIN || require('electron'),
      args: [
        ...(process.env.INK_BIN ? [] : ['.']),
        '--user-data-dir=' + profile,
        file,
      ],
    })
  app = await launch()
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
  const quick = async (label) => {
    await click('aiCommands')
    await p.locator('#aiQuick').getByText(label, { exact: true }).click()
    assert.ok(await p.isHidden('#aiQuick'))
  }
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
      // Vditor can leave an empty node before the text after focus changes.
      const walker = document.createTreeWalker(
        current.body.querySelector('p'),
        NodeFilter.SHOW_TEXT,
      )
      while (walker.nextNode()) {
        const node = walker.currentNode
        const start = node.data.indexOf('选中的文字')
        if (start < 0) continue
        getSelection().setBaseAndExtent(node, start, node, start + 5)
        return
      }
      throw Error('未找到用于测试的正文选区')
    })
  const tip = async (text) => {
    await p.waitForFunction(
      (s) => document.querySelector('#statusTip').textContent.includes(s),
      text,
    )
    await p.waitForSelector('#statusTip:visible')
  }
  await tip('唤起 AI')
  assert.ok(
    await p.evaluate(() => {
      const n = document.querySelector('#statusTip')
      const b = n.getBoundingClientRect()
      return (
        Math.abs(b.x + b.width / 2 - innerWidth / 2) < 1 &&
        getComputedStyle(n).pointerEvents !== 'none' &&
        !document.querySelector('#path') &&
        b.right <
          document.querySelector('#encoding').getBoundingClientRect().left
      )
    }),
  )
  await click('statusTip')
  await p.waitForSelector('#operationGuide:visible')
  assert.ok((await p.innerText('#operationGuide')).includes('选择引用'))
  await p.keyboard.press('Escape')
  await click('settings')
  await click('opt-tips')
  await p.waitForSelector('#statusTip', { state: 'hidden' })
  await click('opt-tips')
  await click('done')
  await tip('唤起 AI')
  await p.keyboard.press('Control+f')
  await p.waitForSelector('#statusTip', { state: 'hidden' })
  await p.keyboard.press('Escape')
  await select()
  await tip('加选下一个相同内容')
  await app.evaluate(({ session, clipboard }) => {
    clipboard.writeText = (text) => {
      global.aiCopied = text
    }
    for (const site of ['yuanbao', 'qianwen', 'doubao', 'deepseek']) {
      const tag =
        site === 'doubao'
          ? '<textarea data-testid="chat_input_input"></textarea>'
          : site === 'deepseek'
            ? '<textarea id="chat-input"></textarea>'
            : site === 'yuanbao'
              ? '<div class="ql-container"><div class="ql-editor" contenteditable="true"><p><br></p></div></div>'
              : '<div data-slate-editor="true" role="textbox" contenteditable="true"><span data-slate-zero-width="z">&#65279;</span></div>'
      session
        .fromPartition('persist:ai-' + site)
        .protocol.handle(
          'https',
          () =>
            new Response(
              '<meta charset="utf-8"><title>isolated</title>' +
                tag +
                '<button>发送</button><script>window.sent=0;document.onclick=()=>{sent++;const field=document.querySelector("textarea,[contenteditable]");window.submitted=field.value??field.textContent;if(field.tagName==="TEXTAREA")field.value="";else field.textContent=""};document.onkeydown=()=>sent++;document.onpaste=e=>{e.preventDefault();e.target.textContent=e.clipboardData.getData("text/plain")}</script>',
              { headers: { 'content-type': 'text/html' } },
            ),
        )
    }
  })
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
  const composer = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]
        .contentView.children.find(
          (v) => v.webContents?.getTitle() === 'isolated',
        )
        .webContents.executeJavaScript(
          '[document.querySelector("[contenteditable]").textContent || window.submitted || "",window.sent]',
        ),
    )
  assert.equal(
    await p.locator('#aiConsent,#aiManual,#aiScope,#aiAuto').count(),
    0,
  )
  async function checkPreview(page, id) {
    const button = await page.locator(id).boundingBox()
    const box = await page.locator('#aiPreviewPrompt').boundingBox()
    const { width, height } = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }))
    assert.ok(
      box.width >= 120 &&
        box.width <= 460 &&
        box.height <= Math.min(320, height * 0.45) + 1,
    )
    assert.ok(box.x >= 9 && box.x + box.width <= width - 9)
    assert.ok(box.y >= 9 && box.y + box.height <= height - 9)
    assert.ok(box.x < button.x + button.width && box.x + box.width > button.x)
    const gap = Math.max(
      button.y - box.y - box.height,
      box.y - button.y - button.height,
    )
    assert.ok(gap >= 5 && gap <= 7)
  }
  await click('aiExpand')
  await checkPreview(p, '#aiExpand')
  assert.equal(await p.textContent('#aiPreviewPrompt pre'), '选中的文字')
  assert.equal(await p.locator('#aiPreviewPrompt h2').count(), 0)
  await p.keyboard.press('Escape')
  await p.fill('#aiPrompt', '前文 后文')
  await p.evaluate(() =>
    document.querySelector('#aiPrompt').setSelectionRange(3, 3),
  )
  await p.keyboard.insertText('@添加')
  await p.locator('#aiQuick').getByText('添加注释', { exact: true }).click()
  assert.equal(await p.inputValue('#aiPrompt'), '前文 @添加注释 后文')
  await click('aiExpand')
  assert.ok(!(await p.innerText('#aiPreviewPrompt pre')).includes('@添加注释'))
  await p.keyboard.press('Escape')
  await p.fill('#aiPrompt', '')
  await quick('添加注释')
  assert.equal((await p.inputValue('#aiPrompt')).trim(), '@添加注释')
  await p.keyboard.insertText('请举例')
  await click('aiExpand')
  await checkPreview(p, '#aiExpand')
  const copied = await p.innerText('#aiPreviewPrompt pre')
  assert.ok(
    copied.includes('Markdown') &&
      copied.includes('根据所选代码') &&
      !copied.includes('@添加注释') &&
      copied.includes('请举例'),
  )
  assert.ok(copied.includes('选中的文字') && !copied.includes('不要发送'))
  await p.keyboard.press('Escape')
  await app.evaluate(() => {
    global.aiCopied = 'preserve'
  })
  await click('aiRun')
  await expectStatus('已点击网页发送')
  assert.deepEqual(await composer(), [copied, 1])
  await webEdit(
    'document.querySelector("[contenteditable]").textContent=window.submitted',
  )
  await quick('扩写')
  await click('aiRun')
  await expectStatus('已有输入')
  assert.deepEqual(await composer(), [copied, 1])
  const webDraft = await p.inputValue('#aiPrompt')
  await p.selectOption('#aiProvider', 'qianwen')
  assert.equal(await p.inputValue('#aiPrompt'), webDraft)
  await click('aiClose')
  await select()
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function () {
      Menu.prototype.popup = popup
      global.editorItems = this.items.map((i) => i.label).filter(Boolean)
    }
  })
  await p.evaluate(() =>
    current.body.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    ),
  )
  assert.deepEqual(await app.evaluate(() => global.editorItems), [
    '撤销',
    '重做',
    '剪切',
    '复制',
    '粘贴',
    '全选',
    '显示不可见字符',
    '添加批注',
    '仅高亮',
    '检查失效链接',
    '管理图片',
  ])
  await select()
  await p.keyboard.press('Alt+q')
  await p.click('#aiInlineExpand')
  await checkPreview(p, '#aiInlineExpand')
  assert.equal(await p.textContent('#aiPreviewPrompt pre'), '选中的文字')
  await p.keyboard.press('Escape')
  await p.fill('#aiInlinePrompt', '长文本预览\n'.repeat(120))
  await p.click('#aiInlineExpand')
  await checkPreview(p, '#aiInlineExpand')
  assert.ok(
    await p
      .locator('#aiPreviewPrompt pre')
      .evaluate((el) => el.scrollHeight > el.clientHeight),
  )
  await p.keyboard.press('Escape')
  await p.fill('#aiInlinePrompt', '@翻译 保留问题')
  for (const site of ['deepseek', 'qianwen']) {
    await p.selectOption('#aiInlineSource', site)
    assert.equal(await p.inputValue('#aiProvider'), site)
    assert.ok(await p.isHidden('#aiPanel'))
    assert.equal(await p.inputValue('#aiInlinePrompt'), '@翻译 保留问题')
  }
  await p.keyboard.press('Escape')
  await select()
  await click('aiToggle')
  await quick('润色')
  await click('aiRun')
  await expectStatus('已点击网页发送')
  const [draft, sent] = await composer()
  assert.ok(
    !draft.includes('@润色') &&
      draft.includes('表达准确') &&
      draft.includes('选中的文字') &&
      !draft.includes('不要发送'),
  )
  assert.equal(sent, 1)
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
  await quick('扩写')
  assert.deepEqual(await composer(), [draft, 1])
  await p.selectOption('#aiProvider', 'yuanbao')
  for (let i = 0; i < 30 && !(await view()); i++) await p.waitForTimeout(100)
  for (const site of ['doubao', 'deepseek']) {
    await p.selectOption('#aiProvider', site)
    await p.fill('#aiPrompt', '@翻译 测试')
    await click('aiRun')
    await expectStatus('已点击网页发送')
    const [wire, n] = await webEdit('[window.submitted,window.sent]')
    assert.equal(n, 1)
    assert.ok(wire.includes('译成英文') && !wire.includes('@翻译'))
  }
  await p.selectOption('#aiProvider', 'yuanbao')
  for (let i = 0; i < 30 && !(await view()); i++) await p.waitForTimeout(100)
  await webEdit(
    "document.body.append(document.querySelector('button').cloneNode(true))",
  )
  await p.fill('#aiPrompt', '按钮不明确')
  await click('aiRun')
  await expectStatus('未确认发送')
  assert.equal((await composer())[1], 0)
  await webEdit(
    "document.querySelector('button').remove();document.querySelector('.ql-editor').textContent=''",
  )
  await webEdit(`document.querySelector('button').remove()
    document.onkeydown = e => {
      if(e.key === 'Enter') {
        window.sent++
        e.target.textContent = ''
      }
    }; true`)
  await p.fill('#aiPrompt', '无按钮回车发送')
  await click('aiRun')
  await expectStatus('已通过回车提交')
  assert.deepEqual(await composer(), ['', 1])
  await webEdit(`window.sent=0
    document.body.insertAdjacentHTML('beforeend', '<button disabled><span class="send-button">↑</span></button>')`)
  await p.fill('#aiPrompt', '等待按钮可用')
  await click('aiRun')
  await p.waitForTimeout(1500)
  assert.equal((await composer())[1], 0)
  await webEdit("document.querySelector('button').disabled=false")
  await expectStatus('已点击网页发送')
  assert.equal((await composer())[1], 1)
  await webEdit(
    "window.sent=0; window.submitted=''; document.querySelector('.ql-editor').textContent='';document.querySelector('.ql-editor').className='loading'",
  )
  await select()
  await quick('缩写')
  await click('aiRun')
  await expectStatus('正在等待')
  await click('add')
  await webEdit("document.querySelector('.loading').className='ql-editor'")
  await p.waitForTimeout(550)
  assert.deepEqual(await composer(), ['', 0])
  await p.locator('#tabs .tab').filter({ hasText: 'demo.md' }).click()
  await click('aiConfig')
  // Exercise the real HTTP transport without contacting the example host.
  await app.evaluate(({ session }, base) => {
    const api = session.fromPartition('ai-api')
    const fetch = api.fetch.bind(api)
    api.fetch = (url, options) => {
      if (url === 'http://model.test:8080/v1/models')
        return Promise.resolve(
          new Response(JSON.stringify({ data: [{ id: 'test' }] })),
        )
      if (url === 'http://model.test:8080/v1/chat/completions') {
        return fetch(base + '/chat/completions', options)
      }
      if (!url.startsWith(base + '/')) throw Error('unexpected target')
      return fetch(url, options)
    }
  }, base)
  const remote = 'http://model.test:8080/v1'
  await p.fill('#aiModel', 'test')
  await p.fill('#aiKey', 'dummy-key-ai')
  await p.fill('#aiBase', remote)
  await click('aiTest')
  await expectStatus('明文', 'aiCheck')
  assert.equal(requests.length, 0)
  await p.check('#aiHttp')
  await click('fetchModels')
  await expectStatus('可用模型 1', 'aiCheck')
  assert.equal(
    await p.locator('#modelNames option').first().getAttribute('value'),
    'test',
  )
  await click('aiTest')
  await expectStatus('连接成功', 'aiCheck')
  assert.equal(requests[0].content, '请仅回答 OK')
  assert.equal(requests[0].key, 'Bearer dummy-key-ai')
  await click('aiSave')
  await p.waitForSelector('#aiSettings', { state: 'hidden' })
  await quick('总结文档')
  await generate()
  assert.equal(await p.innerText('#aiAnswer'), '新的回答')
  assert.equal(requests.length, 2)
  await click('aiConfig')
  assert.ok(await p.isChecked('#aiHttp'))
  await p.fill('#aiBase', remote + '/other')
  assert.ok(!(await p.isChecked('#aiHttp')))
  await p.check('#aiHttp')
  await click('aiSave')
  await expectStatus('更换地址', 'aiCheck')
  await p.check('#aiLocal')
  await click('aiTest')
  await expectStatus('仅本机', 'aiCheck')
  await p.uncheck('#aiLocal')
  await p.fill('#aiBase', 'ftp://model.test/v1')
  await click('aiTest')
  await expectStatus('HTTPS', 'aiCheck')
  assert.equal(requests.length, 2)
  await p.fill('#aiBase', base)
  assert.ok(await p.isHidden('#aiHttp'))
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
  await click('aiClose')
  await click('autosave')
  assert.ok(await p.evaluate(() => cfg.auto))
  await select()
  const beforeAsk = requests.length
  const ask = async () => {
    const closed = await p.isHidden('#aiPanel')
    assert.equal(await p.locator('#aiSelection').count(), 0)
    await p.keyboard.press('Alt+q')
    await p.waitForFunction(
      () => document.activeElement.id === 'aiInlinePrompt',
    )
    assert.equal(await p.isHidden('#aiPanel'), closed)
    assert.ok(await p.evaluate(() => CSS.highlights.has('aiSelection')))
    assert.ok(await p.isHidden('#aiSelection'))
    assert.ok(
      await p.evaluate(() => {
        const rect = document.querySelector('#aiInline').getBoundingClientRect()
        return (
          rect.left >= 0 &&
          rect.top >= 0 &&
          rect.right <= innerWidth &&
          rect.bottom <= innerHeight
        )
      }),
    )
  }
  await ask()
  await p.waitForSelector('#statusTip', { state: 'hidden' })
  await p.keyboard.insertText('@')
  assert.ok((await p.locator('#aiQuick button').count()) > 11)
  assert.equal(await p.innerText('#aiQuick button:first-child span'), '润色')
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Enter')
  assert.equal((await p.inputValue('#aiInlinePrompt')).trim(), '@扩写')
  assert.ok(await p.isHidden('#aiPanel'))
  await p.keyboard.press('Shift+Enter')
  await p.keyboard.insertText('两句')
  assert.equal(await p.inputValue('#aiInlinePrompt'), '@扩写 \n两句')
  await p.dispatchEvent('#aiInlinePrompt', 'keydown', {
    key: 'Enter',
    isComposing: true,
  })
  assert.equal(requests.length, beforeAsk)
  await p.keyboard.press('Enter')
  await p.waitForSelector('#aiAfter:has-text("新的")')
  assert.ok(await p.isHidden('#aiPanel'))
  assert.ok(await p.isDisabled('#aiAccept'))
  assert.equal(await p.innerText('#aiBefore'), '选中的文字')
  await p.keyboard.press('Tab')
  assert.equal(await value(), text)
  finishRevision()
  await p.waitForSelector('#aiAccept:enabled')
  await p.waitForSelector('#statusTip', { state: 'hidden' })
  assert.ok(await p.isVisible('#aiChanges ins'))
  await click('aiDiff')
  assert.equal(await p.innerText('#aiAfter strong'), '新的回答')
  await p.waitForTimeout(1150)
  assert.ok(await p.evaluate(() => !current.dirty && !current.saving))
  assert.equal(fs.readFileSync(file, 'utf8'), text)
  assert.equal(await value(), text)
  await p.keyboard.press('Tab')
  assert.ok(await p.isHidden('#aiReview'))
  assert.ok((await value()).startsWith('**新的回答**'), await value())
  await p.waitForFunction(() => !current.dirty && !current.saving)
  assert.ok(fs.readFileSync(file, 'utf8').startsWith('**新的回答**'))
  await p.keyboard.press('Control+z')
  await p.waitForFunction(
    () =>
      documentValue(current).startsWith('选中的文字') &&
      current.savedText === documentValue(current) &&
      !current.dirty &&
      !current.saving,
  )
  assert.equal(fs.readFileSync(file, 'utf8'), text)
  await click('autosave')
  await click('aiToggle')
  await expectStatus('已写入')
  assert.ok(
    requests.at(-1).content.includes('保持原意和行文风格') &&
      requests.at(-1).content.includes('两句'),
  )
  assert.ok(requests.at(-1).messages[0].content.includes('Markdown'))
  assert.ok((await p.innerText('#aiQuestion')).includes('@扩写'))
  assert.ok(!requests.at(-1).content.includes('@扩写'))
  assert.equal(await p.innerText('#aiAnswer strong'), '新的回答')
  await click('aiCopy')
  assert.equal(await app.evaluate(() => global.aiCopied), '**新的回答**')
  assert.equal(await p.innerText('#aiAnswer'), '新的回答')
  assert.equal(requests.at(-1).messages.length, 4)
  assert.ok(requests.at(-1).messages[1].content.includes('总结这份文档'))
  assert.equal(requests.at(-1).url, '/v1/chat/completions')
  assert.equal(requests.at(-1).key, 'Bearer dummy-key-ai')
  assert.ok(
    requests.at(-1).content.includes('选中的文字') &&
      !requests.at(-1).content.includes('不要发送'),
  )
  assert.equal(await value(), text)
  await select()
  await quick('润色')
  await p.keyboard.insertText(' 暂停预览')
  await click('aiRun')
  await p.waitForSelector('#aiReview')
  assert.ok(await p.isDisabled('#aiAccept'))
  await p.keyboard.press('Escape')
  await expectStatus('已停止')
  assert.equal(await value(), text)
  assert.ok(await p.isHidden('#aiReview'))
  await p.evaluate(() => {
    current.body.focus()
    const selected = document.createRange()
    selected.selectNodeContents(current.body.querySelector('p'))
    getSelection().removeAllRanges()
    getSelection().addRange(selected)
  })
  await quick('扩写')
  await p.fill('#aiPrompt', '@扩写 分成两段')
  await click('aiRun')
  await p.waitForSelector('#aiAccept:enabled')
  await click('aiAccept')
  assert.ok(
    (await value()).startsWith('第一段\n\n第二段\n\n不要发送这段'),
    await value(),
  )
  await p.keyboard.press('Control+z')
  await p.waitForFunction(
    (expected) => documentValue(current) === expected,
    text,
  )
  await p.fill('#aiPrompt', '保留右侧草稿')
  await click('sourceMode')
  await p.evaluate(() =>
    current.sourceView.restoreSelection({ anchor: 0, head: 5 }),
  )
  await p.evaluate(() => current.sourceView.focus())
  await ask()
  await p.keyboard.insertText('@润色 只修改语病')
  await p.keyboard.press('Enter')
  await p.waitForSelector('#aiAccept:enabled')
  assert.equal(await p.innerText('#aiBefore'), '选中的文字')
  await p.keyboard.press('Escape')
  assert.ok(await p.isHidden('#aiReview'))
  assert.equal(await value(), text)
  assert.ok(await p.isDisabled('#aiReplace'))
  await p.evaluate(() =>
    current.sourceView.restoreSelection({ anchor: 0, head: 4 }),
  )
  await p.evaluate(() =>
    current.sourceView.restoreSelection({ anchor: 0, head: 5 }),
  )
  await ask()
  await p.keyboard.insertText('润色')
  await p.keyboard.press('Control+Enter')
  await expectStatus('生成完成')
  assert.equal(await p.inputValue('#aiPrompt'), '保留右侧草稿')
  assert.ok(await p.isHidden('#aiReview'))
  assert.equal(await p.innerText('#aiAnswer h2'), '示例')
  assert.equal(await p.locator('#aiAnswer table td').count(), 2)
  assert.ok((await p.innerText('#aiAnswer pre code')).includes('const n = 1'))
  assert.equal(await p.locator('#aiAnswer img').count(), 0)
  assert.equal(await p.innerText('#aiPast strong'), '新的回答')
  await click('aiInsert')
  assert.ok((await value()).startsWith('选中的文字' + markdown))
  await p.keyboard.press('Control+z')
  await click('splitMode')
  await p.evaluate(() => {
    current.sourceView.focus()
    current.sourceView.restoreSelection({ anchor: 0, head: 3 })
  })
  await ask()
  await p.keyboard.insertText('@翻译 翻译成英语')
  await p.keyboard.press('Enter')
  await expectStatus('生成完成')
  await p.evaluate(() =>
    current.sourceView.replaceMatches([{ from: 0, to: 1, insert: '改' }]),
  )
  await click('aiAccept')
  await expectStatus('已变化')
  assert.ok(await p.isHidden('#aiReview'))
  assert.ok((await value()).startsWith('改'))
  const dragQuestion = async () => {
    const box = await p.evaluate(() => {
      const r = document.createRange()
      r.selectNodeContents(current.body.querySelector('p'))
      const { left, right, top, height } = r.getBoundingClientRect()
      return { left, right, y: top + height / 2 }
    })
    await p.mouse.move(box.left + 1, box.y)
    await p.mouse.down()
    await p.mouse.move(box.right - 1, box.y, { steps: 8 })
    assert.ok(await p.isHidden('#aiSelection'))
    await p.mouse.up()
    await ask()
    assert.match(await p.textContent('#aiInlineSize'), /^5 字符/)
    await p.keyboard.press('Escape')
    assert.ok(await p.isHidden('#aiInline'))
    assert.ok(await p.evaluate(() => !CSS.highlights.has('aiSelection')))
  }
  await p.waitForFunction(() =>
    current.body.querySelector('p')?.textContent.includes('改中的文字'),
  )
  await dragQuestion()
  await click('mode')
  await dragQuestion()
  await quick('翻译')
  await generate()
  assert.ok(await p.isHidden('#aiReview'))
  assert.ok(await p.isDisabled('#aiReplace'))
  await p.fill('#aiPrompt', '突出要点@总结')
  assert.equal(await p.locator('#aiQuick button').count(), 1)
  await p.keyboard.press('Enter')
  assert.equal(await p.inputValue('#aiPrompt'), '@总结文档 突出要点')
  assert.ok(await p.isHidden('#aiQuick'))
  await generate()
  assert.ok(
    requests.at(-1).content.includes('突出要点') &&
      requests.at(-1).content.includes('总结这份文档'),
  )
  assert.ok(requests.at(-1).content.includes('不要发送'))
  assert.ok(
    (await p.isDisabled('#aiReplace')) && (await p.isDisabled('#aiInsert')),
  )

  await p.fill('#aiPrompt', '失败')
  await click('aiRun')
  await expectStatus('401')
  await p.fill('#aiPrompt', '等待')
  await click('aiRun')
  await expectStatus('正在生成')
  await click('aiRun')
  await expectStatus('已停止')
  const firstChat = await p.inputValue('#aiHistory')
  assert.ok(firstChat)
  await p.fill('#aiPrompt', '跨文档流式追问')
  await click('aiRun')
  await p.waitForFunction(
    () => document.querySelector('#aiAnswer strong')?.textContent === '新的',
  )
  assert.equal(requests.at(-1).stream, true)
  assert.deepEqual(
    requests
      .at(-1)
      .messages.slice(-3)
      .map((m) => m.role),
    ['user', 'assistant', 'user'],
  )
  assert.ok(requests.at(-1).messages.at(-3).content.includes('不要发送'))
  assert.equal(requests.at(-1).messages.at(-1).content, '跨文档流式追问')
  await click('add')
  assert.equal(await p.innerText('#aiAnswer'), '新的')
  assert.equal(await p.inputValue('#aiHistory'), firstChat)
  finishStream()
  await expectStatus('生成完成')
  assert.ok(await p.isDisabled('#aiInsert'))
  assert.equal(await p.innerText('#aiAnswer'), '新的回答')
  const messages = requests.at(-1).messages
  await click('aiRetry')
  await expectStatus('生成完成')
  assert.deepEqual(requests.at(-1).messages, messages)
  await click('aiClose')
  await click('aiToggle')
  assert.equal(await p.inputValue('#aiHistory'), firstChat)
  await click('aiNew')
  assert.equal(await p.innerText('#aiAnswer'), '')
  await p.fill('#aiPrompt', '独立会话')
  await generate()
  assert.equal(requests.at(-1).messages.length, 2)
  const secondChat = await p.inputValue('#aiHistory')
  assert.notEqual(firstChat, secondChat)
  await click('aiHistoryToggle')
  await click('manageChats')
  await p.fill('#chatQuery', '跨文档流式追问')
  await p.waitForFunction(
    () => document.querySelectorAll('#chatResults .aiRow').length === 1,
  )
  await p.locator('#chatResults input:not([type=checkbox])').fill('测试重命名')
  await p.locator('#chatResults').getByText('置顶', { exact: true }).click()
  await p.getByText('取消置顶', { exact: true }).waitFor()
  assert.ok((await p.innerText('#aiHistory')).includes('测试重命名'))
  await click('closeChats')
  await p.selectOption('#aiHistory', firstChat)
  await p.waitForSelector('#aiQuestion:has-text("跨文档流式追问")')
  assert.ok(await p.isDisabled('#aiReplace'))
  await click('aiHistoryToggle')
  await click('aiDelete')
  await p.click('#aiDeleteDialog button[value=cancel]')
  assert.equal(await p.inputValue('#aiHistory'), firstChat)
  await click('aiDelete')
  await p.click('#aiDeleteDialog button[value=delete]')
  await p.waitForFunction(
    () => document.querySelector('#aiHistory').value === '',
  )
  assert.equal(await p.locator('#aiHistory option').count(), 2)
  await click('aiHistoryToggle')
  await p.selectOption('#aiHistory', secondChat)
  await p.waitForSelector('#aiQuestion:has-text("独立会话")')
  const historyDir = path.join(profile, 'ai-history')
  const records = fs
    .readdirSync(historyDir, { recursive: true })
    .filter((name) => name.endsWith('.chat'))
  assert.ok(!records.some((name) => name.includes(firstChat)))
  const saved = records.find((name) => name.includes(secondChat))
  assert.ok(
    saved &&
      !fs.readFileSync(path.join(historyDir, saved)).includes('独立会话'),
  )

  await click('create')
  await p.selectOption('#language', 'plain')
  await p.waitForFunction(() => current.language && current.sourceView)
  await p.evaluate(() => {
    current.sourceView.replaceMatches([{ from: 0, to: 0, insert: '测试内容' }])
    current.sourceView.restoreSelection({ anchor: 0, head: 2 })
  })
  await p.evaluate(() => current.sourceView.focus())
  await ask()
  await click('aiInlineCommands')
  await p.locator('#aiQuick').getByText('缩写', { exact: true }).click()
  assert.equal((await p.inputValue('#aiInlinePrompt')).trim(), '@缩写')
  await p.keyboard.press('Enter')
  await expectStatus('生成完成')
  assert.ok(
    requests.at(-1).content.includes('测试') &&
      !requests.at(-1).content.includes('测试内容'),
  )
  assert.equal(await p.innerText('#aiBefore'), '测试')
  await click('aiAccept')
  assert.equal(await value(), '**新的回答**内容')
  await p.keyboard.press('Control+z')
  assert.equal(await value(), '测试内容')
  await click('aiClose')
  assert.equal(fs.readFileSync(file, 'utf8'), text)
  assert.deepEqual(errors, [])
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  // Simulate upgrade from the old endpoint/model-specific directory.
  const oldDir = path.join(historyDir, 'a'.repeat(64))
  fs.mkdirSync(oldDir)
  fs.renameSync(
    path.join(historyDir, saved),
    path.join(oldDir, path.basename(saved)),
  )
  app = await launch()
  const reopened = await app.firstWindow()
  reopened.setDefaultTimeout(8000)
  await reopened.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
  await reopened.click('#aiToggle')
  await reopened.waitForSelector('#aiQuestion:has-text("测试")')
  assert.equal(await reopened.inputValue('#aiHistory'), secondChat)
  assert.equal(await reopened.locator('#aiHistory option').count(), 1)
  assert.equal(await reopened.innerText('#aiAnswer strong'), '新的回答')
  assert.ok(await reopened.isDisabled('#aiInsert'))
  assert.ok((await reopened.innerText('#aiPast')).includes('独立会话'))
  await reopened.fill('#aiPrompt', '继续提问')
  await reopened.click('#aiRun')
  await reopened.waitForFunction(() =>
    document.querySelector('#aiStatus').textContent.includes('生成完成'),
  )
  assert.equal(requests.at(-1).messages[1].content, '独立会话')
  assert.ok(requests.at(-1).messages[3].content.includes('精简以下内容'))
  assert.equal(requests.at(-1).messages[4].content, '**新的回答**')
  assert.equal(requests.at(-1).messages.length, 6)
  // Work in separate test files, with no real provider or clipboard access.
  const ref = path.join(root, 'notes.md'),
    sample = path.join(root, 'cursor.txt')
  fs.writeFileSync(ref, '# 可引用章节\n\n仅这一段\n\n# 另一节\n\n排除这段')
  fs.writeFileSync(sample, '第一段\n\n第二段')
  const q = reopened
  await app.evaluate(({ clipboard }) => {
    clipboard.writeText = (text) => {
      global.aiCopied = text
    }
  })
  q.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  await q.evaluate(
    (paths) => openFiles(paths),
    [{ path: ref, mode: 'source' }, sample],
  )
  await q.waitForFunction(() => current.language && current.sourceView)
  const currentText = () => q.evaluate(() => documentValue(current))
  const shortcut = async (anchor, head) => {
    await q.evaluate(
      ([anchor, head]) => {
        current.sourceView.focus()
        current.sourceView.restoreSelection({ anchor, head })
      },
      [anchor, head],
    )
    await q.keyboard.press('Alt+q')
    await q.waitForFunction(
      () => document.activeElement.id === 'aiInlinePrompt',
    )
  }
  const readyToApply = () => q.waitForSelector('#aiAccept:enabled')
  await q.click('#aiNew')
  await q.click('#aiManage')
  await q.fill('#aiCommandName', '分段优化')
  await q.selectOption('#aiCommandMode', 'replace')
  await q.fill('#aiCommandText', '替换为两个新段落，保留标点。')
  await q.click('#aiCommandSave')
  await q.waitForSelector('#aiCommandDialog', { state: 'hidden' })
  await shortcut(0, 8)
  await q.keyboard.insertText('@分段')
  await q.keyboard.press('Enter')
  assert.ok((await q.inputValue('#aiInlinePrompt')).includes('分段优化'))
  await q.keyboard.press('Enter')
  await readyToApply()
  assert.ok(requests.at(-1).content.includes('替换为两个新段落'))
  assert.equal(await q.locator('.aiKeep').count(), 2)
  await q.fill('#aiRefineText', '再精简一次')
  await q.keyboard.press('Enter')
  await q.waitForSelector('#aiChanges:has-text("精简甲")')
  assert.ok(
    requests.at(-1).content.includes('再精简一次') &&
      requests.at(-1).content.includes('新版乙'),
  )
  await q.click('#aiPrevVersion')
  assert.ok((await q.innerText('#aiChanges')).includes('新版甲'))
  await q.click('#aiNextVersion')
  await q.locator('.aiKeep').last().click()
  await q.click('#aiPrevVersion')
  await q.click('#aiNextVersion')
  assert.equal(
    await q.locator('.aiKeep').last().getAttribute('aria-pressed'),
    'false',
  )
  await q.click('#aiAccept')
  assert.equal(await currentText(), '精简甲\n\n第二段')
  await q.keyboard.press('Control+z')
  assert.equal(await currentText(), '第一段\n\n第二段')
  await shortcut(3, 3)
  await q.keyboard.insertText('光标续写测试')
  await q.keyboard.press('Enter')
  await readyToApply()
  assert.equal(await currentText(), '第一段\n\n第二段')
  await q.keyboard.press('Tab')
  assert.equal(await currentText(), '第一段新的回答\n\n第二段')
  await q.keyboard.press('Control+z')
  await shortcut(3, 3)
  await q.keyboard.insertText('@续写')
  await q.keyboard.press('Enter')
  assert.ok((await q.inputValue('#aiInlinePrompt')).includes('光标前文'))
  await q.keyboard.press('Backspace')
  await q.keyboard.press('Backspace')
  assert.equal(await q.inputValue('#aiInlinePrompt'), '')
  await q.keyboard.press('Escape')
  await q.click('#aiNew')
  await q.click('#aiAttach')
  await q
    .locator('.aiReference')
    .filter({ hasText: 'notes.md' })
    .locator('summary')
    .click()
  await q.locator('.aiFile').filter({ hasText: '可引用章节' }).click()
  assert.ok((await q.inputValue('#aiPrompt')).includes('notes.md'))
  await q.keyboard.insertText('对比材料')
  await q.click('#aiRun')
  await q.waitForFunction(() =>
    document.querySelector('#aiStatus').textContent.includes('生成完成'),
  )
  assert.ok(
    requests.at(-1).content.includes('仅这一段') &&
      !requests.at(-1).content.includes('排除这段') &&
      !requests.at(-1).content.includes(root),
  )
  await q.fill('#aiPrompt', '第二轮')
  await q.click('#aiRun')
  await q.waitForFunction(() =>
    document.querySelector('#aiStatus').textContent.includes('生成完成'),
  )
  assert.equal(requests.at(-1).content, '第二轮')
  const original = await q.inputValue('#aiHistory')
  const first = q.locator('#aiPast .aiMessageTools').first()
  await first.getByText('插入光标处').click()
  await readyToApply()
  await q.keyboard.press('Escape')
  assert.equal(await currentText(), '第一段\n\n第二段')
  await first.getByText('重新生成').click()
  await q.waitForFunction(
    (previous) => document.querySelector('#aiHistory').value !== previous,
    original,
  )
  assert.equal(requests.at(-1).messages.length, 2)
  await q.click('#aiHistoryToggle')
  await q.selectOption('#aiHistory', original)
  await q.waitForSelector('#aiQuestion:has-text("第二轮")')
  await q.click('#aiManage')
  await q.click('#aiCommandCancel')
  // Edit an earlier question with its original reference and branch history.
  await q.fill('#aiPrompt', '暂存的问题')
  await q.locator('#aiPast .aiEditActions button').first().click()
  assert.match(await q.inputValue('#aiPrompt'), /^#原始材料\s+对比材料$/)
  await q.fill('#aiPrompt', '变更的问题 #原始材料')
  await q.click('#aiRun')
  await q.waitForFunction(
    (previous) => document.querySelector('#aiHistory').value !== previous,
    original,
  )
  assert.equal(requests.at(-1).messages.length, 2)
  assert.ok(requests.at(-1).content.includes('仅这一段'))
  assert.equal(await q.inputValue('#aiPrompt'), '暂存的问题')
  await q.click('#aiNew')
  const done = async () =>
    q.waitForFunction(() =>
      document.querySelector('#aiStatus').textContent.includes('生成完成'),
    )
  await q.fill('#aiPrompt', '@翻译 哈哈 #nts')
  await q.keyboard.press('ArrowRight')
  await q.keyboard.press('Enter')
  await q.keyboard.insertText('你是做')
  assert.equal(
    (await q.inputValue('#aiPrompt')).trim(),
    '@翻译 哈哈 #notes.md 你是做',
  )
  assert.deepEqual(await q.locator('#aiComposer mark').allTextContents(), [
    '@翻译',
    '#notes.md',
  ])
  await q.click('#aiExpand')
  const expanded = await q.innerText('#aiPreviewPrompt pre')
  assert.match(expanded, /哈哈[\s\S]*仅这一段[\s\S]*你是做/)
  assert.ok(
    expanded.includes('仅这一段') &&
      expanded.includes('排除这段') &&
      !expanded.includes('@翻译') &&
      expanded.includes('译成英文'),
  )
  await q.keyboard.press('Escape')
  await q.fill('#aiPrompt', '@翻译 ' + '多行内容\n'.repeat(18) + '#notes.md ')
  await q
    .locator('#aiPrompt')
    .evaluate((input) => (input.scrollTop = input.scrollHeight))
  await q.waitForFunction(
    () => {
      const input = document.querySelector('#aiPrompt')
      return (
        input.scrollTop > 0 &&
        Math.abs(input.scrollTop - input.previousElementSibling.scrollTop) <= 1
      )
    },
    null,
    { timeout: 3000 },
  )
  await q.fill('#aiPrompt', '移除引用')
  assert.equal(await q.locator('#aiComposer mark').count(), 0)
  await q.click('#aiExpand')
  assert.ok(!(await q.innerText('#aiPreviewPrompt pre')).includes('排除这段'))
  await q.keyboard.press('Escape')
  await q.fill('#aiPrompt', '前段 #nts')
  await q.keyboard.press('ArrowRight')
  await q.keyboard.press('ArrowDown')
  await q.keyboard.press('ArrowLeft')
  assert.equal(await q.locator('#aiQuick button').count(), 1)
  await q.keyboard.press('ArrowRight')
  await q.keyboard.press('ArrowDown')
  await q.keyboard.press('Enter')
  assert.ok((await q.inputValue('#aiPrompt')).includes('可引用章节'))
  await q.keyboard.insertText('中段 #nts')
  await q.keyboard.press('ArrowRight')
  await q.keyboard.press('ArrowDown')
  await q.keyboard.press('ArrowDown')
  await q.keyboard.press('Enter')
  await q.keyboard.insertText('后段')
  await q.click('#aiExpand')
  const ordered = await q.textContent('#aiPreviewPrompt pre')
  await q.keyboard.press('Escape')
  await q.click('#aiRun')
  await done()
  assert.equal(requests.at(-1).content, ordered)
  assert.match(
    ordered,
    /前段[\s\S]*仅这一段[\s\S]*中段[\s\S]*排除这段[\s\S]*后段/,
  )

  await q.evaluate(() => {
    const s = getSelection(),
      n = document.querySelector('#aiAnswer p').firstChild
    s.setBaseAndExtent(n, 0, n, 2)
  })
  await q.click('#aiSelectionTools button:has-text("引用追问")')
  assert.ok((await q.inputValue('#aiPrompt')).includes('#回答摘录'))
  await q.keyboard.insertText('解释这两个字')
  await q.click('#aiRun')
  await done()
  assert.ok(
    requests.at(-1).content.includes('新的') &&
      !requests.at(-1).content.includes('新的回答'),
  )
  await shortcut(0, 3)
  await q.fill('#aiInlinePrompt', '@分段优化 保留专有名词')
  await q.keyboard.press('Enter')
  await readyToApply()
  await q.click('#aiDiscard')
  await q.evaluate(() => {
    current.sourceView.focus()
    current.sourceView.restoreSelection({ anchor: 5, head: 8 })
  })
  await q.keyboard.press('Alt+Shift+q')
  await readyToApply()
  assert.equal(requests.at(-1).messages.length, 2)
  assert.match(requests.at(-1).content, /保留专有名词[\s\S]*第二段/)
  assert.ok(!requests.at(-1).content.includes('第一段'))
  await q.click('#aiDiscard')
  await shortcut(0, 3)
  await q.fill('#aiInlinePrompt', '@批注 请审阅')
  await q.keyboard.press('Enter')
  await q.waitForSelector('.aiNoteCard:visible')
  assert.equal(await q.innerText('.aiNoteBody blockquote'), '第一段')
  assert.equal(await currentText(), '第一段\n\n第二段')
  assert.equal(
    (await q.evaluate(() => call('aiNotes', current.path))).length,
    1,
  )
  await q.click('.aiNoteCard button:has-text("收起")')
  await q.click('#mode')
  await q.click('.aiNoteAll')
  await q.click('.aiNoteCard button:has-text("插入正文")')
  await q.waitForSelector('#aiReview')
  assert.ok(await q.evaluate(() => !current.reading))
  await q.click('#aiDiscard')
  assert.equal(await currentText(), '第一段\n\n第二段')
  await q.click('#mode')
  await q.click('.aiNoteAll')
  await q.click('.aiNoteCard button:has-text("删除")')
  await q.click('.aiNoteCard button:has-text("确认删除")')
  await q.waitForSelector('.aiNoteAll', { state: 'hidden' })
  assert.equal(
    (await q.evaluate(() => call('aiNotes', current.path))).length,
    0,
  )
  await q.evaluate((path) => activate(tabs.find((t) => t.path === path)), ref)
  await q.evaluate(() => {
    current.sourceView.focus()
    current.sourceView.restoreSelection({ anchor: 9, head: 10 })
  })
  await q.fill('#aiPrompt', '按选区提问')
  await q.click('#aiExpand')
  const selected = await q.innerText('#aiPreviewPrompt pre')
  assert.ok(selected.includes('<材料>') && !selected.includes('排除这段'))
  await q.keyboard.press('Escape')
  await q.click('#aiRun')
  await done()
  const keepHistory = await q.inputValue('#aiHistory')
  await q.click('#aiConfig')
  await q.selectOption('#aiProfile', '-1')
  await q.fill('#aiModel', 'second')
  await q.fill('#aiBase', base)
  await q.click('#aiSave')
  await q.waitForSelector('#aiSettings', { state: 'hidden' })
  await q.waitForFunction(
    () => document.querySelector('#aiProfiles').value === '1',
  )
  assert.equal(await q.inputValue('#aiHistory'), keepHistory)
  assert.ok(await q.isVisible('#aiAnswer p'))
  assert.equal(await q.locator('#aiComposer .aiRow #aiProfiles').count(), 1)
  await q.fill('#aiPrompt', '保留侧栏输入')
  await shortcut(0, 3)
  await q.fill('#aiInlinePrompt', '@翻译 #nts')
  await q.keyboard.press('ArrowRight')
  await q.keyboard.press('Enter')
  for (const value of ['0', '1']) {
    await q.selectOption('#aiInlineSource', value)
    await q.waitForFunction(
      (v) =>
        document.activeElement.id === 'aiInlinePrompt' &&
        document.querySelector('#aiProfiles').value === v,
      value,
    )
    assert.deepEqual(await q.locator('#aiInline mark').allTextContents(), [
      '@翻译',
      '#notes.md',
    ])
    assert.equal(await q.inputValue('#aiPrompt'), '保留侧栏输入')
  }
  await q.evaluate(() =>
    document.body.style.setProperty('--aiPreferred', '316px'),
  )
  for (const id of ['aiComposer', 'aiInline']) {
    if (process.env.INK_SCREENSHOTS || process.env.INK_AI_SCREENSHOTS)
      await q.locator('#' + id).screenshot({ path: 'dist/temp/' + id + '.png' })
    assert.ok(
      await q
        .locator('#' + id + ' .aiRow')
        .evaluate(
          (row) =>
            row.scrollWidth <= row.clientWidth &&
            row.querySelector('select').offsetWidth <= 128 &&
            getComputedStyle(row.querySelector('[id$="Expand"]'))
              .borderTopStyle === 'solid',
        ),
    )
  }
  await q.evaluate(() => document.body.style.removeProperty('--aiPreferred'))
  await q.keyboard.press('Escape')
  await q.fill('#aiPrompt', '第二个服务')
  await q.click('#aiRun')
  await done()
  assert.ok(!requests.at(-1).key)
  assert.ok(requests.at(-1).messages.at(-3).content.includes('按选区提问'))
  await q.fill('#aiPrompt', '专属草稿')
  await q.selectOption('#aiProfiles', '0')
  await q.waitForSelector('#aiQuestion:has-text("第二个服务")')
  assert.equal(await q.inputValue('#aiPrompt'), '专属草稿')
  assert.equal(await q.inputValue('#aiHistory'), keepHistory)
  await q.fill('#aiPrompt', '公式与流程')
  await q.click('#aiRun')
  await done()
  await q.waitForSelector('#aiAnswer .katex')
  await q.click('#aiAnswer .aiCodeActions button:has-text("预览图表")')
  await q.frameLocator('#aiAnswer iframe').locator('svg').first().waitFor()
  await q.click('#aiAnswer .aiCodeActions button:has-text("复制")')
  await q.click('#aiAnswer .aiCodeActions button:has-text("插入")')
  await readyToApply()
  await q.click('#aiDiscard')
  await q.click('#aiCommands')
  await q.locator('#aiQuick').getByText('审阅全文', { exact: true }).click()
  assert.match(await q.inputValue('#aiPrompt'), /@审阅全文/)
  await q.click('#aiRun')
  await q.waitForSelector('.aiNoteCard:visible')
  assert.equal(await q.innerText('.aiNoteCard strong'), '全文审阅')
  assert.ok(
    requests.at(-1).content.includes('仅这一段') &&
      requests.at(-1).content.includes('排除这段'),
  )
  const noteDir = path.join(profile, 'ai-notes')
  const noteFile = fs.readdirSync(noteDir).find((n) => n.endsWith('.notes'))
  assert.ok(!fs.readFileSync(path.join(noteDir, noteFile)).includes('新的回答'))
  await q.click('.aiNoteCard button:has-text("引用追问")')
  assert.ok((await q.inputValue('#aiPrompt')).includes('AI 批注'))
  await q.click('#aiManage')
  await q.selectOption('#aiCommandList', '0')
  assert.equal(await q.inputValue('#aiCommandName'), '分段优化')
  await q.click('#aiCommandDelete')
  await q.click('#aiCommandDelete')
  assert.deepEqual(await q.evaluate(() => cfg.aiCommands), [])
  const rich = path.join(root, 'paragraphs.md')
  fs.writeFileSync(rich, '正文甲\n\n正文乙\n\n## 下一节\n\n保留内容')
  await q.evaluate((path) => openFiles([path]), rich)
  await q.waitForFunction(
    (path) => current.path === path && current.body?.querySelector('h2'),
    rich,
  )
  await q.evaluate(() => {
    current.body.focus()
    const r = document.createRange()
    const paragraphs = current.body.querySelectorAll('p')
    r.selectNodeContents(paragraphs[0])
    r.setEndAfter(paragraphs[1])
    getSelection().removeAllRanges()
    getSelection().addRange(r)
  })
  await q.keyboard.press('Alt+q')
  await q.fill('#aiInlinePrompt', '@润色 分成两段')
  await q.keyboard.press('Enter')
  await readyToApply()
  assert.ok(requests.at(-1).content.includes('正文甲\n\n正文乙'))
  assert.ok(await q.isHidden('#aiReplace'))
  await q.click('#aiAccept')
  assert.equal(
    (await currentText()).trim(),
    '第一段\n\n第二段\n\n## 下一节\n\n保留内容',
  )
  assert.deepEqual(errors, [])
  const sourceFile = path.join(root, 'source-selection.md')
  const line = '__粗体__ 与 [链接](./a.md) 及 $x^2$'
  const fence = '~~~mermaid\ngraph LR\nA-->B\n~~~'
  const table = '|A|B|\n|---|---|\n|x|y|'
  const math = '$$\na+b\n$$'
  const code = '~~~js\nconst a=1\n~~~'
  const fixture = [line, fence, table, math, code, '不应附带的段落'].join(
    '\n\n',
  )
  fs.writeFileSync(sourceFile, fixture)
  await q.evaluate((path) => openFiles([path]), sourceFile)
  await q.waitForFunction(
    (path) => current.path === path && current.body?.querySelector('table'),
    sourceFile,
  )
  const partial = await q.evaluate(() => {
    const t = current
    const code = t.body.querySelector(
      '[data-type="code-block"]:last-of-type .vditor-wysiwyg__preview > code',
    )
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT)
    const position = (at) => {
      walker.currentNode = code
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (at <= node.length) return [node, at]
        at -= node.length
      }
      throw Error('代码选区不存在')
    }
    const r = document.createRange()
    r.setStart(...position(6))
    r.setEnd(...position(9))
    const extract = () => aiRangeMarkdown(t, r, documentValue(t))
    const inside = extract()
    r.setEnd(t.body.lastElementChild.firstChild, 2)
    const across = extract()
    r.setStartBefore(t.body.querySelector('[data-type="math-block"]'))
    r.setEnd(...position(5))
    return [inside, across, extract()]
  })
  assert.deepEqual(partial, ['a=1', 'a=1\n\n不应', math + '\n\nconst'])
  await q.click('#aiNew')
  for (const mode of ['edit', 'reading', 'split', 'source']) {
    await q.evaluate((mode) => setMode(current, mode), mode)
    if (mode !== 'source') {
      const samples = await q.evaluate(() => {
        const body = current.body
        return [
          'strong',
          'a',
          'table',
          '[data-type="math-block"] .vditor-wysiwyg__preview',
          '[data-type="code-block"] .vditor-wysiwyg__preview',
          '[data-type="code-block"]:last-of-type .vditor-wysiwyg__preview',
        ].map((selector) => {
          const r = document.createRange()
          r.selectNodeContents(body.querySelector(selector))
          return aiRangeMarkdown(current, r, documentValue(current))
        })
      })
      assert.deepEqual(samples, [
        '__粗体__',
        '[链接](./a.md)',
        table,
        math,
        fence,
        code,
      ])
    }
    for (const source of mode === 'split'
      ? [false, true]
      : [mode === 'source']) {
      await q.evaluate(
        ({ source, length }) => {
          if (source) {
            current.sourceView.focus()
            current.sourceView.restoreSelection({ anchor: 0, head: length })
          } else {
            current.body.focus()
            const r = document.createRange()
            r.selectNodeContents(current.body.querySelector('p'))
            getSelection().removeAllRanges()
            getSelection().addRange(r)
          }
        },
        { source, length: line.length },
      )
      await q.keyboard.press('Alt+q')
      await q.click('#aiInlineExpand')
      assert.equal(await q.textContent('#aiPreviewPrompt pre'), line, mode)
      await q.keyboard.press('Escape')
      await q.fill('#aiInlinePrompt', '解释源码')
      await q.keyboard.press('Enter')
      await done()
      assert.equal(
        requests.at(-1).content,
        '解释源码\n\n<材料>\n' + line + '\n</材料>',
        mode,
      )
    }
  }
  await q.evaluate(() => {
    current.sourceView.focus()
    current.sourceView.restoreSelection({ anchor: 0, head: 0 })
  })
  await q.keyboard.press('Alt+q')
  await q.click('#aiInlineExpand')
  assert.equal(await q.textContent('#aiPreviewPrompt pre'), '无内容')
  assert.equal(await currentText(), fixture)
  assert.deepEqual(errors, [])
  await q.keyboard.press('Escape')
  await q.keyboard.press('Escape')
  const longFile = path.join(root, 'anchors.md')
  const longText =
    Array.from({ length: 120 }, (_, i) => '行' + i + ' 定位测试 **正文**').join(
      '\n\n',
    ) + '\n'
  fs.writeFileSync(longFile, longText)
  await q.evaluate((path) => openFiles([path]), longFile)
  await q.waitForFunction(
    (path) => current.path === path && current.body?.querySelector('p'),
    longFile,
  )
  for (const [mode, source] of [
    ['edit', false],
    ['reading', false],
    ['split', false],
    ['split', true],
    ['source', true],
  ]) {
    await q.evaluate(
      ({ mode, source }) => {
        setMode(current, mode)
        if (source) current.sourceView.focus()
        else current.body.focus()
      },
      { mode, source },
    )
    await q.keyboard.press('Control+a')
    const before = await q.evaluate((source) => {
      const viewport = source ? current.sourceView.scroll : current.body
      viewport.scrollTop = 360
      return viewport.scrollTop
    }, source)
    await q.waitForTimeout(120)
    await q.keyboard.press('Alt+q')
    await q.waitForSelector('#aiInline:visible')
    assert.match(
      await q.textContent('#aiInlineSize'),
      /^全文 · [\d,]+ 字符$/,
      mode,
    )
    const layout = await q.evaluate((source) => {
      const viewport = source ? current.sourceView.scroll : current.body
      const pane = viewport.getBoundingClientRect()
      const box = document.querySelector('#aiInline').getBoundingClientRect()
      return {
        x: Math.abs(box.left + box.width / 2 - pane.left - pane.width / 2),
        gap: pane.bottom - box.bottom,
        width: box.width,
        available: pane.width,
        scroll: viewport.scrollTop,
      }
    }, source)
    assert.ok(
      layout.x < 1 &&
        Math.abs(layout.gap - 24) < 1 &&
        layout.width <= layout.available,
      JSON.stringify({ mode, source, layout }),
    )
    assert.equal(layout.scroll, before, mode)
    await q.click('#aiInlineExpand')
    await checkPreview(q, '#aiInlineExpand')
    assert.equal(await q.textContent('#aiPreviewPrompt pre'), longText)
    await q.keyboard.press('Escape')
    await q.keyboard.press('Escape')
  }
  for (const source of [false, true]) {
    for (const direction of ['backward', 'forward', 'caret', 'outside']) {
      const expected = await q.evaluate(
        ({ source, direction }) => {
          const t = current
          setMode(t, source ? 'source' : 'edit')
          const viewport = source ? t.sourceView.scroll : t.body
          viewport.scrollTop = 0
          return new Promise((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const back = direction === 'backward'
                const caret = direction === 'caret'
                const outside = direction === 'outside'
                let rect
                if (source) {
                  t.sourceView.focus()
                  const lines = documentValue(t).split('\n')
                  const a = lines.slice(0, 14).join('\n').length + 2
                  const b = outside
                    ? documentValue(t).length - 5
                    : caret
                      ? a
                      : a + 5
                  t.sourceView.restoreSelection({
                    anchor: back ? b : a,
                    head: back ? a : b,
                  })
                  rect = t.sourceView.caretBox(back ? a : b, back)
                } else {
                  t.body.focus()
                  const ps = t.body.querySelectorAll('p')
                  const n = ps[6].firstChild
                  const end = outside ? ps[110].firstChild : n
                  getSelection().setBaseAndExtent(
                    n,
                    back ? 5 : 1,
                    end,
                    back || caret ? 1 : 5,
                  )
                  const r = getSelection().getRangeAt(0).cloneRange()
                  r.collapse(back)
                  rect = r.getBoundingClientRect()
                }
                resolve(
                  outside
                    ? viewport.getBoundingClientRect().bottom - 24
                    : back
                      ? rect.top - 8
                      : rect.bottom + 8,
                )
              }),
            ),
          )
        },
        { source, direction },
      )
      await q.keyboard.press('Alt+q')
      const box = await q.locator('#aiInline').boundingBox()
      const y =
        box.y + (['backward', 'outside'].includes(direction) ? box.height : 0)
      assert.ok(
        Math.abs(y - expected) < 2,
        JSON.stringify({ source, direction, expected, y }),
      )
      await q.keyboard.press('Escape')
    }
  }
  assert.deepEqual(errors, [])
  const { messages: build } = require('../src/ai-history.cjs')
  const history = Array.from({ length: 12 }, (_, i) => ({
    prompt: String(i),
    answer: 'a',
  }))
  assert.equal(build(history, 'q')[0].content, '2')
  assert.equal(build(history, 'q'.repeat(199998)).length, 1)
  console.log(
    'PASS AI notes, scopes, models, version switch, replay, branches, partial answers, math and diagrams, isolated AI web, guarded send, draft protection, encrypted API, inline prompt, @ commands, Markdown display and raw insertion, in-place review, autosave and undo, draft retention, Enter and IME, live stream, cross-tab history, retry, deletion, restart, insert, undo, conflicts and cancellation',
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
