// Compare the same packaged Electron executable layout with fresh profiles.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { _electron } = require('playwright-core')
fs.mkdirSync('dist/temp', { recursive: true })
async function measure(n, bin) {
  const root = fs.mkdtempSync(path.resolve('dist/temp/startup-'))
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
  try {
    const p = await app.firstWindow()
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
    const editors = await p.evaluate(async () => {
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      )
      return tabs.filter(hasDocument).length
    })
    const ms = Math.round(performance.now() - start)
    const MiB = Math.round(
      (await app.evaluate(({ app }) =>
        app.getAppMetrics().reduce((s, p) => s + p.memory.workingSetSize, 0),
      )) / 1024,
    )
    assert.equal(await p.locator('#tabs .tab').count(), n)
    const version = await app.evaluate(({ app }) => app.getVersion())
    console.log(JSON.stringify({ version, n, ms, MiB, editors }))
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await app.close().catch(() => {})
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
}
;(async () => {
  const bins = [process.env.INK_BIN]
  if (process.env.INK_BASELINE) bins.unshift(process.env.INK_BASELINE)
  for (let i = 0; i < 3; i++) {
    for (const n of [1, 10, 30, 50])
      for (const bin of bins) await measure(n, bin)
    bins.reverse()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
