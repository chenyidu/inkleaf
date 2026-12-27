// Observe compositor output on generated documents, independently of timing tests.
// Keep only the contrast of the text area in each frame. Never point this probe at a real user profile.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { _electron } = require('playwright-core')

function subscribe({ BrowserWindow }, area) {
  const wc = BrowserWindow.getAllWindows()[0].webContents
  const counts = []
  global.sampledFrames = counts
  wc.beginFrameSubscription(false, (image) => {
    const pixels = image.toBitmap()
    const { width, height } = image.getSize()
    const scale = Math.sqrt(pixels.length / (4 * width * height))
    const w = Math.round(width * scale),
      h = Math.round(height * scale)
    const x0 = Math.round(area.left * w),
      x1 = Math.round(area.right * w)
    const y0 = Math.round(area.top * h),
      y1 = Math.round(area.bottom * h)
    let low = 255,
      high = 0
    for (let y = y0; y < y1; y += 3) {
      for (let x = x0; x < x1; x += 3) {
        const i = 4 * (y * w + x)
        // The grayscale text and the solid background have very different green levels.
        const v = pixels[i + 1]
        low = Math.min(low, v)
        high = Math.max(high, v)
      }
    }
    counts.push(high - low)
  })
}
async function probe(root, exe, build) {
  const files = []
  const text = '正文行包含足够多的文字。'.repeat(12)
  for (let i = 0; i < 5; i++) {
    const name = 'page-' + i + '.md'
    const file = path.join(root, name)
    const n = [36, 340, 180, 140, 320][i]
    fs.writeFileSync(
      file,
      Array.from({ length: n }, (_, k) =>
        [
          '## 第 ' + i + ' 册 · 第 ' + k + ' 节',
          text,
          k % 50 === 18
            ? '~~~mermaid\nflowchart TD\nA[开始]-->B[完成]\n~~~'
            : '**段落** 与 [链接](page-0.md)',
        ].join('\n\n'),
      ).join('\n\n'),
    )
    files.push({ path: file, mode: 'reading', top: 0 })
  }
  const profile = path.join(root, 'profile')
  fs.mkdirSync(profile)
  fs.writeFileSync(
    path.join(profile, 'session.json'),
    JSON.stringify({
      cfg: { restore: true, show: true, auto: false },
      session: files.slice(0, 3),
      active: files[0].path,
    }),
  )
  const app = await _electron.launch({
    executablePath: exe || require('electron'),
    args: [...(exe ? [] : ['.']), '--user-data-dir=' + profile],
  })
  try {
    const p = await app.firstWindow()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1440, 900),
    )
    await p.waitForFunction(
      () =>
        typeof loaded !== 'undefined' &&
        loaded &&
        current?.reading &&
        current.body?.clientHeight &&
        tabs.length === 3,
    )
    await p.click('nav button[title="所在目录"]')
    await p.waitForSelector('.fileResults button[title$="page-1.md"]')
    const area = await p.evaluate(async () => {
      await document.fonts.ready
      const b = current.body.getBoundingClientRect()
      return {
        left: (b.left + 80) / innerWidth,
        right: (b.right - 80) / innerWidth,
        top: (b.top + 84) / innerHeight,
        bottom: (b.bottom - 88) / innerHeight,
      }
    })
    await app.evaluate(subscribe, area)
    const quiet = () =>
      p.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            ),
          ),
      )
    // Presentation notifications travel from the compositor to the main
    // process independently of the renderer's animation frame callbacks.
    const counts = (control = '') =>
      app.evaluate(async (_, control) => {
        const frames = global.sampledFrames
        const delivered = () =>
          control === 'text'
            ? frames.at(-1) > 70
            : control === 'blank'
              ? frames.at(-1) < 35
              : frames.length > 0
        const deadline = Date.now() + 4000
        while (!delivered() && Date.now() < deadline)
          await new Promise((resolve) => setTimeout(resolve, 16))
        if (!delivered())
          throw Error('Missing ' + control + ' frame ' + JSON.stringify(frames))
        return frames.splice(0)
      }, control)
    await p.evaluate(() => {
      current.pane.style.visibility = 'hidden'
    })
    await quiet()
    // Reject an insensitive sample (for example, one including fixed toolbar icons).
    const control = await counts('blank')
    assert.ok(
      control.some((x) => x < 35),
      'blank frame control missing',
    )
    await p.evaluate(() => {
      current.pane.style.visibility = ''
    })
    await quiet()
    const ink = await counts('text')
    assert.ok(
      ink.some((x) => x > 70),
      'text control missing',
    )
    // Start with two lazy tabs. Revisit the mounted pages, then open two
    // files that were not in the session. Verify each navigation separately.
    const checks = []
    const route = [1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 3, 4]
    for (const [i, n] of route.entries()) {
      const from = i % 2 === 0 && n < 3 ? 'tab' : 'directory'
      const next = 'page-' + n + '.md'
      const selector =
        from === 'tab'
          ? '#tabs .tab:has-text("' + next + '") span'
          : '.fileResults button[title$="' + next + '"]'
      await p.locator(selector).first().click()
      await p.waitForFunction(
        (file) =>
          current.path === file &&
          current.body?.querySelector('h2') &&
          current.body.clientHeight > 0,
        files[n].path,
      )
      await quiet()
      const frames = await counts()
      if (!frames.length) throw Error('no frame while switching')
      checks.push({
        from,
        cold: i < 2 || n >= 3,
        frames: frames.length,
        blank: frames.filter((x) => x < 35).length,
        min: Math.min(...frames),
      })
    }
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.endFrameSubscription()
      delete global.sampledFrames
    })
    assert.deepEqual(errors, [])
    const total = (list, f) => list.reduce((s, row) => s + row[f], 0)
    const summary = {
      build,
      control,
      text: ink,
      switches: checks.length,
      frames: total(checks, 'frames'),
      blank: total(checks, 'blank'),
      min: Math.min(...checks.map((x) => x.min)),
    }
    for (const src of ['tab', 'directory']) {
      const rows = checks.filter((c) => c.from === src)
      summary[src] = [total(rows, 'frames'), total(rows, 'blank')]
    }
    if (summary.blank) summary.failures = checks.filter((c) => c.blank)
    console.log(JSON.stringify(summary))
    if (build === 'candidate') assert.equal(summary.blank, 0)
  } finally {
    const end = app.waitForEvent('close', { timeout: 15000 })
    await app
      .firstWindow()
      .then((p) => p.evaluate(() => call('action', 'exit')))
      .catch(() => {})
    await end
  }
}
;(async () => {
  fs.mkdirSync('dist/temp', { recursive: true })
  const bins = [['candidate', process.env.INK_BIN]]
  if (process.env.INK_BASELINE)
    bins.unshift(['baseline', process.env.INK_BASELINE])
  const rounds = Number(process.env.INK_ROUNDS || 1)
  assert.ok(Number.isSafeInteger(rounds) && rounds > 0)
  for (let i = 0; i < rounds; i++) {
    for (const [build, exe] of bins) {
      const root = require('../scripts/dev-temp.cjs')('frame-check-')
      try {
        await probe(root, exe, build)
      } finally {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 8 })
      }
    }
    bins.reverse()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
