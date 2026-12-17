const fs = require('fs')
const path = require('node:path')
const packaging = process.argv.includes('--package')
const vendor = packaging ? 'dist/temp/vendor' : 'src/vendor'
fs.cpSync('node_modules/vditor/dist', path.join(vendor, 'vditor/dist'), {
  recursive: true,
})
fs.copyFileSync(
  'node_modules/lucide/dist/umd/lucide.min.js',
  path.join(vendor, 'lucide.js'),
)

// Keep diagrams in strict mode, including when opening an untrusted document.
const bundle = path.join(vendor, 'vditor/dist/index.min.js')
const source = fs.readFileSync(bundle, 'utf8')
if (!source.includes('securityLevel:"loose"'))
  throw Error('Review Mermaid configuration after updating Vditor')
fs.writeFileSync(
  bundle,
  source.replace('securityLevel:"loose"', 'securityLevel:"strict"'),
)
fs.copyFileSync(
  'node_modules/markdown-it/dist/browser/markdown-it.umd.min.js',
  path.join(vendor, 'markdown-it.js'),
)
fs.copyFileSync(
  'node_modules/markdown-it/LICENSE',
  path.join(vendor, 'markdown-it.LICENSE'),
)

fs.copyFileSync(
  'node_modules/diff/dist/diff.min.js',
  path.join(vendor, 'diff.js'),
)
fs.copyFileSync('node_modules/diff/LICENSE', path.join(vendor, 'diff.LICENSE'))

// Bundle the font faces locally, retaining their unicode ranges and licenses.
const fontDir = path.join(vendor, 'fonts')
fs.mkdirSync(fontDir, { recursive: true })
const sheets = []
const fonts = []
for (const family of [
  'noto-sans-sc',
  'noto-serif-sc',
  'lxgw-wenkai',
  'inter',
  'lora',
  'jetbrains-mono',
  'fira-code',
  'source-code-pro',
]) {
  const fixed = family === 'lxgw-wenkai'
  const name = (fixed ? '@fontsource/' : '@fontsource-variable/') + family
  fonts.push(name)
  const dir = path.join('node_modules', name)
  fs.copyFileSync(
    path.join(dir, 'LICENSE'),
    path.join(fontDir, family + '.LICENSE'),
  )
  const css = fs
    .readFileSync(path.join(dir, fixed ? '500.css' : 'index.css'), 'utf8')
    .replace(/, url\([^)]*\.woff\) format\('woff'\)/g, '')
    .replace(/\.\/files\/([\w.-]+\.woff2)/g, (_, file) => {
      fs.copyFileSync(path.join(dir, 'files', file), path.join(fontDir, file))
      return './' + file
    })
  sheets.push(css)
}
fs.writeFileSync(path.join(fontDir, 'fonts.css'), sheets.join('\n'))
const result = require('esbuild').buildSync({
  metafile: packaging,
  entryPoints: ['src/source-entry.js'],
  bundle: true,
  format: 'iife',
  globalName: 'SourceEditor',
  outfile: path.join(vendor, 'source.js'),
  minify: true,
})
if (packaging) require('./licenses.cjs')(result.metafile, fonts)
