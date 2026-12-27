const fs = require('node:fs')
const path = require('node:path')

// Only a per-user installer creates this marker. Never adopt an arbitrary
// data folder, another Windows account's profile or a test's --user-data-dir.
module.exports = function profile(appDir, prior, args) {
  if (args.some((arg) => /^--user-data-dir(?:=|$)/i.test(arg))) return prior
  const local = path.join(appDir, 'data')
  const marker = path.join(local, '.inkleaf-profile')
  try {
    if (
      !fs.lstatSync(local).isDirectory() ||
      !fs.lstatSync(marker).isFile() ||
      fs.readFileSync(marker, 'utf16le').toLowerCase() !==
        ('InkLeaf/1|' + prior).toLowerCase()
    )
      return prior
    fs.accessSync(local, fs.constants.W_OK)
    // A migrated installation can keep the previous path as a junction
    // for registered MCP clients and absolute paths inside the session.
    if (
      fs.lstatSync(prior, { throwIfNoEntry: false })?.isSymbolicLink() &&
      fs.realpathSync.native(prior) === fs.realpathSync.native(local)
    )
      return prior
    return local
  } catch {
    return prior
  }
}
