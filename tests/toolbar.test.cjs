const { toggleMarkers, spacingSettings } = require('./status-helpers.cjs')
const { _electron } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ink-mode-'))
const file = path.join(temp, '原文.md')
const source = '正文\n\n末尾'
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
  const closed = app.waitForEvent('close', { timeout: 12000 })
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await closed
  app = null
}
;(async () => {
  await start()
  const toolbar = p.locator('#sourceToolbar')
  const checkLeft = async (bar) => {
    const offset = await bar.evaluate((node) => {
      const first = [...node.querySelectorAll('button')].find(
        (b) => b.getClientRects().length,
      )
      return (
        first.getBoundingClientRect().left - node.getBoundingClientRect().left
      )
    })
    assert.ok(Math.abs(offset - 10) <= 2, '工具栏首按钮左边距 ' + offset)
  }
  const command = (type) =>
    toolbar.locator('[data-type="' + type + '"]').click()
  const value = () => p.evaluate(() => documentValue(current))
  const select = async () => {
    await p.locator('.cm-content').click()
    await p.keyboard.press('Control+Home')
    await p.keyboard.press('Shift+End')
  }
  await p.click('#splitMode')
  assert(await p.isEnabled('#format'))
  await p.click('#format')
  await toolbar.waitFor({ state: 'visible' })
  await checkLeft(toolbar)
  await select()
  await command('bold')
  assert.equal(await value(), '**正文**\n\n末尾')
  await p.waitForSelector('.vditor:visible strong')
  if (process.env.INK_SCREENSHOTS)
    await p.screenshot({ path: 'dist/temp/tools-split.png' })
  await command('italic')
  assert.equal(await value(), '***正文***\n\n末尾')
  await command('undo')
  await command('undo')
  assert.equal(await value(), source)
  await command('redo')
  assert.equal(await value(), '**正文**\n\n末尾')
  await command('bold')
  assert.equal(await value(), source)
  await p.click('#format')
  assert(!(await toolbar.isVisible()))
  await p.click('#sourceMode')
  await p.click('#format')
  await toolbar.waitFor({ state: 'visible' })
  await select()
  await command('headings')
  if (process.env.INK_SCREENSHOTS)
    await p.screenshot({ path: 'dist/temp/tools-source.png' })
  await command('h3')
  assert.equal(await value(), '### 正文\n\n末尾')
  await command('undo')
  for (const [op, expected] of Object.entries({
    italic: '*正文*',
    strike: '~~正文~~',
    list: '- 正文',
    'ordered-list': '1. 正文',
    quote: '> 正文',
    check: '- [ ] 正文',
    'inline-code': '`正文`',
    code: '```\n正文\n```',
    link: '[正文](https://)',
  })) {
    await select()
    await command(op)
    assert.equal(await value(), expected + '\n\n末尾', op)
    await command('undo')
    assert.equal(await value(), source)
  }
  await p.keyboard.press('Control+a')
  await command('ordered-list')
  assert.equal(await value(), '1. 正文\n\n2. 末尾')
  await command('undo')
  await p.keyboard.press('Control+End')
  await command('table')
  assert((await value()).includes('|---|---|'))
  await command('undo')
  await command('line')
  assert((await value()).endsWith('\n\n---'))
  await command('undo')
  await command('diagram')
  await p.waitForSelector('#templatePreview svg')
  await p.locator('#templateList button').first().click()
  assert((await value()).includes('flowchart LR'))
  await command('undo')
  assert.equal(await value(), source)
  await p.click('#splitMode')
  await command('equation')
  await p.waitForSelector('#templatePreview .katex')
  await p.locator('#templateList button').first().click()
  await p.waitForSelector('.vditor:visible .katex')
  await p.click('#mode')
  assert(!(await toolbar.isVisible()))
  await p.click('#format')
  assert.equal(await p.evaluate(() => current.mode), 'edit')
  assert(await p.isVisible('.vditor:visible .vditor-toolbar'))
  await checkLeft(p.locator('.vditor:visible .vditor-toolbar'))
  assert(!(await toolbar.isVisible()))
  await p.click('#sourceMode')
  await toolbar.waitFor({ state: 'visible' })
  assert.equal(
    await p
      .locator('[data-type="whitespace"], #textToolbar #whitespace')
      .count(),
    0,
  )
  for (const action of ['undo', 'redo']) {
    const icons = await p.evaluate(
      (action) =>
        [
          document.querySelector(
            '#textToolbar [data-action="' + action + '"] svg',
          ),
          current.node.querySelector(
            '.vditor-toolbar [data-type="' + action + '"] svg',
          ),
          document.querySelector(
            '#sourceToolbar [data-type="' + action + '"] svg',
          ),
        ].map((el) => el.innerHTML),
      action,
    )
    assert.ok(icons[0] && icons.every((icon) => icon === icons[0]))
  }
  const beforeMarkers = await value()
  await toggleMarkers(app, p, '.cm-content:visible', true)
  await p.waitForSelector('.cm-highlightSpace')
  assert.equal(await value(), beforeMarkers)
  const marker = () =>
    p
      .locator('.cm-line:visible')
      .first()
      .evaluate((line) => getComputedStyle(line, '::after').content)
  assert.equal(await marker(), '"CRLF"')
  await p.selectOption('#eol', 'CR')
  assert.equal(await p.evaluate(() => current.targetEol), 'CR')
  assert.equal(await marker(), '"CR"')
  await p.click('#editMode')
  await p.waitForSelector('#spaceOverlay')
  const canvas = () =>
    p.evaluate(() => document.querySelector('#spaceOverlay').toDataURL())
  const cr = await canvas()
  await p.selectOption('#eol', 'CRLF')
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
  )
  assert.notEqual(await canvas(), cr)
  await p.waitForSelector('#spaceOverlay')
  await p.click('#mode')
  await p.waitForSelector('#spaceOverlay')
  assert.ok(await p.evaluate(() => !current.body.isContentEditable))
  assert.equal(await value(), beforeMarkers)
  await p.click('#sourceMode')
  await p.click('#mode')
  await p.selectOption('#whitespace', 'more')
  await p.waitForSelector('#spaces')
  assert.equal(await p.evaluate(() => current.mode), 'reading')
  await p.fill('#tabSize', '6')
  await p.waitForFunction(() => current.tabSize === 6)
  assert.equal(await p.locator('#tabWidthForm button').count(), 0)
  await p.keyboard.press('Escape')
  assert.equal(await p.evaluate(() => current.mode), 'reading')
  await p.click('#editMode')
  assert.equal(await p.textContent('#whitespace option:checked'), 'Space:4')
  await p.click('#mode')
  await p.selectOption('#eol', 'LF')
  assert.ok(
    await p.evaluate(
      () =>
        current.mode === 'edit' && (current.targetEol || current.eol) === 'LF',
    ),
  )
  await p.click('#mode')
  await p.selectOption('#encoding', 'more')
  await p.waitForSelector('#encodingDialog')
  assert.equal(await p.evaluate(() => current.mode), 'edit')
  await p.click('#cancelEncoding')
  await p.click('#sourceMode')
  await p.click('#add')
  await p.click('#create')
  await p.waitForSelector('footer #language')
  assert.equal(await p.inputValue('#language'), 'md')
  assert.equal(await p.textContent('#language option:checked'), 'MD')
  await p.locator('.vditor:visible .vditor-wysiwyg .vditor-reset').focus()
  await p.keyboard.insertText('left')
  await p.keyboard.press('Tab')
  await p.keyboard.insertText('right')
  assert.equal((await value()).trimEnd(), 'left    right')
  for (const mode of ['source', 'split']) {
    await p.click('#' + mode + 'Mode')
    if (mode === 'source') await spacingSettings(p, { spaceCount: 2 })
    else await p.selectOption('#whitespace', 'tab')
    await p.keyboard.press('Control+Home')
    await p.keyboard.press('Tab')
    assert.ok(
      (await value()).startsWith(mode === 'source' ? '  left' : '\t\tleft'),
    )
  }
  await p.keyboard.press('Shift+Tab')
  assert.ok((await value()).startsWith('\tleft'))
  await p.keyboard.press('Control+a')
  await p.keyboard.press('Backspace')
  const name = await p.evaluate(() => current.name)
  assert.match(name, /\.md$/)
  await p.selectOption('#language', 'json')
  assert.equal(await toolbar.locator('button').count(), 0)
  assert.ok(await p.isVisible('#compact'))
  assert.deepEqual(await p.locator('#language option').allTextContents(), [
    'MD',
    'JSON',
    'YAML',
    'XML',
    'TXT',
  ])
  for (const language of ['json', 'yaml', 'xml', 'plain']) {
    await p.selectOption('#language', language)
    assert.equal(
      await p.textContent('#language option:checked'),
      language === 'plain' ? 'TXT' : language.toUpperCase(),
    )
    assert.equal(
      await p.innerText('.tab.selected span'),
      name.slice(0, -2) + (language === 'plain' ? 'txt' : language),
    )
    await checkLeft(p.locator('#textToolbar'))
  }
  assert.equal(await p.locator('#sourceToolbar [data-type=diagram]').count(), 0)
  const raw = '  # 标题\n\n正文  \n'
  await p.keyboard.insertText(raw)
  await p.selectOption('#eol', 'CRLF')
  await p.selectOption('#language', 'md')
  await p.waitForFunction(
    () => current.editor && !document.querySelector('#language').disabled,
  )
  assert.equal(await value(), raw)
  assert.equal(await p.evaluate(() => current.name), name)
  assert.equal(await p.inputValue('#encoding'), 'UTF-8')
  assert.equal(await p.inputValue('#eol'), 'CRLF')
  await p.selectOption('#language', 'plain')
  assert.equal(await value(), raw)
  assert.ok(
    await p.evaluate(() => current.dirty && current.targetEol === 'CRLF'),
  )
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async (_, options) => {
      globalThis.suggestedName = options.defaultPath
      return { canceled: true }
    }
  })
  assert.equal(await p.evaluate(() => save()), false)
  assert.equal(await app.evaluate(() => globalThis.suggestedName), '未命名.txt')
  assert.equal(await value(), raw)
  await p.keyboard.press('Control+Shift+m')
  assert.ok(await p.isHidden('#library'))
  await p.keyboard.press('Control+Tab')
  assert.ok(await p.isHidden('#textToolbar'))
  assert.ok(await toolbar.locator('[data-type="bold"]').isVisible())
  const readingFile = path.join(temp, '阅读缩进.md')
  fs.writeFileSync(readingFile, '# 示例\n\n  first\n    second\n')
  await p.evaluate(
    (path) => openFiles([{ path, mode: 'reading' }]),
    readingFile,
  )
  assert.equal(await p.textContent('#whitespace option:checked'), 'Space:2')
  await spacingSettings(p, { spaceCount: 4 })
  assert.ok(
    await p.evaluate(
      () => current.mode === 'edit' && current.body.isContentEditable,
    ),
  )
  assert.equal(await value(), '# 示例\n\n    first\n    second\n')
  await p.keyboard.press('Control+z')
  assert.equal(await value(), '# 示例\n\n  first\n    second\n')
  await p.evaluate(() => {
    const cases = [
      [
        'python',
        'if ok:\n        value = """first\n  keep\nlast"""',
        'if ok:\n    value = """first\n  keep\nlast"""',
      ],
      [
        'python',
        'if ok:\n        x = [\n            1,\n        ]',
        'if ok:\n    x = [\n        1,\n    ]',
      ],
      ['json', '{\n        "bad":\n}', null],
      ['yaml', 'key:\n        val: |\n            literal', null],
      ['unknown', '        literal', null],
    ]
    for (const [kind, input, expected] of cases) {
      if (SourceEditor.normalizeCodeIndent(input, kind, '    ') !== expected)
        throw Error('缩进保护 ' + kind)
    }
  })
  const mixedFile = path.join(temp, '混合缩进.md')
  const sample = [
    '# 说明',
    '',
    '- 外层',
    '  - 内层',
    '',
    '```json',
    '{',
    '    "a": [{',
    '        "x": "  keep  "',
    '    }]',
    '}',
    '```',
    '',
    '~~~python',
    'class A:',
    '        def run(self):',
    '            if True:',
    '                return "  value"  ',
    '~~~',
    '',
    '```yaml',
    'key:',
    '        nested:',
    '            value: true',
    '```',
    '',
    '```unknown',
    '        literal',
    '```',
    '',
  ].join('\n')
  fs.writeFileSync(mixedFile, sample)
  await p.evaluate(
    (path) =>
      openFiles([{ path, mode: 'reading', indent: 'space', spaceCount: 4 }]),
    mixedFile,
  )
  const normalize = async () => {
    await p.selectOption('#whitespace', 'more')
    await p.click('#normalizeIndent')
  }
  await normalize()
  const normalized = sample
    .replace('  - 内层', '    - 内层')
    .replace(
      /^    (?=    (?:def|    if|        return|nested|    value))/gm,
      '',
    )
  assert.equal(await value(), normalized)
  assert.equal(await p.evaluate(() => current.mode), 'edit')
  await normalize()
  assert.equal(await value(), normalized)
  await p.keyboard.press('Control+z')
  assert.equal(await value(), sample)
  await p.click('#sourceMode')
  await spacingSettings(p, { spaceCount: 2 })
  assert.ok(
    (await value()).includes(
      'class A:\n  def run(self):\n    if True:\n      return',
    ),
  )
  await spacingSettings(p, { spaceCount: 4 })
  assert.equal(await value(), normalized)
  await p.selectOption('#whitespace', 'tab')
  assert.ok(
    (await value()).includes(
      'class A:\n\tdef run(self):\n\t\tif True:\n\t\t\treturn',
    ),
  )
  assert.ok((await value()).includes('key:\n    nested:\n        value: true'))
  const long = path.join(temp, '长列表.md')
  fs.writeFileSync(
    long,
    '- parent\n' +
      Array.from(
        { length: 350 },
        (_, i) => '  - item ' + i + ' abc '.repeat(12),
      ).join('\n'),
  )
  await p.evaluate((path) => openFiles([{ path, mode: 'split' }]), long)
  await p.waitForFunction(
    () => !current.settling && current.scroll.scrollHeight > 6000,
  )
  await p.evaluate(() => {
    current.scroll.scrollTop = 5300
  })
  await p.waitForFunction(() => current.body.scrollTop > 1000)
  await p.selectOption('#whitespace', 'more')
  await p.waitForSelector('#spaceCount')
  await p.evaluate(() => {
    const t = current
    window.linesDuringIndent = []
    window.spacingPositions = new Set()
    function record() {
      if (spaces.open) {
        const { x, y } = spaces.getBoundingClientRect()
        spacingPositions.add(x + ',' + y)
      }
      linesDuringIndent.push(t.sourceView.lineAtTop())
      if (spaces.open) requestAnimationFrame(record)
    }
    record()
  })
  await p.evaluate(() => setAuto(true))
  await p.focus('#spaceCount')
  await p.keyboard.press('ArrowUp')
  await p.keyboard.press('ArrowUp')
  await p.waitForFunction(
    () =>
      current.body.scrollTop > 100 &&
      !current.previewTimer &&
      current.spaceCount === 4,
  )
  await p.waitForFunction(
    () => current.spaceCount === 4 && current.saved && !current.saving,
  )
  assert.ok((await value()).startsWith('- parent\n    - item 0'))
  assert.equal(await p.evaluate(() => spacingPositions.size), 1)
  assert.equal(await p.evaluate(() => document.activeElement.id), 'spaceCount')
  const lines = await p.evaluate(() => linesDuringIndent)
  assert.ok(
    lines.length > 1 && lines.every((n) => Math.abs(n - lines[0]) < 0.1),
    JSON.stringify(lines),
  )
  await p.keyboard.press('Escape')
  await p.keyboard.press('Control+z')
  assert.ok((await value()).startsWith('- parent\n  - item 0'))
  assert(!errors.length)
  console.log('PASS source and split toolbar')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await stop()
  })
