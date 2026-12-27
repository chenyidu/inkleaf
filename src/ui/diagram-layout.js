// Give generated marker and shape IDs a private prefix. The same diagram
// can be mounted several times, including from the memory cache.
function scopeIds(svg, prefix) {
  const tmp = document.createElement('template')
  tmp.innerHTML = svg
  const names = new Map()
  for (const node of tmp.content.querySelectorAll('[id]')) {
    if (node.id.startsWith(prefix)) continue
    const id = prefix + '-' + node.id
    names.set(node.id, id)
    node.id = id
  }
  if (!names.size) return svg
  for (const node of tmp.content.querySelectorAll('*')) {
    for (const attr of node.attributes) {
      const value = attr.value
      if (value.includes('url(#')) {
        attr.value = value.replace(/url\(#([^)]+)\)/g, (all, id) =>
          names.has(id) ? 'url(#' + names.get(id) + ')' : all,
        )
      } else if (attr.localName === 'href' && value.startsWith('#')) {
        const id = names.get(value.slice(1))
        if (id) attr.value = '#' + id
      } else if (['aria-labelledby', 'aria-describedby'].includes(attr.name)) {
        attr.value = value
          .split(' ')
          .map((s) => names.get(s) || s)
          .join(' ')
      }
    }
  }
  return tmp.innerHTML
}
function loadDiagramFont(text) {
  return document.fonts
    .load('16px "Noto Sans SC Variable"', text)
    .catch(() => {})
}
onDiagram(async ({ text, dark }) => {
  const font = 'Noto Sans SC Variable, sans-serif'
  await loadDiagramFont(text)
  mermaid.initialize({
    securityLevel: 'strict',
    startOnLoad: false,
    fontFamily: font,
    altFontFamily: font,
    theme: dark ? 'dark' : 'default',
    flowchart: { htmlLabels: true, useMaxWidth: true },
    sequence: {
      useMaxWidth: true,
      diagramMarginX: 8,
      diagramMarginY: 8,
      boxMargin: 8,
      showSequenceNumbers: true,
    },
    gantt: { leftPadding: 75, rightPadding: 20 },
  })
  try {
    const id = 'mermaid-ink-' + crypto.randomUUID()
    const result = await mermaid.render(id, text)
    return scopeIds(result.svg, id)
  } finally {
    document.body.replaceChildren()
  }
}, loadDiagramFont)
