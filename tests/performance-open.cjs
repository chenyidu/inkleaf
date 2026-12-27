// Compare identical inputs in isolated Electron profiles. Timings are descriptive.
const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
async function interaction([file, mode, small, chartNo, step]) {
  cfg.auto = false
  const fling = mode === 'fling' || mode === 'return' ? mode : ''
  if (fling) mode = 'reading'
  // Small Markdown primes the same renderer and scripts for each mode.
  await openFiles([{ path: small, mode: 'reading' }])
  const frame = () => new Promise(requestAnimationFrame)
  const wait = (n) => new Promise((r) => setTimeout(r, n))
  const now = () => performance.now()
  await frame()
  await frame()
  await wait(140)
  const m = {},
    t0 = now()
  await openFiles([{ path: file, mode }])
  const t = current
  if (t.path.toLowerCase() !== file.toLowerCase() || t.mode !== mode)
    throw Error('mount failed')
  m.sync = Math.round(now() - t0)
  await frame()
  m.first = Math.round(now() - t0)
  await frame()
  m.two = Math.round(now() - t0)
  if (mode === 'reading') {
    const charts = [
      ...t.body.querySelectorAll('.vditor-wysiwyg__preview .language-mermaid'),
    ]
    if (!charts.length) throw Error('no charts')
    if (fling) {
      // Pass through distant diagrams at one step per frame. Check the
      // destination separately so skipping work cannot look like success.
      const gaps = []
      const start = now()
      const b = t.body
      const target = charts[(chartNo || charts.length) - 1]
      if (!target) throw Error('Invalid chart number')
      const goal = () => {
        const end = b.scrollHeight - b.clientHeight
        const chartTop =
          target.getBoundingClientRect().top -
          b.getBoundingClientRect().top +
          b.scrollTop
        return fling === 'return'
          ? end
          : Math.min(end, Math.max(0, chartTop - b.clientHeight / 3))
      }
      m.target = chartNo || charts.length
      m.frames = step ? Math.max(7, Math.ceil(goal() / step)) : 60
      for (let i = 1; i <= m.frames; i++) {
        const s = now()
        b.scrollTop = (i / m.frames) * goal()
        await frame()
        gaps.push(Math.round(now() - s))
      }
      m.scroll = Math.round(now() - start)
      m.p95 = gaps.sort((a, b) => a - b)[Math.floor((gaps.length - 1) * 0.95)]
      const landing = now()
      if (fling === 'return') target.scrollIntoView({ block: 'center' })
      const position = target.getBoundingClientRect().top
      while (!target.querySelector('svg')) {
        if (now() - landing > 6000) {
          const offset = Math.round(
            target.getBoundingClientRect().top - b.getBoundingClientRect().top,
          )
          throw Error(
            'missing final diagram ' +
              m.target +
              ' offset=' +
              offset +
              ' height=' +
              b.clientHeight +
              ' scroll=' +
              Math.round(b.scrollTop) +
              ' goal=' +
              Math.round(goal()),
          )
        }
        await frame()
      }
      m.landing = Math.round(now() - landing)
      await wait(350)
      const r = target.getBoundingClientRect()
      const viewport = t.body.getBoundingClientRect()
      if (r.bottom <= viewport.top || r.top >= viewport.bottom)
        throw Error('landing moved outside viewport')
      m.shift = Math.round(r.top - position)
      m.charts = charts.length
      m.painted = charts.filter((n) => n.querySelector('svg')).length
      return m
    }
    const ready = [] // Time to each chart, including cache hits.
    const start = now()
    for (const node of charts) {
      const s = now()
      node.scrollIntoView({ block: 'center' })
      while (!node.querySelector('svg')) {
        if (now() - s > 6000) throw Error('missing svg')
        await frame()
      }
      ready.push(Math.round(now() - s))
      await frame()
    }
    const warmed = ready.slice(1).sort((x, y) => x - y)
    m.charts = charts.length
    m.cold = ready[0]
    m.median = warmed[Math.floor(warmed.length / 2)] ?? null
    m.p90 = warmed[Math.floor(warmed.length * 0.9)] ?? null
    m.all = Math.round(now() - start)
    await frame()
    await frame()
    let sw = [],
      top = t.body.scrollTop
    for (let i = 0; i < 5; i++) {
      await activate(tabs[0])
      await frame()
      await frame()
      const s = now()
      await activate(t)
      await frame()
      await frame()
      sw.push(Math.round(now() - s))
    }
    m.hot = sw.sort((x, y) => x - y)[2]
    m.drift = t.body.scrollTop - top
    if (m.drift) throw Error('scroll drift: ' + m.drift)
    await wait(150)
    const gaps = []
    const end = t.body.scrollHeight - t.body.clientHeight
    for (let i = 0; i <= 72; i++) {
      const s = now()
      t.body.scrollTop = (1 - i / 72) * end
      await frame()
      gaps.push(Math.round(now() - s))
    }
    gaps.sort((x, y) => x - y)
    m.scroll = [0.5, 0.95, 1].map(
      (i) => gaps[Math.round(i * (gaps.length - 1))],
    )
  } else if (mode === 'edit') {
    await wait(1400)
    const orig = t.editor.getValue.bind(t.editor)
    let calls = 0,
      total = 0
    t.editor.getValue = () => {
      const s = now()
      const text = orig()
      total += now() - s
      calls++
      return text
    }
    const sel = getSelection(),
      p = t.body.querySelector('p')
    t.body.focus({ preventScroll: true })
    sel.collapse(p, 0)
    await frame()
    await frame()
    const s = now()
    for (let i = 0; i < 8; i++) {
      const text = documentValue(t)
      if (!text) throw Error('text')
      languageCaret(t, text)
    }
    m.caret = [Math.round(now() - s), calls, Math.round(total)]
    calls = total = 0
    const a = now()
    for (let i = 0; i < 6; i++) {
      await activate(tabs[i % 2])
      await frame()
      await frame()
    }
    m.hot = [Math.round(now() - a), calls, Math.round(total)]
  } else {
    const before = documentValue(t)
    const s = now()
    setMode(t, 'reading', false)
    await frame()
    await frame()
    m.read = Math.round(now() - s)
    if (documentValue(t) !== before || !t.body.querySelector('h1,h2'))
      throw Error('projection')
    const e = now()
    setMode(t, 'edit', false)
    await frame()
    await frame()
    m.edit = Math.round(now() - e)
    if (documentValue(t) !== before) throw Error('raw')
  }
  return m
}
const probe = process.env.INK_PROBE
const chartNo = Number(process.env.INK_CHART || 0)
const step = Number(process.env.INK_STEP || 0)
for (const value of [chartNo, step])
  assert.ok(Number.isSafeInteger(value) && value >= 0)
if (
  probe &&
  !['reading', 'edit', 'source', 'split', 'fling', 'return'].includes(probe)
)
  throw Error('INK_PROBE')
async function run(exe) {
  fs.mkdirSync('dist/temp', { recursive: true })
  const root = require('../scripts/dev-temp.cjs')('open-perf-')
  const make = (name, count, body) => {
    const file = path.join(root, name + '.md')
    const text = Array.from(
      { length: count },
      (_, i) => '## 章节 ' + i + '\n\n' + body(i),
    ).join('\n\n')
    fs.writeFileSync(file, text)
    return file
  }
  const graph = (i) =>
    '~~~mermaid\nflowchart TD\nA[文档 ' +
    i +
    ']-->B[批注]-->C[定位]-->D[修改]\n~~~'
  const small = make('small', 12, (i) => '普通段落 ' + i)
  const mixed =
    (process.env.INK_ARTICLE && path.resolve(process.env.INK_ARTICLE)) ||
    make(
      'mixed',
      11,
      (i) => ('这里是一个测试段落。'.repeat(9) + '\n\n').repeat(20) + graph(i),
    )
  const long = make(
    'long',
    75,
    (i) =>
      ('长文阅读、定位和滚动。'.repeat(12) + '\n\n').repeat(17) +
      (i % 3 ? '~~~js\nconst value = ' + i + '\n~~~' : graph(i)),
  )
  const app = await _electron.launch({
    executablePath: exe || require('electron'),
    args: [...(exe ? [] : ['.']), '--user-data-dir=' + root],
  })
  try {
    const p = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0]
      w.setSize(1440, 900)
      w.webContents.session.webRequest.onBeforeRequest(
        { urls: ['http://*/*', 'https://*/*'] },
        (d, cb) => cb({ cancel: true }),
      )
    })
    await p.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const stats = probe
      ? await p.evaluate(interaction, [mixed, probe, small, chartNo, step])
      : await p.evaluate(
          async ([small, mixed, long, offset, firstOnly]) => {
            cfg.auto = false
            const frame = () => new Promise(requestAnimationFrame),
              now = () => performance.now(),
              wait = (n) => new Promise((r) => setTimeout(r, n))
            const m = {},
              costs = {}
            for (const key of [
              'count',
              'outline',
              'syncCodeLines',
              'updateImages',
              'restoreParagraphGaps',
              'indexPreview',
              'reflectMode',
              'renderDocumentNav',
              'virtualReading',
              'setMode',
              'documentValue',
              'blockPanes',
              'syncReview',
            ]) {
              const fn = window[key]
              if (typeof fn !== 'function') continue
              window[key] = function (...args) {
                const s = now()
                try {
                  return fn.apply(this, args)
                } finally {
                  const record = (costs[key] ??= [0, 0])
                  record[0]++
                  record[1] += now() - s
                }
              }
            }
            const time = async (key, fn) => {
              const s = now()
              await fn()
              await frame()
              m[key] = Math.round(now() - s)
              return s
            }
            const open = (file, mode = 'reading') =>
              openFiles([{ path: file, mode }])
            const tasks = []
            const obs = new PerformanceObserver((l) =>
              tasks.push(...l.getEntries().map((e) => e.duration)),
            )
            obs.observe({ type: 'longtask' })
            const start = await time('mixed', () =>
              openFiles([
                { path: mixed, mode: 'reading', top: Number(offset) },
              ]),
            )
            const a = current
            const graphs = (t) => [
              ...t.body.querySelectorAll(
                '.vditor-wysiwyg__preview .language-mermaid',
              ),
            ]
            async function viewAll(t) {
              const nodes = graphs(t)
              for (const n of nodes) {
                n.scrollIntoView({ block: 'center' })
                const s = now()
                while (!n.querySelector('svg')) {
                  if (now() - s > 4000) {
                    const offset =
                      n.getBoundingClientRect().top -
                      t.body.getBoundingClientRect().top
                    throw Error(
                      'Missing SVG #' +
                        (nodes.indexOf(n) + 1) +
                        ' at viewport offset ' +
                        Math.round(offset),
                    )
                  }
                  await frame()
                }
              }
              return nodes.length
            }
            while (
              !graphs(a).some((n) => n.querySelector('svg')) &&
              now() - start < 4000
            )
              await frame()
            m.first = graphs(a).some((n) => n.querySelector('svg'))
              ? Math.round(now() - start)
              : null
            m.firstBy900 = m.first != null && m.first <= 900
            tasks.push(...obs.takeRecords().map((e) => e.duration))
            obs.disconnect()
            m.blocking = Math.max(0, ...tasks)
            // A fixed offset can land between diagrams after the sample changes.
            // Separate a genuine delay from an intentionally idle viewport.
            const viewport = a.body.getBoundingClientRect()
            const gapsToChart = graphs(a).map((node) => {
              const r = node.getBoundingClientRect()
              return Math.max(
                0,
                r.top - viewport.bottom,
                viewport.top - r.bottom,
              )
            })
            m.blocks = a.body.childElementCount
            m.startOffset = a.body.scrollTop
            m.nearestChart = gapsToChart.length
              ? Math.round(Math.min(...gapsToChart))
              : null
            if (firstOnly) {
              m.charts = gapsToChart.length
              return m
            }
            m.charts = await viewAll(a)
            m.all = Math.round(now() - start)
            m.profile = Object.fromEntries(
              Object.entries(costs).map(([k, [n, v]]) => [
                k,
                [n, Math.round(v)],
              ]),
            )
            await time('small', () => open(small, 'edit'))
            const b = current
            await time('long', () => open(long))
            const c = current
            await wait(250)
            const gaps = []
            for (let i = 0; i < 100; i++) {
              const s = now()
              c.body.scrollTop += 380
              await frame()
              gaps.push(now() - s)
            }
            m.scroll = Math.round(gaps.reduce((x, y) => x + y))
            m.p95 = Math.round(gaps.sort((x, y) => x - y)[94])
            const heading = c.body.querySelectorAll('h2')
            const jumps = []
            for (const j of [70, 2, 50, 18, 66, 8]) {
              const h = heading[j],
                s = now()
              readingLayout.jump(c, h, () => h.scrollIntoView())
              await frame()
              await frame()
              if (
                Math.abs(
                  h.getBoundingClientRect().top -
                    c.body.getBoundingClientRect().top,
                ) > 120
              )
                throw Error('jump')
              jumps.push(now() - s)
            }
            m.jump = Math.round(jumps.sort((a, b) => a - b)[3])
            const switchTimes = [],
              nextFrame = [],
              sync = []
            for (const t of [a, b, c, a, b, c, a, b, c, b]) {
              const s = now()
              await activate(t)
              sync.push(now() - s)
              await frame()
              nextFrame.push(now() - s)
              await frame()
              switchTimes.push(now() - s)
            }
            m.switchSync = Math.round(sync.sort((x, y) => x - y)[5])
            m.switchOne = Math.round(nextFrame.sort((x, y) => x - y)[5])
            m.switch = Math.round(switchTimes.sort((x, y) => x - y)[5])
            if (!releaseIdleDocument(a)) throw Error('evict')
            await time('wake', () =>
              activate(tabs.find((t) => t.path === mixed)),
            )
            if ((await viewAll(current)) !== m.charts) throw Error('cache')
            await activate(b)
            await frame()
            await frame()
            const para = b.body.querySelector('p')
            const sel = getSelection()
            b.body.focus()
            sel.collapse(para, 0)
            await time('edit', () =>
              document.execCommand('insertText', false, '编辑'),
            )
            if (
              !para.textContent.includes('编辑') &&
              !documentValue(b).includes('编辑')
            )
              throw Error('edit')
            await wait(300)
            return m
          },
          [
            small,
            mixed,
            long,
            Number(process.env.INK_TOP || 0),
            process.env.INK_FIRST_ONLY === '1',
          ],
        )
    stats.privateMiB = await app.evaluate(({ app }) =>
      Math.round(
        app.getAppMetrics().reduce((s, p) => s + p.memory.privateBytes, 0) /
          1024,
      ),
    )
    assert.deepEqual(errors, [])
    if (!probe) assert.ok(stats.charts > 0)
    return stats
  } finally {
    const closed = app.waitForEvent('close', { timeout: 16000 })
    await app
      .firstWindow()
      .then((p) => p.evaluate(() => call('action', 'exit')))
      .catch(() => {})
    await closed
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 })
  }
}
;(async () => {
  const bins = [['candidate', process.env.INK_BIN]]
  if (process.env.INK_BASELINE)
    bins.unshift(['baseline', process.env.INK_BASELINE])
  const rounds = Number(process.env.INK_ROUNDS || 1)
  assert.ok(Number.isSafeInteger(rounds) && rounds > 0)
  const file = process.env.INK_ARTICLE && path.resolve(process.env.INK_ARTICLE)
  const original = file && fs.readFileSync(file)
  for (let round = 1; round <= rounds; round++) {
    for (const [build, exe] of bins) {
      let stats
      try {
        stats = await run(exe)
      } catch (e) {
        console.error({ build, round, probe, chartNo, step })
        throw e
      } finally {
        // A failed landing must also leave the input byte-for-byte intact.
        if (file)
          assert.ok(
            fs.readFileSync(file).equals(original),
            'input file changed',
          )
      }
      console.log(JSON.stringify({ build, round, ...stats }))
    }
    bins.reverse()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
