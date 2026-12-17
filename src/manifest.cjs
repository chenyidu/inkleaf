const { verify, createHash } = require('node:crypto')
const { createReadStream } = require('node:fs')
const semver = require('semver')

const publicKey = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEIpwwwxQ0gHv8rsoQgblV2caVxC7Z
+NNnTQckLnu4Gxi63fGMQxmTPuqn3t2VAoZglNylqRq61NdE3Cq4/vKljg==
-----END PUBLIC KEY-----`
const filename = (version) => 'InkLeaf.Setup.' + version + '.exe'
const payload = (info) => Buffer.from(JSON.stringify(info))

function verifyManifest(
  { signature, ...info },
  preview = false,
  key = publicKey,
) {
  const { version, files, releaseNotes } = info
  const file = files?.[0]
  if (
    !verify(
      'sha256',
      payload(info),
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature || '', 'base64'),
    ) ||
    !version ||
    semver.valid(version) !== version ||
    (!preview && semver.prerelease(version)) ||
    !Array.isArray(files) ||
    files.length !== 1 ||
    file.url !== filename(version) ||
    !Number.isSafeInteger(file.size) ||
    file.size <= 0 ||
    !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512) ||
    typeof releaseNotes !== 'string'
  )
    throw Error('更新清单签名或内容无效')
  return {
    version,
    files: [{ url: file.url, size: file.size, sha512: file.sha512 }],
    releaseNotes,
  }
}

async function digest(path, algorithm = 'sha512') {
  const hash = createHash(algorithm)
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest(algorithm === 'sha512' ? 'base64' : 'hex')
}
module.exports = { filename, payload, verifyManifest, digest }
