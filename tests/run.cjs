// Keep keyboard and clipboard tests serial. Launch each suite in a fresh Node process.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const suites = new Map([['smoke', 'smoke.cjs']])
for (const file of fs.readdirSync(__dirname).sort()) {
  if (file.endsWith('.test.cjs')) suites.set(file.slice(0, -9), file)
}
// Exercise packaged resources, subprocesses, native integration and offline UI.
const packaged = [
  'smoke',
  'templates',
  'text',
  'general',
  'git',
  'workspace',
  'ai',
  'updates',
]
const args = process.argv.slice(2)
const packed = args.includes('--packed')
const names = args.filter(
  (a) => !['--list', '--packed', '--screenshots'].includes(a),
)
const selected = new Set(packed ? packaged : [])
if ((!packed && !names.length) || names.includes('all'))
  for (const s of suites.keys()) selected.add(s)
for (const name of names) if (name !== 'all') selected.add(name)
for (const name of selected)
  if (!suites.has(name)) {
    console.error(
      '未知测试组 ' + name + '。可选组 ' + [...suites.keys()].join(', '),
    )
    process.exit(2)
  }
if (args.includes('--list')) {
  console.log([...selected].join(' '))
  process.exit(0)
}
if (packed && !process.env.INK_BIN)
  process.env.INK_BIN = path.resolve('dist/temp/win-unpacked/InkLeaf.exe')
if (args.includes('--screenshots')) process.env.INK_SCREENSHOTS = '1'
const bin = process.env.INK_BIN
if (bin && !fs.statSync(bin, { throwIfNoEntry: false })?.isFile())
  throw Error('未找到待测应用 ' + bin)
const started = Date.now()
const elapsed = (t) => ((Date.now() - t) / 1000).toFixed(1) + 's'
function run(file) {
  const r = spawnSync(process.execPath, [file], { stdio: 'inherit' })
  if (r.error) throw r.error
  if (r.status !== 0) {
    console.error('失败 ' + file + ' ' + (r.signal || r.status))
    process.exit(r.status || 1)
  }
}
console.log(bin ? '应用 ' + bin : '源码回归')
fs.mkdirSync('dist/temp', { recursive: true })
if (!bin) {
  run('scripts/check-knowledge.cjs')
  run('scripts/dist/prepare.cjs')
}
let i = 0
for (const name of selected) {
  const t = Date.now()
  console.log('[' + ++i + '/' + selected.size + '] ' + name)
  run(path.join(__dirname, suites.get(name)))
  console.log(name + ' ' + elapsed(t))
}
console.log('通过 ' + i + ' 组，耗时 ' + elapsed(started))
