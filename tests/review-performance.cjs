// Run only against isolated profiles. See docs/architecture/review-performance.md.
const fs = require('node:fs'),
  path = require('node:path'),
  { _electron } = require('playwright-core')
async function measureUpgrade(app, root, dense) {
  return app.evaluate(
    async ({ app, safeStorage }, { root, dense }) => {
      const require = process
        .getBuiltinModule('module')
        .createRequire(app.getAppPath() + '/package.json')
      const path = require('node:path')
      const fs = require('node:fs')
      const { versions } = require('./src/versions.cjs')
      const dir = fs.mkdtempSync(path.join(root, 'upgrade-'))
      const live = 'x'.repeat(262144)
      let reads = 0
      const storage = {
        isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
        encryptString: (s) => safeStorage.encryptString(s),
        decryptString: (b) => {
          if (b.length >= live.length) reads++
          return safeStorage.decryptString(b)
        },
      }
      const init = versions(dir, storage)
      for (let i = 0; i < 100; i++) init.put(dense, live + i, 'sample ' + i)
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith('.snap.info')) fs.unlinkSync(path.join(dir, f))
      }
      async function list(store) {
        reads = 0
        const start = performance.now()
        let last = start,
          gap = 0,
          timer
        function tick() {
          const at = performance.now()
          gap = Math.max(gap, at - last)
          last = at
          timer = setImmediate(tick)
        }
        tick()
        try {
          const rows = await store.list(dense, live + 99)
          if (rows.length !== 100 || rows.filter((r) => r.same).length !== 1)
            throw Error('upgrade')
          const end = performance.now()
          return {
            ms: +(end - start).toFixed(1),
            reads,
            gap: +Math.max(gap, end - last).toFixed(1),
          }
        } finally {
          clearImmediate(timer)
        }
      }
      const store = versions(dir, storage)
      return {
        migration: await list(store),
        repeat: await list(store),
        restart: await list(versions(dir, storage)),
      }
    },
    { root, dense },
  )
}

async function run(bin) {
  const root = fs.mkdtempSync(path.resolve('dist/temp/perf-review-'))
  function fixture(name, text) {
    const file = path.join(root, name)
    fs.writeFileSync(file, text)
    return file
  }
  const md = Array.from(
    { length: 1000 },
    (_, i) =>
      'Ref' +
      String(i).padStart(4, '0') +
      ' ' +
      '阅读体验评估。'.repeat(70) +
      ' 行' +
      i,
  ).join('\n\n')
  const file = fixture('review.md', md),
    dense = fixture('dense.txt', ('a '.repeat(100) + '\n').repeat(1000))
  const docs = Array.from({ length: 500 }, (_, i) =>
    fixture(i + '.txt', 'note'),
  )
  const app = await _electron.launch({
    executablePath: bin || require('electron'),
    args: [...(bin ? [] : ['.']), '--user-data-dir=' + root],
  })
  try {
    const page = await app.firstWindow()
    await page.waitForFunction(() => typeof loaded !== 'undefined' && loaded)
    const version = await app.evaluate(({ app }) => app.getVersion())
    const data = await page.evaluate(
      async ({ docs, file, dense, md }) => {
        const out = {},
          now = () => performance.now(),
          frame = () => new Promise((r) => requestAnimationFrame(r))
        const sample = async (name, fn, n = 5) => {
          const times = (out[name] = [])
          for (let i = 0; i < n; i++) {
            let t = now()
            await fn(i)
            times.push(+(now() - t).toFixed(2))
          }
        }
        for (const [i, p] of docs.entries())
          await call('aiNotes', p, [
            {
              manual: true,
              text: 'note',
              answer: '批注'.repeat(150),
              time: i + 1,
            },
          ])
        for (const [scope, count] of [
          ['current', 1],
          ['opened', 2],
          ['all', 500],
        ]) {
          await sample(scope, async () => {
            const rows = await call(
              'noteGroups',
              scope,
              docs[0],
              docs.slice(0, 2),
            )
            if (rows.length !== count) throw Error('scope ' + scope)
          })
        }
        await sample('paging', async (i) => {
          let page = await noteCatalogPage({
            scope: 'all',
            offset: i * 50,
            limit: 50,
          })
          if (page.comments.length !== 50) throw Error('page')
        })
        await openFiles([dense])
        const live = 'x'.repeat(262144)
        for (let i = 0; i < 100; i++)
          await call('snapshot', dense, live + i, 'sample ' + i)
        await sample('versions', async () => {
          const rows = await call('snapshots', dense, live + 99)
          if (rows.length !== 100 || rows.filter((r) => r.same).length !== 1)
            throw Error('versions')
        })
        await sample('dense', async () => {
          openFind()
          queryBox.value = 'a'
          const t = now()
          find(false)
          ;(out.block ??= []).push(+(now() - t).toFixed(2))
          while (results.length !== 100000) {
            if (now() - t > 15000)
              throw Error('dense ' + $('#matches').textContent)
            await frame()
          }
          await frame()
          hideFind()
          queryBox.value = ''
        })
        const quick = Array.from({ length: 5100 }, (_, i) => ({
          path: 'target' + i + '.txt',
          label: 'target' + i + '.txt',
        }))
        quick.push({ path: 'sub/target', label: 'sub/target' })
        await sample('quick', async () => {
          const answer = await call('searchFiles', {
            quick: true,
            docs: quick,
            term: 'target',
          })
          out.exact = answer.found[0]?.relative === 'sub/target'
        })
        const items = Array.from({ length: 500 }, (_, i) => ({
          manual: true,
          answer: '核查',
          text: 'Ref' + String(i * 2).padStart(4, '0'),
        }))
        await call('aiNotes', file, items)
        const ready = async () => {
          const t = now()
          while (document.querySelectorAll('.aiNoteMark').length !== 500) {
            if (now() - t > 20000)
              throw Error(
                'notes ' + document.querySelectorAll('.aiNoteMark').length,
              )
            await frame()
          }
          await frame()
        }
        await sample(
          'open',
          async () => {
            await openFiles([{ path: file, mode: 'reading' }])
            await ready()
          },
          1,
        )
        await sample('redraw', async () => {
          readingNotes.reviewChanged()
          await ready()
        })
        const id = await call(
          'snapshot',
          file,
          md.replace(/Ref(\d{4}) /g, (m, i) =>
            +i % 4 === 0 ? m + '旧版 ' : m,
          ),
          '对照',
        )
        await sample(
          'compare',
          async () => {
            await compare(id)
            await ready()
          },
          1,
        )
        out.diffs = current.review.changes.length
        if (out.diffs !== 250) throw Error('diff ' + out.diffs)
        await frame()
        await frame()
        let measured = 0
        const rect = Element.prototype.getBoundingClientRect,
          ranges = Range.prototype.getClientRects
        Element.prototype.getBoundingClientRect = function () {
          measured++
          return rect.call(this)
        }
        Range.prototype.getClientRects = function () {
          measured++
          return ranges.call(this)
        }
        let st = now()
        out.frames = []
        for (let i = 0; i < 90; i++) {
          current.scroll.scrollTop = 3000 + i * 180
          await frame()
          const next = now()
          out.frames.push(+(next - st).toFixed(2))
          st = next
        }
        out.reads = measured
        Element.prototype.getBoundingClientRect = rect
        Range.prototype.getClientRects = ranges
        await sample(
          'jumps',
          async (i) => {
            const target = [220, 20, 200, 40, 170, 80, 130, 0, 249, 90][i]
            jumpChange(1, target)
            await frame()
            await frame()
            if (
              current.review.index !== target ||
              current.review.changes[target].button.hidden
            )
              throw Error('difference jump ' + target)
          },
          10,
        )
        out.size = md.length
        return out
      },
      { docs, file, dense, md },
    )
    const upgrade = await measureUpgrade(app, root, dense)
    console.log(JSON.stringify({ version, ...data, upgrade }))
  } finally {
    const close = app.waitForEvent('close')
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await close
    const base = path.resolve('dist/temp')
    if (
      path.dirname(root) === base &&
      path.basename(root).startsWith('perf-review-')
    )
      fs.rmSync(root, { recursive: true, maxRetries: 5 })
  }
}
;(async () => {
  const bins = [process.env.INK_BIN]
  if (process.env.INK_BASELINE) bins.unshift(process.env.INK_BASELINE)
  for (let i = 0; i < Number(process.env.INK_ROUNDS || 1); i++) {
    for (const bin of bins) await run(bin)
    bins.reverse()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
