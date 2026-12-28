# 项目知识库

审阅专项见[性能记录](../../docs/architecture/review-performance.md)，运行 `npm run performance:review`。

先按目标找实现，再核对测试与笔记。按[测试分层与失败续跑](testing.md)合并选组，执行方式见[测试约定](../../tests/AGENTS.md)。

| 修改目标 | 主要入口 | 测试入口（组名见 tests/AGENTS.md） |
| --- | --- | --- |
| [AI 终端](ai.md)与历史筛选 | `src/ui/ai.js`、`src/ui/ai-context.js`、`src/claude-history.cjs` | [AI 验证](../skills/inkleaf-verify-ai/SKILL.md)、`ai.test.cjs` |
| [Claude Code 终端](ai.md) | `src/claude.cjs`、`src/pty-host.cjs`、`src/ui/claude.js` | `tests/claude-terminal.cjs`（独立运行） |
| [讨论稿](ai.md) | `src/discussions.cjs`、`src/ui/discussions.js`、[写作 Skill](../../src/ui/inkleaf-writing.md) | `collaboration.test.cjs` |
| [多客户端接入、对比批注与批量审阅](ai.md) | `src/codex-review.cjs`、`src/review-config.cjs`、[Skill 模板](../../src/ui/inkleaf-review.md)、`src/inkleaf-review-client.cjs`、`src/ui/note-review.js`、`ai-notes.js` | `agent-config.test.cjs`、`collaboration.test.cjs` |
| [运行日志及诊断](workspace.md) | `src/logs.cjs`、`src/main.cjs`、`src/ui/studio.js` | `logs.test.cjs` |
| [安装、用户数据与自动更新](../notes/updates.md) | `src/profile.cjs`、`src/storage-layout.cjs`、`scripts/dist/profile.nsh`、`src/updates.cjs`、`src/manifest.cjs`、`src/ui/updates.js`、`scripts/dist/release.cjs` | `reliability.test.cjs`、`updates.test.cjs`、`runner.spec.cjs` |
| 窗口、会话、[文件读写与外部刷新](document-persistence.md)、标签页、保存 | `src/main.cjs`、`src/preload.cjs`、`src/ui/app.js`、`src/ui/session.js`、`src/session-store.cjs` | `session.test.cjs`、`session-store.test.cjs`、`smoke.cjs`、`text.test.cjs`、`tabs.test.cjs` |
| 文本类型、编码、换行、分页、语法检查与格式化 | `src/files.cjs`、`src/ui/text.js`、`src/structured.js`、`src/source-entry.js` | `text.test.cjs`、`general.test.cjs`、`toolbar.test.cjs` |
| 阅读、链接、导航、阅读进度、阅读批注、[只读预览](../notes/readonly-preview.md) | `src/links.cjs`、`src/ui/reading.js`、`diagram.js`、`inspector.js`、`diagram.css`、`blocks.js`、`blocks.css`、`navigation.js`、`ai-notes.js`、`src/notes.cjs`、`src/ui/note-settings.js`、`progress.js`、`source.js`、`style.css` | `reading.test.cjs`、`modes.test.cjs`、`notes.test.cjs` |
| 四种模式、外观、阅读排版、[代码行号](../notes/code-line-numbers.md)、滚动定位 | `src/ui/index.html`、`app.js`、`appearance.js`、`source.js`、`source.css`、`position.js` | `modes.test.cjs`、`text.test.cjs` |
| [格式工具栏](../notes/format-toolbars.md)、选区格式操作、状态栏格式切换 | `src/ui/style.css`、`src/ui/source-tools.js`、`src/ui/text.js`、`src/indent.js`、`src/ui/whitespace.js`、`src/source-format.js` | `toolbar.test.cjs` |
| [编辑与导航回归](../skills/inkleaf-verify-productivity/SKILL.md)、设置搜索与改键 | `src/ui/productivity.js`、`navigation.js`、`extras.css`、`src/source-entry.js` | `productivity.test.cjs`、`modes.test.cjs`、`tabs.test.cjs` |
| [TIP、操作指引与快捷键分层](../notes/operation-guidance.md)、中文右键菜单 | `src/ui/tips.js`、`guide.js`、`guide.css`、`productivity.js`、`navigation.js`、`src/main.cjs` | `productivity.test.cjs`、`modes.test.cjs`、`reading.test.cjs`、`ai.test.cjs` |
| [即时模式行内源码](readonly-preview.md) | `src/ui/inline.js`、`source.js`、`author.js`、`position.js` | `inline.test.cjs`、`reading.test.cjs` |
| 表格解析、序列化和布局 | `src/ui/tables.js`、`style.css` | `table.test.cjs` |
| [版本创建、Agent 基线、备份、对比与分批恢复](versions.md) | `src/versions.cjs`、`src/paged-version.cjs`、`src/git.cjs`、`src/ui/studio.js`、`src/ui/compare.js`、`versions.js`、`compare.css` | `collaboration.test.cjs`、`productivity.test.cjs`、`git.test.cjs`、`workspace.test.cjs`、`reliability.test.cjs`、`tabs.test.cjs`、`text.test.cjs`、`smoke.cjs` |
| Mermaid 渲染与缩放、Mermaid 和 LaTeX 模板 | `scripts/dist/prepare.cjs`、`src/diagrams.cjs`、`src/ui/diagrams.js`、`src/ui/document-view.js`、`diagram-layout.js`、`catalog.js`、`templates.js`、`templates.css` | `templates.test.cjs`、`mermaid.test.cjs` |
| [跨文件查找与撤销](../notes/workspace.md) | `src/versions.cjs`、`src/workspace.cjs`、`src/search-worker.cjs`、`src/ui/matching.js`、`src/export-files.cjs`、`studio.js`、`workspace.js` | `workspace.test.cjs`、`reliability.test.cjs`、`text.test.cjs` |
| 标题、粘贴图片、资源和导出 | `navigation.js`、`src/assets.cjs`、`src/export.cjs`、`src/word.cjs`、`author.js`、`export.js` | `workspace.test.cjs`、`productivity.test.cjs` |
| [启动性能](../../docs/architecture/session-startup.md)、[内存实测与原始数据](../../docs/architecture/reading-memory.md)、[阅读性能](../../docs/architecture/reading-performance.md)、[跨段跳转](../../docs/architecture/reading-jumps.md)、延迟渲染与包体 | `performance.js`、`document-view.js`、`reading-layout.js`、`diagrams.js`、`progress.js`、`position.js`、`scripts/dist/` | `npm run performance`、`npm run performance:open`、`node tests/switch-performance.cjs`、`npm run performance:startup`、`npm run performance:reading`、`npm run performance:jumps`、`npm run performance:memory`、`memory.test.cjs`、`templates.test.cjs`、`mermaid.test.cjs` |
| 查找、替换和匹配 | `src/ui/find.js`、`matching.js`、`workspace.js` | `find.test.cjs`、`workspace.test.cjs` |

表中省略目录的界面文件均在 `src/ui/`。渲染进程的普通脚本按 `index.html` 中的 `defer` 顺序共享顶层绑定。新增脚本要检查加载顺序和命名冲突。沿用现有代码风格，避免无关格式化。

## 按任务选择流程

- 测试分层见[选组](../../tests/plan.cjs)、[执行记录](../../tests/execute.cjs)和[运行器回归](../../tests/runner.spec.cjs)。用 `npm run test:plan` 预览，按同一目标只运行一个层级。
- [读写与外部刷新](document-persistence.md)对应[保存验证](../skills/inkleaf-verify-persistence/SKILL.md)。[页签操作](tab-menu.md)单独处理批量关闭、删除与系统定位。
- [远端同步](sync.md)和[更新信任边界](updates.md)对应[发布技能](../skills/inkleaf-release/SKILL.md)。构建与分发见[分发约定](../../scripts/dist/AGENTS.md)。
- 新增主题先查索引，优先修订已有结论。说明适用边界、实现入口、可复现的检查方法。计划中的能力留在[路线图](../../docs/roadmap.md)。运行 `npm run check:knowledge` 校验链接、索引、技能与组名。行为仍需对照实现和测试核实。

## 修改时保持的行为

- **文档完整性**。先看 `src/ui/source.js` 的 `documentValue` 和 `project`。源码和分屏从 CodeMirror 取值，即时模式用 Vditor。渲染结果未变时保留原始 Markdown。仅浏览、切换模式或查看批注不能触发重写。自动保存默认关闭，测试时覆盖未保存编辑和多标签页切换。
- **通用文本**。未显式转换时保留编码、BOM、缩进和换行。仅切换字符集或换行符也要纳入保存和冲突判断。源码与只读模式共用 CodeMirror，切勿将配置文件送入 Vditor。大文件分页时只能读取。新增格式时同步检查打开、另存、链接、目录、安装器的打开方式和许可。
- **Markdown 模式与位置**。`Ctrl+E` 按「即时 → 分屏 → 源码 → 阅读」循环。每个标签页独立记忆模式和阅读位置。分屏按内容锚点双向同步，验证长文、图表和公式异步渲染后的定位。
- **交互一致性**。三种可编辑模式都支持格式工具栏和撤销。阅读模式只读，保持主题和正常鼠标交互，允许查找、复制和单击链接。即时模式用 Ctrl 加单击打开链接。Markdown 链接默认新建标签，已打开则复用。
- **表格**。保留未编辑表格的原文和对齐语义。新建表格使用紧凑的 `|---|` 分隔行。英文按单词换行，滚动时检查操作栏未被标签栏遮挡。
- **[页签操作](tab-menu.md)**。右键菜单以命中的页签为目标，定位和复制文件时保留当前文档。批量关闭复用保存确认，取消后停止。删除文件须在主进程核实路径和当前打开的文件标识，确认后移到回收站。测试用临时文件和回收站替身。
- **备份清理**。自动清理仅作用于自动备份。用户在设置中可按筛选结果显式选择自动或手动备份，确认后仅删除选中项，排除恢复草稿。设置窗口在系统失焦、切屏或操作确认框时保持打开。
- **Git 批注**。Markdown 按阅读块定位，通用文本使用 CodeMirror 逻辑行，分页时随页刷新。默认查看当前正文（含未保存内容），对比默认为无。过滤只用于匹配，恢复用原始源码范围。差异位置条、批注和宽度拖动柄的点击区域不能重叠。仅执行只读查询，在阅读模式下展示差异。检查滚动后标识不会堆积，切换标签时批注不会串页。
- **构建依赖**。`app-builder-lib@26.18.1` 的覆盖规则将间接依赖 `plist` 固定到 5.0.1。升级打包工具时用 `npm ls plist` 核对是否仍需覆盖，复查 `npm audit` 与 Windows 构建结果。
- **进程边界**。将打开的文档视为不可信输入。保留沙箱、上下文隔离、关闭 Node 集成、内容安全策略和 Mermaid 严格模式。文件系统、外部链接和 Git 操作放在主进程，通过现有 `desktop` 桥接调用，主进程校验参数和路径。
