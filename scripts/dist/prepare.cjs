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
// Measure with the same bundled font used in the final SVG. Load only
// the subsets needed by this diagram before Mermaid calculates node boxes.
const config =
  'securityLevel:"loose",altFontFamily:"sans-serif",fontFamily:"sans-serif"'
const render = 'mermaid.render(n,e.textContent)'
if (
  !source.includes(config) ||
  !source.includes(render) ||
  !source.includes('I(t,e),t.previousElementSibling.setAttribute')
)
  throw Error('Review Mermaid configuration after updating Vditor')
const font = 'Noto Sans SC Variable, sans-serif'
const renderWithFont = async (id, text) => {
  try {
    await document.fonts.load('16px "Noto Sans SC Variable"', text)
  } catch {
    // Keep diagrams available with the fallback font if a font file is missing.
  }
  return mermaid.render(id, text)
}
fs.writeFileSync(
  bundle,
  source
    .replace(
      'I(t,e),t.previousElementSibling.setAttribute',
      'window.deferInkBlock(t,()=>I(t,e)),t.previousElementSibling.setAttribute',
    )
    .replace(
      config,
      'securityLevel:"strict",altFontFamily:"' +
        font +
        '",fontFamily:"' +
        font +
        '"',
    )
    .replace(render, '(' + renderWithFont.toString() + ')(n,e.textContent)'),
)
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
