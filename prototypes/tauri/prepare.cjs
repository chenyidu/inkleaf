// Stage existing UI/renderer assets without modifying the Electron frontend.
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../..')
const dist = path.join(root, 'dist/temp/tauri/frontend')
const ui = path.join(dist, 'ui')
const vendor = path.join(dist, 'vendor')
const copy = (src, dst, opts = {}) =>
  fs.cpSync(path.join(root, src), dst, { recursive: true, ...opts })
copy('src/ui', ui)
copy('dist/temp/vendor', vendor, {
  filter: (p) => path.basename(p) !== 'mathjax',
})
for (const f of [
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'licenses/ADDITIONAL-NOTICES.txt',
  'dist/temp/DEPENDENCIES.txt',
])
  copy(f, path.join(dist, path.basename(f)))
for (const f of ['bridge.js', 'print.css', 'fixture.html', 'fixture.js'])
  copy('prototypes/tauri/' + f, path.join(ui, f))
const html = path.join(ui, 'index.html')
fs.writeFileSync(
  html,
  fs
    .readFileSync(html, 'utf8')
    .replace(
      "connect-src 'self'",
      "connect-src 'self' ipc: http://ipc.localhost",
    )
    .replace(
      '<title>InkLeaf</title>',
      '<title>InkLeaf Lab · 仅供测试，编辑不保存</title><link rel="stylesheet" href="print.css"><script defer src="bridge.js"></script>',
    )

    .replace(
      '<option value="yuanbao">',
      '<option value="mock-yuanbao">离线测试 · 元宝</option><option value="mock-qianwen">离线测试 · 千问</option><option value="yuanbao">',
    )
    .replace(
      'id="aiRun" class="aiPrimary">发送',
      'id="aiRun" class="aiPrimary">测试填入',
    ),
)
// Use a tiny root fallback. The native host opens ui/index.html explicitly.
fs.writeFileSync(
  path.join(dist, 'index.html'),
  '<!doctype html><title>InkLeaf Lab</title>',
)
const ai = path.join(ui, 'ai.js')
fs.writeFileSync(
  ai,
  fs
    .readFileSync(ai, 'utf8')
    .replace(
      "sendingWeb ? '取消发送' : '发送'",
      "sendingWeb ? '取消' : provider.value.startsWith('mock-') ? '本地发送' : '填入测试文本'",
    )
    .replace(
      "sent: '已点击网页发送",
      "filled: '已填入固定测试文本，未发送。',sent: '已点击网页发送",
    )
    .replace(
      '发送后将在网页中提交。',
      '真实站点仅填入固定测试文本，不会发送。',
    ),
)
const fill = fs.readFileSync(path.join(root, 'src/ai-fill.cjs'), 'utf8')
const fn = fill.slice(
  fill.indexOf('async function webComposer'),
  fill.indexOf('module.exports'),
)
if (!fn.includes('inkPrepared')) throw Error('Review the composer adapter')
fs.writeFileSync(path.join(dist, 'composer.txt'), fn)
