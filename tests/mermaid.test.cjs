const { _electron } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')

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
    assert.equal(await p.evaluate(() => documentValue(current)), md)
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

async function checkDevice(scale) {
  const temp = fs.mkdtempSync(
    path.join(require('node:os').tmpdir(), 'ink-mermaid-'),
  )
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
    assert.deepEqual(errors, [])
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  }
}
;(async () => {
  for (const scale of scales) await checkDevice(scale)
  console.log('PASS Mermaid long labels at 5 device scales × 5 zoom levels')
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
