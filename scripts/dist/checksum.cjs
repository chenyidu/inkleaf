const { createHash } = require('node:crypto')
const { createReadStream, renameSync, writeFileSync, rmSync } = require('node:fs')
const { version } = require('../../package.json')
const name = require('../../src/manifest.cjs').filename(version)
rmSync('dist/latest.yml', { force: true })
const hash = createHash('sha256')
const installer = 'dist/temp/' + name
createReadStream(installer)
  .on('data', (chunk) => hash.update(chunk))
  .on('close', () => {
    const line = hash.digest('hex') + '  ' + name + '\n'
    renameSync(installer, 'dist/' + name)
    writeFileSync('dist/SHA256SUMS.txt', line)
    console.log(line.trimEnd())
  })
