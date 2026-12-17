// Shared by literal search and the cancellable regular-expression worker.
function matchText(texts, { query, matchCase, wholeWord, regexp }) {
  const pattern = regexp ? query : query.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')
  const re = new RegExp(pattern, matchCase ? 'gmu' : 'gimu')
  const segmenter =
    wholeWord && new Intl.Segmenter('zh', { granularity: 'word' })
  const matches = []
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
      matches.push({
        block,
        from,
        to,
        captures: regexp ? [...match] : null,
        groups: match.groups,
      })
    }
  }
  return matches
}
if (typeof document === 'undefined') {
  self.onmessage = ({ data }) => {
    try {
      self.postMessage({ matches: matchText(data.texts, data.options) })
    } catch {
      self.postMessage({ error: '正则有误' })
    }
  }
}
