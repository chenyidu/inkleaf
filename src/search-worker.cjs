const { parentPort, workerData: q } = require('node:worker_threads')
const fs = require('node:fs'),
  path = require('node:path'),
  ignore = require('ignore')
const { load, supported, looksText } = require('./files.cjs')
const { hash, identity } = require('./versions.cjs')
const {
  escapeSearch,
  matchText,
  expandReplacement,
} = require('./ui/matching.js')
const options = {
  query: q.term,
  matchCase: q.case,
  wholeWord: q.word,
  regexp: q.regex,
}
if (!q.quick) matchText([], options)
const masks = (q.filters || '')
  .split(/[,，]/)
  .map((s) => s.trim())
  .filter(Boolean)
  .map(
    (s) =>
      new RegExp(
        '^' +
          escapeSearch(s).replaceAll('\\*', '.*').replaceAll('\\?', '.') +
          '$',
        'i',
      ),
  )
const docs = new Map(q.docs.map((d) => [d.path.toLowerCase(), d]))
const found = [],
  skippedFiles = []
function skip(file, reason) {
  skipped++
  if (!q.quick && skippedFiles.length < 200) skippedFiles.push({ file, reason })
}
let skipped = 0,
  count = 0
// A bounded max-heap keeps the best names even when an exact match comes last.
const needle = q.term.toLowerCase()
const full = () => count >= 5000 && (!q.quick || !needle)
let sequence = 0
const rank = (a, b) => a.score - b.score || a.order - b.order
function offer(candidate) {
  if (found.length < 5000) {
    let i = found.length
    while (i > 0 && rank(found[(i - 1) >> 1], candidate) < 0) {
      found[i] = found[(i - 1) >> 1]
      i = (i - 1) >> 1
    }
    found[i] = candidate
  } else {
    let i = 0
    while (i * 2 + 1 < found.length) {
      let k = i * 2 + 1
      if (k + 1 < found.length && rank(found[k + 1], found[k]) > 0) k++
      if (rank(candidate, found[k]) >= 0) break
      found[i] = found[k]
      i = k
    }
    found[i] = candidate
  }
}
function visit(p, relative) {
  if (full()) return
  const doc = docs.get(p.toLowerCase())
  if (
    masks.length &&
    !masks.some((m) => m.test(path.basename(p)) || m.test(relative))
  )
    return
  if (q.quick) {
    let pos = -1,
      score = 0
    const s = relative.toLowerCase()
    for (const c of needle) {
      const i = s.indexOf(c, pos + 1)
      if (i < 0) return
      score += i - pos - 1
      pos = i
    }
    const name = path.basename(s)
    const candidate = {
      path: p,
      relative,
      order: sequence++,
      score:
        name === needle || s === needle
          ? -Infinity
          : score - (name.startsWith(needle) ? 1000 : 0),
    }
    if (found.length >= 5000 && rank(candidate, found[0]) >= 0) return
    if (!doc) {
      try {
        if (!looksText(p)) return
      } catch {
        skipped++
        return
      }
    }
    offer(candidate)
    count = found.length
    return
  }
  try {
    const disk = !doc || doc.deferred
    const physical = disk ? identity(p) : undefined
    const file = disk ? load(p) : doc
    if (disk && (!physical || identity(p) !== physical))
      throw Error('读取时文件已变化')
    if (file.pages) {
      skip(relative, '超大文件分页只读')
      return
    }
    const text = file.text.replace(/\r\n?/g, '\n'),
      matches = []
    let line = 1,
      last = 0
    for (const m of matchText([text], options, 5000 - count)) {
      const { from, to } = m
      const before = text.slice(from, to)
      line += text.slice(last, from).split('\n').length - 1
      last = from
      const insert = expandReplacement(m, q.replace ?? '')
      matches.push({
        from,
        to,
        line,
        before,
        insert,
        context:
          text.slice(
            Math.max(text.lastIndexOf('\n', from - 1) + 1, from - 44),
            from,
          ) +
          before.slice(0, 180) +
          text.slice(to, to + 55).split('\n')[0],
      })
      if (++count >= 5000) break
    }
    if (matches.length)
      found.push({
        path: p,
        relative,
        identity: physical,
        hash: hash(file === doc ? text : file.bytes),
        open: file === doc,
        matches,
      })
  } catch (e) {
    skip(
      relative,
      e.code === 'BINARY'
        ? '非文本文件'
        : e.code === 'AMBIGUOUS_ENCODING'
          ? '需确认编码'
          : e.code || e.message,
    )
  }
}
function walk(root, dir, parents) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (e) {
    skip(dir, e.code || '目录不可读')
    return
  }
  const rule = ignore()
  try {
    const file = path.join(dir, '.gitignore')
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isFile())
      rule.add(fs.readFileSync(file, 'utf8'))
  } catch {}
  const rules = [...parents, [dir, rule]]
  for (const e of entries) {
    if (full()) break
    if (e.isSymbolicLink() || ['.git', 'node_modules', 'dist'].includes(e.name))
      continue
    const p = path.join(dir, e.name),
      folder = e.isDirectory()
    if (
      rules.some(([base, r]) =>
        r.ignores(
          path.relative(base, p).replaceAll('\\', '/') + (folder ? '/' : ''),
        ),
      )
    )
      continue
    if (folder) walk(root, p, rules)
    else if (e.isFile() && supported(p)) visit(p, path.relative(root, p))
  }
}
if (q.root) walk(q.root, q.root, [[q.root, ignore().add(q.ignore || '')]])
else for (const d of q.docs) visit(d.path, d.label)
if (q.quick) found.sort(rank)
parentPort.postMessage({ found, skipped, skippedFiles, count })
