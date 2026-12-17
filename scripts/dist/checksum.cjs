const { createHash } = require('node:crypto')
const { createReadStream, writeFileSync } = require('node:fs')
const { version } = require('../../package.json')
const name = 'InkLeaf Setup ' + version + '.exe'
const hash = createHash('sha256')
createReadStream('dist/' + name)
  .on('data', (chunk) => hash.update(chunk))
  .on('end', () => {
    const line = hash.digest('hex') + '  ' + name + '\n'
    writeFileSync('dist/SHA256SUMS.txt', line)
    console.log(line.trimEnd())
  })
