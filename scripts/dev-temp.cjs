// Loaded by development tools only. The packaged application does not
// inherit a checkout-specific temp path, and OS settings stay untouched.
const fs = require('node:fs')
const path = require('node:path')
const project = path.resolve(__dirname, '..')
const local = path.join(project, '.qa/temp-dir.txt')
const configured =
  process.env.INKLEAF_TEMP_DIR ||
  (fs.existsSync(local) && fs.readFileSync(local, 'utf8').trim())
if (configured && !path.isAbsolute(configured))
  throw Error('INKLEAF_TEMP_DIR 或 .qa/temp-dir.txt 必须是绝对路径')
const root = path.resolve(configured || path.join(project, 'dist/temp/runtime'))
fs.mkdirSync(root, { recursive: true })
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = root

// Only retire directories allocated by this process. Existing explicit
// teardown (including performance benchmarks) may have removed them first.
const created = new Map()
const base = fs.realpathSync.native(root)
module.exports = function scratch(prefix) {
  if (!/^[a-z0-9-]+-$/.test(prefix)) throw Error('无效的临时目录前缀')
  const dir = fs.mkdtempSync(path.join(root, prefix))
  created.set(dir, fs.lstatSync(dir, { bigint: true }))
  return dir
}
process.once('exit', (code) => {
  if (code) return
  for (const [dir, original] of created) {
    try {
      const stat = fs.lstatSync(dir, { bigint: true, throwIfNoEntry: false })
      if (!stat) continue
      if (
        !stat.isDirectory() ||
        stat.dev !== original.dev ||
        stat.ino !== original.ino ||
        path.dirname(fs.realpathSync.native(dir)) !== base
      )
        continue
      fs.rmSync(dir, { recursive: true, maxRetries: 3 })
    } catch (error) {
      console.warn('临时目录未清理', dir, error.code)
    }
  }
})
