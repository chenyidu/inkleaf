const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { _electron } = require('playwright-core')
const root = fs.mkdtempSync(path.resolve('dist/temp/memory-'))
const md = path.join(root, 'long.md'),
  txt = path.join(root, 'file.txt'),
  log = path.join(root, 'large.log')
const text =
  '# 一\n\n' +
  Array.from({ length: 650 }, (_, i) => '段落 **第' + i + '段** 结束\n\n').join(
    '',
  ) +
  '## 第二节\n\n最后一段'
fs.writeFileSync(md, text)
fs.writeFileSync(txt, 'safe')
const chunk = (i) =>
  ('page-' + String(i).padStart(2, '0') + '12345678\n').repeat(16384)
fs.writeFileSync(log, Array.from({ length: 34 }, (_, i) => chunk(i)).join(''))
const errors = []
let app, p
async function run() {
  app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [...(process.env.INK_BIN ? [] : ['.']), '--user-data-dir=' + root],
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
  await p.evaluate((file) => openFiles([{ path: file, mode: 'reading' }]), md)
  await p.waitForFunction(
    () =>
      current.virtualReading &&
      !current.body
        .querySelectorAll('strong')[600]
        .checkVisibility({ contentVisibilityAuto: true }),
  )
  assert.equal(await p.evaluate(() => documentValue(current)), text)
  await p.evaluate(() => {
    queryBox.value = '第600段'
    openFind()
  })
  await p.waitForFunction(() => current.scroll.scrollTop > 5000)
  await p.evaluate(() => {
    hideFind()
    setMode(current, 'source')
  })
  assert.equal(await p.evaluate(() => documentValue(current)), text)
  await p.evaluate(() => setMode(current, 'reading'))
  await p.evaluate(() => (current.body.scrollTop = 2800))
  await p.waitForFunction(() => current.body.scrollTop > 1000)
  await p.evaluate((file) => openFiles([file]), txt)
  assert.equal(await p.evaluate(() => releaseIdleDocument(tabs[0])), true)
  assert.ok(
    await p.evaluate(
      () => tabs[0].lazy && !tabs[0].editor && !releaseIdleDocument(current),
    ),
  )
  await p.evaluate(() => {
    studio.edit(current, documentValue(current), 'unsaved')
  })
  await p.evaluate(() => activate(tabs[0]))
  assert.equal(await p.evaluate(() => releaseIdleDocument(tabs[1])), false)
  await p.waitForFunction(() => current.scroll.scrollTop > 1000)
  assert.equal(await p.evaluate(() => documentValue(current)), text)
  assert.equal(await p.evaluate(() => documentValue(tabs[1])), 'unsaved')
  await p.evaluate((file) => openFiles([file]), log)
  await p.waitForFunction(() => current.scroll.scrollHeight > 100000)
  async function edge(forward, index) {
    await p.evaluate((d) => {
      const s = current.scroll
      s.scrollTop = d ? s.scrollHeight : 0
    }, forward)
    await p.waitForFunction(
      ({ forward, index }) =>
        current.windowPages.at(forward ? -1 : 0).index === index &&
        !current.loadingPage,
      { forward, index },
    )
    await p.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
        ),
    )
    const info = await p.evaluate(() => ({
      ids: current.windowPages.map((x) => x.index),
      page: current.page,
      top: current.scroll.scrollTop,
      end:
        current.scroll.scrollHeight -
        current.scroll.clientHeight -
        current.scroll.scrollTop,
      offset: current.sourceView.visibleOffset(),
    }))
    assert.equal(info.page, forward ? index - 1 : index + 1)
    assert.ok(
      Math.abs(
        info.offset - (forward ? (info.ids.length - 1) * 262144 : 262144),
      ) < 4096,
    )
    assert.ok(info.ids.length <= 3)
    assert.equal(
      await p.evaluate(
        () =>
          documentValue(current) ===
          current.windowPages.map((x) => x.text).join(''),
      ),
      true,
    )
    assert.equal(
      await p.evaluate(() => documentValue(current).length),
      info.ids.length * 262144,
    )
    assert.ok(info.top > 0 && info.end > 0)
  }
  for (const i of [1, 2, 3, 4]) await edge(true, i)
  for (const i of [1, 0]) await edge(false, i)
  await p.evaluate(() => openFind())
  assert.equal(await p.evaluate(() => current.windowPages.length), 1)
  assert.equal(
    await p.evaluate(() => documentValue(current)),
    chunk(await p.evaluate(() => current.page)),
  )
  await p.evaluate(() => {
    hideFind()
    return turnPage(10 - current.page)
  })
  assert.equal(await p.evaluate(() => documentValue(current)), chunk(10))
  assert.equal(await p.evaluate(() => save()), false)
  await p.evaluate(
    () => (current.scroll.scrollTop = current.scroll.scrollHeight),
  )
  await p.waitForFunction(
    () => current.windowPages.length === 2 && !current.loadingPage,
  )
  await p.evaluate(() => compare())
  await p.waitForFunction(() => current.review && !current.review.busy)
  assert.equal(await p.evaluate(() => reviewText(current)), chunk(10))
  await p.evaluate(() => endReview(current))
  await p.evaluate(() => activate(tabs[1]))
  assert.ok(await p.evaluate(() => save()))
  await p.evaluate(() => activate(tabs[0]))
  assert.equal(await p.evaluate(() => releaseIdleDocument(tabs[1])), false)
  assert.equal(fs.readFileSync(md, 'utf8'), text)
  assert.deepEqual(errors, [])
  console.log(
    'PASS virtual reading, idle release, protected edits and bidirectional sliding pages',
  )
}
run()
  .catch(async (e) => {
    console.error(e, errors)
    if (p)
      console.log(
        await p.evaluate(() => [
          current?.path,
          current?.page,
          current?.windowPages?.map((x) => x.index),
          current?.scroll?.scrollTop,
          current?.scroll?.scrollHeight,
        ]),
      )
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) {
      const end = app.waitForEvent('close')
      await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
      await end
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  })
