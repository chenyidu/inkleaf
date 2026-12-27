// Compare the same packaged Electron executable layout with fresh profiles.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { _electron } = require('playwright-core')
fs.mkdirSync('dist/temp', { recursive: true })
async function measure(n, bin) {
  const root = require('../scripts/dev-temp.cjs')('startup-')
  const session = Array.from({ length: n }, (_, i) => {
    const file = path.join(root, i + '.md')
    fs.writeFileSync(
      file,
      '# 文档 ' +
        i +
        '\n\n' +
        '普通段落 **文字** [链接](./1.md)\n\n'.repeat(50),
    )
    return { path: file, mode: 'reading', top: 0 }
  })
  const active = session[Math.floor(n / 2)].path
  fs.writeFileSync(
    path.join(root, 'session.json'),
    JSON.stringify({ cfg: { restore: true }, session, active }),
  )
  const start = performance.now()
  const app = await _electron.launch({
    executablePath: bin || require('electron'),
    args: [...(bin ? [] : ['.']), '--user-data-dir=' + root],
  })
  const launch = Math.round(performance.now() - start)
  try {
    const p = await app.firstWindow()
    const windowMs = Math.round(performance.now() - start)
    await p.waitForFunction(
      (file) =>
        typeof loaded !== 'undefined' &&
        loaded &&
        current?.path === file &&
        current.reading &&
        current.body?.offsetHeight &&
        current.body.querySelector('h1'),
      active,
      { timeout: 120000 },
    )
    const { editors, rendererMs, domMs } = await p.evaluate(async () => {
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      )
      const nav = performance.getEntriesByType('navigation')[0]
      return {
        editors: tabs.filter(hasDocument).length,
        rendererMs: Math.round(performance.now()),
        domMs: Math.round(nav.domContentLoadedEventEnd),
      }
    })
    const ms = Math.round(performance.now() - start)
    const MiB = Math.round(
      (await app.evaluate(({ app }) =>
        app.getAppMetrics().reduce((s, p) => s + p.memory.workingSetSize, 0),
      )) / 1024,
    )
    assert.equal(await p.locator('#tabs .tab').count(), n)
    const version = await app.evaluate(({ app }) => app.getVersion())
    const build =
      bin && bin === process.env.INK_BASELINE ? 'baseline' : 'candidate'
    if (build === 'candidate') assert.equal(editors, 1)
    // Launch and windowMs are host milestones. Renderer time starts at
    // page navigation and can overlap attachment to the first window.
    console.log(
      JSON.stringify({
        build,
        version,
        n,
        ms,
        MiB,
        editors,
        launch,
        windowMs,
        domMs,
        rendererMs,
      }),
    )
  } finally {
    const end = app.waitForEvent('close', { timeout: 12000 })
    await app
      .firstWindow()
      .then((p) => p.evaluate(() => call('action', 'exit')))
      .catch(() => {})
    await end
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
}
;(async () => {
  const bins = [process.env.INK_BIN]
  if (process.env.INK_BASELINE) bins.unshift(process.env.INK_BASELINE)
  const rounds = Number(process.env.INK_ROUNDS || 3)
  assert.ok(Number.isSafeInteger(rounds) && rounds > 0)
  for (let i = 0; i < rounds; i++) {
    for (const n of [1, 10, 30, 50])
      for (const bin of bins) await measure(n, bin)
    bins.reverse()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
