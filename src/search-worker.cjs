const { parentPort, workerData: q } = require('node:worker_threads')
const fs = require('node:fs'),
  path = require('node:path'),
  ignore = require('ignore')
const { load, supported, looksText } = require('./files.cjs')
const { hash } = require('./versions.cjs')
const normalize = (s) => s.replace(/\r\n?/g, '\n')
const escape = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
const term = q.regex ? q.term : escape(q.term)
const re = new RegExp(
  q.word ? '(?<![\\p{L}\\p{N}_])(?:' + term + ')(?![\\p{L}\\p{N}_])' : term,
  q.case ? 'gu' : 'giu',
)
const masks = (q.filters || '')
  .split(/[,，]/)
  .map((s) => s.trim())
  .filter(Boolean)
  .map(
    (s) =>
      new RegExp(
        '^' + escape(s).replaceAll('\\*', '.*').replaceAll('\\?', '.') + '$',
        'i',
      ),
  )
const docs = new Map(q.docs.map((d) => [d.path.toLowerCase(), d]))
const found = []
let skipped = 0,
  count = 0
function visit(p, relative) {
  if (count >= 5000) return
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
    for (const c of q.term.toLowerCase()) {
      const i = s.indexOf(c, pos + 1)
      if (i < 0) return
      score += i - pos - 1
      pos = i
    }
    if (!doc) {
      try {
        if (!looksText(p)) return
      } catch {
        skipped++
        return
      }
    }
    found.push({
      path: p,
      relative,
      score:
        score - (path.basename(s).startsWith(q.term.toLowerCase()) ? 1000 : 0),
    })
    count++
    return
  }
  try {
    const file = doc && !doc.deferred ? doc : load(p)
    if (file.pages) {
      skipped++
      return
    }
    const text = normalize(file.text),
      matches = []
    let line = 1,
      last = 0
    for (const m of text.matchAll(re)) {
      const from = m.index,
        to = from + m[0].length
      line += text.slice(last, from).split('\n').length - 1
      last = from
      const insert = q.regex
        ? q.replace.replace(/\$(\$|&|\d{1,2}|<[^>]+>)/g, (token, n) =>
            n === '$'
              ? '$'
              : n === '&'
                ? m[0]
                : n.startsWith('<')
                  ? (m.groups?.[n.slice(1, -1)] ?? token)
                  : +n > 0 && +n < m.length
                    ? (m[+n] ?? '')
                    : token,
          )
        : q.replace
      matches.push({
        from,
        to,
        line,
        before: m[0],
        insert,
        context:
          text.slice(
            Math.max(text.lastIndexOf('\n', from - 1) + 1, from - 44),
            from,
          ) +
          m[0].slice(0, 180) +
          text.slice(to, to + 55).split('\n')[0],
      })
      if (++count >= 5000) break
    }
    if (matches.length)
      found.push({
        path: p,
        relative,
        hash: hash(file === doc ? text : file.bytes),
        open: file === doc,
        matches,
      })
  } catch {
    skipped++
  }
}
function walk(root, dir, parents) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    skipped++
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
    if (count >= 5000) break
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
if (q.quick) found.sort((a, b) => a.score - b.score)
parentPort.postMessage({ found, skipped, count })
