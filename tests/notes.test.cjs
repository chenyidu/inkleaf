const waitForResult = require('./wait-for-result.cjs')
const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const root = require('../scripts/dev-temp.cjs')('ink-notes-')
const file = path.join(root, '批注.md'),
  profile = path.join(root, 'data')
const original =
  '# 章节\n\n第一段重点文字\n\n' +
  '普通内容\n\n'.repeat(70) +
  '第二段重点文字\n\n结束'
fs.writeFileSync(file, original)
let app, p
const errors = []
async function start() {
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + profile,
      file,
    ],
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(7000)
  p.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  await p.waitForFunction(
    () => typeof loaded !== 'undefined' && loaded && current?.editor,
  )
  await p.click('#mode')
}
async function stop() {
  const done = app.waitForEvent('close')
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await done
  app = null
}
const choose = async (name, from, to) =>
  p.evaluate(
    ({ name, from, to }) => {
      const node = [...current.body.querySelectorAll('p')].find((n) =>
        n.textContent.includes(name),
      )
      current.body.focus()
      getSelection().setBaseAndExtent(
        node.firstChild,
        from,
        node.firstChild,
        to,
      )
    },
    { name, from, to },
  )
async function replyTo(record, text) {
  await record
    .locator('.noteActions')
    .getByText('回复', { exact: true })
    .click()
  assert.equal(await p.locator('dialog[open]').count(), 0)
  const dialog = record.locator('.replyComposer')
  assert.ok(
    await dialog
      .locator('textarea')
      .evaluate((e) => document.activeElement === e),
  )
  assert(await dialog.locator('.primary').isDisabled())
  await dialog.locator('textarea').fill(text)
  await p.keyboard.press('Control+Enter')
  await record
    .locator('.noteReply .noteText')
    .filter({ hasText: text })
    .waitFor()
}
const saved = () => p.evaluate(() => call('aiNotes', current.path))
;(async () => {
  await start()
  await choose('第一段', 3, 5)
  await p.keyboard.press('Control+Alt+m')
  await p.fill('.noteEditor textarea', '复核数据')
  await p.click('.noteEditor .primary')
  await p.waitForSelector('.aiNoteMark.manual')
  const resizeWindow = (size) =>
    app.evaluate(({ BrowserWindow }, size) => {
      const win = BrowserWindow.getAllWindows()[0]
      const old = win.getSize()
      win.setSize(...size)
      return old
    }, size)
  const previousSize = await resizeWindow([1480, 840])
  for (const width of [320, 450]) {
    if (width === 450) await resizeWindow([1060, 840])
    await p.evaluate((width) => {
      cfg.wide = false
      cfg.width = width
      apply()
    }, width)
    await p.waitForFunction(() => {
      const rect = $('.aiNoteMark.manual').getBoundingClientRect()
      const body = current.body.getBoundingClientRect()
      const grip = $('#widthGrip').getBoundingClientRect()
      return (
        rect.left >= body.right - 45 &&
        rect.left <= body.right - 33 &&
        rect.right <= grip.left
      )
    })
    await p.hover('.aiNoteMark.manual')
    await p.waitForSelector('.aiNoteCard:visible')
    const alignment = await p.evaluate(() => {
      const rect = (selector) =>
        document.querySelector(selector).getBoundingClientRect()
      const mark = rect('.aiNoteMark.manual'),
        card = rect('.aiNoteCard')
      return {
        below: card.top >= mark.bottom + 7,
        right: card.left >= rect('#widthGrip').right,
        left: card.right <= mark.left,
      }
    })
    assert.deepEqual(alignment, {
      below: true,
      right: width === 320,
      left: width === 450,
    })
    await p.mouse.move(1, 1)
    await p.keyboard.press('Escape')
  }
  await p.dblclick('#widthGrip')
  await p.waitForFunction(() => {
    const mark = $('.aiNoteMark.manual').getBoundingClientRect()
    const line = current.body.querySelector('p').getBoundingClientRect()
    const grip = $('#widthGrip').getBoundingClientRect()
    return cfg.wide && line.right <= mark.left && mark.right <= grip.left
  })
  await p.dblclick('#widthGrip')
  await resizeWindow(previousSize)
  await p.click('#editMode')
  const toolbar = p.locator('#work .vditor:visible .vditor-toolbar')
  await p.click('#format')
  await toolbar.waitFor({ state: 'visible' })
  const checkRail = async () => {
    await p.waitForFunction(() => {
      const body = current.body.getBoundingClientRect()
      const badge = $('.aiNoteAll').getBoundingClientRect()
      const mark = $('.aiNoteMark.manual').getBoundingClientRect()
      const range = [...CSS.highlights.get('readingNotes')][0]
      return (
        Math.abs(badge.top - body.top - 2) < 1 &&
        Math.abs(mark.top - range.getBoundingClientRect().top) < 1
      )
    })
  }
  await checkRail()
  assert(
    await p.evaluate(
      () =>
        $('.aiNoteAll').getBoundingClientRect().top >=
        current.node.querySelector('.vditor-toolbar').getBoundingClientRect()
          .bottom,
    ),
  )
  await p.click('#format')
  await toolbar.waitFor({ state: 'hidden' })
  await checkRail()
  await p.click('#mode')
  await p.locator('.aiNoteMark.manual').hover()
  await p.waitForSelector('.aiNoteCard:visible')
  assert.equal(await p.textContent('.aiNoteCard .noteText'), '复核数据')
  assert.equal(
    await p.locator('.aiNoteCard button:has-text("收起")').count(),
    0,
  )
  await p.hover('.aiNoteCard .noteText')
  await p.mouse.move(2, 2)
  await p.waitForSelector('.aiNoteCard', { state: 'hidden' })
  await p.click('.aiNoteMark.manual')
  await p.click('.aiNoteCard button:has-text("编辑")')
  await p.fill('.noteEditor textarea', '已复核')
  await p.keyboard.press('Control+Enter')
  await waitForResult(
    p,
    async () => (await call('aiNotes', current.path))[0].answer === '已复核',
  )
  for (const answer of ['第二条想法', '第三条想法']) {
    await choose('第一段', 3, 5)
    await p.keyboard.press('Control+Alt+m')
    await p.fill('.noteEditor textarea', answer)
    await p.click('.noteEditor .primary')
    await waitForResult(
      p,
      async (answer) =>
        (await call('aiNotes', current.path)).at(-1)?.answer === answer,
      answer,
    )
  }
  const badge = p.locator('.aiNoteMark:visible')
  await p.waitForSelector('.aiNoteMark:visible:text-is("3")', { timeout: 1800 })
  assert.equal(await badge.count(), 1)
  await badge.click()
  const card = p.locator('.aiNoteCard')
  assert.equal(await card.locator('.noteRecord').count(), 3)
  assert.deepEqual(await card.locator('.noteText').allTextContents(), [
    '已复核',
    '第二条想法',
    '第三条想法',
  ])
  assert.equal(await card.locator('blockquote').count(), 0)
  const nextNote = p.getByRole('button', { name: '下一条批注', exact: true })
  const prevNote = p.getByRole('button', { name: '上一条批注', exact: true })
  const counter = p.locator('.aiNoteAll')
  await nextNote.click()
  assert.equal(await counter.textContent(), '批注 2/3')
  assert.equal(
    await card.locator('.activeNote .noteText').innerText(),
    '第二条想法',
  )
  await prevNote.click()
  await prevNote.click()
  assert.equal(await counter.textContent(), '批注 3/3')
  assert.equal(
    await card.locator('.activeNote .noteText').innerText(),
    '第三条想法',
  )
  assert.equal(await card.locator('.noteTools,input[type=checkbox]').count(), 0)
  if (await p.isVisible('aside')) await p.click('#side')
  await counter.click()
  await p.waitForSelector('aside .noteFilter')
  assert(await card.isHidden())
  const activeRow = p.locator('.noteEntry[aria-current="true"]')
  assert.equal(await activeRow.getAttribute('data-index'), '2')
  assert.ok(!(await p.innerText('section')).includes('第三条想法'))
  await counter.click()
  assert(await p.isVisible('aside'))
  await nextNote.click()
  assert.match(await activeRow.innerText(), /重点/)
  await p.keyboard.press('Escape')
  await choose('第一段', 3, 4)
  await p.keyboard.press('Control+Alt+m')
  await p.fill('.noteEditor textarea', '子串')
  await p.click('.noteEditor .primary')
  await p.waitForSelector('.aiNoteMark:visible:text-is("4")')
  await badge.click()
  assert.equal(await card.locator('blockquote').count(), 0)
  const outline = p.locator('.noteOutlines i').first()
  await card.locator('.noteRecord').first().hover()
  const wide = (await outline.boundingBox()).width
  await card.locator('.noteRecord').last().hover()
  assert.ok((await outline.boundingBox()).width < wide)
  await card.locator('.noteRecord').first().hover()
  assert.equal(await card.locator('.noteRecord').count(), 4)
  const record = card.locator('.noteRecord').first()
  await record
    .locator('.noteActions')
    .getByText('回复', { exact: true })
    .click()
  await p.fill('.replyComposer textarea', '取消本次回复')
  await p.keyboard.press('Enter')
  assert.equal(await p.inputValue('.replyComposer textarea'), '取消本次回复\n')
  await p.mouse.move(1, 1)
  await p.waitForTimeout(400)
  assert.ok(await card.isVisible())
  await p.keyboard.press('Escape')
  assert.equal(await record.locator('.noteReply').count(), 0)
  await replyTo(record, '第一条回复')
  await replyTo(record, '第二条回复')
  assert.equal(await badge.textContent(), '4')
  assert.equal(await card.locator('.noteRecord').count(), 4)
  assert.equal(await card.locator('.noteReply .noteActions').count(), 0)
  await record.locator('.noteReply').first().getByText('编辑').click()
  await p.fill('.replyComposer textarea', '修订后的回复')
  await p.click('.replyComposer .primary')
  assert.deepEqual(
    await record.locator('.noteReply .noteText').allTextContents(),
    ['修订后的回复', '第二条回复'],
  )
  await counter.click()
  const deleteSelected = p
    .locator('section .noteTools')
    .getByRole('button', { name: /批量删除/ })
  await p.locator('.noteRow input').nth(1).check()
  await p.locator('.noteRow input').nth(2).check()
  await p.locator('.noteRow input').nth(3).check()
  await p.evaluate(() => (window.confirm = () => true))
  await deleteSelected.click()
  await p.waitForSelector('.aiNoteMark:visible:text-is("1")')
  assert.deepEqual(
    (await saved()).map((n) => n.answer),
    ['已复核'],
  )
  await choose('第二段', 3, 5)
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function () {
      Menu.prototype.popup = popup
      global.noteActions = this.items.map((i) => i.label)
      this.items.find((i) => i.label === '仅高亮')?.click()
    }
  })
  await p.evaluate(() =>
    current.body.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    ),
  )
  await p.waitForFunction(() => CSS.highlights.get('readingNotes')?.size === 2)
  assert((await app.evaluate(() => global.noteActions)).includes('添加批注'))
  assert.equal((await saved())[1].answer, '')
  await p.click('nav button[title="批注"]')
  await p.selectOption('.noteFilter', '已解决')
  await p.waitForSelector('section p:has-text("暂无符合条件")')
  assert.equal(await p.locator('.noteTools').count(), 0)
  await p.selectOption('.noteFilter', '待处理')
  assert.equal(await p.locator('.noteRow').count(), 1)
  await p.check('.noteTools input')
  await p.selectOption('.noteFilter', '仅高亮')
  assert.equal(await p.locator('.noteRow input:checked').count(), 0)
  await p.check('.noteTools input')
  assert.equal(await p.locator('.noteRow input:checked').count(), 1)
  await p.locator('.noteEntry').click()
  await p.waitForFunction(() => current.body.scrollTop > 500)
  assert.equal(await counter.textContent(), '批注 2/2')
  await nextNote.click()
  await p.waitForFunction(() => current.body.scrollTop < 200)
  assert.equal(await counter.textContent(), '批注 1/2')
  assert.equal(await p.inputValue('.noteFilter'), '全部')
  assert.match(await activeRow.innerText(), /重点/)
  assert.equal(await p.locator('.noteRow input:checked').count(), 0)
  await nextNote.click()
  await p.waitForFunction(() => current.body.scrollTop > 500)
  assert.equal(await counter.textContent(), '批注 2/2')
  await p.keyboard.press('Escape')
  await p.evaluate(
    () => (current.body.scrollTop = current.body.scrollHeight / 2),
  )
  await nextNote.click()
  assert.equal(await counter.textContent(), '批注 2/2')
  await p.evaluate(
    () => (current.body.scrollTop = current.body.scrollHeight / 2),
  )
  await prevNote.click()
  assert.equal(await counter.textContent(), '批注 1/2')
  await nextNote.click()
  await p.keyboard.press('Escape')
  for (const mode of ['source', 'split', 'edit', 'reading']) {
    await p.click(
      '[data-mode="' +
        mode +
        '"]#' +
        (mode === 'reading' ? 'mode' : mode + 'Mode'),
    )
    if (mode === 'source' || mode === 'split')
      await p.waitForSelector('.readingMark')
    else
      await p.waitForFunction(
        () => CSS.highlights.get('readingNotes')?.size === 2,
      )
    await nextNote.click()
    await card.getByText('已复核', { exact: true }).waitFor()
    await p.waitForSelector('.noteOutlines i')
    assert.equal(await counter.textContent(), '批注 1/2')
    await prevNote.click()
    assert.equal(await counter.textContent(), '批注 2/2')
    await p.keyboard.press('Escape')
  }
  assert.equal(await p.evaluate(() => documentValue(current)), original)
  assert.equal(fs.readFileSync(file, 'utf8'), original)
  // Seed AI items without sending any document content to a provider.
  await p.evaluate(async () => {
    const items = await call('aiNotes', current.path)
    items.push(
      { text: '章节', answer: '批注示例', at: 2 },
      { text: '', answer: '审阅示例', at: 0 },
    )
    await call('aiNotes', current.path, items)
  })
  await stop()
  fs.writeFileSync(
    file,
    '前言\n\n' + original.replace('第二段重点文字', '修改后的末段'),
  )
  await start()
  await p.click('nav button[title="批注"]')
  await p.waitForSelector('.missingNotes .noteEntry')
  assert.equal(await p.locator('.noteEntry').count(), 4)
  await p.waitForSelector('.aiNoteMark:not(.manual):visible')
  assert(
    await p.evaluate(() => {
      const a = $('.aiNoteMark:not(.manual)').getBoundingClientRect()
      const b = $('.aiNoteMark.manual').getBoundingClientRect()
      return (
        a.width &&
        a.left === b.left &&
        a.right <= $('#widthGrip').getBoundingClientRect().left
      )
    }),
  )
  await p.click('.noteNav button:last-child')
  assert.equal(await p.textContent('.aiNoteAll'), '批注 1/4')
  await p
    .locator('.aiNoteCard')
    .getByText('批注示例', { exact: true })
    .waitFor()
  await p.click('.noteNav button:first-child')
  await p
    .locator('.aiNoteCard')
    .getByText('审阅示例', { exact: true })
    .waitFor()
  await p.keyboard.press('Escape')
  assert.equal(await p.innerText('section .noteTools button'), '批量删除')
  await p.locator('.noteEntry[data-status="待处理"]').click()
  const restoredReplies = p.locator('.aiNoteCard .noteReply .noteText')
  assert.deepEqual(await restoredReplies.allTextContents(), [
    '修订后的回复',
    '第二条回复',
  ])
  await p.evaluate(() => {
    window.confirm = (message) => {
      window.promptText = message
      return false
    }
  })
  await p.click('.aiNoteCard .noteActions button:text-is("删除")')
  assert.match(await p.evaluate(() => window.promptText), /同时删除 2 条回复/)
  assert.equal((await saved())[0].replies.length, 2)
  await p.evaluate(() => {
    window.confirm = () => true
  })
  await p.locator('.noteReply').last().getByText('删除').click()
  assert.equal(await restoredReplies.count(), 1)
  await p.locator('.noteEntry:has-text("章节")').click()
  await replyTo(p.locator('.aiNoteCard .noteRecord'), '本地回复 AI 批注')
  assert.equal((await saved())[2].replies[0].text, '本地回复 AI 批注')
  await p.keyboard.press('Escape')
  const checks = p.locator('.noteRow input')
  await p.evaluate(() => {
    window.confirm = (message) => {
      window.promptText = message
      return false
    }
  })
  await p.check('.noteTools input')
  assert.equal(await p.locator('.noteRow input:checked').count(), 4)
  await checks.nth(2).uncheck()
  await checks.nth(1).uncheck()
  assert(await p.evaluate(() => $('.noteTools input').indeterminate))
  await p.click('.noteTools button')
  assert.match(
    await p.evaluate(() => window.promptText),
    /2 条批注.*同时删除 1 条回复/,
  )
  assert.equal((await saved()).length, 4)
  assert.equal(await p.locator('.noteRow input:checked').count(), 2)
  await p.evaluate(() => {
    window.confirm = () => true
  })
  await p.click('.noteTools button')
  await p.waitForFunction(
    () => document.querySelectorAll('.noteEntry').length === 2,
  )
  assert.deepEqual(
    (await saved()).map((n) => n.answer),
    ['已复核', ''],
  )
  assert(await p.isDisabled('.noteTools button'))
  assert.match(await p.locator('.noteEntry').first().innerText(), /重点/)
  await p.locator('.noteEntry').last().click()
  await p.waitForSelector('.aiNoteCard blockquote')
  assert.ok(
    await p.evaluate(
      () =>
        $('.aiNoteCard').getBoundingClientRect().right <=
        $('#widthGrip').getBoundingClientRect().left,
    ),
  )
  await p.click('.aiNoteCard button:has-text("重新定位")')
  await choose('第一段', 0, 3)
  await p.click('.noteRelink button:has-text("确认关联")')
  await waitForResult(
    p,
    async () => (await current.aiNotes)[1].text === '第一段',
  )
  await p.locator('.noteEntry:has-text("第一段")').click()
  await p.click('.aiNoteCard button:has-text("取消高亮")')
  await p.click('.aiNoteCard button:has-text("确认删除")')
  await waitForResult(
    p,
    async () => (await call('aiNotes', current.path)).length === 1,
  )
  await p.waitForFunction(
    () => document.querySelectorAll('.noteEntry').length === 1,
  )
  await p.check('.noteTools input')
  await p.click('.noteTools button')
  await p.waitForSelector('.noteTools', { state: 'hidden' })
  assert.equal((await saved()).length, 0)
  assert(await p.evaluate(() => !CSS.highlights.has('readingNotes')))
  assert(await p.isHidden('.aiNoteAll'))
  // Navigate across more entries than the sidebar can display in one viewport.
  await p.evaluate(async () => {
    const notes = await current.aiNotes
    for (let i = 0; i < 40; i++)
      notes.push({
        manual: true,
        text: '章节',
        answer: i % 2 ? '检查' + i : '',
      })
    readingNotes.list()
  })
  await p.waitForSelector('.noteRow:nth-last-child(40)')
  await p.click('.noteNav button:first-child')
  await p.waitForFunction(() => {
    const row = document.querySelector('.noteEntry[aria-current=true]')
    return (
      row?.dataset.index === '39' &&
      row.getBoundingClientRect().bottom <=
        document.querySelector('section').getBoundingClientRect().bottom + 1
    )
  })
  await p.click('.noteNav button:last-child')
  await p.waitForFunction(() => {
    const row = document.querySelector('.noteEntry[aria-current=true]')
    return (
      row?.dataset.index === '0' &&
      row.getBoundingClientRect().top >=
        document.querySelector('.noteHeader').getBoundingClientRect().bottom - 1
    )
  })
  await p.keyboard.press('Escape')
  const middle = p.locator('.noteEntry[data-index="21"]')
  const measureRow = () =>
    middle.evaluate((row) => [
      row.getBoundingClientRect().top,
      document.querySelector('section').scrollTop,
    ])
  await middle.evaluate((row) => {
    row.scrollIntoView({ block: 'center' })
    const section = document.querySelector('section')
    section.scrollTop +=
      row.getBoundingClientRect().top -
      document.querySelector('.noteHeader').getBoundingClientRect().bottom +
      4
  })
  const beforeClick = await measureRow()
  await middle.click()
  await p.waitForSelector('.noteEntry[aria-current=true][data-index="21"]')
  assert.deepEqual(await measureRow(), beforeClick)
  await p.keyboard.press('Escape')
  await p.selectOption('.noteFilter', '仅高亮')
  await p.check('.noteTools input')
  await p.click('.noteTools button')
  await p.waitForSelector('section p:has-text("暂无符合条件")')
  assert.equal((await saved()).length, 20)
  await p.selectOption('.noteFilter', '全部')
  await p.check('.noteTools input')
  await p.click('.noteTools button')
  await p.waitForSelector('.noteTools', { state: 'hidden' })
  const txt = path.join(root, '备忘.txt')
  fs.writeFileSync(txt, '第一句\n第二句')
  await p.evaluate((file) => openFiles([file]), txt)
  await p.waitForSelector('.noteEntry', { state: 'hidden' })
  await p.evaluate(() => {
    current.sourceView.focus()
    current.sourceView.restoreSelection({ anchor: 4, head: 7 })
  })
  await p.keyboard.press('Control+Alt+m')
  await p.click('.noteEditor .primary')
  await p.waitForSelector('.readingMark')
  assert.equal(await p.innerText('.readingMark'), '第二句')
  assert.deepEqual(
    (await saved()).map((n) => n.answer),
    [''],
  )
  assert.equal(fs.readFileSync(txt, 'utf8'), '第一句\n第二句')
  const draft = path.join(root, '新建.md')
  await p.keyboard.press('Control+n')
  await p.waitForFunction(() => current.editor && !current.path)
  await p.click('#sourceMode')
  await p.evaluate(() => current.sourceView.focus())
  await p.keyboard.insertText('草稿中的文字')
  await p.keyboard.press('Control+a')
  await p.keyboard.press('Control+Alt+m')
  await p.fill('.noteEditor textarea', '首次保存')
  await p.click('.noteEditor .primary')
  await p.waitForSelector('.noteEntry:has-text("草稿中的文字")')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
  }, draft)
  await p.keyboard.press('Control+s')
  await waitForResult(
    p,
    async (path) =>
      current.path === path &&
      (await call('aiNotes', path))[0]?.answer === '首次保存',
    draft,
  )
  assert.equal(fs.readFileSync(draft, 'utf8'), '草稿中的文字')
  await p.evaluate(async () => {
    studio.edit(current, documentValue(current), '草稿中的文字\n\n补充')
    await save()
  })
  assert.equal((await saved())[0].answer, '首次保存')
  const copy = path.join(root, '副本.md'),
    moved = path.join(root, '移动.md')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
  }, copy)
  await p.evaluate(() => save(current, true))
  assert.deepEqual(await saved(), [])
  fs.renameSync(draft, moved)
  fs.copyFileSync(moved, draft)
  await p.evaluate((file) => openFiles([file]), draft)
  assert.deepEqual(await saved(), [])
  await p.evaluate((file) => openFiles([file]), moved)
  assert.equal((await saved())[0].answer, '首次保存')
  const originalIdentity = await p.evaluate(() => current.noteIdentity)
  const other = path.join(root, '临时移走.md')
  fs.renameSync(moved, other)
  fs.copyFileSync(other, moved)
  await p.evaluate(() => reloadDisk(current))
  await waitForResult(
    p,
    async (id) =>
      current.noteIdentity !== id && (await current.aiNotes)?.length === 0,
    originalIdentity,
  )
  await p.waitForSelector('.noteEntry:has-text("草稿中的文字")', {
    state: 'detached',
  })
  fs.unlinkSync(moved)
  fs.renameSync(other, moved)
  await p.evaluate(() => reloadDisk(current))
  await waitForResult(
    p,
    async (id) =>
      current.noteIdentity === id && (await current.aiNotes)?.length === 1,
    originalIdentity,
  )
  const retired = path.join(root, '已删除.txt')
  fs.writeFileSync(retired, '相同内容')
  await p.evaluate(
    (file) => call('aiNotes', file, [{ text: '相同内容', answer: '旧批注' }]),
    retired,
  )
  fs.unlinkSync(retired)
  const expired = await p.evaluate(
    async (file) => (await call('noteCatalog')).find((r) => r.path === file),
    retired,
  )
  assert.equal(expired.status, 'missing')
  fs.writeFileSync(retired, '相同内容')
  assert.deepEqual(
    await p.evaluate((file) => call('aiNotes', file), retired),
    [],
  )
  await assert.rejects(p.evaluate((row) => call('removeNotes', [row]), expired))
  const legacy =
    require('node:crypto')
      .createHash('sha256')
      .update(path.normalize(moved))
      .digest('hex') + '.notes'
  const encrypted = await app.evaluate(({ safeStorage }) =>
    safeStorage
      .encryptString(
        JSON.stringify([
          { text: '补充', answer: '历史批注', manual: true, time: Date.now() },
        ]),
      )
      .toString('base64'),
  )
  fs.writeFileSync(
    path.join(profile, 'annotations', legacy),
    Buffer.from(encrypted, 'base64'),
  )
  assert.equal((await saved()).length, 1)
  await p.evaluate(() => settings('noteSettings'))
  await p.click('.attachNotes')
  await p.click('#confirmRemoval [value=remove]')
  await p.waitForSelector('.attachNotes', { state: 'detached' })
  assert.equal((await saved()).length, 2)
  await p.click('.noteFileRow:has-text("同路径已换文件") summary')
  await p.waitForSelector('.noteFileContents:has-text("旧批注")')
  await p.click('#noteFields .cleanLost')
  await p.click('#confirmRemoval [value=cancel]')
  await p.click('#noteFields .cleanLost')
  await p.click('#confirmRemoval [value=remove]')
  await p.waitForSelector('.noteFileRow:has-text("同路径已换文件")', {
    state: 'detached',
  })
  assert.equal((await saved()).length, 2)
  await p.check('.noteFileRow:has-text("移动.md") input')
  await p.click('#noteFields .danger')
  await p.click('#confirmRemoval [value=remove]')
  await p.waitForSelector('.noteFileRow:has-text("移动.md")', {
    state: 'detached',
  })
  assert.deepEqual(await saved(), [])
  assert.equal(
    (await p.evaluate((file) => call('aiNotes', file), txt)).length,
    1,
  )
  assert.ok(fs.existsSync(moved))
  await p.evaluate(() => document.querySelector('#prefs').close())
  await p.evaluate((file) => openFiles([file]), txt)
  await waitForResult(p, async () => (await current.aiNotes)?.length === 1)
  await p.evaluate(() =>
    studio.edit(current, documentValue(current), '保留本地编辑'),
  )
  const prior = path.join(root, '原文.txt')
  fs.renameSync(txt, prior)
  fs.writeFileSync(txt, '外部替换')
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1
  })
  assert.ok(await p.evaluate(() => save()))
  await waitForResult(p, async () => (await current.aiNotes)?.length === 0)
  assert.deepEqual(await saved(), [])
  assert.equal(
    (await p.evaluate((file) => call('aiNotes', file), prior)).length,
    1,
  )
  const compared = path.join(root, '版本批注.md')
  const latest =
    '# 示例\n\n当前段落\n\n' +
    Array.from({ length: 140 }, (_, i) => '内容 ' + i).join('\n\n')
  fs.writeFileSync(compared, latest)
  await p.evaluate((file) => openFiles([file]), compared)
  const id = await p.evaluate(
    (text) => call('snapshot', current.path, text, '原稿'),
    latest.replace('当前段落', '历史段落').replace('内容 90', '远处差异'),
  )
  const mode = await p.evaluate(() => current.mode)
  await p.keyboard.press('Control+d')
  await p.waitForSelector('#base:enabled')
  await p.selectOption('#base', id)
  await p.waitForSelector('#reviewSplit:enabled')
  await choose('当前段落', 0, 4)
  await p.keyboard.press('Control+Alt+m')
  await p.fill('.noteEditor textarea', '当前意见')
  await p.keyboard.press('Control+Enter')
  const mark = '.aiNoteMark:visible'
  await p.waitForSelector(mark)
  const diffBox = await p
    .locator('#annotations button:visible')
    .first()
    .boundingBox()
  const badgeBox = await p.locator(mark).boundingBox()
  assert.equal(badgeBox.x - diffBox.x - diffBox.width, 4)
  assert.equal(badgeBox.height, diffBox.height)
  assert.equal(badgeBox.y, diffBox.y)
  assert.equal(await p.locator('#annotations .paired').count(), 1)
  assert.equal(await p.locator(mark + ' svg').count(), 1)
  await p.hover(mark)
  await p.waitForSelector('.aiNoteCard:visible')
  await p.waitForSelector('.noteOutlines i')
  await p.keyboard.press('F7')
  await p.waitForSelector('#note:visible')
  assert.ok(await p.isHidden('.aiNoteCard'))
  const assertClearLane = async () =>
    assert.ok(
      await p.evaluate(() => {
        const popup = document.querySelector('#note').getBoundingClientRect()
        const badge = document.querySelector('.aiNoteMark:not([hidden])')
        const rect = badge.getBoundingClientRect()
        return (
          popup.top >=
            document
              .querySelector('#annotations .active')
              .getBoundingClientRect().bottom +
              7 &&
          (popup.left >= rect.right || popup.right <= rect.left) &&
          document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          ) === badge
        )
      }),
    )
  await assertClearLane()
  await p.mouse.move(2, 2)
  await p.hover(mark)
  await p.waitForSelector('.aiNoteCard:visible')
  assert.ok(await p.isHidden('#note'))
  const cardBox = await p.locator('.aiNoteCard').boundingBox()
  await p.hover('#annotations .paired')
  await p.waitForSelector('#note:visible')
  const diffPopup = await p.locator('#note').boundingBox()
  for (const key of ['x', 'y', 'width'])
    assert.equal(diffPopup[key], cardBox[key])
  assert.ok(await p.evaluate(() => CSS.highlights.has('activeDifference')))
  await p.hover(mark)
  await p.waitForSelector('.aiNoteCard:visible')
  assert.equal(
    await p.evaluate(() => CSS.highlights.has('activeDifference')),
    false,
  )
  await p.keyboard.press('Shift+F7')
  await p.waitForSelector('#note:visible')
  assert.match(await p.innerText('#note'), /远处差异/)
  await p.waitForFunction(() => current.scroll.scrollTop > 500)
  await p.click('.noteArrow:last-child')
  await p.waitForSelector('.aiNoteCard:visible')
  assert.ok(await p.isHidden('#note'))
  await p.waitForFunction(() => current.scroll.scrollTop < 200)
  const originalSize = await p.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
  }))
  await p.setViewportSize({ width: 2200, height: originalSize.height })
  await p.click('#diffNext')
  await p.waitForSelector('#note:visible')
  assert.match(await p.innerText('#note'), /历史段落/)
  assert.ok(await p.isHidden('.aiNoteCard'))
  await assertClearLane()
  assert.ok(
    (await p.locator('#note').boundingBox()).x >
      (await p.locator(mark).boundingBox()).x,
  )
  await p.setViewportSize(originalSize)
  await p.click('#reviewSplit')
  await p.evaluate(() => {
    const pre = document.querySelector('.pairRow.delta pre[data-side=base]')
    pre.closest('.pairRows').focus()
    getSelection().selectAllChildren(pre)
  })
  await p.keyboard.press('Control+Alt+m')
  assert.equal(await p.textContent('.noteEditor blockquote'), '历史段落')
  await p.keyboard.press('Control+Enter')
  await p.waitForFunction(() => CSS.highlights.get('readingNotes')?.size === 2)
  await p.waitForFunction(() => {
    const marks = [...document.querySelectorAll('.aiNoteMark:not([hidden])')]
    const row = document.querySelector('.pairRow.delta')
    const arrow = row.querySelector('.restoreHunk').getBoundingClientRect()
    return (
      marks.length === 2 &&
      ['view', 'base'].every((side, i) => {
        const cell = row
          .querySelector('pre[data-side=' + side + ']')
          .parentElement.getBoundingClientRect()
        const badge = marks[i].getBoundingClientRect()
        return (
          badge.left >= cell.left &&
          badge.right <= cell.right &&
          (i ? badge.left > arrow.right : badge.right < arrow.left)
        )
      })
    )
  })
  await p.evaluate(() =>
    document.querySelectorAll('pre[data-side=view]')[104].scrollIntoView(),
  )
  await p.keyboard.press('Control+d')
  await p.waitForFunction(() => !current.review && current.scroll.scrollTop > 0)
  assert.equal(await p.evaluate(() => current.mode), mode)
  await p.waitForFunction(
    () => Math.abs(readPosition(current, current.scroll) - 104) < 4,
  )
  await p.waitForFunction(() => CSS.highlights.get('readingNotes')?.size === 1)
  assert.equal(
    await p.evaluate(() =>
      [...CSS.highlights.get('readingNotes')][0].toString(),
    ),
    '当前段落',
  )
  assert.equal(fs.readFileSync(compared, 'utf8'), latest)
  await p.keyboard.press('Control+d')
  await p.waitForSelector('#viewVersion:enabled')
  await p.selectOption('#viewVersion', id)
  await p.waitForFunction(
    () =>
      [...(CSS.highlights.get('readingNotes') || [])][0]?.toString() ===
      '历史段落',
  )
  await p.evaluate(() => {
    observed.scrollTop = observed.scrollHeight
  })
  await p.keyboard.press('Control+d')
  await p.waitForFunction(
    () =>
      !current.review &&
      current.scroll.scrollHeight -
        current.scroll.clientHeight -
        current.scroll.scrollTop <
        2,
  )
  const textVersion = path.join(root, '版本批注.txt')
  fs.writeFileSync(textVersion, '当前文本')
  await p.evaluate((file) => openFiles([file]), textVersion)
  const oldText = await p.evaluate(() =>
    call('snapshot', current.path, '旧版文本', '原稿'),
  )
  await p.keyboard.press('Control+d')
  await p.waitForSelector('#viewVersion:enabled')
  await p.selectOption('#viewVersion', oldText)
  await p.waitForFunction(() => current.review?.source)
  await p.evaluate(() => {
    current.review.source.focus()
    current.review.source.restoreSelection({ anchor: 0, head: 4 })
  })
  await p.keyboard.press('Control+Alt+m')
  assert.equal(await p.textContent('.noteEditor blockquote'), '旧版文本')
  await p.keyboard.press('Control+Enter')
  await p.waitForSelector('#reviewSurface .readingMark')
  await p.hover('.aiNoteMark:visible')
  await p.getByRole('button', { name: '关联到当前正文' }).click()
  await p.waitForSelector('.noteRelink')
  await p.evaluate(() => {
    current.sourceView.focus()
    current.sourceView.restoreSelection({ anchor: 0, head: 4 })
  })
  await p.click('.noteRelink button:first-of-type')
  await waitForResult(
    p,
    async () =>
      !current.review &&
      (await current.aiNotes)[0]?.linkedFrom?.text === '旧版文本',
  )
  assert.equal(
    await p.evaluate(async () => (await current.aiNotes)[0].text),
    '当前文本',
  )
  assert.equal(await p.evaluate(() => documentValue(current)), '当前文本')
  const more = [path.join(root, '跨文件一.md'), path.join(root, '跨文件二.md')]
  for (const f of more) {
    fs.writeFileSync(f, '保留正文')
    await p.evaluate(
      (f) =>
        call('aiNotes', f, [
          { manual: true, answer: '仅删除样例', text: '保留正文' },
          { manual: true, text: '保留', answer: '' },
        ]),
      f,
    )
  }
  await p.evaluate(() => {
    panel = 4
    renderNav()
    window.confirm = (message) => {
      window.confirmation = message
      return true
    }
  })
  await p.selectOption('.noteScope', 'all')
  await p.waitForSelector('.noteGroup:has-text("跨文件一.md")')
  const firstFile = p.locator('.noteGroup:has-text("跨文件一.md")')
  const fileCheck = firstFile.locator('summary input')
  const globalCheck = p.locator('.noteTools input')
  await fileCheck.check()
  assert.equal(await firstFile.locator('.noteRow input:checked').count(), 2)
  assert.equal(await p.locator('.noteRow input:checked').count(), 2)
  assert.ok(await globalCheck.evaluate((el) => el.indeterminate))
  await firstFile.locator('.noteRow input').first().uncheck()
  assert.ok(await fileCheck.evaluate((el) => el.indeterminate))
  await firstFile.locator('summary').click()
  await fileCheck.check()
  assert.ok(!(await firstFile.evaluate((el) => el.open)))
  await fileCheck.uncheck()
  assert.equal(await p.locator('.noteRow input:checked').count(), 0)
  await p.fill('.noteSearch', '仅删除样例')
  await p.waitForFunction(
    () => document.querySelectorAll('.noteGroup').length === 2,
  )
  await fileCheck.check()
  assert.equal(await p.locator('.noteRow input:checked').count(), 1)
  await globalCheck.check()
  assert.equal(await p.locator('.noteGroup summary input:checked').count(), 2)
  await p.click('.noteTools button:first-of-type')
  await p.waitForFunction(() => window.confirmation?.includes('2 个文件'))
  await p.waitForSelector('.noteGroup', { state: 'hidden' })
  for (const f of more)
    assert.equal((await p.evaluate((f) => call('aiNotes', f), f)).length, 1)
  // A background note refresh can finish between selecting the old query
  // and typing its replacement. Preserve the live field and its selection.
  await p.waitForSelector('.noteFilter')
  assert.deepEqual(
    await p.evaluate(async () => {
      const field = document.querySelector('.noteSearch')
      field.focus()
      field.select()
      await readingNotes.list()
      return [
        document.activeElement === field,
        field.selectionStart,
        field.selectionEnd,
      ]
    }),
    [true, 0, '仅删除样例'.length],
  )
  await p.fill('.noteSearch', '跨文件一.md')
  await p.waitForSelector('.noteGroup')
  await p.selectOption('.noteScope', 'opened')
  await p.waitForSelector('.noteGroup', { state: 'hidden' })
  assert.deepEqual(errors, [])
  console.log(
    'PASS reading notes, highlight, edit, jump, persistence, relocation and deletion',
  )
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await stop()
  })
