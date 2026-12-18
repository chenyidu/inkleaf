// Prototype boundary. Never read user paths or claim a successful disk write.
;(() => {
  const invoke = async (cmd, params) => {
    try {
      return await window.__TAURI_INTERNALS__.invoke(cmd, params)
    } catch (e) {
      throw Error(String(e))
    }
  }
  const sample = [
    '# InkLeaf · WebView2 验证文档',
    '',
    '原型只编辑内存中的副本。试试 **即时编辑**、分屏、源码和阅读。',
    '',
    '## 兼容性',
    '',
    '| 组件 | 目标 |',
    '|---|---|',
    '| Vditor | 中文编辑 |',
    '| CodeMirror | 源码编辑 |',
    '',
    '$$',
    'E = mc^2',
    '$$',
    '',
    '```mermaid',
    'flowchart LR',
    'A[编写文档] --> B[图表与公式] --> C[导出 PDF]',
    '```',
    '',
    '```js',
    'const greeting = "InkLeaf";',
    '```',
    '',
  ].join('\n')
  let pdfBusy = false
  async function print(html) {
    if (pdfBusy) throw Error('正在导出')
    pdfBusy = true
    const paper = document.createElement('article')
    paper.id = 'labPaper'
    try {
      paper.innerHTML = html
      document.body.append(paper)
      await Promise.all(
        [...paper.querySelectorAll('img')].map((n) => n.decode()),
      )
      await document.fonts.ready
      const path = await invoke('pdf')
      window.labResult = path
      return '已导出 ' + path
    } finally {
      paper.remove()
      pdfBusy = false
    }
  }
  let serial = Promise.resolve()
  function enqueue(fn) {
    const result = serial.then(fn)
    serial = result.catch(() => {})
    return result
  }
  const noop = () => {}
  window.desktop = {
    onInvisibles: noop,
    onFull: noop,
    onChange: noop,
    onOpen: noop,
    onUpdate: noop,
    onQuit: noop,
    onAI: noop,
    path: () => '',
    call: async (key, ...args) => {
      switch (key) {
        case 'init':
          return {
            data: {
              cfg: { auto: false, restore: false, aiProvider: 'mock-yuanbao' },
              drafts: [{ name: 'WebView2 验证.md', text: sample }],
            },
            paths: [],
          }
        case 'recoveries':
        case 'aiNotes':
        case 'list':
        case 'choose':
          return []
        case 'updateSettings':
          return { version: '0.1.0', phase: 'disabled' }
        case 'aiInfo':
          return { profiles: [], local: false }
        case 'aiWeb':
          return enqueue(() =>
            invoke('panel', { site: args[0] ?? null, bounds: args[1] ?? null }),
          )
        case 'aiFill':
          return enqueue(() =>
            invoke('compose', {
              site: args[0],
              text: args[1],
              submit: args[2],
            }),
          )
        case 'exportDoc':
          if (args[0] === 'pdf') return print(args[2])
          break
        case 'persist':
        case 'recovery':
        case 'snapshot':
        case 'release':
        case 'action':
          return
        case 'save':
          notice('原型仅保留内存副本，请勿编辑重要文档')
          return
        case 'confirm':
          return 'cancel'
      }
      throw Error('本原型暂未接入 ' + key)
    },
  }
  window.addEventListener('DOMContentLoaded', () => {
    for (const o of document.querySelectorAll('#aiProvider option'))
      if (['deepseek', 'doubao', 'api'].includes(o.value)) o.remove()
    const pdf = document.createElement('button')
    pdf.id = 'labPdf'
    pdf.textContent = '导出 PDF'
    document.querySelector('#aiToggle').before(pdf)
    pdf.onclick = async () => {
      if (!hasDocument(current)) return
      pdf.disabled = true
      try {
        const t = current
        notice(await print(await publishDocument.render(t, documentValue(t))))
      } catch (e) {
        notice(e)
      } finally {
        pdf.disabled = false
      }
    }
    const file = document.createElement('input')
    file.type = 'file'
    file.accept = '.md,.markdown,.txt,.yaml,.yml,.json'
    file.onchange = async () => {
      const f = file.files[0]
      if (!f) return
      const ext = f.name.split('.').at(-1).toLowerCase()
      await create({
        name: f.name,
        text: await f.text(),
        language: { txt: 'plain', json: 'json', yaml: 'yaml', yml: 'yaml' }[
          ext
        ],
      })
      file.value = ''
    }
    document.querySelector('#open').onclick = document.querySelector(
      '#browse',
    ).onclick = () => file.click()
    const badge = document.querySelector('header b')
    badge.textContent = 'LAB'
    badge.title = '测试副本 · 不保存文件，关闭窗口后编辑丢失'
    badge.style.width = '36px'
    const provider = document.querySelector('#aiProvider')
    const explain = () => {
      document.querySelector('#aiPrompt').placeholder =
        provider.value.startsWith('mock-')
          ? '输入问题或 @ 指令，发送至本地模拟页'
          : '真实网页仅填入固定测试文字，不会发送'
    }
    provider.addEventListener('change', explain)
    explain()
  })
})()
