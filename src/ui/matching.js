// Shared by literal search and the cancellable regular-expression worker.
function escapeSearch(query) {
  return query.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')
}
function matchText(
  texts,
  { query, matchCase, wholeWord, regexp },
  limit = Infinity,
  packed = false,
) {
  const pattern = regexp ? query : escapeSearch(query)
  const re = new RegExp(pattern, matchCase ? 'gmu' : 'gimu')
  const segmenter =
    wholeWord && new Intl.Segmenter('zh', { granularity: 'word' })
  let matches = packed ? new Uint32Array(3072) : []
  let used = 0
  for (const [block, text] of texts.entries()) {
    let boundaries
    for (const match of text.matchAll(re)) {
      const from = match.index,
        to = from + match[0].length
      if (wholeWord) {
        if (!boundaries) {
          boundaries = new Set([text.length])
          for (const { index } of segmenter.segment(text)) boundaries.add(index)
        }
        if (!boundaries.has(from) || !boundaries.has(to)) continue
      }
      if (packed) {
        if (used === matches.length) {
          const next = new Uint32Array(used * 2)
          next.set(matches)
          matches = next
        }
        matches[used++] = block
        matches[used++] = from
        matches[used++] = to
        continue
      }
      matches.push({
        block,
        from,
        to,
        captures: regexp ? [...match] : null,
        groups: match.groups,
      })
      if (matches.length >= limit) return matches
    }
  }
  return packed ? matches.subarray(0, used) : matches
}
function expandReplacement(hit, str) {
  if (!hit.captures) return str
  return str.replace(/\$(\$|&|\d{1,2}|<[^>]+>)/g, (token, key) => {
    if (key === '$') return '$'
    if (key === '&') return hit.captures[0]
    if (key.startsWith('<')) return hit.groups?.[key.slice(1, -1)] ?? ''
    return Number(key) < hit.captures.length
      ? (hit.captures[Number(key)] ?? '')
      : token
  })
}
if (typeof module !== 'undefined' && module.exports)
  module.exports = { escapeSearch, matchText, expandReplacement }
else if (typeof document === 'undefined') {
  self.onmessage = ({ data }) => {
    try {
      if (data.options.regexp)
        self.postMessage({ matches: matchText(data.texts, data.options) })
      else {
        const offsets = matchText(data.texts, data.options, Infinity, true)
        self.postMessage({ offsets }, [offsets.buffer])
      }
    } catch {
      self.postMessage({ error: '正则有误' })
    }
  }
}
