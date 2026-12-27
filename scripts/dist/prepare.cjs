require('../dev-temp.cjs')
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

for (const file of [
  'xterm/lib/xterm.js',
  'xterm/css/xterm.css',
  'addon-fit/lib/addon-fit.js',
])
  fs.copyFileSync(
    path.join('node_modules/@xterm', file),
    path.join(vendor, path.basename(file)),
  )
const bundle = path.join(vendor, 'vditor/dist/index.min.js')
const source = fs.readFileSync(bundle, 'utf8')
// Route both initial previews and Vditor's incremental edits to the same
// scheduler. Never load Mermaid or measure its SVG in the editor document.
const adapter =
  /var c=o\.mermaidRenderAdapter\.getElements\(e\);[\s\S]*?(?=}},\d+:\(e,t,n\)=>)/
const original = source.match(adapter)?.[0]
if (
  !original?.includes('mermaid.render(n,e.textContent)') ||
  !original.endsWith('))') ||
  !source.includes('I(t,e),t.previousElementSibling.setAttribute')
)
  throw Error('Review Mermaid adapter after updating Vditor')
// InkLeaf controls both paddings in style.css. Vditor measures a full
// document twice to compute inline paddings overridden by !important.
const padding =
  /Z=function\(e\)\{var t=window.innerWidth<=i\.g\.MOBILE_WIDTH[\s\S]*?\},J=function/
const layout = source.match(padding)?.[0]
if (
  !layout?.includes('e.toolbar.element.style.paddingLeft') ||
  layout.length > 1050
)
  throw Error('Review Vditor padding calculation')
const patched = source
  .replace(padding, 'Z=function(){},J=function')
  .replace(
    'I(t,e),t.previousElementSibling.setAttribute',
    'window.deferInkBlock(t,()=>I(t,e)),t.previousElementSibling.setAttribute',
  )
  .replace(
    adapter,
    'return window.inkDiagrams.render(o.mermaidRenderAdapter.getElements(e),n==="dark")',
  )
if (
  patched.includes('mermaid.render(') ||
  patched.includes('vditorMermaidScript')
)
  throw Error('Unexpected Mermaid entry in Vditor')
fs.writeFileSync(bundle, patched)

// Sequence notes spanning actors have a fixed width. Wrap before Mermaid
// measures their height and positions the following messages.
const drawNoteText = (group, style, draw) => {
  const rows = draw(group, { ...style })
  const width = style.width - 2 * style.textMargin
  if (!(width > 0) || rows.every((row) => row.node().getBBox().width <= width))
    return rows

  const words = new Intl.Segmenter('zh', { granularity: 'word' })
  const chars = new Intl.Segmenter('zh', { granularity: 'grapheme' })
  const lines = []
  for (const row of rows) {
    const node = row.node()
    const text = node.textContent
    if (node.getBBox().width <= width) {
      lines.push(text)
      continue
    }
    // Measure against the actual SVG font, including fallback glyphs.
    let line = ''
    const fits = (value) => {
      node.textContent = value
      return node.getComputedTextLength() <= width
    }
    const append = (part, canSplit) => {
      if (fits(line + part)) {
        line += part
      } else if (canSplit && !fits(part)) {
        for (const char of chars.segment(part)) append(char.segment, false)
      } else {
        if (line) lines.push(line)
        line = part
      }
    }
    for (const word of words.segment(text)) append(word.segment, true)
    lines.push(line)
  }
  for (const row of rows) row.remove()
  return draw(group, { ...style, text: lines.join('<br/>') })
}
const mermaid = path.join(vendor, 'vditor/dist/js/mermaid/mermaid.min.js')
const code = fs.readFileSync(mermaid, 'utf8')
const noteCall = 'ni(s.text)?await Vw(i,s):E0(i,s)'
if (code.split(noteCall).length !== 2)
  throw Error('Review sequence note layout after updating Mermaid')
fs.writeFileSync(
  mermaid,
  code.replace(
    noteCall,
    () => 'ni(s.text)?await Vw(i,s):(' + drawNoteText.toString() + ')(i,s,E0)',
  ),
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
