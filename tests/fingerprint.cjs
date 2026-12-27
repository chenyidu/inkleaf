// Checkpoints are local to one unfinished run. Hash actual file bytes, including
// installed dependencies, so an unchanged Git revision alone never permits reuse.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

function fingerprint(roots, context = []) {
  const hash = createHash('sha256').update(JSON.stringify(context))
  const block = Buffer.allocUnsafe(1024 * 1024)
  function visit(file) {
    const stat = fs.lstatSync(file)
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(file).sort())
        visit(path.join(file, child))
      return
    }
    if (!stat.isFile()) throw Error('无法验证特殊文件 ' + file)
    hash.update(JSON.stringify([file, stat.size]))
    const fd = fs.openSync(file, 'r')
    try {
      let n
      while ((n = fs.readSync(fd, block))) hash.update(block.subarray(0, n))
    } finally {
      fs.closeSync(fd)
    }
  }
  for (const root of roots) visit(root)
  return hash.digest('hex')
}

function inputs() {
  return fingerprint(
    [
      'src',
      'tests',
      'scripts',
      'package.json',
      'package-lock.json',
      'node_modules',
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'licenses',
      ...(process.env.INK_LEGACY_FIXTURE
        ? [process.env.INK_LEGACY_FIXTURE]
        : []),
    ],
    [
      process.platform,
      process.arch,
      process.version,
      process.cwd(),
      require('node:os').tmpdir(),
      process.env.INK_SCREENSHOTS,
      process.env.INK_AGENT_SCREEN,
      process.env.INK_LEGACY_FIXTURE,
    ],
  )
}

function outputs() {
  const { version } = require('../package.json')
  const installer =
    'dist/temp/' + require('../src/manifest.cjs').filename(version)
  return fingerprint([
    'dist/temp/win-unpacked',
    installer,
    installer + '.blockmap',
    'dist/temp/latest.yml',
    'dist/temp/DEPENDENCIES.txt',
    'dist/temp/program-files.nsh',
    'dist/temp/vendor',
  ])
}

module.exports = { fingerprint, inputs, outputs }
