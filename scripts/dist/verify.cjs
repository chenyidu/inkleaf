// Validate the exact unpacked application exercised by the desktop suites
// and electron-builder's local (unsigned) installer manifest before staging.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const asar = require('@electron/asar')
const yaml = require('js-yaml')
const { filename, digest } = require('../../src/manifest.cjs')
const { version } = require('../../package.json')
const { publish } = require('./electron-builder.cjs')
const temp = 'dist/temp/'
const resources = temp + 'win-unpacked/resources/'
const archive = resources + 'app.asar'

async function verify() {
  const name = filename(version)
  const info = yaml.load(fs.readFileSync(temp + 'latest.yml', 'utf8'))
  const sha512 = await digest(temp + name)
  assert.equal(info.version, version)
  assert.equal(info.path, name)
  assert.equal(info.sha512, sha512)
  assert.deepEqual(info.files, [
    { url: name, sha512, size: fs.statSync(temp + name).size },
  ])
  assert(fs.statSync(temp + name + '.blockmap').size > 0)
  assert(fs.statSync(temp + 'win-unpacked/InkLeaf.exe').size > 0)
  assert(fs.statSync(resources + 'elevate.exe').size > 0)
  assert.equal(
    fs.readFileSync(temp + 'program-files.nsh', 'utf8'),
    require('./program-files.cjs')(temp + 'win-unpacked'),
    '卸载清单与实际安装包文件不一致',
  )
  const update = yaml.load(
    fs.readFileSync(resources + 'app-update.yml', 'utf8'),
  )
  for (const [key, value] of Object.entries(publish))
    assert.equal(update[key], value)
  assert(update.updaterCacheDirName)
  const pkg = JSON.parse(asar.extractFile(archive, 'package.json'))
  assert.equal(pkg.version, version)
  assert.equal(pkg.main, 'src/main.cjs')
  const same = (data, original) =>
    assert(data.equals(fs.readFileSync(original)), '打包内容有差异 ' + original)
  for (const file of [
    'LICENSE',
    'THIRD_PARTY_NOTICES.md',
    'licenses/ADDITIONAL-NOTICES.txt',
  ])
    same(fs.readFileSync(resources + file), file)
  same(
    fs.readFileSync(resources + 'DEPENDENCIES.txt'),
    temp + 'DEPENDENCIES.txt',
  )
  same(fs.readFileSync(resources + 'pty-host.cjs'), 'src/pty-host.cjs')
  for (const file of ['conpty.node', 'conpty_console_list.node']) {
    const target = 'prebuilds/win32-x64/' + file
    same(
      fs.readFileSync(resources + 'pty/' + target),
      'node_modules/node-pty/' + target,
    )
  }
  const entries = fs
    .readdirSync('src')
    .filter((f) => f.endsWith('.cjs'))
    .map((f) => 'src/' + f)
  for (const item of fs.readdirSync('src/ui', {
    recursive: true,
    withFileTypes: true,
  }))
    if (item.isFile()) entries.push(path.join(item.parentPath, item.name))
  for (const file of entries) same(asar.extractFile(archive, file), file)
  const assets = [
    'source.js',
    'lucide.js',
    'markdown-it.js',
    'diff.js',
    'xterm.js',
    'addon-fit.js',
    'xterm.css',
    'fonts/fonts.css',
    'vditor/dist/index.min.js',
    'vditor/dist/js/mermaid/mermaid.min.js',
  ]
  for (const file of assets)
    same(
      asar.extractFile(archive, path.join('src/vendor', file)),
      temp + 'vendor/' + file,
    )
  console.log(
    '安装包校验通过，应用文件 ' +
      entries.length +
      ' 个，离线资源 ' +
      assets.length +
      ' 个，版本、依赖许可、终端、更新配置和安装包摘要一致',
  )
}
verify().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
