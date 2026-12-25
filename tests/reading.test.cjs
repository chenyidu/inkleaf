const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ink-reading-'))
const file = path.join(dir, 'index.md'),
  other = path.join(dir, '子目录', '目标 A.md')
fs.mkdirSync(path.dirname(other))
fs.writeFileSync(
  file,
  `# 首页

[打开文档](./子目录/目标%20A.md#第二章) [页内](#附录) [不存在](none.md) [网页](https://example.org/) [附件](test.pdf)

- [ ] 状态

` +
    '```mermaid\nflowchart LR\n  A[拖动此处文字] --> B[结束]\n```\n\n' +
    '正文\n\n'.repeat(50) +
    '## 附录\n',
)
fs.writeFileSync(
  other,
  '# 目标\n\n[返回](../index.md)\n\n' + '内容\n\n'.repeat(50) + '## 第二章\n',
)
fs.writeFileSync(path.join(dir, 'test.pdf'), 'fixture')
async function checkBlockPanes(page) {
  const pathName = path.join(dir, 'panes.md')
  const md = [
    '```mermaid',
    'flowchart TD',
    '  A --> B --> C --> D',
    '```',
    '',
    '$$',
    '\\begin{matrix}1\\\\2\\\\3\\\\4\\\\5\\end{matrix}',
    '$$',
    '',
    '```js',
    ...Array.from({ length: 60 }, (_, i) => 'const x' + i + ' = ' + i),
    '```',
    '',
    '行内 $x$ 不折叠',
    '',
    '段落\n\n'.repeat(40),
  ].join('\n')
  fs.writeFileSync(pathName, md)
  await page.evaluate((file) => openFiles([file]), pathName)
  const root = page.locator('.vditor:visible')
  const bars = root.locator('.blockBar')
  const previews = root.locator(
    'div.vditor-wysiwyg__block > .vditor-wysiwyg__preview',
  )
  await root.locator('.language-mermaid svg').waitFor({ timeout: 10000 })
  await root.locator('.katex-display').waitFor()
  assert.equal(await bars.count(), 3)
  for (const [i, mode] of ['edit', 'reading', 'split'].entries()) {
    await page.evaluate((mode) => setMode(current, mode), mode)
    const bar = bars.nth(i)
    const preview = previews.nth(i)
    const fold = bar.locator('.blockFold')
    await fold.click()
    assert.ok(await preview.isHidden())
    await fold.click()
    assert.ok(await preview.isVisible())
    await bar.locator('.blockSize').click()
    await page.fill('#blockHeight input', '80')
    await page.keyboard.press('Enter')
    await page.waitForFunction(
      (i) =>
        current.body.querySelectorAll(
          'div.vditor-wysiwyg__block > .vditor-wysiwyg__preview',
        )[i].clientHeight === 80,
      i,
    )
    assert.ok(await preview.evaluate((p) => p.scrollHeight > p.clientHeight))
    await preview.hover()
    await page.mouse.wheel(0, 25)
    await page.waitForFunction(
      (i) =>
        current.body.querySelectorAll(
          'div.vditor-wysiwyg__block > .vditor-wysiwyg__preview',
        )[i].scrollTop > 0,
      i,
    )
    await fold.click()
    await fold.click()
    assert.equal((await preview.boundingBox()).height, 80)
  }
  await page.evaluate(() => setMode(current, 'reading'))
  assert.deepEqual(
    await previews.evaluateAll((ps) => ps.map((p) => p.clientHeight)),
    [80, 80, 80],
  )
  const grip = root.locator('.blockGrip').last()
  await grip.scrollIntoViewIfNeeded()
  const b = await grip.boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + 5)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + 45, { steps: 4 })
  await page.mouse.up()
  assert.equal((await previews.last().boundingBox()).height, 120)
  await grip.dblclick()
  await page.waitForFunction(
    () => !current.body.querySelector('code.hljs').closest('[data-fixed]'),
  )
  assert.ok((await previews.last().boundingBox()).height > 120)
  await bars.nth(1).locator('.blockSize').click()
  await page.click('#blockHeight button[value=auto]')
  await page.waitForFunction(
    () => !current.body.querySelector('.katex-display').closest('[data-fixed]'),
  )
  await bars.first().locator('.blockFold').click()
  await page.evaluate(() => {
    setMode(current, 'source')
    setMode(current, 'edit')
  })
  assert.ok(await previews.first().isHidden())
  assert.equal(await page.evaluate(() => documentValue(current)), md)
  assert.equal(await page.evaluate(() => current.dirty), false)
  assert.equal(fs.readFileSync(pathName, 'utf8'), md)
  await page.evaluate(() => setMode(current, 'split'))
  await page.locator('.cm-content:visible').click()
  await page.keyboard.press('Control+Home')
  await page.keyboard.insertText('新增段落\n\n')
  await page.waitForFunction(() =>
    current.body.firstElementChild.textContent.includes('新增段落'),
  )
  assert.equal(await bars.count(), 3)
  assert.ok(await previews.first().isHidden())
  await bars.first().locator('.blockFold').click()
  await root.locator('.language-mermaid svg').waitFor()
  assert.equal((await previews.first().boundingBox()).height, 80)
  assert.equal(
    await page.evaluate(() => documentValue(current)),
    '新增段落\n\n' + md,
  )
}
async function wheelInMargins(page) {
  const points = await page.evaluate(() => {
    const t = current
    const pane = t.review ? observed : t.mode === 'split' ? t.body : t.scroll
    const region = (
      t.review ? $('#work') : t.node || t.pane
    ).getBoundingClientRect()
    const box = pane.getBoundingClientRect()
    const left = region.left + 10
    const right = region.right - 22
    if (box.left <= left || box.right >= right)
      throw Error('expected wide margins')
    return {
      left,
      right,
      y: box.top + box.height * 0.35,
      start: pane.scrollTop,
    }
  })
  const { start } = points
  await page.mouse.move(points.left, points.y)
  await page.mouse.wheel(0, 240)
  await page.waitForFunction((before) => {
    const t = current
    const s = t.review ? observed : t.mode === 'split' ? t.body : t.scroll
    return (
      Math.abs(s.scrollTop - before - 240) < 3 &&
      (t.mode !== 'split' || t.scroll.scrollTop > 0)
    )
  }, start)
  await page.mouse.move(points.right, points.y)
  await page.mouse.wheel(0, -240)
  await page.waitForFunction((before) => {
    const t = current
    const s = t.review ? observed : t.mode === 'split' ? t.body : t.scroll
    return Math.abs(s.scrollTop - before) < 3
  }, start)
}
async function checkDocumentScroll(page) {
  const file = path.join(dir, 'rail.md')
  const md = Array.from({ length: 200 }, (_, i) => '段落 ' + i).join('\n\n')
  fs.writeFileSync(file, md)
  await page.evaluate((f) => openFiles([f]), file)
  await page.evaluate(() => {
    cfg.width = 280
    cfg.wide = false
    apply()
  })
  const rail = page.locator('#documentScroll')
  await rail.waitFor()
  for (const mode of ['edit', 'source', 'split', 'reading']) {
    await page.evaluate((mode) => setMode(current, mode), mode)
    await page.waitForFunction(() => {
      const pane = current.mode === 'split' ? current.body : current.scroll
      return (
        Math.abs(
          $('#documentScroll').getBoundingClientRect().top -
            pane.getBoundingClientRect().top,
        ) < 2 && !current.settling
      )
    })
    if (mode === 'reading')
      assert.equal(await page.evaluate(() => current.body.scrollTop), 0,
        'Switching immediately after a split preview seek must preserve the top')
    if (mode !== 'source') await wheelInMargins(page)
    const track = await rail.boundingBox()
    const x = track.x + track.width / 2
    await page.mouse.click(x, track.y + track.height / 2)
    await page.waitForFunction(() => {
      const s = current.mode === 'split' ? current.body : current.scroll
      return (
        Math.abs(s.scrollTop / (s.scrollHeight - s.clientHeight) - 0.5) <
          0.03 &&
        Math.abs(Number($('#documentScroll').getAttribute('aria-valuenow')) - 50) < 3 &&
        (current.mode !== 'split' || current.sourceView.scroll.scrollTop > 0)
      )
    })
    const thumb = await rail.locator('span').boundingBox()
    await page.mouse.move(x, thumb.y + thumb.height / 2)
    await page.mouse.down()
    await page.mouse.move(x - 40, track.y + track.height, { steps: 6 })
    await page.mouse.up()
    await page.waitForFunction(() => {
      const s = current.mode === 'split' ? current.body : current.scroll
      return (
        s.scrollHeight - s.clientHeight - s.scrollTop < 3 &&
        $('#documentScroll').getAttribute('aria-valuenow') === '100'
      )
    })
    // Switching modes can shift the tab strip by two pixels. Resolve the
    // current rail position again rather than clicking the old tab-strip edge.
    await rail.click({ position: { x: 6, y: 1 } })
    await page.waitForFunction(
      () => $('#documentScroll').getAttribute('aria-valuenow') === '0',
    )
    assert.equal(await page.evaluate(() => current.dirty), false)
  }
  await page.click('#aiToggle')
  await page.waitForSelector('#claudePanel')
  assert.ok(
    await page.evaluate(
      () =>
        $('#documentScroll').getBoundingClientRect().right <=
        $('#claudeGrip').getBoundingClientRect().left,
    ),
  )
  await page.click('#aiToggle')
  await page.evaluate(async () => {
    const id = await call(
      'snapshot',
      current.path,
      documentValue(current).replace('段落 90', '不同的段落'),
      '对照',
    )
    await compare(id)
  })
  await page.waitForSelector('#diffRail button')
  await wheelInMargins(page)
  assert.ok(
    await page.evaluate(
      () =>
        $('#diffRail button').getBoundingClientRect().right <=
        $('#documentScroll').getBoundingClientRect().left,
    ),
  )
  await page.click('#reviewSplit')
  await page.waitForSelector('.pairRows')
  await page.waitForFunction(
    () =>
      Math.abs(
        $('#documentScroll').getBoundingClientRect().top -
          $('.pairRows').getBoundingClientRect().top,
      ) < 2,
  )
  await rail.click()
  await page.waitForFunction(() => $('.pairRows').scrollTop > 500)
  await page.evaluate(() => endReview(current))
  const plain = path.join(dir, 'rail.txt')
  fs.writeFileSync(plain, md)
  await page.evaluate((f) => openFiles([f]), plain)
  await page.waitForFunction(() => current.scroll.scrollHeight > 2000)
  await wheelInMargins(page)
  const small = path.join(dir, 'tiny.txt')
  fs.writeFileSync(small, 'short')
  await page.evaluate((f) => openFiles([f]), small)
  await rail.waitFor({ state: 'hidden' })
}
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
  const page = await app.firstWindow()
  page.setDefaultTimeout(4000)
  page.on('pageerror', (e) => {
    console.error(e.message)
    process.exitCode = 1
  })
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => {
      global.web = url
    }
    shell.openPath = async (file) => {
      global.attachment = file
      return ''
    }
  })

  const click = (name, options) =>
    page.locator('.vditor:visible a', { hasText: name }).first().click(options)
  const num = () => page.locator('.tab').count()
  await page.waitForSelector('.vditor-reset a')
  const chart = page.locator('.vditor-wysiwyg__preview .language-mermaid svg')
  const source = page
    .locator('.vditor-wysiwyg__block > pre:not(.vditor-wysiwyg__preview)')
    .filter({ hasText: 'flowchart LR' })
  const original = fs.readFileSync(file, 'utf8')
  await chart.waitFor({ state: 'visible', timeout: 10000 })
  await page.locator('.vditor:visible a').first().hover()
  await page.waitForSelector('#inkHint:visible')
  assert.equal(
    await page.textContent('#inkHint'),
    '单击编辑链接，Ctrl+单击打开',
  )
  assert.equal(await page.locator('.inkInline').count(), 0)
  // Vditor also schedules its own link panel for a caret inside a link.
  await page.evaluate(() => {
    current.body.focus()
    getSelection().collapse(current.body.querySelector('a').firstChild, 1)
  })
  await page.keyboard.press('Shift')
  await page.waitForFunction(
    () =>
      current.editor.vditor.wysiwyg.popover.querySelectorAll('input').length ===
      3,
  )
  assert(await page.isHidden('.vditor:visible .vditor-wysiwyg > .vditor-panel'))
  const linkField = page.locator('.inkInline .inlineSource')
  const editLink = async (name) => {
    await click(name)
    await page.waitForFunction(
      (name) => current.inline?.currentText().startsWith('[' + name + ']('),
      name,
    )
    assert(
      await page.evaluate(() => {
        const pos = current.inline.caret()
        return (
          pos.range.collapsed &&
          pos.head > 1 &&
          pos.head < current.inline.currentText().indexOf(']')
        )
      }),
    )
    assert(
      await page.isHidden('.vditor:visible .vditor-wysiwyg > .vditor-panel'),
    )
  }
  await editLink('打开文档')
  await editLink('网页')
  assert.equal(await linkField.textContent(), '[网页](https://example.org/)')
  assert.equal(await page.evaluate(() => documentValue(current)), original)
  assert.equal(await page.evaluate(() => current.dirty), false)
  await page.keyboard.press('Escape')
  for (const mode of ['#mode', '#splitMode']) {
    await chart.click()
    await source.waitFor({ state: 'visible' })
    await page.click(mode)
    assert.ok(await source.isHidden(), 'expanded Mermaid source in ' + mode)
    assert.ok(await chart.isVisible())
    const previewLink = page.locator('.vditor:visible a').first()
    await page.waitForFunction(() => !current.alignFrame)
    await previewLink.hover()
    await page.waitForSelector('#inkHint:visible')
    assert.equal(
      await page.textContent('#inkHint'),
      await previewLink.getAttribute('href'),
    )
    if (mode === '#mode') {
      const top = await page.evaluate(() => current.body.scrollTop)
      await chart.hover()
      await page.waitForSelector('#inkHint:has-text("放大查看图表")')
      await chart.click()
      const enlarged = page.locator('#diagramCanvas svg')
      await enlarged.waitFor({ state: 'visible' })
      const initial = await enlarged.boundingBox()
      const stage = await page.locator('#diagramStage').boundingBox()
      assert(initial.width <= stage.width && initial.height <= stage.height)
      await page.click('#diagramIn')
      assert((await enlarged.boundingBox()).width > initial.width)
      await page.click('#diagramOut')
      assert.equal(await page.innerText('#diagramScale'), '100%')
      await page.locator('#diagramStage').hover()
      await page.mouse.wheel(0, -100)
      await page.waitForFunction(() => $('#diagramScale').value === '120%')
      // Drag across an actual label, including SVG styles overriding the host.
      const label = enlarged
        .locator('.nodeLabel')
        .filter({ hasText: '拖动此处文字' })
        .first()
      await label.evaluate((el) => {
        el.style.userSelect = 'text'
        el.style.pointerEvents = 'auto'
      })
      const box = await label.boundingBox()
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2
      const before = await enlarged.boundingBox()
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 50, y + 35, { steps: 6 })
      assert.equal(await page.evaluate(() => getSelection().toString()), '')
      await page.mouse.up()
      const after = await enlarged.boundingBox()
      assert(
        Math.abs(after.x - before.x - 50) < 1 &&
          Math.abs(after.y - before.y - 35) < 1,
      )
      assert.equal(
        await label.evaluate((el) => getComputedStyle(el).userSelect),
        'none',
      )
      assert.equal(
        await label.evaluate((el) => getComputedStyle(el).pointerEvents),
        'none',
      )
      await page.click('#diagramFit')
      assert.deepEqual(await enlarged.boundingBox(), initial)
      await page.keyboard.press('Escape')
      await page.waitForSelector('#diagramViewer', { state: 'hidden' })
      assert.equal(await page.evaluate(() => current.body.scrollTop), top)
      await chart.click()
      await page.click('#diagramClose')
      assert.ok(await page.isHidden('#diagramViewer'))
    }
    if (mode === '#splitMode')
      assert.match(
        await page.locator('.cm-content').innerText(),
        /flowchart LR/,
      )
    assert.equal(await page.evaluate(() => documentValue(current)), original)
    assert.equal(await page.evaluate(() => current.dirty), false)
    await page.click('#editMode')
  }
  const appearance = () =>
    page.evaluate(() => {
      const body = current.body
      const style = getComputedStyle(body)
      return [
        style.opacity,
        style.color,
        style.backgroundColor,
        style.font,
        style.cursor,
        getComputedStyle(body.querySelector('p')).cursor,
        body.clientWidth,
      ]
    })
  for (const theme of ['浅色', '深色']) {
    await page.click('#settings')
    await page.selectOption('#opt-theme', theme)
    await page.click('#done')
    const edit = await appearance()
    await page.click('#mode')
    const read = await appearance()
    assert.deepEqual(read, edit)
    assert.equal(read[0], '1')
    assert(!read.includes('not-allowed'))
    assert.equal(
      await page.evaluate(
        () => getComputedStyle(current.body.querySelector('a')).cursor,
      ),
      'pointer',
    )
    assert(
      await page.evaluate(() =>
        [current.body, $('section'), $('#tabs')].every(
          (el) => getComputedStyle(el).scrollbarWidth === 'none',
        ),
      ),
    )
    await page.keyboard.press('PageDown')
    await page.waitForFunction(() => current.scroll.scrollTop > 100)
    await page.evaluate(() => (current.scroll.scrollTop = 0))
    await page.locator('.vditor-reset:visible').hover()
    await page.mouse.wheel(0, 500)
    await page.waitForFunction(() => current.scroll.scrollTop > 100)
    await page.click('#editMode')
    await page.evaluate(() => (current.scroll.scrollTop = 0))
  }
  await page.click('#format')
  await page.click('#mode')
  assert.equal(await page.evaluate(() => current.body.isContentEditable), false)
  assert(!(await page.isVisible('.vditor-toolbar')))
  await page.click('.vditor-reset input[type=checkbox]')
  assert(!(await page.isChecked('.vditor-reset input[type=checkbox]')))
  await page.keyboard.press('Control+f')
  await page.fill('#query', '正文')
  assert.equal(await page.evaluate(() => results.length), 50)
  assert(!(await page.isVisible('#replace')))
  await page.keyboard.press('Escape')
  await click('页内')
  assert(await page.evaluate(() => current.scroll.scrollTop > 200))
  await click('不存在')
  await page.waitForFunction(() => $('#toast').textContent.includes('none.md'))
  await click('网页')
  await click('附件')
  assert.equal(await app.evaluate(() => global.web), 'https://example.org/')
  assert.equal(
    await app.evaluate(() => global.attachment),
    path.join(dir, 'test.pdf'),
  )
  await click('打开文档')
  await page.waitForFunction(
    () => current.path.endsWith('目标 A.md') && current.scroll?.scrollTop > 200,
  )
  assert.equal(await num(), 2)
  assert(
    await page.evaluate(
      () => current.reading && !current.body.isContentEditable,
    ),
  )
  await click('返回')
  await page.waitForFunction(() => current.path.endsWith('index.md'))
  assert.equal(await num(), 2)
  await page.click('#editMode')
  assert(await page.evaluate(() => current.body.isContentEditable))
  await click('打开文档')
  assert(await page.evaluate(() => current.path.endsWith('index.md')))
  await page.keyboard.press('Escape')
  await page.locator('.tab').last().locator('button').click()
  await page.waitForFunction(() => tabs.length === 1)
  await editLink('不存在')
  await linkField.fill('[不存在](new.md)')
  await page.waitForFunction(() =>
    documentValue(current).includes('[不存在](new.md)'),
  )
  assert(
    await page.evaluate(() =>
      documentValue(current).includes('[网页](https://example.org/)'),
    ),
  )
  await page.locator('.vditor:visible h1').click()
  await page.keyboard.press('End')
  await page.keyboard.insertText('改动')
  await click('打开文档', { modifiers: ['Control'] })
  await page.waitForFunction(
    () => current.path.endsWith('目标 A.md') && current.editor,
  )
  assert.equal(await num(), 2)
  assert(await page.evaluate(() => current.body.isContentEditable))
  await page.locator('.tab').first().click()
  assert(await page.evaluate(() => current.editor.getValue().includes('改动')))
  assert(!fs.readFileSync(file, 'utf8').includes('改动'))
  await checkBlockPanes(page)
  await checkDocumentScroll(page)
  console.log('PASS reading, editing links, Mermaid preview and block panes')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  })
