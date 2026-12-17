const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { version } = require('../../package.json')
const {
  filename,
  payload,
  verifyManifest,
  digest,
} = require('../../src/manifest.cjs')

async function release() {
  const url = filename(version)
  const path = 'dist/' + url
  const releaseNotes = fs
    .readFileSync('CHANGELOG.md', 'utf8')
    .split(/^## /m)
    .find((entry) => entry.startsWith(version + ' · '))
    ?.split('\n')
    .slice(1)
    .join('\n')
    .trim()
  if (!releaseNotes) throw Error('Missing release notes')
  const sha512 = await digest(path)
  const info = {
    version,
    files: [{ url, size: fs.statSync(path).size, sha512 }],
    path: url,
    sha512,
    releaseNotes,
  }
  const signature = execFileSync(
    'pwsh',
    ['-NoProfile', '-File', 'scripts/dist/sign.ps1'],
    {
      input: createHash('sha256').update(payload(info)).digest('base64') + '\n',
      encoding: 'utf8',
    },
  ).trim()
  const signed = { ...info, signature }
  verifyManifest(signed, true)
  fs.copyFileSync('dist/temp/' + url + '.blockmap', path + '.blockmap')
  fs.writeFileSync('dist/latest.yml', JSON.stringify(signed, null, 2) + '\n')
  console.log('Signed latest.yml for ' + version)
}
release().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
