const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { _electron } = require('playwright-core')
const readBase = require('../src/git.cjs')
const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ink-git-'))
const repo = path.join(temp, '仓库 A'),
  name = '笔记 [1].md',
  dir = path.join(repo, '文档')
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, name)
const git = (...args) =>
  require('node:child_process').execFileSync(
    'git',
    ['--literal-pathspecs', ...args],
    { cwd: repo, windowsHide: true, encoding: 'utf8' },
  )
const write = (title, last) =>
  fs.writeFileSync(
    file,
    '# ' +
      title +
      '\r\n\r\n' +
      Array.from(
        { length: 11 },
        (_, i) => '第 ' + (i + 1) + ' 条记录\r\n\r\n',
      ).join('') +
      last +
      '\r\n',
  )
const commit = (message) =>
  git(
    '-c',
    'user.name=InkLeaf Test',
    '-c',
    'user.email=ink@example.invalid',
    '-c',
    'commit.gpgSign=false',
    'commit',
    '-qm',
    message,
  )
const compare = () => readBase(file, 'HEAD')
let app
;(async () => {
  git('init', '-q')
  write('初始版本', '内容')
  await assert.rejects(compare, /尚未由 Git/)
  git('add', '.')
  assert((await compare()).missing)
  commit('初始提交')
  write('设计方案', '计划在周一发布。')
  git('add', '.')
  commit('调整方案')
  write('设计方案 · 暂存', '计划在周一发布。')
  git('add', '.')
  write('设计方案 · 评审稿', '计划在周五发布。')
  const cached = git('ls-files', '--stage')
  const before = fs.readFileSync(file, 'utf8')
  const head = await compare()
  assert(head.text.includes('设计方案'))
  assert.equal(head.history.length, 1)
  assert((await readBase(file, 'index')).text.includes('暂存'))
  assert((await readBase(file, head.history[0].id)).text.includes('初始版本'))
  const outside = path.join(temp, '外部.md')
  fs.writeFileSync(outside, '# 非仓库')
  await assert.rejects(readBase(outside, 'HEAD'), /不在 Git 仓库/)
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(temp, 'profile'),
      file,
    ],
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => {
    console.log(e.stack)
    process.exitCode = 1
  })
  await page.waitForFunction(
    () => typeof loaded !== 'undefined' && loaded && !!current?.editor,
  )
  async function ready() {
    await page.waitForSelector('#base:enabled')
    assert.equal(await page.inputValue('#viewVersion'), 'latest')
    assert.equal(await page.inputValue('#base'), 'none')
    assert.ok(await page.isDisabled('#reviewNotes'))
    assert.ok(await page.isDisabled('#reviewSplit'))
    assert.equal(await page.locator('#annotations button').count(), 0)
  }
  async function selectHead() {
    await ready()
    await page.selectOption('#base', 'HEAD')
    await page.waitForSelector('#base:enabled')
  }
  await page.click('.vditor-wysiwyg h1')
  await page.keyboard.press('End')
  await page.keyboard.insertText('（未保存）')
  await page.keyboard.press('Control+d')
  await selectHead()
  await page.waitForSelector('#annotations button', { state: 'attached' })
  assert(
    await page.evaluate(
      () => current.reading && !current.body.isContentEditable,
    ),
  )
  assert.equal(await page.locator('#annotations button').count(), 2)
  assert.equal(await page.locator('#base').inputValue(), 'HEAD')
  assert.equal(
    await page.locator('#viewVersion option[value=disk]').innerText(),
    '上次保存版本',
  )
  assert.equal(
    await page.locator('#viewVersion option[value=index]').innerText(),
    '暂存版本',
  )
  await page.locator('#annotations button').first().hover()
  assert((await page.innerText('#note')).includes('未保存'))
  assert(!(await page.innerText('#note')).includes('# 设计方案'))
  await page.locator('#annotations button').first().click()
  await page.mouse.move(25, 200)
  fs.mkdirSync('.qa', { recursive: true })
  await page.screenshot({ path: '.qa/annotations.png' })
  assert(await page.isVisible('#note'))
  await page.click('#diffNext')
  assert((await page.innerText('#note')).includes('周一发布'))
  assert((await page.innerText('#note')).includes('周五发布'))
  await page.keyboard.press('Escape')
  assert(!(await page.isVisible('#note')))
  await page.selectOption('#base', 'index')
  await page.waitForSelector('#annotations button', { state: 'attached' })
  await page.keyboard.press('F7')
  assert((await page.innerText('#note')).includes('暂存'))
  await page.selectOption('#base', head.history[0].id)
  await page.waitForSelector('#annotations button', { state: 'attached' })
  await page.keyboard.press('F7')
  assert((await page.innerText('#note')).includes('初始版本'))
  assert.equal(await page.inputValue('#viewVersion'), 'latest')
  await page.selectOption('#viewVersion', 'HEAD')
  await page.waitForSelector('#reviewSurface h1')
  assert.equal(await page.innerText('#reviewSurface h1'), '设计方案')
  assert.equal(await page.inputValue('#base'), head.history[0].id)
  await page.keyboard.press('F7')
  assert.match(await page.innerText('#note'), /初始版本/)
  assert.equal(await page.locator('#note .restorePart').count(), 0)
  await page.click('#reviewSplit')
  assert.equal(await page.isVisible('#widthGrip'), false)
  const pair = page.locator('.pairRow.delta').first()
  assert.match(await pair.locator('div').first().innerText(), /设计方案/)
  assert.match(await pair.locator('div').last().innerText(), /初始版本/)
  await page.keyboard.press('F7')
  await page.waitForSelector('.pairRow.focusedChange')
  await page.click('#reviewNotes')
  await page.selectOption('#base', 'none')
  await page.waitForSelector('#reviewSurface h1')
  assert.ok(await page.isDisabled('#reviewSplit'))
  assert.equal(await page.locator('#annotations button').count(), 0)
  await page.selectOption('#base', 'latest')
  await page.waitForSelector('#annotations button')
  await page.keyboard.press('F7')
  assert.match(await page.innerText('#note'), /未保存/)
  await page.keyboard.press('Control+d')
  assert.equal(await page.isVisible('#comparison'), false)
  assert(
    await page.evaluate(
      () => current.editor.getValue().includes('未保存') && current.reading,
    ),
  )
  assert.equal(fs.readFileSync(file, 'utf8'), before)
  assert.equal(git('ls-files', '--stage'), cached)
  await page.click('#compare')
  await selectHead()
  await page.waitForSelector('#annotations button', { state: 'attached' })
  await page.click('#editMode')
  assert(
    await page.evaluate(
      () =>
        !current.reading && !current.review && current.body.isContentEditable,
    ),
  )

  const clean = path.join(dir, '无变化.md')
  fs.writeFileSync(clean, '# 相同内容\r\n')
  git('add', '--', '文档/无变化.md')
  await page.evaluate((path) => openFiles([path]), clean)
  await page.click('#compare')
  await ready()
  assert.equal(await page.locator('#viewVersion option[value=disk]').count(), 0)
  await page.selectOption('#base', 'index')
  await page.waitForFunction(() =>
    document.querySelector('#reviewStatus').textContent.includes('无差异'),
  )
  await page.keyboard.press('Escape')
  const multi = path.join(dir, '批注.md')
  const guide = await page.evaluate(() => example)
  fs.writeFileSync(
    multi,
    '# 汇总\n\n旧段落已删除\n\n保留这一段\n\n|原列|价格|\n|---|---|\n|书本|十元|\n\n' +
      guide,
  )
  git('add', '--', '文档/批注.md')
  commit('多种内容')
  fs.writeFileSync(
    multi,
    '# 汇总\n\n保留这一段\n\n|原列|价格|\n|----|---|\n|书本|九元|\n\n' +
      guide +
      '\n新增段落\n',
  )
  await page.evaluate((path) => openFiles([path]), multi)
  await page.waitForSelector('.vditor:visible .katex')
  await page.click('#compare')
  await selectHead()
  await page.waitForFunction(() => current.review && !current.review.busy)
  const changes = await page.evaluate(() =>
    current.review.changes.map((c) => [c.kind, c.after?.text || c.before.text]),
  )
  console.log(changes)
  assert.deepEqual(changes, [
    ['remove', '旧段落已删除'],
    ['edit', '书本  ·  九元'],
    ['add', '新增段落'],
  ])
  await page.locator('#annotations [data-kind=remove]').click()
  assert((await page.innerText('#note')).includes('旧段落已删除'))
  await page.keyboard.press('F7')
  assert((await page.innerText('#note')).includes('十元'))
  await page.keyboard.press('F7')
  assert((await page.innerText('#note')).includes('新增段落'))
  await page.keyboard.press('Control+f')
  assert(await page.evaluate(() => CSS.highlights.has('reviewAdded')))
  await page.click('#dismiss')
  await page.locator('.tab').first().click()
  assert(!(await page.isVisible('#comparison')))
  await page.locator('.tab').last().click()
  assert(await page.isVisible('#comparison'))
  assert(
    await page.evaluate(
      () => !current.dirty && !current.body.querySelector('#note'),
    ),
  )

  const many = path.join(dir, '滚动.md')
  const paragraphs = (version) =>
    Array.from({ length: 80 }, (_, i) => version + i).join('\n\n')
  fs.writeFileSync(many, paragraphs('初稿'))
  git('add', '--', '文档/滚动.md')
  commit('滚动批注')
  fs.writeFileSync(many, paragraphs('修改稿'))
  await page.evaluate((path) => openFiles([path]), many)
  await page.click('#compare')
  await selectHead()
  await page.waitForFunction(() => current.review?.changes.length === 80)
  await page.evaluate(() => {
    cfg.wide = true
    apply()
  })
  await page.waitForFunction(() => {
    const g = $('#widthGrip').getBoundingClientRect()
    return (
      current.review.changes.every(({ button }) => {
        const b = button.getBoundingClientRect()
        return button.hidden || b.left >= g.right || b.right <= g.left
      }) &&
      document.elementFromPoint(g.x + g.width / 2, g.y + g.height / 2) ===
        $('#widthGrip')
    )
  })
  await page.dblclick('#widthGrip')
  assert.equal(await page.evaluate(() => cfg.wide), false)
  await page.locator('#annotations button').first().click()
  await page.mouse.move(25, 200)
  for (const index of [48, 76, 23, 0]) {
    await page.evaluate(
      (index) =>
        current.review.changes[index].anchor.scrollIntoView({
          block: 'center',
        }),
      index,
    )
    await page.waitForFunction((index) => {
      const { changes } = current.review
      return changes.every(({ anchor, button }, i) => {
        const y = anchor.getBoundingClientRect().top + 3
        const area = document
          .querySelector('#annotations')
          .getBoundingClientRect()
        if (y + 23 <= area.top || y >= area.bottom)
          return button.hidden && i !== index
        return (
          !button.hidden && Math.abs(button.getBoundingClientRect().top - y) < 2
        )
      })
    }, index)
    assert(!(await page.isVisible('#note')))
  }

  const config = path.join(dir, '配置.yaml')
  const configText = Array.from(
    { length: 200 },
    (_, i) => 'key' + i + ': ' + i,
  ).join('\n')
  const configBytes = (value) => Buffer.from('\ufeff' + value, 'utf16le')
  const paged = path.join(dir, '大文件.log')
  fs.writeFileSync(config, configBytes(configText))
  fs.writeFileSync(paged, 'abc\n'.repeat(2100000))
  git('add', '--', '文档/配置.yaml', '文档/大文件.log')
  commit('配置和日志')
  const fd = fs.openSync(paged, 'r+')
  fs.writeSync(fd, Buffer.from('xyz'), 0, 3, 256 * 1024)
  fs.closeSync(fd)
  fs.writeFileSync(
    config,
    configBytes(configText.replace('key199: 199', 'key199: 999')),
  )
  await page.evaluate((p) => openFiles([p]), config)
  await page.locator('.cm-content:visible').click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.insertText('added: true\n')
  await page.keyboard.press('Control+d')
  await selectHead()
  await page.waitForFunction(() => current.review?.changes.length === 2)
  assert.ok(await page.evaluate(() => current.reading && current.dirty))
  await page.waitForSelector('.cm-review-add')
  await page.locator('#annotations button').first().hover()
  assert.match(await page.innerText('#note'), /added: true/)
  await page.keyboard.press('F7')
  await page.waitForSelector('.cm-review-edit')
  await page.waitForSelector('#note:visible')
  assert.match(await page.innerText('#note'), /key199: 199/)
  assert.match(await page.innerText('#note'), /key199: 999/)
  assert.equal(await page.locator('#base option[value=index]').count(), 0)
  await page.selectOption('#viewVersion', 'HEAD')
  await page.waitForSelector('#reviewSurface .cm-content')
  assert.equal(await page.inputValue('#base'), 'none')
  await page.selectOption('#base', 'latest')
  await page.waitForFunction(() => current.review?.changes.length === 2)
  assert.equal(
    await page.evaluate(() =>
      current.review.source.text().includes('added: true'),
    ),
    false,
  )
  await page.keyboard.press('F7')
  assert.match(await page.innerText('#note'), /added: true/)
  await page.click('#reviewSplit')
  await page.waitForSelector('.pairRow.delta')
  await page.click('#sourceMode')
  assert.ok(await page.isHidden('#comparison'))
  assert.equal(await page.locator('.cm-review-edit').count(), 0)
  assert.ok(
    await page.evaluate(() => documentValue(current).startsWith('added: true')),
  )
  assert.deepEqual(
    fs.readFileSync(config),
    configBytes(configText.replace('key199: 199', 'key199: 999')),
  )
  await page.evaluate((p) => openFiles([p]), paged)
  await page.click('#compare')
  await selectHead()
  await page.waitForFunction(() => current.review && !current.review.busy)
  assert.equal(await page.innerText('#reviewStatus'), '当前页 · 无差异')
  await page.click('#nextPage')
  await page.waitForFunction(() => current.review?.changes.length === 1)
  await page.locator('#annotations button').first().hover()
  assert.match(await page.innerText('#note'), /xyz/)
  await page.click('#prevPage')
  await page.waitForFunction(() => current.page === 0 && !current.review.busy)
  assert.equal(await page.innerText('#reviewStatus'), '当前页 · 无差异')
  const loose = path.join(dir, '未跟踪.md')
  fs.writeFileSync(loose, '# 草稿')
  await page.evaluate((path) => openFiles([path]), loose)
  await page.click('#compare')
  await ready()
  assert.equal(await page.innerText('#reviewStatus'), '—')
  console.log('PASS Git comparison')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  })
