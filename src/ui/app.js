'use strict'
const $ = (s) => document.querySelector(s),
  call = desktop.call,
  cdn = new URL('../vendor/vditor', location.href).href
const el = (tag, parent, cls, txt) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (txt) n.textContent = txt
  parent.append(n)
  return n
}
const icon = (name, parent) => (el('i', parent).dataset.lucide = name)
const basename = (p) => p.split(/[\\/]/).pop()
const system = matchMedia('(prefers-color-scheme:dark)')
let cfg = {
  width: 820,
  wide: false,
  size: 17,
  lh: 1.85,
  gap: 16,
  font: 'Microsoft YaHei',
  latin: '跟随正文',
  code: 14,
  mono: 'Consolas',
  theme: '跟随系统',
  syntax: '自动',
  wrap: false,
  lines: false,
  restore: true,
  auto: false,
  side: 260,
  show: true,
  tools: false,
}
let recent = [],
  stars = [],
  tabs = [],
  current,
  panel = 0,
  sequence = 0,
  dragged,
  navVersion = 0,
  quitting = false,
  loaded = false
const dark = () => nightThemes.has(effectiveTheme())
const syntax = () =>
  cfg.syntax === '自动' ? (dark() ? 'github-dark' : 'github') : cfg.syntax
let appliedTheme
function apply() {
  const root = document.documentElement
  root.classList.toggle('dark', dark())
  applyAppearance(root)
  for (const k of ['width', 'size', 'gap', 'code', 'side', 'lh'])
    root.style.setProperty(
      '--' + k,
      k === 'side' && !cfg.show ? '0px' : cfg[k] + (k === 'lh' ? '' : 'px'),
    )
  root.classList.toggle('wide', cfg.wide)
  $('aside').hidden = !cfg.show
  $('main').style.gridColumn = '2'
  document.body.classList.toggle('wrap', cfg.wrap)
  document.body.classList.toggle('tools', cfg.tools)
  $('#format').classList.toggle('on', cfg.tools)
  const themeKey = [dark(), syntax()].join('/')
  if (themeKey === appliedTheme) return
  appliedTheme = themeKey
  for (const t of tabs)
    if (t.editor) {
      t.editor.setTheme(
        dark() ? 'dark' : 'classic',
        dark() ? 'dark' : 'light',
        syntax(),
        cdn + '/dist/css/content-theme',
      )
    }
}
system.onchange = apply
function settings() {
  $('#options').replaceChildren()
  $('#themeChoice').replaceChildren()
  $('#fontChoices').replaceChildren()
  showPalette()
  Vditor.setCodeTheme(syntax(), cdn)
  for (const [key, title, values] of [
    ['theme', '外观主题', themeChoices],
    ['wide', '正文铺满可用宽度'],
    [
      'width',
      '正文栏宽 (px)',
      [280, Math.max(280, $('#work').clientWidth - 88), 10],
    ],
    ['side', '侧栏宽度 (px)', [170, Math.floor(innerWidth / 2), 1]],
    ['font', '正文字体', bodyFonts],
    ['latin', '西文字体', latinFonts],
    ['size', '字号', [12, 30, 1]],
    ['lh', '行高', [1.2, 2.6, 0.05]],
    ['gap', '段落间距', [0, 40, 1]],
    ['mono', '代码字体', codeFonts],
    ['code', '代码字号', [11, 26, 1]],
    ['syntax', '代码主题', codeStyles],
    ['wrap', '代码自动换行'],
    ['lines', '代码行号（下次打开生效）'],
    ['auto', '自动保存文件和本地草稿'],
    ['restore', '启动时恢复标签页'],
  ]) {
    const holder =
      key === 'theme'
        ? $('#themeChoice')
        : ['font', 'latin', 'mono', 'syntax'].includes(key)
          ? $('#fontChoices')
          : $('#options')
    const group = { wide: '阅读排版', code: '代码显示', auto: '文件与启动' }[
      key
    ]
    if (group) el('h3', holder, '', group)
    const row = el('label', holder, '', title),
      box = el('span', row)
    const type = !values
      ? 'checkbox'
      : typeof values[0] === 'string'
        ? 'select'
        : 'range'
    const input = el(type === 'select' ? 'select' : 'input', box)
    input.id = 'opt-' + key
    if (type === 'select')
      for (const v of values) input.add(new Option(fontLabel(v), v))
    else input.type = type
    let output
    if (type === 'range') {
      ;[input.min, input.max, input.step] = values
      if (key === 'width' || key === 'side') {
        output = el('input', box)
        output.type = 'number'
        output.min = input.min
        output.max = key === 'width' ? 7680 : input.max
        output.id = input.id + '-number'
        output.oninput = () => {
          if (!output.value || !output.validity.valid) return
          input.value = output.value
          cfg[key] = Number(output.value)
          if (key === 'width') {
            cfg.wide = false
            $('#opt-wide').checked = false
          }
          apply()
          schedule()
        }
        output.onchange = () => (output.value = cfg[key])
      } else output = el('output', box, '', cfg[key])
      output.value = cfg[key]
    }
    if (type === 'checkbox') input.checked = cfg[key]
    else input.value = cfg[key]
    input.oninput = () => {
      cfg[key] =
        type === 'checkbox'
          ? input.checked
          : type === 'range'
            ? Number(input.value)
            : input.value
      if (key === 'auto') setAuto(cfg.auto)
      if ((key === 'theme' || key === 'syntax') && !current.editor)
        Vditor.setCodeTheme(syntax(), cdn)
      if (output) output.value = input.value
      if (key === 'width') {
        cfg.wide = false
        $('#opt-wide').checked = false
      }
      apply()
      schedule()
    }
  }
  $('#prefs').showModal()
}
let noticeTimer, syncTimer
function notice(msg) {
  const n = $('#toast')
  n.textContent = String(msg.message || msg)
  n.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (n.hidden = true), 3800)
}
window.onunhandledrejection = (e) => notice(e.reason)
function persist() {
  if (!loaded) return
  return call('persist', {
    cfg,
    recent,
    stars,
    active: current?.path,
    drafts: tabs
      .filter((t) => !t.path && t.draft)
      .map((t) => ({
        name: t.name,
        mode: t.mode,
        text: t.draft,
        language: t.language,
        syntaxMode: t.syntaxMode,
      })),
    session: tabs
      .filter((t) => t.path)
      .map((t) => ({
        path: t.path,
        syntaxMode: t.syntaxMode,
        page: t.page,
        mode: t.mode,
        top: t.restoreTop || t.scroll?.scrollTop || 0,
      })),
  })
}
function schedule() {
  clearTimeout(syncTimer)
  if (!quitting) syncTimer = setTimeout(persist, 400)
}
function name(t) {
  return t.path ? basename(t.path) : t.home ? '新标签页' : t.name
}
function drawTabs() {
  const list = $('#tabs')
  list.replaceChildren()
  for (const t of tabs) {
    const tab = el('div', list, 'tab' + (t === current ? ' selected' : ''))
    tab.title = t.path || name(t)
    tab.draggable = true
    el('span', tab, '', name(t))
    const x = el('button', tab, '', t.dirty ? '●' : '×')
    x.title = '关闭标签页'
    x.onclick = (e) => {
      e.stopPropagation()
      closeTab(t)
    }
    tab.onclick = () => activate(t)
    tab.onauxclick = (e) => {
      if (e.button === 1) closeTab(t)
    }
    tab.ondragstart = () => (dragged = t)
    tab.ondragend = () => (dragged = null)
    tab.ondragover = (e) => e.preventDefault()
    tab.ondrop = (e) => {
      if (!dragged) return
      e.preventDefault()
      const i = tabs.indexOf(t)
      tabs.splice(tabs.indexOf(dragged), 1)
      tabs.splice(i, 0, dragged)
      dragged = null
      drawTabs()
      schedule()
    }
  }
  $('.selected')?.scrollIntoView({ inline: 'nearest' })
  $('#title').textContent = document.title =
    (current.dirty ? '● ' : '') + name(current) + ' - InkLeaf'
  $('#path').textContent = current.path || ''
  $('#compare').disabled = !current.path || !!current.language
  $('#star').disabled = !current.path
  $('#star').classList.toggle('on', stars.includes(current.path))
  showSaveState()
  $('#save').disabled = !!(current.home || current.pages)
  $('#widthGrip').hidden = !!current.home
}
function showSaveState() {
  const b = $('#autosave')
  b.classList.toggle('on', cfg.auto)
  b.setAttribute('aria-pressed', String(cfg.auto))
  b.textContent = !cfg.auto
    ? '自动保存：关'
    : current?.saveError
      ? '保存失败'
      : current?.saving
        ? '保存中…'
        : current?.dirty
          ? current.path || current.draft !== documentValue(current)
            ? '待保存'
            : '草稿已保存'
          : current?.saved
            ? '已自动保存'
            : '自动保存：开'
}
function setAuto(enabled) {
  cfg.auto = enabled
  for (const t of tabs)
    if (hasDocument(t) && !t.pages) {
      clearTimeout(t.timer)
      if (enabled) dirty(t)
    }
  showSaveState()
  schedule()
}
$('#autosave').onclick = () => setAuto(!cfg.auto)
async function flushAuto(t) {
  if (
    !cfg.auto ||
    !hasDocument(t) ||
    t.pages ||
    !tabs.includes(t) ||
    t.closing ||
    t.composing ||
    t.saveError
  )
    return
  clearTimeout(t.timer)
  const value = documentValue(t)
  if (value === t.savedText) {
    if (t.draft && !t.path) {
      delete t.draft
      await persist()
    }
    return
  }
  if (t.path) return save(t, false, true)
  if (t.draft === value && !t.saveError) return
  t.draft = value

  try {
    await persist()
  } catch (e) {
    delete t.draft
    t.saveError = true
    notice(e)
  }
  showSaveState()
}
window.addEventListener('blur', () => {
  if (!quitting) flushAuto(current)
})
function activate(t) {
  if (current !== t) flushAuto(current)
  current = t
  reflectMode(t)
  hideFind()
  for (const item of tabs) if (item.pane) item.pane.hidden = item !== t
  $('#home').hidden = !t.home
  drawTabs()
  renderNav()
  count()
  schedule()
  restoreScroll(t)
  syncReview(t)
}
function home() {
  const t = { home: true }
  tabs.push(t)
  activate(t)
}
function count() {
  if (current.language) {
    $('#count').textContent = current.sourceView.lines() + ' 行'
    return
  }
  $('#count').textContent = current.editor
    ? '字数 ' +
      (usesSource(current)
        ? current.sourceView.text()
        : current.body.innerText
      ).replace(/\s/g, '').length
    : ''
}
function dirty(t) {
  if (!hasDocument(t) || t.pages || !tabs.includes(t)) return
  const value = documentValue(t)
  if (t === current && !t.reading) queueFind(value)
  t.saved = false
  t.saveError = false
  const changed = value !== t.savedText
  if (changed !== t.dirty) {
    t.dirty = changed
    drawTabs()
  }
  if (t === current) {
    count()
    if (!panel && !t.language) outline()
  }
  clearTimeout(t.timer)
  if (cfg.auto && (changed || t.draft) && !t.composing)
    t.timer = setTimeout(() => flushAuto(t), 1000)
  showSaveState()
}
function updateImages(t) {
  if (!t.id) return
  for (const img of t.body.querySelectorAll('img')) {
    const src = img.getAttribute('src')
    if (src && !/^(?:[a-z]+:|\/|#)/i.test(src)) {
      let file = src.split(/[?#]/)[0].replaceAll('\\', '/')
      try {
        file = decodeURIComponent(file)
      } catch {}
      const url = 'inkimg://' + t.id + '/?file=' + encodeURIComponent(file)
      if (img.srcset !== url) img.srcset = url
    }
  }
}
async function create(data = {}, top = 0) {
  const t = {
    ...data,
    name: data.name || '未命名 ' + ++sequence,
    dirty: false,
    fold: new Set(),
  }
  if (current?.home) tabs.splice(tabs.indexOf(current), 1)
  tabs.push(t)
  const initialMode = t.mode || (t.reading ? 'reading' : 'edit')
  t.mode = 'edit'
  t.reading = false
  t.pane = el('div', $('#work'), 'docPane')
  if (t.language) {
    mountText(t, initialMode)
    t.restoreTop = top
    activate(t)
    if (!t.text) t.sourceView.focus()
    return
  }
  activate(t)
  await mountMarkdown(t, initialMode, top)
}
async function mountMarkdown(t, initialMode, top = 0) {
  t.node = el('div', t.pane)
  await new Promise((resolve, reject) => {
    const v = new Vditor(t.node, {
      cdn,
      mode: 'wysiwyg',
      lang: 'zh_CN',
      height: '100%',
      cache: { enable: false },
      value: t.text || '',
      placeholder: '开始书写…',
      theme: dark() ? 'dark' : 'classic',
      toolbar: [
        'headings',
        'bold',
        'italic',
        'strike',
        '|',
        'list',
        'ordered-list',
        'check',
        'quote',
        'line',
        'code',
        'inline-code',
        'link',
        'table',
        ...inserts(),
        '|',
        'undo',
        'redo',
      ],
      preview: {
        theme: {
          current: dark() ? 'dark' : 'light',
          path: cdn + '/dist/css/content-theme',
        },
        hljs: { style: syntax(), lineNumber: cfg.lines },
        markdown: {
          sanitize: true,
          mark: true,
          sup: true,
          sub: true,
          footnotes: true,
        },
        math: { engine: 'KaTeX', inlineDigit: true },
      },
      input: () => {
        if (t.mode === 'edit') {
          t.position = null
          t.positionObserver?.disconnect()
          t.landmarks = null
        }
        dirty(t)
      },
      after: () => {
        try {
          if (!tabs.includes(t)) {
            v.destroy()
            resolve()
            return
          }
          t.editor = v
          t.releaseTableToolbar = constrainTableToolbar(v)
          t.body = t.node.querySelector('.vditor-wysiwyg .vditor-reset')
          t.scroll = t.body
          t.raw = normalizeText(t.text)
          t.savedText = t.draft ? '' : t.raw
          t.baseline = v.getValue()
          if (initialMode !== 'edit') setMode(t, initialMode, false)
          else if (t === current) reflectMode(t)
          if (t.draft) {
            t.dirty = true
            drawTabs()
          }
          t.body.addEventListener('compositionstart', () => {
            t.composing = true
            clearTimeout(t.timer)
          })
          t.body.addEventListener('compositionend', () => {
            t.composing = false
            dirty(t)
          })
          t.body.onscroll = () => {
            paneScrolled(t, t.body)
            if (t === current) {
              highlight()
              schedule()
            }
          }
          t.observer = new MutationObserver(() => updateImages(t))
          t.observer.observe(t.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['src'],
          })
          updateImages(t)
          if (t === current) {
            renderNav()
            count()
            if (!t.text && t.mode === 'edit') v.focus()
          }
          if (top) {
            t.restoreTop = top
            restoreScroll(t)
          }
          resolve()
        } catch (e) {
          reject(e)
        }
      },
    })
  })
}
function touch(p) {
  recent = [p, ...recent.filter((x) => x !== p)].slice(0, 150)
}
let queue = Promise.resolve()
function openFiles(paths, restore = false) {
  queue = queue
    .then(async () => {
      for (const item of paths) {
        const p = item.path || item
        try {
          const existing = tabs.find(
            (t) => t.path && t.path.toLowerCase() === p.toLowerCase(),
          )
          if (!restore && existing) touch(p)
          if (existing) activate(existing)
          else {
            const data = await call('read', p, item.page)
            if (!restore) touch(p)
            await create(
              {
                ...data,
                mode: item.mode,
                reading: !!item.reading,
                syntaxMode: data.language ? item.syntaxMode : undefined,
              },
              item.top,
            )
          }
          if (typeof item.anchor === 'string' && item.anchor && current.editor)
            jumpTo(current, item.anchor)
        } catch (e) {
          notice('打开失败 ' + p + ' · ' + e.message)
        }
      }
    })
    .catch(notice)
  return queue
}
async function save(t = current, as = false, automatic = false) {
  if (!hasDocument(t) || t.pages) return false
  if (t.saving) {
    const ok = await t.saving
    if (!as && (!t.dirty || t.saveError || !ok)) return ok
  }
  clearTimeout(t.timer)
  const value = documentValue(t),
    old = t.path
  t.saving = (async () => {
    try {
      const language = t.syntaxMode || t.language
      const result = await call(
        'save',
        old,
        value,
        as,
        language === 'plain' ? 'txt' : language,
      )
      if (!result) {
        if (automatic) t.saveError = true
        return false
      }
      delete t.draft
      t.saveError = false
      t.saved = automatic
      if (old && old !== result.path) await call('release', old)
      if (old !== result.path) {
        const live = documentValue(t)
        if (t.review) endReview(t)
        if (t === current) hideFind()
        if (!!t.language !== !!result.language) {
          releaseEditors(t)
          Object.assign(t, result, {
            text: live,
            mode: 'edit',
            reading: false,
            syntaxMode: undefined,
            position: null,
          })
          if (t.language) mountText(t, 'source')
          else await mountMarkdown(t, 'edit')
        } else {
          Object.assign(t, result)
          if (t.language) {
            t.syntaxMode = undefined
            t.sourceView.setLanguage(t.language)
          } else updateImages(t)
        }
      } else Object.assign(t, result)
      t.savedText = value
      if (!usesSource(t) && documentValue(t) === value) {
        t.raw = value
        t.baseline = t.editor.getValue()
        t.serialized = null
      }
      t.dirty = documentValue(t) !== value
      if (!automatic) touch(t.path)
      if (t === current) {
        reflectMode(t)
        count()
      }
      drawTabs()
      if (!automatic) renderNav()
      if (old !== t.path) await persist()
      else schedule()
      if (cfg.auto && t.dirty) t.timer = setTimeout(() => flushAuto(t), 1000)
      return !t.dirty
    } catch (e) {
      t.saveError = true
      notice(e)
      return false
    } finally {
      t.saving = null
      showSaveState()
    }
  })()
  showSaveState()
  return t.saving
}
async function mayClose(t) {
  if (t.saving) await t.saving
  if (hasDocument(t) && !t.pages) t.dirty = documentValue(t) !== t.savedText
  if (!t.dirty) return true
  if (cfg.auto && t.path && !t.saveError && (await save(t, false, true)))
    return true
  const choice = await call('confirm', name(t))
  return choice === 1 || (choice === 0 && (await save(t)))
}
async function closeTab(t) {
  if (t.closing) return
  t.closing = true
  clearTimeout(t.timer)
  if (!(await mayClose(t))) {
    t.closing = false
    return
  }
  const i = tabs.indexOf(t)
  tabs.splice(i, 1)
  if (t === current) hideFind()
  releaseEditors(t)
  t.pane?.remove()
  if (t.path) call('release', t.path)
  if (t.draft) persist()?.catch(notice)
  if (!tabs.length) home()
  else activate(t === current ? tabs[Math.min(i, tabs.length - 1)] : current)
}
function releaseEditors(t) {
  t.positionObserver?.disconnect()
  cancelAnimationFrame(t.alignFrame)
  t.releaseTableToolbar?.()
  t.observer?.disconnect()
  // Vditor removes the shared icon script when any instance is destroyed.
  const icons = $('#vditorIconScript')
  t.editor?.destroy()
  if (icons && !icons.isConnected) document.head.append(icons)
  clearTimeout(t.previewTimer)
  t.sourceView?.destroy()
  t.pane?.replaceChildren()
  t.pane?.classList.remove('textFile')
  if (t.pane) delete t.pane.dataset.mode
  t.editor = t.node = t.body = t.sourceBox = t.sourceView = t.scroll = null
  t.releaseTableToolbar = t.positionObserver = t.observer = null
  t.alignFrame = 0
}
desktop.onQuit(async () => {
  if (quitting) return
  quitting = true
  try {
    for (const t of tabs) {
      clearTimeout(t.timer)
      if (
        cfg.auto &&
        hasDocument(t) &&
        !t.path &&
        documentValue(t) !== t.savedText
      ) {
        t.draft = documentValue(t)

        continue
      }
      if (!(await mayClose(t))) return
      delete t.draft
    }
    await persist()
    await call('action', 'exit')
  } finally {
    quitting = false
  }
})
desktop.onOpen(openFiles)

function restoreScroll(t) {
  if (t === current && t.restoreTop)
    requestAnimationFrame(() => {
      if (t !== current || !t.restoreTop) return
      t.scroll.scrollTop = t.restoreTop
      delete t.restoreTop
      highlight()
    })
}
function inserts() {
  return [
    {
      name: 'diagram',
      tip: '插入 Mermaid 图表',
      icon: '<b>◇</b>',
      click: () => openTemplates(false),
    },
    {
      name: 'equation',
      tip: '插入 LaTeX 数学公式',
      icon: '<b>∑</b>',
      click: () => openTemplates(true),
    },
  ]
}

function renderInserted(t) {
  for (const preview of t.body.querySelectorAll('.vditor-wysiwyg__preview')) {
    if (
      preview.querySelector('.language-mermaid:not([data-processed])') &&
      !preview.querySelector('svg')
    )
      Vditor.mermaidRender(preview, cdn, dark() ? 'dark' : 'classic')
    if (
      preview.querySelector('.language-math') &&
      !preview.querySelector('.katex')
    )
      Vditor.mathRender(preview, { cdn, math: { engine: 'KaTeX' } })
  }
}
