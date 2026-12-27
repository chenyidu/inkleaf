const fs = require('fs'),
  path = require('path'),
  { _electron } = require('playwright-core'),
  assert = require('assert/strict')
if (process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('Requires Windows x64')
fs.mkdirSync('dist/temp', { recursive: true })
const py = require('child_process').spawn(
  'python',
  ['tests/private-memory.py'],
  { stdio: ['pipe', 'pipe', 'inherit'] },
)
py.on('error', (e) => {
  console.error('Requires 64-bit Python on PATH', e.message)
  process.exitCode = 1
})
const lines = require('readline')
  .createInterface({ input: py.stdout })
  [Symbol.asyncIterator]()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const bins = [['candidate', process.env.INK_BIN]]
if (process.env.INK_BASELINE)
  bins.unshift(['baseline', process.env.INK_BASELINE])
const prototype = process.argv.includes('--prototype')
const codeOnly = process.argv.includes('--code')
assert.ok(!prototype || !codeOnly)
const natural = process.argv.includes('--natural')
const rounds = Number(process.env.INK_ROUNDS || 3)
assert.ok(Number.isSafeInteger(rounds) && rounds > 0)
const report = path.resolve(
  'dist/temp',
  'memory-' +
    (prototype
      ? 'prototype'
      : codeOnly
        ? 'code'
        : natural
          ? 'natural'
          : 'reading') +
    '-' +
    Date.now() +
    '.csv',
)
fs.writeFileSync(
  report,
  '\ufeff构建,版本,轮次,场景,阶段,专用工作集MiB,专用提交MiB,工作集合计含重复共享页MiB,渲染进程专用MiB,GPU进程专用MiB,主进程专用MiB,进程数,渲染JS堆MiB,DOM节点数,已加载文档数\n',
)
console.log('CSV', report)
const para =
  '正文 **测试** [链接](./0.md) ' + '内容与行内元素测试。'.repeat(8) + '\n\n'
const large = Array.from(
  { length: 48 },
  (_, i) => '## 章节 ' + i + '\n\n定位标记 ' + i + '。\n\n' + para.repeat(32),
)
  .join('')
  .repeat(2)
const code = (
  para.repeat(4) +
  '```js\n' +
  Array.from(
    { length: 16 },
    (_, i) => 'const value' + i + ' = items.map(item => item.price * 2)\n',
  ).join('') +
  '```\n\n'
).repeat(90)
const round = (v) => Math.round(v / 104857.6) / 10
async function run([build, bin], type, iter) {
  const dir = require('../scripts/dev-temp.cjs')('ram-user-')
  const docs = Array.from({ length: type === 'tabs' ? 9 : 1 }, (_, i) => {
    const file = path.join(dir, i + '.md')
    fs.writeFileSync(
      file,
      type === 'code'
        ? code
        : type === 'large'
          ? large
          : '# 标题 ' + i + '\n\n' + para.repeat(i ? 350 : 1800),
    )
    return { path: file, mode: 'reading' }
  })
  const app = await _electron.launch({
    executablePath: bin || require('electron'),
    args: [...(bin ? [] : ['.']), '--user-data-dir=' + dir],
  })
  try {
    const p = await app.firstWindow(),
      errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
    const version = await app.evaluate(({ app }) => app.getVersion())

    const cdp = await p.context().newCDPSession(p)
    const result = {
      build,
      version,
      type,
      iter,
      size: fs.statSync(docs[0].path).size,
    }
    async function sample() {
      const procs = await app.evaluate(({ app }) =>
        app.getAppMetrics().map(({ pid, type }) => [pid, type]),
      )
      py.stdin.write(JSON.stringify(procs.map((x) => x[0])) + '\n')
      const line = await lines.next()
      assert.ok(!line.done, 'Windows memory counter unavailable')
      const values = JSON.parse(line.value)
      // Private working set, committed private bytes, total working set.
      const sums = [0, 1, 2].map((i) =>
        round(values.reduce((s, x) => s + x[i], 0)),
      )
      const role = (name) =>
        round(
          values.reduce((s, x, i) => s + (procs[i][1] === name ? x[0] : 0), 0),
        )
      return [...sums, role('Tab'), role('GPU'), role('Browser'), procs.length]
    }
    async function snap(key, ms = 800) {
      await wait(ms)
      const data = []
      for (let i = 0; i < 3; i++) {
        if (i) await wait(110)
        data.push(await sample())
      }
      const mem = data[0].map(
        (_, i) => data.map((x) => x[i]).sort((a, b) => a - b)[1],
      )
      const heap = await cdp.send('Runtime.getHeapUsage')
      const dom = await cdp.send('Memory.getDOMCounters')
      result[key] = [
        ...mem,
        round(heap.usedSize),
        dom.nodes,
        await p.evaluate(() => tabs.filter(hasDocument).length),
      ]
    }
    await snap('empty')
    if (prototype) {
      // Only render generated fixtures. No local file or user input passes through this adapter.
      result.previewMs = await p.evaluate(
        (text) => {
          const start = performance.now()
          const body = document.createElement('article')
          body.id = 'memoryPreview'
          body.className = 'vditor-reset'
          body.style.cssText =
            'position:absolute;inset:0;height:100%;overflow:auto'
          document.querySelector('#work').append(body)
          body.innerHTML = markdownit({ html: false }).render(text)
          if (body.scrollHeight <= body.clientHeight)
            throw Error('preview not scrollable')
          return Math.round(performance.now() - start)
        },
        fs.readFileSync(docs[0].path, 'utf8'),
      )
      await snap('preview')
      await p.evaluate(async () => {
        const body = document.querySelector('#memoryPreview')
        for (let i = 1; i <= 20; i++) {
          body.scrollTop = (body.scrollHeight * i) / 20
          await new Promise(requestAnimationFrame)
        }
      })
      await snap('previewRead')
      assert.equal(result.previewRead[9], 0)
      assert.ok(
        await p.evaluate(() => {
          const body = document.querySelector('#memoryPreview')
          return (
            body.querySelectorAll('h2').length === 96 &&
            body.scrollTop > 0 &&
            body.scrollHeight - body.clientHeight - body.scrollTop <= 1
          )
        }),
      )
      await p.evaluate(() => document.querySelector('#memoryPreview').remove())
    }
    const start = Date.now()
    await p.evaluate((d) => openFiles([d]), docs[0])
    result.mountMs = Date.now() - start
    await p.waitForFunction(
      codeOnly
        ? () =>
            current.reading &&
            current.body?.querySelector('.vditor-wysiwyg__preview .hljs')
        : () => current.reading && current.body?.childElementCount > 1500,
    )
    await snap('open')
    result.strategy = await p.evaluate(() => current.readLayout?.strategy)
    await p.evaluate(async () => {
      for (let i = 1; i <= 20; i++) {
        current.body.scrollTop = (current.body.scrollHeight * i) / 20
        await new Promise(requestAnimationFrame)
      }
    })
    if (codeOnly)
      await p.waitForFunction(() =>
        current.body
          .querySelectorAll('.vditor-wysiwyg__preview')
          .item(89)
          ?.querySelector('.hljs'),
      )
    await snap('read')
    if (codeOnly)
      result.highlighted = await p.evaluate(
        () =>
          current.body.querySelectorAll('.vditor-wysiwyg__preview .hljs')
            .length,
      )
    if (prototype) {
      await p.evaluate(() => setMode(current, 'edit'))
      assert.equal(
        await p.evaluate(() => documentValue(current)),
        fs.readFileSync(docs[0].path, 'utf8'),
      )
      await snap('edited')
    }
    if (type === 'tabs') {
      await p.evaluate(
        async ({ docs, natural }) => {
          window.idles = []
          const timer = window.setTimeout
          window.setTimeout = (f, ms, ...args) => {
            if (!natural && ms === 180000) {
              window.idles.push(f)
              return 0
            }
            return timer(f, ms, ...args)
          }
          try {
            for (const d of docs) await openFiles([d])
          } finally {
            window.setTimeout = timer
          }
        },
        { docs: docs.slice(1), natural },
      )
      await snap('nine')
      assert.equal(result.nine[9], 9)
      if (!natural) {
        result.timers = await p.evaluate(() => {
          const n = idles.length
          for (const f of idles.splice(0)) f()
          return n
        })
        await snap('idle', 1500)
      }
    }
    if (natural) {
      const start = Date.now()
      for (const sec of type === 'tabs'
        ? [0, 5, 15, 30, 60, 120, 170, 185, 195, 210]
        : [5, 15, 30, 45, 60])
        await snap('s' + sec, Math.max(0, start + sec * 1000 - Date.now()))
    } else {
      await cdp.send('HeapProfiler.collectGarbage')
      await snap('gc', 550)
    }
    assert.deepEqual(errors, [])
    for (const [key, values] of Object.entries(result)) {
      if (Array.isArray(values))
        fs.appendFileSync(
          report,
          [build, version, iter + 1, type, key, ...values].join(',') + '\n',
        )
    }
    console.log(JSON.stringify(result))
  } finally {
    const end = app.waitForEvent('close', { timeout: 16000 })
    await app
      .firstWindow()
      .then((p) => p.evaluate(() => call('action', 'exit')))
      .catch(() => {})
    await end
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}
;(async () => {
  for (let i = 0; i < rounds; i++) {
    for (const t of codeOnly
      ? ['code']
      : prototype
        ? ['large']
        : ['tabs', 'large'])
      for (const bin of bins) await run(bin, t, i)
    bins.reverse()
  }
})()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => py.stdin.end())
