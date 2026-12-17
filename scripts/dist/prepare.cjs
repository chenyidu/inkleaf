const fs = require('fs')
fs.cpSync('node_modules/vditor/dist', 'src/vendor/vditor/dist', {
  recursive: true,
})
fs.copyFileSync(
  'node_modules/lucide/dist/umd/lucide.min.js',
  'src/vendor/lucide.js',
)

// Keep diagrams in strict mode, including when opening an untrusted document.
const bundle = 'src/vendor/vditor/dist/index.min.js'
const source = fs.readFileSync(bundle, 'utf8')
if (!source.includes('securityLevel:"loose"'))
  throw Error('Review Mermaid configuration after updating Vditor')
fs.writeFileSync(
  bundle,
  source.replace('securityLevel:"loose"', 'securityLevel:"strict"'),
)
fs.copyFileSync(
  'node_modules/markdown-it/dist/browser/markdown-it.umd.min.js',
  'src/vendor/markdown-it.js',
)
fs.copyFileSync(
  'node_modules/markdown-it/LICENSE',
  'src/vendor/markdown-it.LICENSE',
)

fs.copyFileSync('node_modules/diff/dist/diff.min.js', 'src/vendor/diff.js')
fs.copyFileSync('node_modules/diff/LICENSE', 'src/vendor/diff.LICENSE')

// Bundle the font faces locally, retaining their unicode ranges and licenses.
const path = require('node:path')
const fontDir = 'src/vendor/fonts'
fs.mkdirSync(fontDir, { recursive: true })
const sheets = []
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
  const dir = path.join(
    'node_modules',
    fixed ? '@fontsource' : '@fontsource-variable',
    family,
  )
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
require('esbuild').buildSync({
  entryPoints: ['src/source-entry.js'],
  bundle: true,
  format: 'iife',
  globalName: 'SourceEditor',
  outfile: 'src/vendor/source.js',
  minify: true,
})
