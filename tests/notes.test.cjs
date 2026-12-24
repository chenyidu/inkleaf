const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const root = fs.mkdtempSync(
  path.join(require('node:os').tmpdir(), 'ink-notes-'),
)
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
  const dialog = p.getByRole('dialog', { name: '回复批注' })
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
  for (const width of [320, 450]) {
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
  }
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
  await p.waitForSelector('.notePeek:visible')
  assert.equal(await p.textContent('.notePeek'), '复核数据')
  await p.click('.aiNoteMark.manual')
  await p.click('.aiNoteCard button:has-text("编辑")')
  await p.fill('.noteEditor textarea', '已复核')
  await p.keyboard.press('Control+Enter')
  await p.waitForFunction(
    async () => (await call('aiNotes', current.path))[0].answer === '已复核',
  )
  for (const answer of ['第二条想法', '第三条想法']) {
    await choose('第一段', 3, 5)
    await p.keyboard.press('Control+Alt+m')
    await p.fill('.noteEditor textarea', answer)
    await p.click('.noteEditor .primary')
    await p.waitForFunction(
      async (answer) =>
        (await call('aiNotes', current.path)).at(-1)?.answer === answer,
      answer,
    )
  }
  const badge = p.locator('.aiNoteMark:visible')
  assert.equal(await badge.count(), 1)
  await p.waitForSelector('.aiNoteMark:visible:text-is("3")', { timeout: 1800 })
  await badge.click()
  const card = p.locator('.aiNoteCard')
  assert.equal(await card.locator('.noteRecord').count(), 3)
  assert.deepEqual(await card.locator('.noteText').allTextContents(), [
    '已复核',
    '第二条想法',
    '第三条想法',
  ])
  assert.equal(await card.locator('blockquote').count(), 1)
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
  assert.match(await activeRow.innerText(), /第三条想法/)
  await counter.click()
  assert(await p.isVisible('aside'))
  await nextNote.click()
  assert.match(await activeRow.innerText(), /已复核/)
  await card.getByText('收起').click()
  await choose('第一段', 3, 4)
  await p.keyboard.press('Control+Alt+m')
  await p.fill('.noteEditor textarea', '子串')
  await p.click('.noteEditor .primary')
  await p.waitForSelector('.aiNoteMark:visible:text-is("4")')
  await badge.click()
  assert.deepEqual(await card.locator('blockquote').allTextContents(), [
    '重点',
    '重',
  ])
  assert.equal(await card.locator('.noteRecord').count(), 4)
  const record = card.locator('.noteRecord').first()
  await replyTo(record, '第一条回复')
  await replyTo(record, '第二条回复')
  assert.equal(await badge.textContent(), '4')
  assert.equal(await card.locator('.noteRecord').count(), 4)
  assert.equal(await card.locator('.noteReply .noteActions').count(), 0)
  await record.locator('.noteReply').first().getByText('编辑').click()
  await p.fill('.noteEditor textarea', '修订后的回复')
  await p.click('.noteEditor .primary')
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
  await p.selectOption('.noteFilter', '待确认')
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
  assert.match(await activeRow.innerText(), /已复核/)
  assert.equal(await p.locator('.noteRow input:checked').count(), 0)
  await nextNote.click()
  await p.waitForFunction(() => current.body.scrollTop > 500)
  assert.equal(await counter.textContent(), '批注 2/2')
  await p.click('.aiNoteCard button:has-text("收起")')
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
    assert.equal(await counter.textContent(), '批注 1/2')
    await prevNote.click()
    assert.equal(await counter.textContent(), '批注 2/2')
    await card.getByText('收起').click()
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
  await p.waitForSelector('.noteEntry:has-text("未定位")')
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
  await p.locator('.aiNoteCard').getByText('收起').click()
  assert.equal(await p.innerText('section .noteTools button'), '批量删除')
  await p.locator('.noteEntry:has-text("已复核")').click()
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
  await p.locator('.noteEntry:has-text("批注示例")').click()
  await replyTo(p.locator('.aiNoteCard .noteRecord'), '本地回复 AI 批注')
  assert.equal((await saved())[2].replies[0].text, '本地回复 AI 批注')
  await p.click('.aiNoteCard button:text-is("收起")')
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
  assert.match(await p.locator('.noteEntry').first().innerText(), /已复核/)
  await p.locator('.noteEntry').last().click()
  await p.click('.aiNoteCard button:has-text("删除")')
  await p.click('.aiNoteCard button:has-text("确认删除")')
  await p.waitForFunction(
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
      row?.innerText.includes('检查39') &&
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
  await p.waitForSelector('.noteEntry:has-text("首次保存")')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
  }, draft)
  await p.keyboard.press('Control+s')
  await p.waitForFunction(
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
  await p.waitForFunction(
    async (id) =>
      current.noteIdentity !== id && (await current.aiNotes)?.length === 0,
    originalIdentity,
  )
  await p.waitForSelector('.noteEntry:has-text("首次保存")', {
    state: 'detached',
  })
  fs.unlinkSync(moved)
  fs.renameSync(other, moved)
  await p.evaluate(() => reloadDisk(current))
  await p.waitForFunction(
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
    path.join(profile, 'ai-notes', legacy),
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
  await p.waitForFunction(async () => (await current.aiNotes)?.length === 1)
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
  await p.waitForFunction(async () => (await current.aiNotes)?.length === 0)
  assert.deepEqual(await saved(), [])
  assert.equal(
    (await p.evaluate((file) => call('aiNotes', file), prior)).length,
    1,
  )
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
