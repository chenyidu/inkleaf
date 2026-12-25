const fs = require('node:fs')
// Cache validation only. Mutations still re-read the bytes and check identity.
module.exports = function recordStamp(file) {
  const s = fs.statSync(file, { bigint: true })
  return [s.dev, s.ino, s.birthtimeNs, s.size, s.ctimeNs, s.mtimeNs].join(':')
}
