const fs = require('node:fs')
const { createHash, randomBytes, createCipheriv, createDecipheriv } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { createGzip, createGunzip } = require('node:zlib')
const unlink = require('./unlink.cjs')

// One file: compressed ciphertext, OS-protected metadata, then its uint32 length.
// Keep the key and authentication tag out of the history listing and IPC.
async function pack(source, tmp, size) {
  const key = randomBytes(32)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const input = fs.createReadStream(source, { end: size - 1 })
  const hash = createHash('sha256')
  input.on('data', (chunk) => hash.update(chunk))
  await pipeline(input, createGzip({ level: 1 }), cipher,
    fs.createWriteStream(tmp, { flags: 'wx' }))
  if (input.bytesRead !== size) throw Error('文件已变更，请重新创建版本')
  return {
    size,
    digest: hash.digest('hex'),
    key: key.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  }
}
function seal(tmp, storage, record) {
  const data = storage.encryptString(JSON.stringify(record))
  const length = Buffer.alloc(4)
  length.writeUInt32LE(data.length)
  fs.appendFileSync(tmp, Buffer.concat([data, length]), { flush: true })
}
function metadata(file, storage) {
  const fd = fs.openSync(file, 'r')
  try {
    const end = fs.fstatSync(fd).size - 4
    const length = Buffer.alloc(4)
    fs.readSync(fd, length, 0, 4, end)
    const n = length.readUInt32LE()
    if (!n || n >= end || n > 1048576) throw Error('大文件版本信息损坏')
    const data = Buffer.alloc(n)
    if (fs.readSync(fd, data, 0, n, end - n) !== n)
      throw Error('大文件版本信息不完整')
    return { ...JSON.parse(storage.decryptString(data)), end: end - n - 1 }
  } finally {
    fs.closeSync(fd)
  }
}
async function copy(file, target, storage) {
  const meta = metadata(file, storage)
  const decode = (s) => Buffer.from(s, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', decode(meta.key), decode(meta.iv))
  cipher.setAuthTag(decode(meta.tag))
  // Never overwrite the original or another existing file.
  const output = fs.createWriteStream(target, { flags: 'wx', flush: true })
  let created = false
  output.once('open', () => { created = true })
  try {
    await pipeline(fs.createReadStream(file, { end: meta.end }), cipher,
      createGunzip(), output)
    if (output.bytesWritten !== meta.size) throw Error('大文件版本长度不符')
  } catch (error) {
    if (created) unlink(target)
    if (error.code === 'EEXIST') throw Error('请选择尚不存在的文件名')
    throw error
  }
}
module.exports = { pack, seal, metadata, copy }
