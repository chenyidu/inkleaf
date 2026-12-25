const fs = require('node:fs')
const path = require('node:path')
const iconv = require('iconv-lite')

// Language detection never grants permission to launch a file.
const extensions = {
  md: ['md', 'markdown'],
  plain: ['txt', 'text'],
  log: ['log'],
  mdx: ['mdx'],
  yaml: ['yaml', 'yml'],
  json: ['json'],
  toml: ['toml'],
  xml: ['xml'],
  csv: ['csv'],
  tsv: ['tsv'],
  ini: ['ini', 'cfg', 'conf', 'properties', 'env'],
  javascript: ['js', 'cjs', 'mjs'],
  jsx: ['jsx'],
  typescript: ['ts', 'cts', 'mts'],
  tsx: ['tsx'],
  python: ['py', 'pyi'],
  c: ['c', 'h'],
  cpp: ['cc', 'cpp', 'cxx', 'hpp', 'hxx', 'hh'],
  java: ['java'],
  shell: ['sh', 'bash', 'zsh'],
  sql: ['sql'],
  html: ['html', 'htm'],
  css: ['css'],
  go: ['go'],
  rust: ['rs'],
}
const byExtension = new Map(
  Object.entries(extensions).flatMap(([key, list]) =>
    list.map((ext) => [ext, key === 'md' ? null : key]),
  ),
)
function language(p) {
  const ext = path.basename(p).toLowerCase().split('.').at(-1)
  return path.basename(p).includes('.') && byExtension.has(ext)
    ? byExtension.get(ext)
    : 'plain'
}
const attachments =
  /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|png|jpe?g|bmp|gif|webp|avif|ico|tiff?|mp[34]|wav|webm|flac|avi|mov|mkv|zip|7z|rar|tar|gz|bz2|xz)$/i
const programs =
  /\.(exe|com|dll|sys|scr|msi|msp|msix|lnk|pif|cpl|jar|url|appref-ms|application|iso|chm|hta|scf|library-ms|search-ms)$/i
function fileKind(p) {
  if (programs.test(p)) return 'reveal'
  if (attachments.test(p)) return 'external'
  return 'text'
}
const supported = (p) => typeof p === 'string' && !!p && fileKind(p) === 'text'
const filters = [
  { name: '所有文件', extensions: ['*'] },
  { name: 'Markdown', extensions: extensions.md },
  {
    name: '文本、配置与代码',
    extensions: Object.values(extensions).slice(1).flat(),
  },
]
function binaryHeader(bytes) {
  const prefix = bytes.subarray(0, 8).toString('hex')
  return /^(89504e470d0a1a0a|ffd8ff|504b0304|504b0506|255044462d|7f454c46|d0cf11e0a1b11ae1|1f8b08|377abcaf271c|526172211a07|53514c6974652066|0061736d)/.test(
    prefix,
  )
}
function binaryError() {
  return Object.assign(Error('包含二进制数据，已停止打开'), { code: 'BINARY' })
}
// Only sample matching candidates for quick open. Full search uses load().
function looksText(p) {
  const fd = fs.openSync(p, 'r')
  try {
    const head = Buffer.alloc(4096)
    const bytes = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0))
    if (binaryHeader(bytes)) return false
    const meta = detect(bytes, true)
    return (
      meta.bom === 2 ||
      !/[\0-\x08\x0e-\x1a\x1c-\x1f]/.test(bytes.toString('latin1'))
    )
  } finally {
    fs.closeSync(fd)
  }
}

const utf8 = new TextDecoder('utf8', { fatal: true, ignoreBOM: true })
function detect(bytes, partial = false) {
  if (bytes[0] === 255 && bytes[1] === 254)
    return { encoding: 'UTF-16LE', bom: 2 }
  if (bytes[0] === 254 && bytes[1] === 255)
    return { encoding: 'UTF-16BE', bom: 2 }
  if (bytes.subarray(0, 3).equals(Buffer.from([239, 187, 191])))
    return { encoding: 'UTF-8', bom: 3 }
  if (!partial) {
    try {
      utf8.decode(bytes)
    } catch {
      const text = iconv.decode(bytes, 'gb18030', { stripBOM: false })
      if (
        !text.includes('\uFFFD') &&
        iconv.encode(text, 'gb18030').equals(bytes)
      )
        return { encoding: 'GB18030', bom: 0 }
      throw Object.assign(Error('无法无损识别编码，请指定字符集'), {
        code: 'AMBIGUOUS_ENCODING',
      })
    }
  }
  return { encoding: 'UTF-8', bom: 0 }
}
function decode(bytes, encoding) {
  const text =
    encoding === 'GB18030'
      ? iconv.decode(bytes, encoding, { stripBOM: false })
      : new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(
          bytes,
        )
  if (/[\0-\x08\x0e-\x1a\x1c-\x1f]/.test(text)) throw binaryError()
  return text
}
function lineStyle(text) {
  const types = new Set()
  for (const m of text.matchAll(/\r\n?|\n/g)) {
    types.add(m[0])
    if (types.size > 1) return '混合换行'
  }
  return { '\n': 'LF', '\r': 'CR', '\r\n': 'CRLF' }[[...types][0]] || 'LF'
}
// Keep original separators on unchanged lines, including the suffix after insertions.
function restoreLines(text, original) {
  const first = original.match(/\r\n?|\n/)?.[0] || '\n'
  if (lineStyle(original) !== '混合换行') return text.replaceAll('\n', first)
  const old = original.split(/\r\n?|\n/),
    lines = text.split('\n'),
    ends = original.match(/\r\n?|\n/g)
  if (lines.length === old.length && lines.every((s, i) => s === old[i]))
    return original
  // Align unchanged runs. Pair modified lines within each gap in order.
  const parts = require('./vendor/diff.js').diffArrays(old, lines, {
    maxEditLength: 2048,
    timeout: 150,
  })
  if (!parts) throw Error('混合换行变更过多，请明确选择换行符再保存')
  const mapped = []
  let from = 0
  function gap(n, m) {
    for (let i = 0; i < m; i++) mapped.push(i < n ? ends[from + i] : undefined)
    from += n
  }
  let removed = 0,
    added = 0
  for (const part of parts) {
    if (part.removed) removed += part.count
    else if (part.added) added += part.count
    else {
      gap(removed, added)
      removed = added = 0
      gap(part.count, part.count)
    }
  }
  gap(removed, added)
  return lines
    .map((line, i) => line + (i === lines.length - 1 ? '' : mapped[i] || first))
    .join('')
}
const encodings = new Map([
  ['UTF-8', ['UTF-8', []]],
  ['UTF-8 BOM', ['UTF-8', [0xef, 0xbb, 0xbf]]],
  ['UTF-16LE', ['UTF-16LE', [0xff, 0xfe]]],
  ['UTF-16BE', ['UTF-16BE', [0xfe, 0xff]]],
  ['GB18030', ['GB18030', []]],
])
function encode(text, old, targetEol, targetEncoding) {
  const endings = { LF: '\n', CRLF: '\r\n', CR: '\r' }
  if (targetEol != null && !Object.hasOwn(endings, targetEol))
    throw Error('不支持的换行符')
  const label =
    targetEncoding ?? (old?.bom === 3 ? 'UTF-8 BOM' : old?.encoding || 'UTF-8')
  if (!encodings.has(label)) throw Error('不支持的字符集')
  const [encoding, prefix] = encodings.get(label)
  const normalized = text.replace(/\r\n?/g, '\n')
  const preferredEol = targetEol || old?.preferredEol
  const value = preferredEol
    ? normalized.replaceAll('\n', endings[preferredEol])
    : restoreLines(normalized, old?.text || '')
  const data = iconv.encode(value, encoding)
  if (decode(data, encoding) !== value)
    throw Error('当前编码无法无损保存这些字符')
  const bom = targetEncoding || !old ? prefix.length : old.bom
  const bytes = bom ? Buffer.concat([Buffer.from(prefix), data]) : data
  // The new file must survive the same detection used when it is reopened.
  if (
    !prefix.length &&
    (targetEncoding || (!old?.override && !old?.bytes?.equals(bytes)))
  ) {
    const detected = detect(bytes)
    if (
      detected.bom ||
      (detected.encoding !== encoding &&
        decode(bytes, detected.encoding) !== value)
    )
      throw Error('重新打开时可能误判字符集，请选择 UTF-8 BOM')
  }
  return {
    encoding,
    bom,
    bytes,
    text: value,
    preferredEol,
    override: targetEncoding ? undefined : old?.override,
  }
}
const pageSize = 256 * 1024
// Both adjacent pages compute the same boundary. Never cut a UTF-8 code point,
// a UTF-16 surrogate pair or a CRLF pair.
function readPage(p, file, index) {
  if (!Number.isInteger(index) || index < 0 || index >= file.pages)
    throw Error('无效页码')
  const fd = fs.openSync(p, 'r')
  try {
    const stat = fs.fstatSync(fd)
    if (stat.size !== file.size || stat.mtimeMs !== file.mtime)
      throw Error('文件已变化，等待刷新后请重试')
    return decodePage(file, index, (buffer, offset) =>
      fs.readSync(fd, buffer, 0, buffer.length, offset),
    )
  } finally {
    fs.closeSync(fd)
  }
}
function decodePage(file, index, read) {
  function boundary(n) {
    if (!n) return file.bom
    if (n === file.pages) return file.size
    const pos = n * pageSize,
      b = Buffer.alloc(8)
    const length = read(b, pos - 4)
    if (file.encoding === 'UTF-8') {
      let i = 4
      while (i > 0 && (b[i] & 192) === 128) i--
      if (b[i] === 10 && b[i - 1] === 13) i--
      return pos + i - 4
    }
    if (length < 6) throw Error('UTF-16 文件不完整')
    const word = (i) =>
      file.encoding === 'UTF-16LE' ? b.readUInt16LE(i) : b.readUInt16BE(i)
    return (word(4) & 0xfc00) === 0xdc00 || (word(4) === 10 && word(2) === 13)
      ? pos - 2
      : pos
  }
  const start = boundary(index),
    bytes = Buffer.alloc(boundary(index + 1) - start)
  if (read(bytes, start) !== bytes.length) throw Error('文件读取不完整')
  return decode(bytes, file.encoding)
}
function decodeHistory(bytes, page) {
  if (page == null) {
    const meta = detect(bytes)
    return decode(bytes.subarray(meta.bom), meta.encoding)
  }
  const file = {
    ...detect(bytes, true),
    size: bytes.length,
    pages: Math.ceil(bytes.length / pageSize),
  }
  if (page >= file.pages) return ''
  return decodePage(file, page, (buffer, offset) =>
    bytes.copy(buffer, 0, offset, offset + buffer.length),
  )
}
function load(p, index = 0, previousBytes, override) {
  if (!supported(p)) throw Error('不支持此文件类型')
  const stat = fs.statSync(p)
  if (!stat.isFile()) throw Error('请选择普通文件')
  if (stat.size > 8 * 1024 * 1024) {
    if (override) throw Error('分页文件只支持 UTF-8 或带 BOM 的 UTF-16')
    const header = Buffer.alloc(8),
      fd = fs.openSync(p, 'r')
    try {
      fs.readSync(fd, header, 0, header.length, 0)
      if (binaryHeader(header)) throw binaryError()
    } finally {
      fs.closeSync(fd)
    }
    const file = {
      ...detect(header, true),
      pages: Math.ceil(stat.size / pageSize),
      size: stat.size,
      mtime: stat.mtimeMs,
    }
    const page =
      Number.isInteger(index) && index >= 0 && index < file.pages ? index : 0
    return { ...file, page, text: readPage(p, file, page) }
  }
  const bytes = fs.readFileSync(p)
  if (previousBytes?.equals(bytes)) return
  if (binaryHeader(bytes)) throw binaryError()
  if (!override && !detect(bytes, true).bom && bytes.includes(0)) {
    // A regular pattern of zero bytes may be UTF-16 without a BOM.
    // Require explicit confirmation and never include it in batch writes.
    const sample = bytes.subarray(0, 4096)
    if (bytes.length % 2 === 0 && sample.length >= 4) {
      const zeroes = [0, 0]
      for (let i = 0; i < sample.length; i++)
        if (sample[i] === 0) zeroes[i % 2]++
      if (!Math.min(...zeroes) && Math.max(...zeroes) >= sample.length / 4)
        throw Object.assign(Error('请确认无 BOM 的 UTF-16 编码'), {
          code: 'AMBIGUOUS_ENCODING',
        })
    }
    throw binaryError()
  }
  const meta = detect(bytes, !!override)
  if (override) {
    if (!encodings.has(override) || override === 'UTF-8 BOM')
      throw Error('不支持的字符集')
    if (meta.bom && meta.encoding !== override)
      throw Error(
        '文件头标明编码为 ' +
          meta.encoding +
          '，无法按 ' +
          override +
          ' 读取。如需转码，请在编辑模式下选择「字符集 → 更多操作… → 保存为此字符集」。',
      )
    meta.encoding = meta.override = override
  }
  const data = bytes.subarray(meta.bom)
  const text = decode(data, meta.encoding)
  if (override && !iconv.encode(text, meta.encoding).equals(data))
    throw Error('无法用所选字符集无损打开文件')
  return { ...meta, bytes, text }
}
module.exports = {
  fileKind,
  looksText,
  language,
  supported,
  filters,
  load,
  encode,
  lineStyle,
  readPage,
  decodeHistory,
}
