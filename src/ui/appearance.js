// Background, panels, chrome, foreground, secondary text, borders, accent, selection.
const palettes = {
  浅色: [
    '#ffffff',
    '#f8f9fb',
    '#f1f2f5',
    '#252b35',
    '#626b78',
    '#e1e4e9',
    '#2864df',
    '#e8f0ff',
  ],
  暖纸: [
    '#fcf6e8',
    '#f6efdf',
    '#eee4cf',
    '#433727',
    '#76664d',
    '#e0d4bc',
    '#985223',
    '#f5dfc4',
  ],
  青瓷: [
    '#f1f8f4',
    '#e9f3ed',
    '#dfece5',
    '#243d34',
    '#506e60',
    '#cbded3',
    '#116a57',
    '#cce9de',
  ],
  雾紫: [
    '#f9f7fd',
    '#f2effa',
    '#ebe6f5',
    '#373249',
    '#69607c',
    '#dbd5e8',
    '#7046ac',
    '#e7dcfa',
  ],
  深色: [
    '#202226',
    '#25272d',
    '#2b2e35',
    '#e2e5eb',
    '#a4aab5',
    '#393d47',
    '#85afff',
    '#2b4061',
  ],
  夜航: [
    '#111b2b',
    '#172438',
    '#1a2c44',
    '#dce7f5',
    '#a2b5cc',
    '#304661',
    '#79c8ff',
    '#233f60',
  ],
  松墨: [
    '#14231f',
    '#1b2e28',
    '#213931',
    '#d9ebe1',
    '#a0bdb0',
    '#335047',
    '#77d6b4',
    '#244c40',
  ],
  可可: [
    '#271e1b',
    '#302521',
    '#3b2d27',
    '#f2e2d4',
    '#c2ab99',
    '#514039',
    '#ffb481',
    '#593b29',
  ],
}
const themeChoices = ['跟随系统', ...Object.keys(palettes)]
const nightThemes = new Set(['深色', '夜航', '松墨', '可可'])
const bodyFonts = [
  'Microsoft YaHei',
  'Noto Sans SC Variable',
  'Noto Serif SC Variable',
  'LXGW WenKai',
  'SimSun',
  'KaiTi',
  'FangSong',
  'SimHei',
  'Microsoft JhengHei',
  'Segoe UI',
  'Georgia',
]
const latinFonts = [
  '跟随正文',
  'Inter Variable',
  'Lora Variable',
  'Segoe UI',
  'Georgia',
  'Cambria',
  'Times New Roman',
  'Arial',
  'Verdana',
  'Garamond',
]
const codeFonts = [
  'Consolas',
  'JetBrains Mono Variable',
  'Fira Code Variable',
  'Source Code Pro Variable',
  'Cascadia Code',
  'Cascadia Mono',
  'Courier New',
  'Lucida Console',
  'DejaVu Sans Mono',
]
const codeStyles = [
  '自动',
  'github',
  'atom-one-light',
  'tokyo-night-light',
  'xcode',
  'vs',
  'stackoverflow-light',
  'github-dark',
  'github-dark-dimmed',
  'atom-one-dark',
  'monokai',
  'nord',
  'night-owl',
  'tokyo-night-dark',
  'vs2015',
  'obsidian',
  'stackoverflow-dark',
]
const fontLabels = {
  'Microsoft YaHei': '微软雅黑',
  'Noto Sans SC Variable': 'Noto 黑体 SC',
  'Noto Serif SC Variable': 'Noto 宋体 SC',
  'LXGW WenKai': '霞鹜文楷',
  SimSun: '宋体',
  KaiTi: '楷体',
  FangSong: '仿宋',
  SimHei: '黑体',
  'Microsoft JhengHei': '微软正黑体',
}
const fontLabel = (v) => fontLabels[v] || v.replace(' Variable', '')
function effectiveTheme() {
  return cfg.theme === '跟随系统'
    ? system.matches
      ? '深色'
      : '浅色'
    : Object.hasOwn(palettes, cfg.theme)
      ? cfg.theme
      : '浅色'
}
function applyAppearance(root) {
  const colors = palettes[effectiveTheme()]
  ;['bg', 'panel', 'bar', 'fg', 'muted', 'line', 'accent', 'active'].forEach(
    (k, i) => root.style.setProperty('--' + k, colors[i]),
  )
  const latin = cfg.latin === '跟随正文' ? '' : JSON.stringify(cfg.latin) + ', '
  root.style.setProperty(
    '--font',
    latin + JSON.stringify(cfg.font) + ', "Noto Sans SC Variable", sans-serif',
  )
  root.style.setProperty(
    '--mono',
    [...new Set([cfg.mono, 'JetBrains Mono Variable', 'Noto Sans SC Variable'])]
      .map((v) => JSON.stringify(v))
      .join(', ') + ', monospace',
  )
  for (const btn of document.querySelectorAll('#swatches button'))
    btn.setAttribute('aria-pressed', String(btn.dataset.name === cfg.theme))
  for (const t of tabs) t.sourceView?.refresh()
}
function showPalette() {
  const gallery = $('#swatches')
  gallery.replaceChildren()
  for (const [name, colors] of Object.entries(palettes)) {
    const button = el('button', gallery)
    button.dataset.name = name
    button.setAttribute('aria-pressed', String(name === cfg.theme))
    const sample = el('span', button, 'sample', 'Aa')
    sample.style.background = colors[0]
    sample.style.color = colors[3]
    sample.style.borderLeft = '10px solid ' + colors[2]
    sample.style.setProperty('--stripe', colors[6])
    el('span', button, '', name)
    button.onclick = () => {
      const input = $('#opt-theme')
      input.value = name
      input.oninput()
    }
  }
}
