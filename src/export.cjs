const fs = require('node:fs'),
  path = require('node:path'),
  { pathToFileURL } = require('node:url')
const { BrowserWindow, app, dialog, shell } = require('electron')
function mathStyle() {
  const dir = path.join(__dirname, 'vendor/vditor/dist/js/katex')
  return fs
    .readFileSync(path.join(dir, 'katex.min.css'), 'utf8')
    .replace(
      /url\(fonts\/([\w-]+\.woff2)\)[^}]+/g,
      (_, file) =>
        'url(data:font/woff2;base64,' +
        fs.readFileSync(path.join(dir, 'fonts', file)).toString('base64') +
        ') format("woff2")',
    )
}
const css =
  '*{box-sizing:border-box}body{color:#202631;background:white;font:16px/1.7 "Segoe UI","Microsoft YaHei",sans-serif;max-width:1000px;margin:auto;padding:36px;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}th,td{border:1px solid #c9d0da;padding:6px}th,pre{background:#f3f5f8}pre{white-space:pre-wrap;padding:14px;border-radius:8px}blockquote{border-left:4px solid #a2b3c8;padding-left:1em;color:#576270}h1,h2,h3{break-after:avoid}img,svg{max-width:100%}img,svg,tr,.katex-display{break-inside:avoid}a{color:#216bc0}.language-mermaid{text-align:center} @media print{body{padding:0;font-size:11pt}}'
module.exports = (win) => ({
  exportDoc: async (format, name, content) => {
    if (!['html', 'pdf', 'png', 'docx'].includes(format))
      throw Error('不支持的格式')
    const style =
      '<style>' +
      css +
      (content.includes('katex') ? mathStyle() : '') +
      '</style>'
    const html =
      '<!doctype html><html lang="zh"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; style-src \'unsafe-inline\'; base-uri \'none\';form-action \'none\'">' +
      style +
      '<body>' +
      content +
      '</body></html>'
    const result = await dialog.showSaveDialog(win, {
      defaultPath: path.parse(name).name + '.' + format,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    })
    if (result.canceled) return
    const dest = result.filePath
    const done = (message) => {
      shell.showItemInFolder(dest)
      return message
    }
    if (format === 'html') {
      await fs.promises.writeFile(dest, html)
      return done('已导出 HTML')
    }
    const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'ink-export-'))
    const doc = path.join(dir, 'preview.html')
    const view = new BrowserWindow({
      show: false,
      useContentSize: true,
      width: 1000,
      height: 800,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        backgroundThrottling: false,
      },
    })
    try {
      const wc = view.webContents
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      fs.writeFileSync(doc, html)
      await view.loadURL(pathToFileURL(doc).href)
      const height = await wc.executeJavaScript(
        'document.fonts.ready.then(()=>Math.ceil(document.body.getBoundingClientRect().height))',
      )
      if (format === 'docx') {
        const data = await require('./word.cjs')(view)
        await fs.promises.writeFile(dest, data)
        return done('已导出 Word')
      }
      if (format === 'pdf') {
        await fs.promises.writeFile(
          dest,
          await wc.printToPDF({ pageSize: 'A4', printBackground: true }),
        )
        return done('已导出 PDF')
      }
      const step = 4096,
        files = []
      for (let top = 0; top < height; top += step)
        files.push(
          top
            ? path.join(
                path.dirname(dest),
                path.parse(dest).name + '-' + (files.length + 1) + '.png',
              )
            : dest,
        )
      if (files.slice(1).some((f) => fs.existsSync(f)))
        throw Error('分图文件已存在，请换一个文件名')
      for (const [i, f] of files.entries()) {
        const h = Math.min(step, height - i * step)
        view.setContentSize(1000, Math.max(1, h))
        await wc.executeJavaScript(
          'new Promise(r=>{window.scrollTo(0,' +
            i * step +
            ');requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))})',
        )
        const img = await wc.capturePage({ x: 0, y: 0, width: 1000, height: h })
        if (img.isEmpty()) throw Error('生成图片失败')
        await fs.promises.writeFile(f, img.toPNG(), { flag: i ? 'wx' : 'w' })
      }
      return done('已导出 ' + files.length + ' 张 PNG')
    } finally {
      view.destroy()
      require('./unlink.cjs')(doc)
      fs.rmdirSync(dir)
    }
  },
})
