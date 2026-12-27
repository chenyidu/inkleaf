const { _electron } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')

// Drive the renderer's real queue with a fixed frame clock. A slow frame
// must not flush a cached SVG in the middle of a sustained scroll.
async function checkSlowFrame() {
  const root = {
    scrollTop: 0,
    clientHeight: 800,
    getBoundingClientRect: () => ({ top: 0, bottom: 800, height: 800 }),
  }
  const chart = () => ({
    isConnected: true,
    dataset: {},
    closest: (s) => (s === '.vditor-reset' ? root : null),
    matches: () => true,
    textContent: 'flowchart LR\nA-->B',
    getClientRects: () => [1],
    getBoundingClientRect: () => ({ top: 90, bottom: 250, height: 160 }),
  })
  let time = 0,
    draws = 0
  const frames = [],
    window = {}
  const tick = async (ms, delta = 0) => {
    time += ms
    root.scrollTop += delta
    if (delta) window.inkDiagrams.scroll(root, delta)
    for (const f of frames.splice(0)) await f(time)
  }
  require('node:vm').runInNewContext(
    fs.readFileSync('src/ui/diagrams.js', 'utf8'),
    {
      window,
      crypto: require('node:crypto'),
      devicePixelRatio: 1,
      performance: { now: () => time },
      requestAnimationFrame: (f) => frames.push(f),
      setTimeout: () => 1,
      nearDocumentBlocks: (_, change) => ({
        observe: (target) => change([{ target, isIntersecting: true }]),
        unobserve: () => {},
      }),
      call: () => {
        draws++
        return Promise.resolve('<svg id="mermaid-ink-ab"></svg>')
      },
      schedulePressure: () => {},
    },
  )
  const q = window.inkDiagrams
  const seed = q.exportAll({ querySelectorAll: () => [chart()] })
  await tick(16)
  await seed
  for (const reverse of [false, true]) {
    await tick(200, 500)
    await tick(32, 500)
    await tick(32, 500)
    const target = chart()
    q.render([target], false)
    await tick(66, 500)
    assert.equal(target.innerHTML, undefined, 'slow frame interrupted scroll')
    await tick(9, reverse ? -500 : 0)
    if (!reverse) {
      assert.equal(target.innerHTML, undefined, 'flushed before a quiet frame')
      // The scroll position may change before delivery of its event.
      root.scrollTop += 500
      await tick(17)
      assert.equal(target.innerHTML, undefined, 'ignored a pending scroll')
      q.scroll(root, 500)
      await tick(24)
    }
    assert.match(target.innerHTML || '', /<svg/, 'missed settled viewport')
  }
  assert.equal(draws, 1)
}

const scales = [1, 1.25, 1.5, 1.75, 2]
async function checkMermaidLabels(app, p, temp) {
  const labels = [
    '这里是一段用于测试中文节点显示长文本的示例标签需要自动换行以显示全部文字',
    'LongWorkflowIdentifierWithoutSpacesOrHyphensAndManyExtraLetters',
    'A long sentence with many English words and 中文混排 testing label wrapping',
  ]
  const md = [
    '```mermaid',
    'flowchart TD',
    ...labels.map((text, i) => '  N' + i + '["' + text + '"]'),
    '  N0 --> N1 --> N2',
    '```',
    '',
  ].join('\n')
  const zoom = (factor) =>
    app.evaluate(
      ({ BrowserWindow }, value) =>
        BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(value),
      factor,
    )
  let expected = md
  const measure = async (scale, viewer = false) => {
    const boxes = await p.evaluate(async (viewer) => {
      await document.fonts.ready
      const root = viewer
        ? $('#diagramCanvas').shadowRoot
        : current.body.querySelector(
            '.vditor-wysiwyg__preview .language-mermaid',
          )
      return [...root.querySelectorAll('svg .node foreignObject')].map(
        (box) => {
          const text = box.querySelector('p') || box.firstElementChild
          const range = document.createRange()
          range.selectNodeContents(text)
          const bounds = box.getBoundingClientRect()
          const rect = range.getBoundingClientRect()
          return {
            text: text.textContent,
            font: getComputedStyle(text).fontFamily,
            overflow: Math.max(
              bounds.left - rect.left,
              rect.right - bounds.right,
              bounds.top - rect.top,
              rect.bottom - bounds.bottom,
            ),
            lines: new Set(
              [...range.getClientRects()].map((r) => Math.round(r.top)),
            ).size,
          }
        },
      )
    }, viewer)
    assert.deepEqual(boxes.map((b) => b.text).sort(), [...labels].sort())
    for (const box of boxes) {
      assert.ok(box.overflow <= 1, scale + 'x clipped ' + JSON.stringify(box))
      assert.ok(box.lines > 1, scale + 'x did not wrap ' + box.text)
      assert.match(box.font, /Noto Sans SC Variable/)
    }
    assert.equal(await p.evaluate(() => documentValue(current)), expected)
  }
  try {
    for (const scale of scales) {
      await zoom(scale)
      const actual = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].webContents.getZoomFactor(),
      )
      assert.ok(Math.abs(actual - scale) < 0.001)
      const name = path.join(temp, 'labels-' + scale + '.md')
      fs.writeFileSync(name, md)
      await p.evaluate((file) => {
        openFiles([file])
      }, name)
      await p.waitForFunction(
        (file) =>
          current.path === file &&
          current.body?.querySelectorAll(
            '.language-mermaid svg .node foreignObject',
          ).length === 3,
        name,
      )
      await measure(scale)
      await p.evaluate(() => setMode(current, 'reading'))
      await zoom(1)
      await measure(scale + '→1')
      if (scale === 1) {
        await p.locator('.vditor:visible .language-mermaid svg').click()
        await p.click('#diagramIn')
        await measure('viewer', true)
        await p.keyboard.press('Escape')
      }
      await checkNotes(p, temp, scale, zoom)
    }
    // The separate layout process uses the same bundled font and wrapping.
    const dense = path.join(temp, 'dense.md')
    expected = md + '\n' + '测试正文\n\n'.repeat(320) + md
    fs.writeFileSync(dense, expected)
    await zoom(1.5)
    await p.evaluate(
      (file) => openFiles([{ path: file, mode: 'reading' }]),
      dense,
    )
    await p.waitForFunction(() =>
      current.body.querySelector('.language-mermaid svg[id^="mermaid-ink-"]'),
    )
    await measure('dense')
    await p.evaluate(() => {
      current.body.scrollTop = current.body.scrollHeight
    })
    await p.waitForFunction(
      () =>
        current.body.querySelectorAll(
          '.language-mermaid svg[id^="mermaid-ink-"]',
        ).length === 2,
    )
    assert.equal(
      await p.evaluate(
        () =>
          new Set(
            [...current.body.querySelectorAll('.language-mermaid > svg')].map(
              (n) => n.id,
            ),
          ).size,
      ),
      2,
    )
    assert.equal(await p.evaluate(() => documentValue(current)), expected)
  } finally {
    await zoom(1)
  }
}

async function checkNotes(p, temp, scale, zoom) {
  const note =
    '这是一个跨越两位参与者的中文注释，在第 3 步完成同步后，需要等待服务返回确认信息才能继续处理后续任务'
  const token = 'LongIdentifierWithoutSpacesForSequenceDiagramNotes'
  const md = [
    '```mermaid',
    'sequenceDiagram',
    '  A->>B: 请求',
    '  Note over A,B: ' + note + '<br/>第二段 ' + token,
    '  B-->>A: 完成',
    '```',
    '',
  ].join('\n')
  const file = path.join(temp, 'note-' + scale + '.md')
  fs.writeFileSync(file, md)
  await zoom(scale)
  await p.evaluate((file) => openFiles([file]), file)
  await p.waitForFunction(() => current.body?.querySelector('g[data-et=note]'))
  const measure = async (viewer = false) => {
    const result = await p.evaluate((viewer) => {
      const root = viewer ? $('#diagramCanvas').shadowRoot : current.body
      const group = root.querySelector('g[data-et="note"]')
      const box = group.querySelector('rect').getBoundingClientRect()
      const svg = group.ownerSVGElement
      const frame = svg.getBoundingClientRect()
      const lines = [...group.querySelectorAll('text.noteText')]
      const next = [...svg.querySelectorAll('.messageText')].at(-1)
      return {
        text: lines.map((line) => line.textContent),
        overflow: Math.max(
          ...lines.flatMap((line) => {
            const r = line.getBoundingClientRect()
            return [
              Math.max(box.left, frame.left) - r.left,
              r.right - Math.min(box.right, frame.right),
              box.top - r.top,
              r.bottom - box.bottom,
            ]
          }),
        ),
        gap: next.getBoundingClientRect().top - box.bottom,
      }
    }, viewer)
    assert.ok(
      result.overflow <= 1,
      scale + 'x note clipped ' + JSON.stringify(result),
    )
    assert.equal(result.text.join(''), note + '第二段 ' + token)
    assert.ok(result.text.some((line) => line.startsWith('第二段')))
    assert.ok(result.gap >= -1, scale + 'x message overlaps note')
    assert.equal(await p.evaluate(() => documentValue(current)), md)
  }
  await measure()
  await p.evaluate(() => setMode(current, 'reading'))
  await zoom(1)
  await measure()
  if (scale === 1) {
    await p.locator('.vditor:visible .language-mermaid svg').click()
    await p.click('#diagramIn')
    await measure(true)
    await p.keyboard.press('Escape')
  }
}

async function checkReuse(app, p, temp) {
  const file = path.join(temp, 'small.md')
  const other = path.join(temp, 'other.txt')
  const graph = '```mermaid\nflowchart LR\n A[初始] --> B[终点]\n```\n'
  const md = graph + '\n' + '正文\n\n'.repeat(80) + graph
  fs.writeFileSync(file, md)
  fs.writeFileSync(other, 'text')
  const first = () =>
    p.waitForFunction(() =>
      current.body.querySelector('.language-mermaid svg[id^="mermaid-ink-"]'),
    )
  const workers = (close = false) =>
    app.evaluate(({ webContents }, close) => {
      const workers = webContents
        .getAllWebContents()
        .filter((wc) => wc.getURL().endsWith('/diagram-layout.html'))
      if (close) for (const wc of workers) wc.close()
      return workers.length
    }, close)
  await p.evaluate((file) => openFiles([{ path: file, mode: 'reading' }]), file)
  await first()
  assert.ok(
    await p.evaluate(() => current.pristinePreview && !current.baseline),
  )
  // A late block resize above the viewport must not move a reading paragraph.
  const drift = await p.evaluate(async () => {
    const frame = () => new Promise(requestAnimationFrame)
    const body = current.body,
      para = body.querySelectorAll('p[data-block]')[22]
    para.scrollIntoView()
    await frame()
    await frame()
    await frame()
    const y = para.getBoundingClientRect().top
    const preview = body.querySelector('.vditor-wysiwyg__preview')
    preview.style.paddingBottom = '144px'
    await frame()
    await frame()
    const delta = para.getBoundingClientRect().top - y
    preview.style.paddingBottom = ''
    body.scrollTop = 0
    await frame()
    return delta
  })
  assert.ok(Math.abs(drift) < 2, 'reading anchor shifted ' + drift)
  assert.deepEqual(
    await p.evaluate(() => [
      current.body.childElementCount < 300,
      current.body.querySelectorAll('.language-mermaid svg').length,
      !!document.querySelector('#vditorMermaidScript'),
    ]),
    [true, 1, false],
  )
  await p.evaluate(async (other) => {
    const t = current
    await openFiles([other])
    if (!releaseIdleDocument(t)) throw Error('Failed to release tab')
  }, other)
  // With the layout process gone, a cache hit must not start it again.
  assert.equal(await workers(true), 1)
  await p.evaluate((file) => openFiles([file]), file)
  await first()
  await p.evaluate(() => {
    current.body.scrollTop = current.body.scrollHeight
  })
  await p.waitForFunction(
    () => current.body.querySelectorAll('.language-mermaid svg').length === 2,
  )
  assert.equal(await workers(), 0)
  assert.ok(
    await p.evaluate(() => {
      const ids = [
        ...current.body.querySelectorAll('.language-mermaid [id]'),
      ].map((n) => n.id)
      return ids.length > 2 && new Set(ids).size === ids.length
    }),
  )
  assert.equal(await p.evaluate(() => documentValue(current)), md)
  const exported = await p.evaluate(
    async (changed) => {
      const html = await publishDocument.render(current, changed)
      const tmp = document.createElement('template')
      tmp.innerHTML = html
      return [...tmp.content.querySelectorAll('.language-mermaid svg')].map(
        (svg) => svg.textContent.includes('替换后'),
      )
    },
    md.replace('初始', '替换后'),
  )
  assert.deepEqual(exported, [true, false])
  assert.equal(await workers(), 1)
  await p.evaluate(() => inkDiagrams.pressure())
  await p.waitForFunction(
    () => current.body.querySelectorAll('.language-mermaid svg').length === 2,
  )
  assert.equal(await workers(), 0)
  assert.equal(fs.readFileSync(file, 'utf8'), md)
}

// The editor wrapper clips overflow. Verify the preview really starts
// outside the viewport, while distant blocks remain deferred.
async function checkAhead(p, temp) {
  const file = path.join(temp, 'preload.md')
  const section = '题外段落。\n\n'.repeat(170)
  const graph = '~~~mermaid\nflowchart LR\nA[预先排版] --> B[完成]\n~~~\n\n'
  const code = '~~~js\nconst value = 1\n~~~\n\n'
  const source = section + code + graph + section + code + graph
  fs.writeFileSync(file, source)
  await p.evaluate((file) => openFiles([{ path: file, mode: 'reading' }]), file)
  await p.evaluate(async () => {
    const b = current.body
    await new Promise(requestAnimationFrame)
    const next = b.querySelector('.vditor-wysiwyg__preview .language-mermaid')
    if (!next || next.querySelector('svg'))
      throw Error('distant diagram was not deferred')
    // A single jump into the outer lookahead band is not a sustained fling.
    // Only the regular band should populate the DOM when we come closer.
    const move = (gap) => {
      b.scrollTop +=
        next.getBoundingClientRect().top -
        b.getBoundingClientRect().bottom -
        gap
    }
    move(2400)
    for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame)
    if (next.querySelector('svg'))
      throw Error('Speculative diagram entered DOM')
    move(250)
  })
  await p.waitForFunction(
    () =>
      current.body.querySelector('.language-mermaid svg') &&
      current.body.querySelector('code.hljs'),
  )
  await p.evaluate(() => {
    const b = current.body
    const next = b.querySelector('.vditor-wysiwyg__preview .language-mermaid')
    if (next.getBoundingClientRect().top <= b.getBoundingClientRect().bottom)
      throw Error('diagram already in view')
    if (
      b.querySelectorAll('.language-mermaid svg').length !== 1 ||
      b.querySelectorAll('code.hljs').length !== 1
    )
      throw Error('unbounded preview work')
  })
  assert.equal(await p.evaluate(() => documentValue(current)), source)
}

// A sliver of the previous placeholder can still touch the top edge. When
// the diagram expands, keep the next paragraph or the diagram being read.
async function checkDiagramAnchor(p, temp) {
  const file = path.join(temp, 'adjacent.md')
  const space = '正文段落。\n\n'.repeat(170)
  const tall = (name) =>
    '~~~mermaid\nflowchart TD\nA[' +
    name +
    '] --> B --> C\nC --> D --> E\nE --> F --> G\nG --> H --> I\nI --> J --> K\nK --> L --> M\n~~~\n\n'
  const text =
    space +
    tall('前一张') +
    '下一节\n\n~~~mermaid\nflowchart LR\nA[下一张] --> B\n~~~\n\n' +
    space +
    tall('本张开头') +
    space
  fs.writeFileSync(file, text)
  await p.evaluate((file) => openFiles([{ path: file, mode: 'reading' }]), file)
  for (const tail of [true, false]) {
    const before = await p.evaluate((tail) => {
      const b = current.body
      const nodes = b.querySelectorAll(
        '.vditor-wysiwyg__preview > .language-mermaid',
      )
      const changing = nodes[tail ? 0 : 2],
        anchor = nodes[tail ? 1 : 2]
      if (changing.querySelector('svg')) throw Error('expected placeholder')
      const r = changing.getBoundingClientRect()
      b.scrollTop +=
        (tail ? r.bottom - 24 : r.top - 30) - b.getBoundingClientRect().top
      return [anchor.getBoundingClientRect().top, r.height]
    }, tail)
    await p.waitForFunction(
      (n) =>
        current.body.querySelectorAll('.language-mermaid svg').length === n,
      tail ? 2 : 3,
    )
    const after = await p.evaluate(async (tail) => {
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      const nodes = current.body.querySelectorAll(
        '.vditor-wysiwyg__preview > .language-mermaid',
      )
      return [
        nodes[tail ? 1 : 2].getBoundingClientRect().top,
        nodes[tail ? 0 : 2].getBoundingClientRect().height,
      ]
    }, tail)
    assert.ok(after[1] > before[1] + 500, 'diagram should expand')
    assert.ok(
      Math.abs(after[0] - before[0]) < 2,
      'diagram anchor shifted ' + [tail, before, after],
    )
  }
  assert.equal(await p.evaluate(() => documentValue(current)), text)
}

async function checkDevice(scale) {
  fs.mkdirSync('dist/temp', { recursive: true })
  const temp = require('../scripts/dev-temp.cjs')('mermaid-')
  const app = await _electron.launch({
    executablePath: process.env.INK_BIN || require('electron'),
    args: [
      ...(process.env.INK_BIN ? [] : ['.']),
      '--force-device-scale-factor=' + scale,
      '--user-data-dir=' + path.join(temp, 'profile'),
    ],
  })
  try {
    const p = await app.firstWindow()
    p.setDefaultTimeout(10000)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
    assert.ok(
      Math.abs((await p.evaluate(() => devicePixelRatio)) - scale) < 0.001,
    )
    await checkMermaidLabels(app, p, temp)
    if (scale === 1) {
      await checkReuse(app, p, temp)
      await checkAhead(p, temp)
      await checkDiagramAnchor(p, temp)
    }
    assert.deepEqual(errors, [])
  } finally {
    const closed = app.waitForEvent('close', { timeout: 16000 })
    await app
      .firstWindow()
      .then((p) => p.evaluate(() => call('action', 'exit')))
      .catch(() => {})
    await closed
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8 })
  }
}
;(async () => {
  await checkSlowFrame()
  for (const scale of scales) await checkDevice(scale)
  console.log('PASS Mermaid long labels at 5 device scales × 5 zoom levels')
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
