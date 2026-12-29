// Curly-braced references point to actions, never to a literal user binding.
const guide = (() => {
  const groups = [
    '阅读与编辑',
    '文件与导航',
    'Markdown',
    '图表与公式',
    '查找与替换',
    '版本与恢复',
    'AI 助手',
    '导出与维护',
  ]
  const topics = [
    [
      1,
      'outlineDock',
      '停靠大纲',
      '点击正文左侧的阅读进度，选择右上角的「停靠到左侧栏」。切到目录、批注等页面后，点击左侧栏顶部的百分比返回大纲。用「恢复悬浮大纲」移回正文旁。位置选择会自动记住。',
      '大纲 分屏 百分比 阅读进度 悬浮',
    ],
    [
      0,
      'inspector',
      '放大和对照阅读',
      '阅读时单击图片、表格、代码块、Mermaid 或块级公式，编辑时使用悬浮的「放大」。在百分比大纲中切换内容类型可按名称和内容搜索。选择「固定到右侧」并拖动左边缘调整宽度。表格支持排序和框选，代码块单击行号后按 Shift 单击另一行可复制连续行。',
      '独立查看 内容导航 导出 CSV 图片',
    ],
    [
      1,
      'commands',
      '命令面板和阅读位置',
      '按 {commands} 搜索命令、查看当前快捷键。用上下方向键选择，回车执行。切换文件或跳转章节后，用 {back} 返回上一个位置，按 {forward} 前进。',
      '后退 前进 导航',
    ],
    [
      6,
      'selectedReview',
      '跨文件审阅批注',
      '在批注栏选择当前文件、已打开文件、当前目录或全部文件，按文件名、原文或回复搜索。在原会话中调用审阅 Skill 并说明范围。在批注中讨论，标记为已解决后再次调用审阅 Skill。Agent 写入前先创建基线。修改后在「待验收」中查看前后片段，可逐条或按文件和轮次验收，也可重新讨论。讨论稿的「···」菜单可关联历史会话。',
      '讨论稿 MCP Skill 预览',
    ],
    [
      0,
      'annotate',
      '添加阅读批注和高亮',
      '选中正文后按 {annotate} 写下想法，留空保存即可仅高亮。也可右键选择「添加批注」或「仅高亮」。\n点击正文右上角箭头逐条浏览全部批注，点击中间计数打开左侧批注列表并定位当前条目。悬停正文右侧数字查看该处所有批注，移到具体批注可框出对应正文，未定位的批注可从左侧打开并重新定位，移出自动收起。点击「回复」在批注下输入，Enter 换行，Ctrl+Enter 发送。回复只保存在本机。左侧可筛选全部、待回复、讨论中、待修改、待验收、已完成、待决策或仅高亮。勾选条目后可批量删除。文件名前的复选框只选择该文件匹配的批注，顶部「全选」选择所有匹配项。批注保存在本机，不修改正文。可在设置的「本地批注」查看、关联旧版记录或批量删除。',
      '划重点 标记 读书笔记',
    ],
    [
      0,
      'modes',
      '选择编辑模式',
      '即时模式边写边看排版。分屏左侧编辑源码，右侧同步预览。源码模式保留完整标记，阅读模式可直接打开链接，点击格式工具栏或调整缩进会自动进入编辑状态。\n按 {modes} 循环切换。通用文本提供源码与阅读两种模式。',
      '预览 双屏 原文',
    ],
    [
      0,
      'width',
      '调整栏宽与排版',
      '左右拖动正文右侧的六点手柄调整宽度，虚线标出正文右边界。双击铺满，再次双击还原。可在阅读排版中精确输入栏宽、字号和行高。\n按 {sidebar} 收起导航，或用 {full} 进入全屏。',
      '字体 栏宽 全屏',
      'readingOptions',
    ],
    [
      0,
      'chapter',
      '收起正文章节',
      '点击正文标题左侧的箭头，收起到下一个同级或更高级标题之前的内容。源码区使用行号旁的箭头。大纲会保留全部标题，点击隐藏的子标题可展开并定位。',
      '折叠 展开 大纲',
    ],
    [
      0,
      'next',
      '快速选择相同内容',
      '选中要修改的文字，反复按 {next} 逐个加选相同内容。输入一次即可同时替换所有选区。\n即时模式会先定位到对应源码。按 Esc 退出多光标编辑。',
      '加选下一个 批量修改 重复文字',
    ],
    [
      0,
      'cursors',
      '在多处同时输入',
      '在源码、分屏左侧或通用文本中，按住 Alt 并依次单击要编辑的位置，再输入内容。按 {jump} 可直接跳到指定行。',
      '多光标 批量修改 跳转 行号',
    ],
    [
      0,
      'format',
      '格式化结构化文本',
      '打开 JSON、YAML 或 XML，按 {format} 整理缩进和换行。遇到语法问题，可通过底部的错误提示定位后再试。JSON 还可使用工具栏的压缩按钮。',
      '格式化文档 语法检查 美化',
    ],
    [
      0,
      'spaces',
      '查看空白和换行',
      '在正文右键菜单切换「显示不可见字符」。底栏可分别切换行尾格式和缩进方式。在缩进的「更多操作」中设置每个 Tab 对应的空格数量，或转换已有缩进。',
      '空格 制表符 LF CRLF Tab',
    ],
    [
      1,
      'quick',
      '在目录中快速打开文件',
      '按 {quick} 聚焦目录搜索框，输入部分文件名或路径。单击目录名切换搜索范围，双击在资源管理器中打开目录。树形和列表按钮切换浏览方式。',
      '快速打开 查找文件 文件夹',
    ],
    [
      1,
      'tabs',
      '整理和找回页签',
      '拖动页签调整顺序。右键固定常用文件，批量关闭会跳过固定页签。双击关闭未固定页签。\n按 {reopen} 可重开本次运行中关闭的文件，但无法找回已放弃的修改。',
      '重新打开 标签页 关闭其他 恢复文件',
    ],
    [
      1,
      'navigation',
      '按标题、历史或关注定位',
      '单击正文左侧的百分比展开或收起大纲，悬停查看当前章节和字数。按住百分比上下拖动，右键可恢复默认位置。大纲自动跟随正文，顶部可搜索标题或调整层级。点击星标关注文件，悬停关注记录可设置分组，拖动文件可调整顺序或移动分组。清理失效历史不会删除文件。',
      '左侧导航 收藏 书签',
    ],
    [
      1,
      'encoding',
      '切换语言与字符集',
      '切换草稿格式会同步更改后缀。已保存文件切换语言只影响当前页签。\n乱码时先在底栏按正确字符集重新打开。需要转换编码时，在字符集的「更多操作」中选择保存编码，再保存文件。',
      '编码 转码 UTF-8 文本类型 后缀',
    ],
    [
      2,
      'markdown',
      '标题、引用和表格',
      '在行首输入 # 和空格创建一级标题，增加 # 可降低标题层级。点击大纲顶部的「层级」勾选标题，搜索后只调整可见的已选标题。用 > 和空格创建引用。表格需要表头、分隔行和数据行。',
      '语法 标题 样式 表格',
    ],
    [
      2,
      'inline',
      '在正文中直接编辑行内标记',
      '即时模式下，单击文字或用左右方向键进入格式区域，只展开这一处 Markdown。单击 **A** 中 A 的左半边或右半边，可以在 A 前或后输入。嵌套格式会一起展开。\n单击其他位置或按 Esc 恢复排版。Ctrl 单击链接仍可打开。阅读模式下单击图片可放大。',
      '行内源码 加粗 斜体 删除线 高亮 上标 下标 代码 链接 图片 数学公式',
    ],
    [
      2,
      'images',
      '设置粘贴图片的保存位置',
      '先保存 Markdown 文档，再粘贴截图或复制的图片。默认位置为 assets/文档名/。在「文件与保存」可指定相对目录或选择固定文件夹。相同图片会复用已有文件。\n同盘插入相对路径，跨盘使用绝对路径。更改位置不移动旧图片。拖入图片仍引用原文件。',
      '粘贴 图片资源 截图 路径',
      'options',
    ],
    [
      2,
      'links',
      '检查链接和管理图片',
      '在已保存的 Markdown 正文中单击右键，选择检查失效链接或管理图片。可将外部图片归集到文档资源目录。\n编辑时按住 Ctrl 单击链接，阅读时直接单击。文档链接会在页签中打开。',
      '失效链接 相对路径 图片资源',
    ],
    [
      3,
      'templates',
      '插入 Mermaid 图表',
      '在 Markdown 中按 {templates}，选择 Mermaid 图表。悬停模板查看效果、语法与源码，单击插入。\n阅读模式单击图表可缩放、拖动。即时模式点击图表可编辑源码。',
      '插入模板 流程图 时序图',
      'charts',
    ],
    [
      3,
      'math',
      '写入 LaTeX 公式',
      '按 {templates} 切换到 LaTeX 公式，选择行内或独立公式。行内写作 $x^2$，独立公式用各占一行的 $$ 包围。',
      '数学公式 KaTeX',
      'math',
    ],
    [
      3,
      'blocks',
      '限制图表、公式或代码的高度',
      '点击块左上角折叠或展开。点击右侧高度设置输入像素值，也可拖动块底部的调节柄，双击恢复自动高度。代码块右上角可复制源码。',
      '窗格 调整高度 复制代码',
    ],
    [
      4,
      'find',
      '只查找或替换',
      '按 {find} 打开查找栏。替换栏为空时只查找，填入内容后可替换。可组合使用区分大小写、全字匹配和正则表达式。\n例如使用正则表达式 [0-9]+ 查找连续数字。',
      '搜索 正则 当前文件',
    ],
    [
      4,
      'globalFind',
      '跨文件搜索与替换',
      '按 {globalFind} 或 {globalReplace}，选择查找范围，展开文件核对上下文并勾选匹配项。\n确认替换前检查范围。已打开文档遵循自动保存设置，未打开的文件会直接写入磁盘。在查找范围旁展开「排除规则」，每行一条，支持 .gitignore 语法。',
      '全局查找 全局替换 批量修改 排除',
    ],
    [
      5,
      'create',
      '区分保存、备份与版本',
      '自动保存把编辑写入原文件。自动备份按时间保留历史，手动保存不会额外创建版本。\n保存修改后，在任一模式按 {create}，或点击对比栏「创建版本」。即使正在查看历史，也取当前文件最新保存的内容。与最近的本地版本内容一致时更新该记录。手动版本不受自动清理影响。「本地备份」显示空间分布，可按文件暂停自动备份、查看占用并选择记录清理。分页文件保存完整版本，可在版本列表中另存副本。',
      '创建版本 快照 历史',
    ],
    [
      5,
      'compare',
      '对比两个版本',
      '按 {compare} 打开版本对比。左侧「查看」默认是当前内容，右侧「对比」选择本地版本或 Git 提交。也可以比较两份历史。\n直接勾选要忽略的空白符、大小写或空行。勾选「分屏」左右对比源码，取消后返回即时浏览。点击正文右边的色条定位差异。两种视图都可选中文字按 {annotate} 添加批注，历史批注保留版本来源。也可从目录页点击文件旁的「对比」审阅本地 Git 变更。再按 {compare} 返回原模式并保持阅读位置，分屏以左侧为准。',
      '版本对比 差异 历史 Git 空格',
    ],
    [
      5,
      'restore',
      '恢复部分内容并撤销',
      '1. 在「查看」中选择当前版本，在「对比」中选择历史版本。\n2. 悬停批注标识并点击「恢复此处」，或点击分屏中间的左箭头。\n3. 在确认前可逐次撤销、重做或全部撤销。恢复预览期间暂停自动保存。\n确认退出或切换恢复来源后会清除临时快照。没有其他备份时，恢复前的内容会丢失。',
      '撤回 回滚 还原 取消恢复',
    ],
    [
      5,
      'backups',
      '筛选和清理备份',
      '进入本地备份，点击「清理备份」。按路径、日期或类型筛选，勾选要删除的版本。全选包含尚未显示的匹配项。\n确认手动与自动备份数量后再删除。删除不可撤销，不影响原文件、Git 历史或异常退出草稿。',
      '批量清理备份 删除 历史',
      'versionSettings',
    ],
    [
      5,
      'save',
      '处理外部修改',
      '文件在外部发生变化且编辑区也有修改时，自动保存暂停。点击底部「磁盘已变更」核对两份内容。如需先保留当前修改，可用 {saveAs} 另存副本。',
      '自动保存 冲突 外部修改',
      'options',
    ],
    [
      6,
      'ask',
      '在终端提问',
      '点击 AI 选择客户端，新建会话时选择工作目录，恢复会话时按标题、路径或 ID 搜索。选中文字后按 {ask} 复制选区并打开终端，或点击文件路径、选中文字、行号范围复制材料。按 Ctrl+V 粘贴，核对后按 Enter 发送。',
      '选区 AI 终端 Claude Code Codex Harness',
    ],
    [
      6,
      'reviewAgent',
      '在原会话审阅批注',
      '在 Agent 协作中为对应客户端勾选 MCP 和审阅 Skill，Claude Code 也可仅本次加载。在原会话中使用审阅 Skill，说明要处理的文件或目录。核对修改建议后可逐条或整批接受。',
      '批量审阅 MCP Skill',
      'reviewSettings',
    ],
    [
      7,
      'export',
      '导出文档',
      '从顶部导出按钮选择 Word、PDF、HTML 或 PNG。选定保存位置后生成文件，完成后会打开所在目录。',
      '导出 分享 打印',
    ],
    [
      7,
      'recovery',
      '找回异常退出前的编辑',
      '在本地备份的「异常退出恢复」中查找待恢复草稿。恢复后检查内容并另存。恢复草稿与历史版本相互独立。',
      '崩溃 恢复 损坏',
      'versionSettings',
    ],
    [
      7,
      'diagnostics',
      '排查运行问题',
      '在运行诊断中查看进程和内存信息，或导出诊断文件。向他人分享前请先检查文件内容。',
      '日志 诊断',
      'diagnosticSettings',
    ],
    [
      7,
      'update',
      '检查更新',
      '在版本与更新中检查可用版本。立即更新会退出并重新启动，请先处理未保存内容。',
      '升级 安装',
      'updates',
    ],
    [
      7,
      'keys',
      '调整常用快捷键',
      '在快捷键设置中搜索操作名或按键，点击按键框并按下新组合键。发生冲突时原键位保留。\n按键旁的问号可返回相应指引。全局恢复默认值也会重置其他偏好。',
      '修改快捷键 冲突 改键',
      'shortcutSettings',
    ],
  ]

  const box = $('#operationGuide'),
    nav = $('#guideNav'),
    content = $('#guideContent'),
    search = $('#guideSearch')
  const normalize = (s) => s.toLowerCase().replace(/\s/g, '')
  const labels = {
    readingOptions: '阅读排版',
    versionSettings: '本地备份',
    options: '文件与保存',
    reviewSettings: 'Agent 协作',
    updates: '版本与更新',
    diagnosticSettings: '运行诊断',
    shortcutSettings: '快捷键',
  }
  for (const [, topic, title, body, aliases] of topics) {
    for (const match of body.matchAll(/\{(\w+)\}/g)) {
      const action = actions.get(match[1])
      if (!action.topic || topic === action.id) {
        action.topic = topic
        action.aliases = aliases
      }
    }
  }
  function reveal(node) {
    if (!node) return
    node.scrollIntoView({ block: 'center' })
    node.animate(
      [
        { backgroundColor: 'var(--active)' },
        { backgroundColor: 'transparent' },
      ],
      1700,
    )
  }
  function preferences(section, id) {
    box.close()
    if (!$('#prefs').open) settings()
    for (const key of ['#settingsSearch', '#keySearch']) {
      const field = $(key)
      field.value = ''
      field.oninput()
    }
    const target = id
      ? $('#bindings [data-action="' + id + '"]')
      : $('#' + section)
    requestAnimationFrame(() => reveal(target))
  }
  function drawText(parent, body) {
    for (const line of body.split('\n')) {
      const paragraph = el('p', parent)
      line.split(/\{(\w+)\}/).forEach((s, i) => {
        if (i % 2) {
          const b = el('button', paragraph, 'keyJump', actionKey(s))
          b.title = '前往快捷键设置 · ' + actions.get(s).label
          b.onclick = () => preferences('shortcutSettings', s)
        } else paragraph.append(s)
      })
    }
  }
  function examples(parent) {
    const examples = el('div', parent, 'guideExamples')
    for (const [code, tag, text] of [
      ['**加粗**', 'strong', '加粗'],
      ['*斜体*', 'em', '斜体'],
      ['~~删除线~~', 'del', '删除线'],
      ['\x60代码\x60', 'code', '代码'],
    ]) {
      el('code', examples, '', code)
      el(tag, examples, '', text)
    }
  }
  function render(focus) {
    content.replaceChildren()
    nav.replaceChildren()
    const q = normalize(search.value),
      sections = []
    for (const [index, name] of groups.entries()) {
      const rows = topics.filter(
        ([i, id, title, body, aliases]) =>
          i === index &&
          normalize(
            [
              name,
              title,
              body.replace(
                /\{(\w+)\}/g,
                (_, k) => actionKey(k) + ' ' + actions.get(k).label,
              ),
              aliases,
            ].join(' '),
          ).includes(q),
      )
      if (!rows.length) continue
      const holder = el('div', content, 'guideGroup'),
        btn = el('button', nav, '', name)
      sections.push([holder, btn])
      btn.onclick = () => {
        content.scrollTop = holder.offsetTop
      }
      el('h3', holder, '', name)
      for (const [, id, title, body, , target] of rows) {
        const article = el('article', holder)
        article.dataset.topic = id
        el('h4', article, '', title)
        drawText(article, body)
        if (id === 'markdown') examples(article)
        if (target) {
          const action = el(
            'button',
            article,
            'guideLink',
            labels[target]
              ? '前往设置 · ' + labels[target]
              : '查看模板与语法说明',
          )
          action.onclick = () => {
            if (labels[target]) return preferences(target)
            openTemplates(target === 'math', true)
          }
        }
      }
    }
    if (!sections.length)
      el('p', content, 'emptyGuide', '没有匹配的指引，试试功能名或快捷键。')
    content.onscroll = () => {
      const atEnd =
        content.scrollTop > 0 &&
        content.scrollTop + content.clientHeight >= content.scrollHeight - 2
      const n = atEnd
        ? sections.length - 1
        : Math.max(
            0,
            sections.findLastIndex(
              ([g]) => g.offsetTop <= content.scrollTop + 24,
            ),
          )
      sections.forEach(([, b], i) =>
        b.setAttribute('aria-current', String(i === n)),
      )
    }
    content.scrollTop = 0
    if (focus) reveal(content.querySelector('[data-topic="' + focus + '"]'))
    content.onscroll()
  }
  function context() {
    if ($('#prefs').open) {
      if (document.activeElement.closest('#shortcutSettings')) return 'keys'
      return {
        本地备份: 'backups',
        本地批注: 'annotate',
        运行诊断: 'diagnostics',
        快捷键: 'keys',
        'Agent 协作': 'reviewAgent',
        版本与更新: 'update',
        阅读排版: 'width',
        文件与保存: 'save',
      }[$('#settingsNav [aria-current=true]')?.textContent]
    }
    if (current?.review) return pendingRestore(current) ? 'restore' : 'compare'
    if (document.activeElement.closest('#claudePanel')) return 'ask'
    if (!findBar.hidden) return multiFileFind() ? 'globalFind' : 'find'
    if (!hasDocument(current)) return 'quick'
    if (hasSelection(current))
      return current.reading && !current.pages ? 'annotate' : 'next'
    if (!pretty.hidden) return 'format'
    return current.language ? 'cursors' : 'modes'
  }
  function hasSelection(t) {
    const sel = getSelection()
    return (
      (!sel.isCollapsed && t.body?.contains(sel.anchorNode)) ||
      (usesSource(t) && t.sourceView && !t.sourceView.selection().empty)
    )
  }
  function open(topic = context()) {
    if (box.open) return
    search.value = ''
    box.showModal()
    render(topic)
    search.focus({ preventScroll: true })
  }
  search.oninput = () => render()
  $('#guideClose').onclick = () => box.close()
  $('#guideEntry').onclick = () => open()
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.key !== 'F1' ||
        e.altKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.isComposing
      )
        return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat && !$('dialog[open]:not(#prefs)')) open()
    },
    true,
  )
  return { normalize, open, hasSelection }
})()
