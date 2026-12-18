window.addEventListener(
  'message',
  async (e) => {
    if (e.source !== parent || typeof e.data !== 'string') return
    try {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
      })
      const { svg } = await mermaid.render('preview', e.data)
      document.body.innerHTML = svg
      for (const a of document.querySelectorAll('a'))
        a.replaceWith(...a.childNodes)
    } catch {
      document.body.textContent = '无法绘制图表，请检查 Mermaid 语法。'
    }
  },
  { once: true },
)
