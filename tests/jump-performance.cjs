const fs = require('node:fs'),
  path = require('node:path'),
  { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
fs.mkdirSync('dist/temp', { recursive: true })
const para =
  '正文 **测试** [链接](./0.md) ' + '内容与行内元素测试。'.repeat(8) + '\n\n'
async function measure([build, bin]) {
  const root = require('../scripts/dev-temp.cjs')('jumps-')
  const file = path.join(root, 'long.md'),
    book = path.join(root, 'chapters.md'),
    rich = path.join(root, 'rich.md')
  fs.writeFileSync(file, '# 标题 0\n\n' + para.repeat(1800))
  const sections = Array.from(
    { length: 48 },
    (_, i) => '## 章节 ' + i + '\n\n定位标记 ' + i + '。\n\n' + para.repeat(32),
  )
  fs.writeFileSync(book, sections.join(''))
  fs.writeFileSync(
    rich,
    sections
      .slice(0, 18)
      .map(
        (s, i) =>
          s.slice(0, s.indexOf('正文')) +
          '| A | B |\n|---|---|\n' +
          '| 表格 | 测试 |\n'.repeat(3) +
          '\n$$\nx^2+' +
          i +
          '\n$$\n\n```mermaid\ngraph LR\n A-->B' +
          i +
          '\n```\n\n' +
          s.slice(s.indexOf('正文')),
      )
      .join(''),
  )
  const large = path.join(root, 'large.md')
  fs.writeFileSync(large, sections.join('').repeat(2))
  const app = await _electron.launch({
    executablePath: bin || require('electron'),
    args: [...(bin ? [] : ['.']), '--user-data-dir=' + root],
  })
  try {
    const p = await app.firstWindow()
    const errors = []
    p.on('pageerror', (e) => {
      console.error(e)
      errors.push(e.message)
    })
    p.setDefaultTimeout(6000)
    await p.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
    const cdp = await p.context().newCDPSession(p)
    await cdp.send('Performance.enable')
    const stats = async () =>
      Object.fromEntries(
        (await cdp.send('Performance.getMetrics')).metrics.map((m) => [
          m.name,
          m.value,
        ]),
      )
    const r = {
      build,
      version: await app.evaluate(({ app }) => app.getVersion()),
    }
    async function step(key, fn, arg) {
      const a = await stats()
      r[key] = await p.evaluate(fn, arg)
      const b = await stats()
      r[key + 'Cost'] = [
        b.LayoutCount - a.LayoutCount,
        ...['LayoutDuration', 'RecalcStyleDuration', 'ScriptDuration'].map(
          (n) => Math.round((b[n] - a[n]) * 1000),
        ),
      ]
    }
    await p.evaluate(() => {
      window.frame = () => new Promise((r) => requestAnimationFrame(r))
      window.waitPaint = async () => {
        await frame()
        await frame()
        await frame()
      }
      window.timed = async (fn) => {
        const a = performance.now()
        await fn()
        await waitPaint()
        return Math.round(performance.now() - a)
      }
      window.openBook = (file) => openFiles([{ path: file, mode: 'reading' }])
    })
    await step('open', (f) => timed(() => openBook(f)), file)
    r.strategy = await p.evaluate(() => current.readLayout?.strategy)
    r.active = await p.evaluate(
      () =>
        [...current.body.querySelectorAll('strong')].filter((x) =>
          x.checkVisibility({ contentVisibilityAuto: true }),
        ).length,
    )
    await step('near', async () => {
      const start = performance.now()
      for (let i = 0; i < 12; i++) {
        current.body.scrollTop += 120
        await frame()
      }
      return Math.round(performance.now() - start)
    })
    await step('far', () =>
      timed(async () => {
        for (let i = 1; i <= 10; i++) {
          current.body.scrollTop = (current.body.scrollHeight * i) / 10
          await frame()
        }
      }),
    )
    await step('largeOpen', (f) => timed(() => openBook(f)), large)
    const height = await p.evaluate(() => current.body.scrollHeight)
    r.largeStrategy = await p.evaluate(() => current.readLayout?.strategy)
    // Compare jumps with the same set of blocks windowed on both builds.
    // Keep idle preparation separate from the time to visible content.
    if (r.largeStrategy === 'window') {
      const start = performance.now()
      await p.waitForFunction(
        () =>
          current.body.querySelectorAll('[data-ink-height]').length ===
          current.readLayout.nodes.length,
        null,
        { timeout: 15000, polling: 100 },
      )
      await p.evaluate(() => waitPaint())
      r.largeIdle = Math.round(performance.now() - start)
      assert.equal(await p.evaluate(() => current.body.scrollHeight), height)
    }
    await step('large', () =>
      timed(async () => {
        for (let i = 1; i <= 10; i++) {
          current.body.scrollTop = (current.body.scrollHeight * i) / 10
          await frame()
        }
      }),
    )
    await p.evaluate(async (f) => {
      await openBook(f)
      await waitPaint()
    }, book)
    await step('outline', () => timed(() => current.rows.at(-1)[1].click()))
    await step('repeat', () =>
      timed(async () => {
        for (const i of [5, 38, 3, 38, 5, 38]) {
          current.rows[i][1].click()
          await frame()
          await frame()
        }
      }),
    )
    await step('burst', () =>
      timed(() => {
        for (let i = 1; i <= 42; i++) current.rows[i][1].click()
      }),
    )
    r.burstError = await p.evaluate(() =>
      Math.round(
        Math.abs(
          current.rows[42][0].getBoundingClientRect().top -
            current.body.getBoundingClientRect().top,
        ),
      ),
    )
    assert.ok(r.burstError < 75)
    await p.evaluate(async () => {
      queryBox.value = '定位标记'
      openFind()
      await waitPaint()
    })
    await step('find', () =>
      timed(async () => {
        for (const i of [1, 1, 1, -1, -1, -1]) {
          moveHit(i)
          await frame()
          await frame()
        }
      }),
    )
    await p.evaluate(async (f) => {
      hideFind()
      await call(
        'aiNotes',
        f,
        Array.from({ length: 48 }, (_, i) => ({
          text: '定位标记 ' + i + '。',
          answer: '批注',
          manual: true,
          time: i,
        })),
      )
      readingNotes.invalidate([f])
      panel = 4
      renderNav()
    }, book)
    await p.waitForFunction(
      () => document.querySelectorAll('.noteEntry').length === 48,
    )
    await step('notes', () =>
      timed(async () => {
        for (const i of [5, 38, 3, 38, 5, 38]) {
          document.querySelectorAll('.noteEntry')[i].click()
          await frame()
          await frame()
        }
      }),
    )
    await p.evaluate(async (f) => {
      panel = 0
      await openBook(f)
      await waitPaint()
      current.body
        .querySelector('.vditor-wysiwyg__preview .language-mermaid')
        .scrollIntoView({ block: 'center' })
      await waitPaint()
    }, rich)
    await p.waitForFunction(() => !!current.body.querySelector('.katex'))
    await p.waitForFunction(
      () => !!current.body.querySelector('.language-mermaid svg'),
      null,
      { timeout: 10000 },
    )
    const richStart = Math.round((await stats()).Timestamp * 1000)
    await step('rich', () =>
      timed(async () => {
        for (const i of [4, 12, 7, 15, 2, 9]) {
          current.rows[i][1].click()
          await frame()
          await frame()
        }
      }),
    )
    await p.waitForFunction(
      () =>
        !!current.body
          .querySelectorAll('.vditor-wysiwyg__preview .language-mermaid')[9]
          ?.querySelector('svg'),
      null,
      { timeout: 15000 },
    )
    await p.evaluate(() => waitPaint())
    r.richReady = Math.round((await stats()).Timestamp * 1000) - richStart
    assert.deepEqual(errors, [])
    console.log(JSON.stringify(r))
  } finally {
    const end = app.waitForEvent('close')
    await app
      .firstWindow()
      .then((p) => p.evaluate(() => call('action', 'exit')))
      .catch(() => {})
    await end
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
}
;(async () => {
  const bins = [
    ['145', process.env.INK_145],
    ['146', process.env.INK_146],
  ].filter((x) => x[1])
  if (process.env.INK_BASELINE)
    bins.push(['baseline', process.env.INK_BASELINE])
  if (!bins.length || process.env.INK_BIN || process.env.INK_BASELINE)
    bins.push(['candidate', process.env.INK_BIN])
  for (let i = 0; i < Number(process.env.INK_ROUNDS || 1); i++) {
    for (const bin of bins) await measure(bin)
    bins.push(bins.shift())
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
