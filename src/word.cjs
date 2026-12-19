const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  ImageRun,
  ExternalHyperlink,
} = require('docx')

// Runs in the isolated, offline export view. Only visual elements are rasterized.
async function readBlocks() {
  await Promise.all(
    [...document.images].map((img) => img.decode().catch(() => {})),
  )
  await document.fonts.ready
  const output = []
  function inline(n, style = {}) {
    if (n.nodeType === 3) return [{ ...style, text: n.data }]
    if (n.nodeType !== 1) return []
    const tag = n.tagName.toLowerCase()
    if (n.matches('img, svg, .katex-display, .katex')) {
      if (tag === 'img' && !n.naturalWidth)
        return [{ text: n.alt || '图片加载失败' }]
      const { x, y, width, height } = n.getBoundingClientRect()
      return width && height ? [{ rect: { x, y, width, height } }] : []
    }
    if (tag === 'br') return [{ break: 1 }]
    const next = { ...style }
    if (tag === 'strong' || tag === 'b') next.bold = true
    if (tag === 'em' || tag === 'i') next.italics = true
    if (tag === 'del' || tag === 's') next.strike = true
    if (tag === 'code') next.font = 'Consolas'
    if (tag === 'a' && /^(https?:|mailto:)/i.test(n.href)) next.link = n.href
    return [...n.childNodes].flatMap((child) => inline(child, next))
  }
  function walk(root, level = 0) {
    let line = []
    function flush() {
      if (line.some((r) => !r.text || r.text.trim()))
        output.push({ runs: line, level })
      line = []
    }
    for (const n of root.childNodes) {
      if (n.nodeType !== 1) {
        line.push(...inline(n))
        continue
      }
      const tag = n.tagName.toLowerCase()
      if (!/^(h[1-6]|p|pre|blockquote|div|ul|ol|table|hr)$/.test(tag)) {
        line.push(...inline(n))
        continue
      }
      flush()
      if (tag === 'table')
        output.push({
          rows: [...n.rows].map((row) =>
            [...row.cells].map((c) => inline(c, { bold: c.tagName === 'TH' })),
          ),
        })
      else if (tag === 'ul' || tag === 'ol') {
        let number = n.start || 1
        for (const item of n.children) {
          const index = output.length
          walk(item, level + 1)
          const prefix = { text: tag === 'ol' ? number++ + '. ' : '• ' }
          if (output[index]?.runs) output[index].runs.unshift(prefix)
          else output.splice(index, 0, { runs: [prefix], level: level + 1 })
        }
      } else if (tag === 'pre') {
        for (const text of n.textContent.split('\n'))
          output.push({
            runs: [{ text, font: 'Consolas', size: 19 }],
            level,
            code: true,
          })
      } else if (
        tag === 'blockquote' ||
        (tag === 'div' &&
          !n.matches('.language-mermaid,.language-math,.katex-display'))
      )
        walk(n, level + Number(tag === 'blockquote'))
      else if (tag === 'hr') output.push({ runs: [{ text: '────────' }] })
      else
        output.push({
          runs: inline(n),
          level,
          heading: /^h[1-6]$/.test(tag) ? tag[1] : null,
        })
    }
    flush()
  }
  walk(document.body)
  return output
}
module.exports = async (view) => {
  const wc = view.webContents
  const blocks = await wc.executeJavaScript('(' + readBlocks.toString() + ')()')
  const children = []
  async function runs(items, maxWidth = 598) {
    const result = []
    for (const { rect, link, ...style } of items) {
      if (rect) {
        const x = Math.max(0, Math.floor(rect.x)),
          y = Math.max(0, Math.floor(rect.y))
        const width = Math.min(1000 - x, Math.ceil(rect.width) + 1),
          height = Math.ceil(rect.height) + 1
        if (width <= 0 || height > 12000)
          throw Error('图表尺寸超出 Word 导出范围，请缩小后重试')
        if (height > view.getContentSize()[1]) view.setContentSize(1000, height)
        const top = await wc.executeJavaScript(
          'new Promise(resolve=>{scrollTo(0,' +
            y +
            '); requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(Math.round(scrollY))))})',
        )
        const image = await wc.capturePage({ x, y: y - top, width, height })
        if (image.isEmpty()) throw Error('无法导出图表')
        const ratio = Math.min(1, maxWidth / width, 850 / height)
        result.push(
          new ImageRun({
            type: 'png',
            data: image.toPNG(),
            transformation: { width: width * ratio, height: height * ratio },
          }),
        )
      } else if (link)
        result.push(
          new ExternalHyperlink({
            link,
            children: [new TextRun({ ...style, style: 'Hyperlink' })],
          }),
        )
      else result.push(new TextRun(style))
    }
    return result
  }
  for (const block of blocks) {
    if (block.rows?.length) {
      const rows = []
      for (const row of block.rows) {
        const cells = []
        for (const cell of row)
          cells.push(
            new TableCell({
              children: [
                new Paragraph({ children: await runs(cell, 555 / row.length) }),
              ],
            }),
          )
        rows.push(new TableRow({ children: cells }))
      }
      children.push(
        new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }),
        new Paragraph(''),
      )
    } else if (block.runs)
      children.push(
        new Paragraph({
          children: await runs(block.runs),
          heading: block.heading
            ? HeadingLevel['HEADING_' + block.heading]
            : undefined,
          indent: { left: (block.level || 0) * 320 },
          spacing: { after: block.code ? 0 : 140 },
          ...(block.code ? { shading: { fill: 'F3F5F8' } } : {}),
        }),
      )
  }
  return Packer.toBuffer(
    new Document({ creator: 'InkLeaf', sections: [{ children }] }),
  )
}
