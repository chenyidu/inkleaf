const fs = require('node:fs'),
  path = require('node:path'),
  { _electron } = require('playwright-core')
fs.mkdirSync('dist/temp', { recursive: true })
async function run(bin) {
  const root = fs.mkdtempSync(path.resolve('dist/temp/reading-'))
  const log = path.join(root, 'large.log')
  fs.writeFileSync(
    log,
    '0123456789abcde\n'.repeat(16384) +
      'NEXT-PAGE\n' +
      '0123456789abcde\n'.repeat(600000),
  )
  const docs = Array.from({ length: 9 }, (_, i) => {
    const file = path.join(root, i + '.md')
    fs.writeFileSync(
      file,
      '# 标题 ' +
        i +
        '\n\n' +
        (
          '正文 **测试** [链接](./0.md) ' +
          '内容与行内元素测试。'.repeat(8) +
          '\n\n'
        ).repeat(i ? 350 : 1800),
    )
    return { path: file, mode: 'reading' }
  })
  const app = await _electron.launch({
    executablePath: bin || require('electron'),
    args: [...(bin ? [] : ['.']), '--user-data-dir=' + root],
  })
  try {
    const p = await app.firstWindow()
    await p.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
    const cdp = await p.context().newCDPSession(p)
    const version = await app.evaluate(({ app }) => app.getVersion())
    const first = await p.evaluate(async (docs) => {
      window.paintFrames = () =>
        new Promise((r) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(r)),
          ),
        )
      const start = performance.now()
      await openFiles([docs[0]])
      await paintFrames()
      const openMs = Math.round(performance.now() - start)
      const laidOut = [...current.body.querySelectorAll('strong')].filter((x) =>
        x.checkVisibility({ contentVisibilityAuto: true }),
      ).length
      const nearStart = performance.now()
      for (let i = 1; i <= 12; i++) {
        current.body.scrollTop += 120
        await new Promise((r) => requestAnimationFrame(r))
      }
      const nearMs = Math.round(performance.now() - nearStart)
      const scroll = performance.now()
      for (let i = 1; i <= 10; i++) {
        current.body.scrollTop = (current.body.scrollHeight * i) / 10
        await new Promise((r) => requestAnimationFrame(r))
      }
      await paintFrames()
      return {
        openMs,
        laidOut,
        nearMs,
        scrollMs: Math.round(performance.now() - scroll),
      }
    }, docs)
    await p.evaluate(async (docs) => {
      const timers = [],
        old = window.setTimeout
      window.setTimeout = (fn, ms, ...args) => {
        if (ms === 180000) {
          timers.push(fn)
          return 0
        }
        return old(fn, ms, ...args)
      }
      try {
        await openFiles(docs.slice(1))
        await paintFrames()
      } finally {
        window.setTimeout = old
      }
      for (const f of timers) f()
      await paintFrames()
    }, docs)
    await cdp.send('HeapProfiler.collectGarbage')
    const heapMiB =
      Math.round(
        ((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576) * 10,
      ) / 10
    const editors = await p.evaluate(() => tabs.filter(hasDocument).length)
    await p.evaluate(async (log) => {
      await openFiles([log])
      await paintFrames()
      current.scroll.scrollTop = current.scroll.scrollHeight
      await paintFrames()
    }, log)
    const automatic = await p
      .waitForFunction(
        () => documentValue(current).includes('NEXT-PAGE'),
        null,
        { timeout: 2000 },
      )
      .then(
        () => true,
        (e) => {
          if (e.name === 'TimeoutError') return false
          throw e
        },
      )
    if (!automatic) await p.click('#nextPage')
    await p.waitForFunction(
      () => documentValue(current).includes('NEXT-PAGE'),
      null,
      { timeout: 8000 },
    )
    console.log(
      JSON.stringify({
        version,
        build: bin === process.env.INK_BASELINE ? 'baseline' : 'candidate',
        ...first,
        heapMiB,
        editors,
        manualTurns: automatic ? 0 : 1,
      }),
    )
  } finally {
    const end = app.waitForEvent('close')
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await end
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
}
;(async () => {
  const bins = [process.env.INK_BIN]
  if (process.env.INK_BASELINE) bins.unshift(process.env.INK_BASELINE)
  for (let i = 0; i < 3; i++) {
    for (const bin of bins) await run(bin)
    bins.reverse()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
