const { _electron } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const temp = require('../scripts/dev-temp.cjs')('ink-mode-')
const file = path.join(temp, '原文.md')
const source =
  'cat Cat category bobcat cat\n\nitem-10 item-23\n\nhello **world**'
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
  const expected = async (str) => {
    await p
      .waitForFunction((str) => $('#matches').textContent === str, str, {
        timeout: 2500,
      })
      .catch(async (e) => {
        console.log(
          'expected',
          str,
          'got',
          await p.innerText('#matches'),
          await value(),
          await p.evaluate(() => current.body.innerHTML.slice(0, 400)),
        )
        throw e
      })
  }
  const value = () => p.evaluate(() => documentValue(current))
  const search = async (q) => {
    await p.fill('#query', q)
  }
  for (const [button, mode] of [
    ['editMode', 'edit'],
    ['splitMode', 'split'],
    ['sourceMode', 'source'],
    ['mode', 'reading'],
  ]) {
    await p.click('#' + button)
    await p.keyboard.press('Control+f')
    assert(await p.isVisible('#find'))
    assert.equal(await p.locator('.cm-search').count(), 0)
    await p.keyboard.press('Escape')
    await p.evaluate(() => {
      if (usesSource(current)) {
        current.sourceView.focus()
        current.sourceView.restoreSelection({ anchor: 24, head: 27 })
      } else {
        current.body.focus()
        const range = makeRange(textBlocks(current.body)[0].nodes, 24, 27)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
      }
    })
    await p.keyboard.press('Control+f')
    assert.equal(await p.inputValue('#query'), 'cat', mode)
    await expected('5 / 5')
    await p.keyboard.press('Escape')
    await p.evaluate(() => {
      getSelection().removeAllRanges()
      if (usesSource(current))
        current.sourceView.restoreSelection({ anchor: 0, head: 0 })
    })
    await p.keyboard.press('Control+f')
    assert.equal(await p.inputValue('#query'), 'cat', mode)
    if (mode === 'split') {
      await p.keyboard.press('Escape')
      await p.evaluate(() => {
        current.body.focus()
        const range = makeRange(textBlocks(current.body)[0].nodes, 8, 16)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
      })
      await p.keyboard.press('Control+f')
      assert.equal(await p.inputValue('#query'), 'category')
      await expected('1 / 1')
    }
    await search('other')
    await search('cat')
    await expected('1 / 5')
    await p.click('#matchCase')
    await expected('1 / 4')
    await p.click('#wholeWord')
    await expected('1 / 2')
    await p.press('#query', 'Enter')
    await expected('2 / 2')
    await p.press('#query', 'Shift+Enter')
    await expected('1 / 2')
    await p.click('#regexp')
    await search('(')
    await expected('正则有误')
    await search('item-(\\d+)')
    await expected('1 / 2')
    if (process.env.INK_SCREENSHOTS)
      await p.screenshot({ path: 'dist/temp/find-' + mode + '.png' })
    if (mode === 'reading') {
      assert(!(await p.isVisible('#replace')))
    } else {
      await p.fill('#replacement', 'row-$1')
      await p.click('#all')
      await expected('0 / 0')

      assert((await value()).includes('row-10 row-23'))
      await search('row-(\\d+)')
      await expected('1 / 2')
      await p.fill('#replacement', 'item-$1')
      await p.click('#all')
      await expected('0 / 0')
      assert((await value()).includes('item-10 item-23'))
    }
    for (const id of ['regexp', 'wholeWord', 'matchCase'])
      await p.click('#' + id)
    await p.keyboard.press('Escape')
    assert(!(await p.isVisible('#find')))
  }
  await p.click('#editMode')
  await p.keyboard.press('Control+h')
  await search('hello world')
  await expected('1 / 1')
  await p.fill('#replacement', 'Greetings')
  await p.click('#replace')
  assert((await value()).includes('Greetings'))
  await search('cat')
  await p.click('#wholeWord')
  await p.fill('#replacement', 'dog')
  await p.click('#all')
  assert((await value()).includes('dog dog category bobcat dog'))
  await search('dog')
  await p.fill('#replacement', '')
  assert(await p.isDisabled('#all'))
  await p.press('#replacement', 'Control+Enter')
  assert((await value()).includes('dog dog category bobcat dog'))
  await search('category')
  await expected('1 / 1')
  for (const id of ['splitMode', 'sourceMode', 'mode', 'editMode']) {
    await p.click('#' + id)
    assert(await p.isVisible('#find'))
    assert.equal(await p.inputValue('#query'), 'category')
    assert.equal(await p.getAttribute('#wholeWord', 'aria-pressed'), 'true')
    await expected('1 / 1')
    assert.ok(await p.isVisible('#replacement'))
    assert.ok(await p.isEnabled('#replacement'))
    if (id === 'mode') {
      assert.equal(await p.evaluate(() => current.mode), 'reading')
      await p.click('#replacement')
      assert.equal(await p.evaluate(() => current.mode), 'edit')
      assert.ok(await p.evaluate(() => document.activeElement === replaceBox))
    }
  }
  await p.keyboard.press('Escape')
  const large = path.join(temp, 'dense.txt')
  const dense = 'a b c ' + 'xyz a b c '.repeat(60) + '\n'
  fs.writeFileSync(large, dense.repeat(300))
  await p.evaluate((f) => openFiles([f]), large)
  await p.keyboard.press('Control+h')
  await p.evaluate(() => {
    queryBox.value = 'a'
    find()
    queryBox.value = 'xyz'
    find()
  })
  await expected('1 / 18000')
  await p.click('#prev')
  await expected('18000 / 18000')
  await p.waitForSelector('.cm-hit-active')
  assert.ok((await p.locator('.cm-hit').count()) < 3000)
  await p.fill('#replacement', 'DONE')
  await p.click('#all')
  await expected('0 / 0')
  assert.equal((await value()).match(/DONE/g).length, 18000)
  await p.keyboard.press('Escape')
  const rendered = path.join(temp, 'rendered.md')
  fs.writeFileSync(
    rendered,
    'Example text '.repeat(5).concat('\n\n').repeat(700),
  )
  await p.evaluate((f) => openFiles([{ path: f, mode: 'reading' }]), rendered)
  await p.keyboard.press('Control+f')
  await p.fill('#query', 'Example')
  await expected('1 / 3500')
  await p.click('#prev')
  await p.waitForFunction(
    () =>
      current.body.scrollTop > 500 && CSS.highlights.get('found')?.size === 1,
  )
  assert.ok(
    await p.evaluate(() => CSS.highlights.get('otherMatches').size < 500),
  )
  await p.evaluate(() => {
    queryBox.value = 'text'
    find()
    hideFind()
  })
  assert.ok(
    await p.evaluate(
      () => !regexWorker && !results.length && !CSS.highlights.has('found'),
    ),
  )
  assert(!errors.length)
  console.log('PASS find and replace')
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await stop()
  })
