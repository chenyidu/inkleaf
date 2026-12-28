const { _electron } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const temp = require('../scripts/dev-temp.cjs')('ink-mode-')
const file = path.join(temp, '原文.md')
const source =
  '# 第一章  \n\n\n正文 **加粗**  \n下一行\n\n|格式| 内容  |\n|---|---------|\n| 甲 |乙|\n\n## 代码\n\n```js\nconst foo = 123\n```\n\n## 结束'
const bytes = (s) => '\ufeff' + s.replaceAll('\n', '\r\n')
fs.writeFileSync(file, bytes(source))
let app, p
const errors = []
async function start() {
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(temp, 'data'),
      file,
    ],
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => {
    console.error(e.message)
    errors.push(e.message)
  })
  await p.waitForFunction(
    () => typeof current !== 'undefined' && !!current?.editor && loaded,
  )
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
;(async () => {
  await start()
  const mode = () => p.evaluate(() => current.mode)
  const text = () => p.evaluate(() => documentValue(current))
  const cycle = () => p.keyboard.press('Control+e')
  assert.deepEqual(await p.locator('#modes span').allTextContents(), [
    '即时',
    '分屏',
    '源码',
    '阅读',
  ])
  assert.equal(await mode(), 'edit')
  await cycle()
  assert.equal(await mode(), 'split')
  await cycle()
  assert.equal(await mode(), 'source')
  assert.equal(await text(), source)
  await p.keyboard.press('Control+s')
  await p.waitForTimeout(180)
  assert.equal(fs.readFileSync(file, 'utf8'), bytes(source))
  await p.keyboard.press('Control+End')
  await p.keyboard.insertText('部分')
  await cycle()
  assert.equal(await mode(), 'reading')
  await p.waitForSelector('#statusTip:has-text("Ctrl+E")')
  await cycle()
  assert.equal(await mode(), 'edit')
  await cycle()
  assert.equal(await mode(), 'split')
  await p.waitForFunction(() => current.body.textContent.includes('结束部分'))
  await p.keyboard.press('Control+End')
  await p.waitForSelector('#statusTip:has-text("唤起 AI")')
  await p.keyboard.press('Space')
  assert.equal(await text(), source + '部分 ')
  assert.ok(await p.isHidden('#claudePanel'))
  await p.keyboard.press('Backspace')
  await p.keyboard.insertText('测试')
  await p.waitForFunction(() =>
    current.body.textContent.includes('结束部分测试'),
  )
  assert.equal(await text(), source + '部分测试')
  assert(await p.evaluate(() => !current.body.isContentEditable))
  await p.click('#editMode')
  assert.equal(await mode(), 'edit')
  assert.equal(await text(), source + '部分测试')
  await p.click('#sourceMode')
  await p.waitForSelector('#statusTip:has-text("唤起 AI")')
  await p.keyboard.press('Control+f')
  await p.waitForSelector('#find #query')
  await p.keyboard.press('Escape')
  await p.click('#autosave')
  await p.waitForFunction(() => current.saved)
  assert.equal(fs.readFileSync(file, 'utf8'), bytes(source + '部分测试'))
  await p.click('#splitMode')
  await p.click('#settings')
  for (const theme of [
    '浅色',
    '暖纸',
    '青瓷',
    '雾紫',
    '深色',
    '夜航',
    '松墨',
    '可可',
  ]) {
    await p.click('[data-name="' + theme + '"]')
    assert(await p.evaluate((theme) => cfg.theme === theme, theme))
  }
  await p.click('[data-name="暖纸"]')
  await p.selectOption('#opt-font', 'LXGW WenKai')
  await p.selectOption('#opt-latin', 'Inter Variable')
  await p.selectOption('#opt-mono', 'JetBrains Mono Variable')
  const rows = () =>
    p.locator('.vditor:visible code.hljs .vditor-linenumber__rows')
  const preview = p.locator('.vditor:visible code.hljs').first()
  const originalCode = await preview.textContent()
  await p.check('#opt-lines')
  await rows().waitFor({ state: 'visible' })
  assert.equal(await preview.textContent(), originalCode)
  await p.uncheck('#opt-lines')
  await rows().waitFor({ state: 'hidden' })
  await p.check('#opt-wrap')
  await p.check('#opt-lines')
  await rows().waitFor({ state: 'visible' })
  assert.equal(await rows().count(), 1)
  assert.equal(await preview.textContent(), originalCode)
  await p.uncheck('#opt-wrap')
  assert.equal(await text(), source + '部分测试')
  assert.ok(await p.evaluate(() => !current.dirty && !current.saving))
  await p.selectOption('#opt-syntax', 'nord')
  await p.waitForFunction(() =>
    document.querySelector('#vditorHljsStyle')?.href.includes('nord.min.css'),
  )
  const fonts = await p.evaluate(async () => {
    const names = [
      'LXGW WenKai',
      'Noto Sans SC Variable',
      'Noto Serif SC Variable',
      'JetBrains Mono Variable',
      'Inter Variable',
      'Lora Variable',
      'Fira Code Variable',
      'Source Code Pro Variable',
    ]
    return Promise.all(
      names.map(
        async (n, i) =>
          (
            await document.fonts.load(
              '16px "' + n + '"',
              i < 3 ? '中文山海' : 'Aa123',
            )
          ).length,
      ),
    )
  })
  assert(fonts.every(Boolean))
  await p.evaluate(() => document.fonts.ready)
  if (process.env.INK_SCREENSHOTS)
    await p.locator('#prefs').screenshot({ path: 'dist/temp/options.png' })
  await p.click('#done')
  if (process.env.INK_SCREENSHOTS)
    await p.screenshot({ path: 'dist/temp/foursplit.png' })
  console.log(
    await p.evaluate(() => [
      getComputedStyle(current.body).font,
      getComputedStyle(document.querySelector('.cm-scroller')).font,
      getComputedStyle(current.body.querySelector('code.hljs')).backgroundColor,
    ]),
  )
  await p.evaluate(() => persist())
  await stop()
  await start()
  assert.equal(await mode(), 'split')
  assert.equal(await text(), source + '部分测试')
  assert(
    await p.evaluate(
      () => cfg.theme === '暖纸' && cfg.mono === 'JetBrains Mono Variable',
    ),
  )
  await rows().waitFor({ state: 'visible' })
  await p.click('#mode')
  await p.click('#settings')
  await p.uncheck('#opt-lines')
  await rows().waitFor({ state: 'hidden' })
  await p.check('#opt-lines')
  await rows().waitFor({ state: 'visible' })
  await p.click('#done')
  await p.click('#editMode')
  await p.click('#settings')
  await p.uncheck('#opt-lines')
  await rows().waitFor({ state: 'hidden' })
  await p.click('#done')
  await p.locator('.vditor-wysiwyg h1').click()
  await p.keyboard.press('End')
  await p.keyboard.insertText('即时')
  await p.click('#sourceMode')
  assert((await text()).includes('即时'))
  const long = path.join(temp, '长文.md')
  fs.writeFileSync(
    long,
    Array.from(
      { length: 70 },
      (_, i) => '## 标题 ' + i + '\n\n正文段落 ' + i + '\n\n',
    ).join(''),
  )
  await p.evaluate((long) => openFiles([long]), long)
  await p.click('#splitMode')
  await p.waitForTimeout(300)
  await p.evaluate(() => {
    current.scroll.scrollTop = current.scroll.scrollHeight / 2
  })
  await p.waitForFunction(() => current.body.scrollTop > 500)
  // Wait for CodeMirror to measure newly visible lines before reversing the scroll direction.
  await p.waitForTimeout(300)
  await p.evaluate(() => (current.body.scrollTop = 0))
  await p.waitForFunction(() => current.scroll.scrollTop < 10)
  await p.click('#outlineToggle')
  await p.locator('#outlineList button').last().click()
  await p.waitForFunction(() => current.body.scrollTop > 500)
  await p.locator('.tab').first().click()
  assert.equal(await mode(), 'source')
  assert((await text()).includes('即时'))
  const mixed = path.join(temp, '图文混排.md')
  const prose = Array.from(
    { length: 15 },
    (_, i) =>
      '第' + i + '段。' + '这是一段会随窗口宽度自动折行的文字。'.repeat(6),
  ).join('\n\n')
  const content = [
    prose,
    '```mermaid\ngraph TD\n' +
      Array.from({ length: 14 }, (_, i) => 'A' + i + '-->A' + (i + 1)).join(
        '\n',
      ) +
      '\n```',
    '## 图后定位',
    prose,
    '$$\n\\frac{a}{b} = c\n$$',
    '|项目|数据|\n|---|---|\n|甲|1|\n|乙|2|',
    '## 公式后定位',
    prose,
  ].join('\n\n')
  fs.writeFileSync(mixed, content)
  await p.evaluate((file) => openFiles([file]), mixed)
  // This diagram starts more than a viewport beyond the fold. Bring it
  // into the reading area before asserting the rendered geometry.
  await p.evaluate(() =>
    current.body.querySelector('[data-type="code-block"]').scrollIntoView(),
  )
  await p.waitForFunction(
    () =>
      current.body.querySelector('[data-type="code-block"] svg') &&
      current.body.querySelector('.katex'),
  )
  const lineOf = (title) => content.split('\n').indexOf('## ' + title)
  const jump = async (title) =>
    p.evaluate((title) => {
      const b = current.body
      const h = [...b.querySelectorAll('h2')].find(
        (h) => h.textContent === title,
      )
      b.scrollTop +=
        h.getBoundingClientRect().top - b.getBoundingClientRect().top
    }, title)
  const check = async (title) => {
    await p.waitForTimeout(350)
    const offsets = await p.evaluate(
      ({ title, line }) => {
        const t = current,
          b = t.body
        const h = [...b.querySelectorAll('h2')].find(
          (h) => h.textContent === title,
        )
        const row = [...t.pane.querySelectorAll('.cm-line')].find((el) =>
          el.textContent.includes(title),
        )
        return {
          mode: t.mode,
          preview:
            t.mode === 'source'
              ? 0
              : h.getBoundingClientRect().top - b.getBoundingClientRect().top,
          source: usesSource(t)
            ? row
              ? row.getBoundingClientRect().top -
                t.scroll.getBoundingClientRect().top
              : 999
            : 0,
          line,
          position: t.position,
        }
      },
      { title, line: lineOf(title) },
    )
    console.log(offsets)
    assert(Math.abs(offsets.preview) < 6 && Math.abs(offsets.source) < 6)
  }
  await jump('图后定位')
  await p.waitForTimeout(150)
  for (const id of [
    'splitMode',
    'sourceMode',
    'mode',
    'editMode',
    'splitMode',
  ]) {
    await p.click('#' + id)
    await check('图后定位')
  }
  // The middle of a very tall diagram must map to the middle of its fence.
  const mid = content.split('\n').findIndex((s) => s.endsWith('mermaid')) + 8.5
  await p.evaluate(() => {
    const b = current.body,
      rect = b.querySelector('[data-type="code-block"]').getBoundingClientRect()
    b.scrollTop += rect.top + rect.height / 2 - b.getBoundingClientRect().top
  })
  await p.waitForFunction(
    (mid) => Math.abs(current.sourceView.lineAtTop() - mid) < 0.1,
    mid,
  )
  await jump('公式后定位')
  await check('公式后定位')
  await p.evaluate(() => {
    current.body.querySelector('[data-type="code-block"]').style.paddingBottom =
      '420px'
  })
  await check('公式后定位')
  await p.evaluate((line) => {
    current.scroll.scrollTop = current.sourceView.topAtLine(line)
  }, lineOf('图后定位'))
  await check('图后定位')
  await p.evaluate(() => {
    current.scroll.scrollTop = 0
  })
  await p.waitForFunction(() => current.body.scrollTop === 0)

  // One wrapped paragraph, no headings. Progress follows the last visible
  // text, including the first screen, and moves backwards on upward scroll.
  const progressFile = path.join(temp, '阅读进度.md')
  fs.writeFileSync(progressFile, '测试内容 '.repeat(2500))
  await p.evaluate((file) => openFiles([file]), progressFile)
  const progress = p.locator('#readingProgress')
  for (const name of ['edit', 'split', 'source', 'reading']) {
    await p.evaluate((name) => setMode(current, name, false), name)
    await p.waitForFunction(() => !current.settling)
    await p.evaluate(() => (current.scroll.scrollTop = 0))
    await p.waitForFunction(() => {
      const n = Number($('#readingProgress')?.getAttribute('aria-valuenow'))
      return n > 0 && n < 50
    })
    const first = await progress.getAttribute('data-hint')
    const [n, total, remaining] = first
      .replaceAll(',', '')
      .match(/\d+/g)
      .map(Number)
    assert.equal(total, 10000)
    assert.equal(n + remaining, total)
    assert.equal(await progress.innerText(), Math.round(n / 100) + '%')
    await p.evaluate(
      () => (current.scroll.scrollTop = current.scroll.scrollHeight),
    )
    await p.waitForSelector('#readingProgress[aria-valuenow="100"]')
    await p.evaluate(() => (current.scroll.scrollTop = 0))
    await p.waitForFunction(
      (hint) => $('#readingProgress').dataset.hint === hint,
      first,
    )
  }
  const beforeSize = Number(await progress.getAttribute('aria-valuenow'))
  await p.evaluate(() =>
    document.documentElement.style.setProperty('--size', '36px'),
  )
  await p.waitForFunction(
    (n) => Number($('#readingProgress').getAttribute('aria-valuenow')) < n,
    beforeSize,
  )
  await p.evaluate(() => apply())
  await p.waitForSelector(
    '#readingProgress[aria-valuenow="' + beforeSize + '"]',
  )
  await progress.hover()
  await p.waitForSelector('#inkHint:visible')
  assert.equal(
    await p.textContent('#inkHint'),
    await progress.getAttribute('data-hint'),
  )
  assert.match(
    await p.textContent('#inkHint'),
    /^阅读位置 .+ \/ 10,000 字\n剩余 .+ 字$/,
  )
  await p.mouse.move(5, 5)
  assert(await p.isHidden('#inkHint'))
  for (const [text, expected] of [
    ['', '0'],
    ['短文', '100'],
  ]) {
    const file = path.join(temp, expected + '.md')
    fs.writeFileSync(file, text)
    await p.evaluate((file) => openFiles([file]), file)
    await p.waitForSelector(
      '#readingProgress[aria-valuenow="' + expected + '"]',
    )
    assert.equal(
      await progress.getAttribute('data-hint'),
      '阅读位置 ' + text.length + ' / ' + text.length + ' 字\n剩余 0 字',
    )
  }

  // Opening source must not parse an invisible preview. Carry *live* source
  // (including its blank lines and table spelling) into the first projection.
  const rawFile = path.join(temp, 'raw-first.md')
  fs.writeFileSync(rawFile, bytes(source))
  await p.evaluate((path) => openFiles([{ path, mode: 'source' }]), rawFile)
  assert.equal(await text(), source)
  assert.ok(
    await p.evaluate(
      () => current.previewPending && !current.body.querySelector('table, h1'),
    ),
  )
  await p.locator('.docPane:not([hidden]) .cm-content').click()
  await p.keyboard.press('Control+End')
  await p.keyboard.insertText('更新')
  const live = source + '更新'
  for (const m of ['split', 'reading', 'source', 'reading', 'edit']) {
    await p.evaluate((m) => setMode(current, m, false), m)
    assert.equal(await text(), live)
    assert.ok(
      await p.evaluate(
        () =>
          !current.previewPending &&
          current.body.querySelector('table') &&
          current.body.textContent.includes('结束更新'),
      ),
    )
  }
  await p.keyboard.press('Control+s')
  await p.waitForFunction(() => !current.saving && !current.dirty)
  assert.equal(fs.readFileSync(rawFile, 'utf8'), bytes(live))

  // Replacing a source-only file on disk must not regenerate its hidden
  // projection. The next preview still uses the new bytes.
  await p.evaluate(() => setMode(current, 'source', false))
  const changed = source + '外部新版'
  fs.writeFileSync(rawFile, bytes(changed))
  await p.waitForFunction(
    (s) => !current.reloading && documentValue(current) === s,
    changed,
  )
  assert.ok(
    await p.evaluate(
      () =>
        current.previewPending &&
        !current.body.textContent.includes('外部新版'),
    ),
  )
  for (const mode of ['reading', 'split', 'edit']) {
    await p.evaluate((mode) => setMode(current, mode, false), mode)
    assert.ok(
      await p.evaluate(
        () =>
          !current.previewPending &&
          current.body.textContent.includes('外部新版'),
      ),
    )
    assert.equal(await text(), changed)
  }
  assert.equal(fs.readFileSync(rawFile, 'utf8'), bytes(changed))

  // A synchronous read in the very same task as a DOM mutation cannot use a
  // cached version. Also replace a node with identical text to catch stale ranges.
  const immediate = path.join(temp, 'immediate.md')
  fs.writeFileSync(immediate, '[链接](one.md)\n')
  await p.evaluate((file) => openFiles([file]), immediate)
  await p.evaluate(async () => {
    const t = current
    const a = t.body.querySelector('a')
    if (!documentValue(t).includes('one.md')) throw Error('missing original')
    a.setAttribute('href', 'two.md')
    if (!documentValue(t).includes('two.md')) throw Error('stale attribute')
    a.firstChild.data = '正文'
    const text = documentValue(t)
    if (!text.includes('正文')) throw Error('stale characters')
    getSelection().collapse(a.firstChild, 1)
    const before = languageCaret(t, text)
    a.replaceChildren(document.createTextNode('正文'))
    getSelection().collapse(a.firstChild, 1)
    const after = languageCaret(t, text)
    if (!before?.head || before.head !== after?.head) throw Error('stale caret')
    a.firstChild.data = '新内容'
    await save(t)
  })
  assert.match(fs.readFileSync(immediate, 'utf8'), /\[新内容\]\(two\.md\)/)

  assert(!errors.length)
  console.log('PASS themes and four modes')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await stop()
  })
