const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { _electron } = require('playwright-core')
const readBase = require('../src/git.cjs')
const temp = require('../scripts/dev-temp.cjs')('ink-git-')
const repo = path.join(temp, '仓库 A'),
  name = '笔记 [1].md',
  dir = path.join(repo, '文档')
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, name)
let phaseStart = performance.now(),
  fixtureMs = 0
function phase(name) {
  const elapsed = performance.now() - phaseStart
  console.log(
    'Git · ' +
      name +
      ' ' +
      Math.round(elapsed) +
      ' ms（其中准备仓库 ' +
      Math.round(fixtureMs) +
      ' ms）',
  )
  phaseStart = performance.now()
  fixtureMs = 0
}
const git = (...args) => {
  const start = performance.now()
  const result = require('node:child_process').execFileSync(
    'git',
    ['--literal-pathspecs', ...args],
    { cwd: repo, windowsHide: true, encoding: 'utf8' },
  )
  fixtureMs += performance.now() - start
  return result
}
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
  phase('仓库与版本读取')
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
  phase('启动与初始渲染')
  // A revision can require several Git subprocesses (10s per command).
  // Wait for the actual load before checking layout with the usual UI timeout.
  async function selectRevision(menu, value) {
    await page.selectOption(menu, value)
    await page.waitForSelector('#base:enabled', { timeout: 20000 })
  }
  async function checkMenus() {
    const { left, right } = await page.evaluate(() => {
      const items = (menu) =>
        Array.from(menu.options, (o) => [
          o.value,
          o.text,
          o.parentElement.label,
          o.disabled,
        ])
      return { left: items(viewSelect), right: items(baseSelect) }
    })
    assert.equal(left[0][0], 'latest')
    assert.equal(right[0][0], 'none')
    const view = await page.inputValue('#viewVersion')
    assert.deepEqual(
      right.slice(1),
      left
        .slice(1)
        .map(([key, label, group, disabled]) => [
          key,
          label,
          group,
          disabled || key === view,
        ]),
    )
  }
  async function ready() {
    await page.waitForSelector('#base:enabled', { timeout: 20000 })
    await checkMenus()
    assert.equal(await page.inputValue('#viewVersion'), 'latest')
    assert.equal(await page.inputValue('#base'), 'none')
    assert.equal(await page.locator('#reviewNotes').count(), 0)
    assert.equal(await page.isChecked('#reviewSplit'), false)
    assert.ok(await page.isDisabled('#reviewSplit'))
    assert.equal(await page.locator('#annotations button').count(), 0)
  }
  async function selectHead() {
    await ready()
    await selectRevision('#base', 'HEAD')
  }
  await page.evaluate(() => focusFileSearch())
  await page.waitForSelector('.fileResults .gitChange[role=button]', {
    timeout: 15000,
  })
  await page.click('.fileResults .gitChange[role=button]')
  await page.waitForSelector('#base:enabled', { timeout: 20000 })
  assert.equal(await page.inputValue('#base'), 'HEAD')
  await page.keyboard.press('Control+d')
  await page.waitForFunction(() => !current.review)
  await page.evaluate(() => {
    panel = 1
    renderNav()
  })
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
  assert.equal(await page.innerText('#note .restorePart'), '恢复此处')
  if (process.env.INK_SCREENSHOTS)
    await page.screenshot({ path: 'dist/temp/annotations.png' })
  assert(await page.isVisible('#note'))
  assert.equal(await page.innerText('#note .restorePart'), '恢复此处')
  await page.click('#diffNext')
  assert((await page.innerText('#note')).includes('周一发布'))
  assert((await page.innerText('#note')).includes('周五发布'))
  await page.keyboard.press('Escape')
  assert(!(await page.isVisible('#note')))
  await selectRevision('#base', 'index')
  await page.waitForSelector('#annotations button', { state: 'attached' })
  await page.keyboard.press('F7')
  assert((await page.innerText('#note')).includes('暂存'))
  await selectRevision('#base', head.history[0].id)
  await page.waitForSelector('#annotations button', { state: 'attached' })
  await page.keyboard.press('F7')
  assert((await page.innerText('#note')).includes('初始版本'))
  assert.equal(await page.inputValue('#viewVersion'), 'latest')
  await selectRevision('#viewVersion', 'HEAD')
  await page.waitForSelector('#reviewSurface h1')
  assert.equal(await page.innerText('#reviewSurface h1'), '设计方案')
  await checkMenus()
  assert.equal(await page.inputValue('#base'), head.history[0].id)
  await page.keyboard.press('F7')
  assert.match(await page.innerText('#note'), /初始版本/)
  assert.equal(await page.locator('#note .restorePart').count(), 0)
  await page.click('#reviewSplit')
  assert.equal(await page.locator('.restoreHunk').count(), 0)
  assert.equal(await page.isVisible('#widthGrip'), false)
  const pair = page.locator('.pairRow.delta').first()
  assert.match(await pair.locator('div').first().innerText(), /设计方案/)
  assert.match(await pair.locator('div').last().innerText(), /初始版本/)
  await page.keyboard.press('F7')
  await page.waitForSelector('.pairRow.focusedChange')
  assert.ok(await page.isChecked('#reviewSplit'))
  await page.click('#reviewSplit')
  assert.equal(await page.isChecked('#reviewSplit'), false)
  await page.waitForSelector('#reviewSurface h1')
  assert.equal(await page.inputValue('#viewVersion'), 'HEAD')
  assert.equal(await page.inputValue('#base'), head.history[0].id)
  await selectRevision('#base', 'none')
  await page.waitForSelector('#reviewSurface h1')
  assert.ok(await page.isDisabled('#reviewSplit'))
  assert.equal(await page.locator('#annotations button').count(), 0)
  await selectRevision('#base', 'index')
  await page.waitForSelector('#annotations button')
  await page.keyboard.press('F7')
  assert.match(await page.innerText('#note'), /暂存/)
  assert.equal(await page.locator('.restorePart').count(), 0)
  await page.keyboard.press('Control+d')
  assert.equal(await page.isVisible('#comparison'), false)
  assert(
    await page.evaluate(
      () => current.editor.getValue().includes('未保存') && !current.reading,
    ),
  )
  assert.equal(fs.readFileSync(file, 'utf8'), before)
  assert.equal(git('ls-files', '--stage'), cached)
  for (const mode of ['source', 'split', 'reading', 'edit']) {
    await page.evaluate((m) => setMode(current, m), mode)
    await page.keyboard.press('Control+d')
    await page.waitForSelector('#base:enabled', { timeout: 20000 })
    await page.waitForSelector('#statusTip:has-text("退出版本对比")')
    assert.equal(await page.locator('#modes .on').count(), 0)
    await page.keyboard.press('Control+d')
    await page.waitForFunction(
      (m) => !current.review && current.mode === m,
      mode,
    )
  }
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
  await selectRevision('#base', 'index')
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
  assert.equal(await page.innerText('#note .restorePart'), '恢复此处')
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

  phase('版本切换与差异交互')
  // A restore at EOF must not reflow earlier empty paragraphs when leaving
  // comparison or serializing the next edit in immediate mode.
  const gapFile = path.join(dir, '恢复空行.md')
  const gapOld = 'test\n\n\n\n\ntest\n',
    gapLive = gapOld + '\n\n\nTEST\n'
  fs.writeFileSync(gapFile, gapLive.replaceAll('\n', '\r\n'))
  await page.evaluate((p) => openFiles([p]), gapFile)
  const gapId = await page.evaluate(
    (text) => call('snapshot', current.path, text, '原稿'),
    gapOld,
  )
  await page.keyboard.press('Control+d')
  await page.waitForSelector('#base:enabled', { timeout: 20000 })
  await selectRevision('#base', gapId)
  await page.click('#reviewSplit:enabled')
  await page.click('.restoreHunk')
  await page.waitForSelector('#undoPart:enabled')
  assert.equal(await page.evaluate(() => reviewText(current)), gapOld)
  assert.equal(
    await page.locator('#reviewSurface article > p:empty').count(),
    3,
  )
  await page.click('#diffClose')
  await page.click('#restoreConfirm .confirm')
  await page.waitForFunction(() => !current.review && current.mode === 'edit')
  assert.equal(await page.evaluate(() => current.editor.getValue()), gapOld)
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('!')
  const gapEdited = gapOld.trimEnd() + '!\n'
  await page.waitForFunction(
    (text) => documentValue(current) === text,
    gapEdited,
  )
  assert.ok(await page.evaluate(() => save()))
  assert.equal(
    fs.readFileSync(gapFile, 'utf8'),
    gapEdited.replaceAll('\n', '\r\n'),
  )
  await page.evaluate(async (p) => {
    await closeTab(current)
    await openFiles([p])
  }, gapFile)
  assert.equal(await page.evaluate(() => current.editor.getValue()), gapEdited)
  await page.click('#sourceMode')
  assert.equal(await page.evaluate(() => current.sourceView.text()), gapEdited)
  await page.click('#editMode')
  assert.equal(await page.evaluate(() => current.editor.getValue()), gapEdited)
  const adjacent = path.join(dir, '连续修改.md')
  const adjacentOld = [
    '# 旧标题',
    '- **旧值**',
    '- **旧值**',
    '',
    '|列|',
    '|---|',
    '|甲|',
    '|乙|',
    '',
    '第一行',
    '第二行',
    '第三行',
    '',
  ].join('\n')
  const adjacentNew = adjacentOld
    .replace('旧标题', '新标题')
    .replaceAll('旧值', '新值')
    .replace('甲', '丙')
    .replace('乙', '丁')
    .replace('第一行', '第一处')
    .replace('第三行', '第二处')
  fs.writeFileSync(adjacent, adjacentNew)
  await page.evaluate((p) => openFiles([p]), adjacent)
  const oldId = await page.evaluate(
    (text) => call('snapshot', current.path, text, '原稿'),
    adjacentOld,
  )
  await page.keyboard.press('Control+d')
  await page.waitForSelector('#base:enabled', { timeout: 20000 })
  await selectRevision('#base', oldId)
  await page.waitForFunction(() => current.review?.changes.length === 6)
  let expected = adjacentNew
  for (const [index, from, to] of [
    [2, '- **新值**\n\n', '- **旧值**\n\n'],
    [2, '丙', '甲'],
    [2, '丁', '乙'],
    [2, '第一处\n第二行\n第二处', '第一行\n第二行\n第三行'],
    [1, '新值', '旧值'],
    [0, '新标题', '旧标题'],
  ]) {
    const n = page.locator('#annotations button').nth(index)
    await n.hover()
    await page.waitForSelector('#note .restorePart')
    assert.equal(await page.innerText('#note .restorePart'), '恢复此处', from)
    await page.click('#note .restorePart')
    await page.waitForSelector('#undoPart:enabled')
    expected = expected.replace(from, to)
    assert.equal(await page.evaluate(() => reviewText(current)), expected)
  }
  assert.equal(expected, adjacentOld)
  assert.equal(fs.readFileSync(adjacent, 'utf8'), adjacentNew)
  await page.click('#undoAll')
  await page.waitForSelector('#base:enabled', { timeout: 20000 })
  await page.click('#diffClose')
  phase('局部恢复与撤销')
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
      g.right <= $('#diffRail').getBoundingClientRect().left &&
      g.width >= $('#widthGrip svg').getBoundingClientRect().width &&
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

  for (const [at, dir] of [
    [44, 1],
    [28, -1],
  ]) {
    const expected = await page.evaluate(
      ([at, dir]) => {
        const { changes } = current.review
        changes[at].anchor.scrollIntoView({ block: 'center' })
        const first = changes.findIndex(
          (c) =>
            c.anchor.getBoundingClientRect().top >=
            current.scroll.getBoundingClientRect().top - 1,
        )
        return first + (dir < 0 ? -1 : 0)
      },
      [at, dir],
    )
    await page.click(dir > 0 ? '#diffNext' : '#diffPrev')
    assert.equal(await page.evaluate(() => current.review.index), expected)
  }
  phase('标识与滚动')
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
  await selectRevision('#viewVersion', 'HEAD')
  await page.waitForSelector('#reviewSurface .cm-content')
  assert.equal(await page.inputValue('#base'), 'none')
  await checkMenus()
  await selectRevision('#base', 'disk')
  await page.waitForFunction(() => current.review?.changes.length === 1)
  assert.equal(
    await page.evaluate(() =>
      current.review.source.text().includes('added: true'),
    ),
    false,
  )
  await page.keyboard.press('F7')
  assert.match(await page.innerText('#note'), /key199: 999/)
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
  await page.keyboard.press('Control+Shift+d')
  await page.fill('#versionName input', '完整日志')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => $('#toast').textContent === '已创建本地版本')
  await page.click('#compare')
  await selectHead()
  await page.waitForFunction(() => current.review && !current.review.busy)
  assert.equal(await page.innerText('#reviewStatus'), '当前页 · 无差异')
  await page.click('#nextPage')
  await page.waitForFunction(() => current.page === 1)
  await page.waitForSelector('#base:enabled', { timeout: 20000 })
  assert.equal(await page.evaluate(() => current.review.changes.length), 1)
  await page.locator('#annotations button').first().hover()
  assert.match(await page.innerText('#note'), /xyz/)
  await page.click('#reviewCreate')
  await page.fill('#versionName input', '第二页创建')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() =>
    current.review.options.some((row) => row[4]?.description === '第二页创建'),
  )
  assert.equal(await page.inputValue('#base'), 'HEAD')
  assert.equal(await page.evaluate(() => current.page), 1)
  await page.click('#base')
  const copy = path.join(dir, '完整副本.log')
  await app.evaluate(({ dialog }, filePath) => {
    const original = dialog.showSaveDialog
    dialog.showSaveDialog = async () => {
      dialog.showSaveDialog = original
      return { filePath }
    }
  }, copy)
  const copyButton = page.locator('#versionChoices').getByText('另存副本', { exact: true })
  assert.equal(await copyButton.count(), 1)
  await copyButton.click()
  await page.waitForFunction(() => $('#toast').textContent === '已另存完整文件副本')
  assert.ok(fs.readFileSync(copy).equals(fs.readFileSync(paged)))
  await page.click('#prevPage')
  await page.waitForFunction(() => current.page === 0)
  await page.waitForSelector('#base:enabled', { timeout: 20000 })
  assert.equal(await page.innerText('#reviewStatus'), '当前页 · 无差异')
  const sample = path.join(dir, 'restore.txt')
  const original = 'head\nremoved\ncontext\nold\nend'
  fs.writeFileSync(sample, original)
  git('add', '--', '文档/restore.txt')
  commit('恢复测试')
  const edited = 'head\ncontext\nnew\nend\nextra\n'
  fs.writeFileSync(sample, edited)
  await page.evaluate((p) => openFiles([p]), sample)
  await page.click('#compare')
  await selectHead()
  await page.click('#reviewSplit')
  const arrows = page.locator('.restoreHunk')
  assert.equal(await arrows.count(), 2)

  await arrows.first().click()
  assert.equal(await page.evaluate(() => documentValue(current)), edited)
  await page.waitForSelector('#undoPart:enabled')
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => current.review?.hunks?.length === 2)
  await page.keyboard.press('Control+y')
  await page.waitForFunction(
    () => current.review?.split && current.review.hunks.length === 1,
  )
  assert.equal(
    await page.evaluate(() => reviewText(current)),
    'head\nremoved\ncontext\nnew\nend\nextra\n',
  )
  await arrows.first().click()
  await page.waitForFunction(
    () => current.review && !current.review.busy && !current.review.different,
  )
  assert.equal(await page.evaluate(() => reviewText(current)), original)
  await page.keyboard.press('Control+d')
  await page.waitForSelector('#restoreConfirm[open]')
  assert.match(await page.innerText('#restoreConfirm'), /没有其他备份/)
  await page.keyboard.press('Escape')
  await page.click('#undoAll')
  await page.waitForFunction(
    () => !current.review.busy && !pendingRestore(current),
  )
  assert.equal(await page.evaluate(() => reviewText(current)), edited)
  await page.click('#redoPart:enabled')
  await page.waitForSelector('#base:enabled', { timeout: 20000 })
  await page.click('#redoPart:enabled')
  await page.waitForSelector('#base:enabled', { timeout: 20000 })
  await page.click('#diffClose')
  await page.check('#restoreConfirm input')
  await page.click('#restoreConfirm .confirm')
  await page.waitForFunction(() => !current.review)
  assert.equal(await page.evaluate(() => documentValue(current)), original)
  assert.ok(
    await page.evaluate(async () =>
      (await call('snapshots', current.path)).some((v) => v.manual),
    ),
  )
  assert.equal(fs.readFileSync(sample, 'utf8'), edited)
  const conflict = path.join(dir, 'conflict.txt')
  const saved = 'alpha\nmiddle\nend',
    external = 'alpha\nmiddle\nexternal'
  fs.writeFileSync(conflict, saved)
  await page.evaluate((p) => openFiles([p]), conflict)
  await page.evaluate(() => {
    cfg.auto = true
    studio.edit(current, documentValue(current), 'local\nmiddle\nend')
  })
  fs.writeFileSync(conflict, external)
  await page.waitForFunction(() => current.external)
  await page.click('#diskStatus')
  await page.click('#reviewSplit:enabled')
  await arrows.first().click()
  await page.waitForFunction(
    () => current.review?.split && current.review.hunks.length === 1,
  )
  await page.evaluate(() => reloadDisk(current))
  assert.equal(await page.evaluate(() => reviewText(current)), saved)
  assert.ok(await page.evaluate(() => current.external && current.dirty))
  assert.equal(fs.readFileSync(conflict, 'utf8'), external)
  await arrows.first().click()
  await page.waitForSelector('#base:enabled', { timeout: 20000 })
  await page.click('#diffClose')
  await page.click('#restoreConfirm .confirm')
  await page.waitForFunction(() => !current.external && !current.dirty)
  assert.equal(await page.evaluate(() => documentValue(current)), external)
  const loose = path.join(dir, '未跟踪.md')
  fs.writeFileSync(loose, '# 草稿')
  await page.evaluate((path) => openFiles([path]), loose)
  await page.click('#compare')
  await ready()
  assert.equal(await page.innerText('#reviewStatus'), '—')
  phase('文本、分页与恢复确认')
  console.log('PASS Git comparison')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  })
