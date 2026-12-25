const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { identity, hash } = require('./versions.cjs')
const unlink = require('./unlink.cjs')
function stamp(p) {
  const stat = fs.lstatSync(p, { bigint: true, throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isFile()) throw Error('请选择普通文件')
  return [identity(p), stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
}
// Write new slices exclusively and publish the overwrite last.
module.exports = function exportFiles(dest) {
  const expected = stamp(dest)
  return async function publish(files, render) {
    if (files[0] !== dest) throw Error('没有生成导出内容')
    for (const p of files.slice(1))
      if (stamp(p)) throw Error('分图文件已存在，请换一个文件名')
    const staged = [],
      created = []
    try {
      for (const [i, p] of files.entries()) {
        const tmp = p + '.' + randomUUID() + '.tmp'
        const bytes = await render(i)
        const fd = await fs.promises.open(tmp, 'wx')
        staged.push({ p, tmp })
        try {
          await fd.writeFile(bytes)
          await fd.sync()
        } finally {
          await fd.close()
        }
      }
      for (const { p, tmp } of [...staged].reverse()) {
        if (p === dest && expected) {
          if (stamp(p) !== expected) throw Error('导出目标已变化，请另选文件名')
          fs.renameSync(tmp, p)
        } else {
          fs.copyFileSync(tmp, p, fs.constants.COPYFILE_EXCL)
          created.push({ p, stamp: stamp(p), tmp })
        }
      }
    } catch (error) {
      const kept = []
      for (const item of created) {
        try {
          if (
            stamp(item.p) !== item.stamp ||
            hash(fs.readFileSync(item.p)) !== hash(fs.readFileSync(item.tmp))
          )
            throw Error()
          fs.unlinkSync(item.p)
        } catch {
          kept.push(item.p)
        }
      }
      throw Error(
        '导出失败（已生成 ' +
          staged.length +
          '/' +
          files.length +
          '）' +
          error.message +
          (kept.length ? '，请核对 ' + kept.join('、') : ''),
      )
    } finally {
      for (const { tmp } of staged) unlink(tmp)
    }
  }
}
