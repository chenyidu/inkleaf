const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ink-table-'))
const file = path.join(dir, 'table.md')
const raw =
  '| 名称 | 地址 | 说明 |\n|---|:---:|---:|\n|短|' +
  'synchronization markdown '.repeat(12) +
  '| `' +
  '变量'.repeat(90) +
  '` |\n' +
  '|普通|a\\|b|正文|\n'.repeat(35)
const untouched = '|原文  | 保持 |\n|----------|:-----|\n|  甲|乙 |'
const code = '|a|b|\n|-------|-----------|\n|x|y|'
const source =
  '# 表格测试\n\n' + raw + '\n' + untouched + '\n\n```md\n' + code + '\n```\n'
fs.writeFileSync(file, source.replaceAll('\n', '\r\n'))
let app
;(async () => {
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + path.join(dir, 'data'),
      file,
    ],
  })
  const p = await app.firstWindow()
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => {
    console.error(e)
    process.exitCode = 1
  })
  await p.waitForSelector('.vditor-reset table')
  await p.click('#settings')
  await p.fill('#opt-width-number', '420')
  await p.click('#done')
  for (const mode of ['edit', 'read']) {
    const sizes = await p.evaluate(() => {
      const table = current.body.querySelector('table')
      const text = table.rows[1].cells[1].firstChild
      for (const match of text.data.matchAll(/[a-z]+/g)) {
        const range = new Range()
        range.setStart(text, match.index)
        range.setEnd(text, match.index + match[0].length)
        if (range.getClientRects().length !== 1)
          throw Error('Split word ' + match[0])
      }
      return [
        table.scrollWidth,
        table.clientWidth,
        table.rows[1].cells[1].offsetHeight,
        table.rows[1].cells[2].offsetHeight,
        current.body.scrollWidth,
        current.body.clientWidth,
      ]
    })
    console.log(mode, sizes)
    assert(
      sizes[0] <= sizes[1] + 1 &&
        sizes[2] > 60 &&
        sizes[3] > 60 &&
        sizes[4] === sizes[5],
    )
    await p.click(mode === 'edit' ? '#mode' : '#editMode')
  }
  const long = await p.evaluate(() => {
    const table = current.body.querySelector('table').cloneNode(true)
    table.rows[1].cells[1].textContent = 'longWord'.repeat(42)
    current.body.append(table)
    const bounds = [
      table.scrollWidth,
      table.clientWidth,
      current.body.scrollWidth,
      current.body.clientWidth,
    ]
    table.remove()
    return bounds
  })
  assert(long[0] > long[1] && long[2] === long[3])
  for (const toolbar of [false, true]) {
    if (toolbar) await p.click('#format')
    await p.locator('td').first().click()
    await p.waitForSelector('.vditor-panel:visible [data-type=insertRow]')
    await p.evaluate(() => (current.scroll.scrollTop = 650))
    await p.waitForTimeout(150)
    const bounds = await p.evaluate(() => {
      const panel =
          current.editor.vditor.wysiwyg.popover.getBoundingClientRect(),
        box = current.body.getBoundingClientRect()
      return [
        panel.top - box.top,
        box.bottom - panel.bottom,
        panel.left,
        innerWidth - panel.right,
      ]
    })
    console.log('toolbar', bounds)
    assert(bounds.every((n) => n >= 0))
    await p.evaluate(() => (current.scroll.scrollTop = 0))
  }
  await p.click('#autosave')
  await p.locator('h1').first().click()
  await p.keyboard.press('End')
  await p.keyboard.insertText('改标题')
  await p.waitForFunction(() => current.saved)
  const text = () => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
  assert(
    text().includes(raw) && text().includes(untouched) && text().includes(code),
  )
  await p.locator('td').first().click()
  await p.keyboard.press('End')
  await p.keyboard.insertText('更新')
  await p.waitForFunction(() => current.text.includes('更新'))
  assert(text().includes('|---|:---:|---:|'))
  assert(text().includes('a\\|b'))
  assert(text().includes(untouched) && text().includes(code))
  assert(!text().includes(' '.repeat(20)))
  assert(fs.readFileSync(file, 'utf8').includes('\r\n'))
  await p.click('#autosave')
  await p.locator('td').first().click()
  await p.keyboard.press('End')
  await p.keyboard.insertText('手动')
  await p.keyboard.press('Control+s')
  await p.waitForFunction(() => current.text.includes('手动'))
  assert(text().includes('|---|:---:|---:|') && text().includes(untouched))
  const compact = await p.evaluate(() => {
    const padded =
      '| first     | second |\n| --------- | ------ |\n| value     | text   |\n'
    return [
      serializeTables(padded),
      serializeTables('hello', 'hello', undefined),
      serializeTables(padded, padded, padded),
    ]
  })
  assert.equal(compact[0], '|first|second|\n|---|---|\n|value|text|\n')
  assert.equal(compact[1], 'hello')
  assert(compact[2].includes('---------'))
  await p.keyboard.press('Control+n')
  await p.waitForSelector('.vditor:visible .vditor-reset')
  await p.evaluate(() =>
    current.editor.setValue('|列一|列二|\n|---|---|\n|新建|很长的单元格|\n'),
  )
  const newFile = path.join(dir, 'created.md')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath, canceled: false })
  }, newFile)
  await p.keyboard.press('Control+s')
  await p.waitForFunction(() => current.path?.endsWith('created.md'))
  assert(fs.readFileSync(newFile, 'utf8').includes('|---|---|'))
  console.log('PASS tables')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  })
