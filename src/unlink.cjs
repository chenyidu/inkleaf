// Node 24.13 on Windows can abort in rmSync(force) on a missing Unicode path.
// These are individual files, including temp names already moved by rename.
module.exports = function unlink(file) {
  try {
    require('node:fs').unlinkSync(file)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}
