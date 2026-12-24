const fs = require('node:fs')
const path = require('node:path')

// Use the bundled inputs so that transitive CodeMirror dependencies are included.
module.exports = (metafile, fonts) => {
  const dirs = new Set()
  const add = (name) => dirs.add('node_modules/' + name)
  for (const input of Object.keys(metafile.inputs)) {
    const match = input.match(
      /^(.+?node_modules\/|node_modules\/)(?:@[^/]+\/)?[^/]+/,
    )
    if (match) dirs.add(match[0])
  }
  for (const name of [
    'electron',
    'iconv-lite',
    'safer-buffer',
    'vditor',
    'diff-match-patch',
    'lucide',
    'node-pty',
    '@xterm/xterm',
    '@xterm/addon-fit',
    'diff',
    'markdown-it',
    'entities',
    'linkify-it',
    'mdurl',
    'punycode.js',
    'uc.micro',
    ...fonts,
  ])
    add(name)

  for (const [dir, pkg] of Object.entries(
    require('../../package-lock.json').packages,
  ))
    if (dir && !pkg.dev) dirs.add(dir)

  const notices = []
  for (const dir of [...dirs].sort()) {
    const read = (file) =>
      fs.readFileSync(path.join(dir, file), 'utf8').trimEnd()
    const { name, version, license } = JSON.parse(read('package.json'))
    const files = fs
      .readdirSync(dir)
      .filter((file) =>
        /^(license|licence|notice|third-party-notices)\b/i.test(file),
      )
    // lazy-val declares MIT and its author but omits the license file.
    if (name === 'lazy-val' && license === 'MIT' && !files.length) {
      const mit = fs.readFileSync(
        'node_modules/electron-updater/LICENSE',
        'utf8',
      )
      notices.push(
        name + ' ' + version + ' (MIT)',
        mit.replace(
          /^Copyright.*$/m,
          'Copyright (c) ' + JSON.parse(read('package.json')).author,
        ),
      )
      continue
    }
    if (!files.some((file) => /^licen[cs]e/i.test(file)))
      throw Error('Missing license for ' + name)
    notices.push(
      name + ' ' + version + ' (' + license + ')',
      ...files.map(read),
    )
  }

  const js = 'node_modules/vditor/dist/js/'
  for (const file of [
    'highlight.js/LICENSE',
    'mathjax/LICENSE',
    'wavedrom/LICENSE.WaveDrom',
  ]) {
    notices.push(file, fs.readFileSync(js + file, 'utf8').trimEnd())
  }
  fs.writeFileSync('dist/temp/DEPENDENCIES.txt', notices.join('\n\n') + '\n')
}
