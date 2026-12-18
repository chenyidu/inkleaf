const fs = require('node:fs'),
  path = require('node:path'),
  { _electron } = require('playwright-core'),
  assert = require('node:assert/strict')
;(async () => {
  const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ink-speed-'))
  const paths = Array.from({ length: 8 }, (_, i) => path.join(root, i + '.md'))
  paths.forEach((p) =>
    fs.writeFileSync(
      p,
      '## 性能基线\n\n' + '普通段落 **文字** [链接](./1.md)\n\n'.repeat(50),
    ),
  )
  const start = Date.now()
  const app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--user-data-dir=' + root,
      paths[0],
    ],
  })
  try {
    const p = await app.firstWindow()
    await p.waitForFunction(
      () => typeof loaded !== 'undefined' && loaded && current.editor,
    )
    const startup = Date.now() - start
    const result = await p.evaluate(async (paths) => {
      const measure = async (fn) => {
        const now = performance.now()
        await fn()
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        )
        return Math.round(performance.now() - now)
      }
      const open = await measure(() => openFiles([paths[1]]))
      await openFiles(paths.slice(2))
      const tab = await measure(() =>
        activate(tabs.find((t) => t.path === paths[0])),
      )
      const mode = await measure(() => setMode(current, 'source'))
      return { open, tab, mode, count: tabs.filter((t) => t.path).length }
    }, paths)
    const memoryMiB = Math.round(
      (await app.evaluate(({ app }) =>
        app.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0),
      )) / 1024,
    )
    console.log(
      'PASS benchmark',
      JSON.stringify({ startup, ...result, memoryMiB }),
    )
    assert.equal(result.count, 8)
    assert.ok(
      startup < 15000 &&
        Math.max(result.open, result.tab, result.mode) < 5000 &&
        memoryMiB < 2500,
    )
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
