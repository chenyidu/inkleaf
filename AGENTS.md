# InkLeaf 开发指南

本文件适用于整个仓库。默认用中文与用户沟通，保留界面中的中文术语。先查看 `git status -sb`、相关实现和测试，保留用户已有改动。按任务范围修改，提交、推送和发布遵循用户本次授权。

## 持续维护项目知识

每次修改前，按任务查阅相关笔记和技能。完成验证后，检查本次改动是否改变了已有结论或产生了可复用的经验，按需更新以下内容。

- **AGENTS.md** 保留全仓约定、模块入口和验证要求。开发流程或测试入口发生变化时同步修订。
- **[.agents/notes](.agents/notes/)** 按主题记录已核实的机制、约束、易错点和验证依据。先更新同主题笔记，删除过时结论。文件读写可参考[保存与外部刷新](.agents/notes/document-persistence.md)。
- **[.agents/skills](.agents/skills/)** 将可重复执行的工作流写入 `<技能名>/SKILL.md`。写明适用场景、操作步骤和验收条件，必要时附可运行的脚本。修改读写或格式转换时可使用[文档保存回归](.agents/skills/inkleaf-verify-persistence/SKILL.md)。

以当前实现和测试为准。避免重复记录、逐次追加工作日志或写入用户数据、凭据和本机路径。没有新增知识时沿用已有内容。变更后检查链接、命令及技能元数据，新增或修改脚本时实际运行验证。

## 从哪里开始

InkLeaf 是 Windows x64 上的本地 Markdown 与通用文本阅读和编辑器。使用 Node.js 24、npm、Git 和 PowerShell，在仓库根目录执行命令。首次克隆或锁文件变化后运行 `npm ci`，本地启动用 `npm start`。操作说明见[使用手册](docs/manual/README.md)，构建细节见[开发与构建](docs/build.md)。

| 修改目标 | 主要入口 | 对应测试（位于 `tests/`） |
| --- | --- | --- |
| [AI 助手](.agents/notes/ai.md)、内嵌网页、API 与写回 | `src/ai.cjs`、`src/ai-history.cjs`、`src/ai-fill.cjs`、`src/ui/ai.js`、`ai-tools.js`、`ai-context.js`、`ai-composer.js`、`ai-review.js`、`ai-messages.js`、`ai-notes.js`、`ai-diagram.html`、`ai.css` | [AI 验证](.agents/skills/inkleaf-verify-ai/SKILL.md)、`ai.test.cjs` |
| [自动更新](.agents/notes/updates.md)、清单签名 | `src/updates.cjs`、`src/manifest.cjs`、`src/ui/updates.js`、`scripts/dist/release.cjs` | `updates.test.cjs` |
| 窗口、会话、文件读写、外部刷新、标签页、保存 | `src/main.cjs`、`src/preload.cjs`、`src/ui/app.js` | `smoke.cjs`、`text.test.cjs`、`tabs.test.cjs` |
| 文本类型、编码、换行、分页、语法检查与格式化 | `src/files.cjs`、`src/ui/text.js`、`src/structured.js`、`src/source-entry.js` | `text.test.cjs`、`general.test.cjs`、`toolbar.test.cjs` |
| 阅读、链接、导航、[只读预览](.agents/notes/readonly-preview.md) | `src/links.cjs`、`src/ui/reading.js`、`diagram.js`、`diagram.css`、`blocks.js`、`blocks.css`、`navigation.js`、`source.js`、`style.css` | `reading.test.cjs` |
| 四种模式、外观、阅读排版、[代码行号](.agents/notes/code-line-numbers.md)、滚动定位 | `src/ui/index.html`、`app.js`、`appearance.js`、`source.js`、`source.css`、`position.js` | `modes.test.cjs`、`text.test.cjs` |
| [格式工具栏](.agents/notes/format-toolbars.md)、选区格式操作、状态栏格式切换 | `src/ui/style.css`、`src/ui/source-tools.js`、`src/ui/text.js`、`src/ui/whitespace.js`、`src/source-format.js` | `toolbar.test.cjs` |
| 状态栏场景提示、提示目录与中文右键菜单 | `src/ui/tips.js`、`style.css`、`navigation.js`、`src/main.cjs` | `modes.test.cjs`、`reading.test.cjs`、`ai.test.cjs` |
| 表格解析、序列化和布局 | `src/ui/tables.js`、`style.css` | `table.test.cjs` |
| 版本创建、对比与分批恢复 | `src/git.cjs`、`src/ui/studio.js`、`src/ui/compare.js`、`versions.js`、`compare.css` | `git.test.cjs`、`workspace.test.cjs`、`tabs.test.cjs`、`text.test.cjs`、`smoke.cjs` |
| Mermaid 渲染与缩放、Mermaid 和 LaTeX 模板 | `scripts/dist/prepare.cjs`、`src/ui/catalog.js`、`templates.js`、`templates.css` | `templates.test.cjs`、`mermaid.test.cjs` |
| [本地版本、跨文件查找与撤销](.agents/notes/workspace.md) | `src/versions.cjs`、`src/workspace.cjs`、`src/search-worker.cjs`、`studio.js`、`workspace.js` | `workspace.test.cjs`、`text.test.cjs` |
| 标题、资源和导出 | `navigation.js`、`src/assets.cjs`、`src/export.cjs`、`src/word.cjs`、`author.js`、`export.js` | `workspace.test.cjs` |
| 性能、延迟渲染与包体 | `performance.js`、`position.js`、`scripts/dist/` | `npm run performance`、`templates.test.cjs`、`mermaid.test.cjs` |
| 查找、替换和匹配 | `src/ui/find.js`、`matching.js`、`workspace.js` | `find.test.cjs`、`workspace.test.cjs` |

表中省略目录的界面文件均在 `src/ui/`。渲染进程的普通脚本按 `index.html` 中的 `defer` 顺序共享顶层绑定。新增脚本要检查加载顺序和命名冲突。沿用现有代码风格，避免无关格式化。

## 修改时保持的行为

- **文档完整性**。先看 `src/ui/source.js` 的 `documentValue` 和 `project`。源码和分屏从 CodeMirror 取值，即时模式用 Vditor。渲染结果未变时保留原始 Markdown。仅浏览、切换模式或查看批注不能触发重写。自动保存默认关闭，测试时覆盖未保存编辑和多标签页切换。
- **通用文本**。未显式转换时保留编码、BOM、缩进和换行。仅切换字符集或换行符也要纳入保存和冲突判断。源码与只读模式共用 CodeMirror，切勿将配置文件送入 Vditor。大文件分页时只能读取。新增格式时同步检查打开、另存、链接、目录、安装器的打开方式和许可。
- **Markdown 模式与位置**。`Ctrl+E` 按「即时 → 分屏 → 源码 → 阅读」循环。每个标签页独立记忆模式和阅读位置。分屏按内容锚点双向同步，验证长文、图表和公式异步渲染后的定位。
- **交互一致性**。三种可编辑模式都支持格式工具栏和撤销。阅读模式只读，保持主题和正常鼠标交互，允许查找、复制和单击链接。即时模式用 Ctrl 加单击打开链接。Markdown 链接默认新建标签，已打开则复用。
- **表格**。保留未编辑表格的原文和对齐语义。新建表格使用紧凑的 `|---|` 分隔行。英文按单词换行，滚动时检查操作栏未被标签栏遮挡。
- **[页签操作](.agents/notes/tab-menu.md)**。右键菜单以命中的页签为目标，定位和复制文件时保留当前文档。批量关闭复用保存确认，取消后停止。删除文件须在主进程核实路径和当前打开的文件标识，确认后移到回收站。测试用临时文件和回收站替身。
- **Git 批注**。Markdown 按阅读块定位，通用文本使用 CodeMirror 逻辑行，分页时随页刷新。默认比较当前正文（含未保存内容）与 HEAD。仅执行只读查询，在阅读模式下展示差异。检查滚动后标识不会堆积，切换标签时批注不会串页。
- **进程边界**。将打开的文档视为不可信输入。保留沙箱、上下文隔离、关闭 Node 集成、内容安全策略和 Mermaid 严格模式。文件系统、外部链接和 Git 操作放在主进程，通过现有 `desktop` 桥接调用，主进程校验参数和路径。

## 测试与构建

- 修复缺陷时，优先用对应脚本复现并补充断言。单独运行脚本前执行 `node scripts/dist/prepare.cjs`，再运行例如 `node tests/table.test.cjs`。新增测试要接入 `package.json` 的 `test` 命令。
- 测试通过 Playwright 启动 Electron，使用临时文档和独立的 `--user-data-dir`。无需 AI 操作。保留隔离，避免写入用户文档或干扰已安装的应用。
- 纯文档变更检查路径、链接、命令和差异。应用变更先清除 `INK_BIN`，跑相关测试，再跑 `npm test`。涉及依赖、打包或版本发布时，从 `npm ci` 开始执行下面的完整流程。任一步失败先排查，不能仅凭日志中出现部分 PASS 判断通过。

```powershell
# PowerShell 7.3+，在独立终端中执行
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Remove-Item Env:INK_BIN -ErrorAction SilentlyContinue
npm ci
npm ls --all
npm audit
npm test
npm run dist
try {
    $env:INK_BIN = (Resolve-Path 'dist/temp/win-unpacked/InkLeaf.exe').Path
    npm test
} finally {
    Remove-Item Env:INK_BIN -ErrorAction SilentlyContinue
}
git diff --check
git status -sb
```

两轮复用同一组脚本，分别测试源码版和解包后的应用。记录各轮实际通过数量。安装向导、文件关联、卸载和线上下载另行验证，报告中区分已测与未测项目。

## 构建产物与文档

- 构建和分发实现放在 `scripts/dist/`。`npm start`、`npm test` 和 `npm run dist` 自动准备离线资源。修改上游入口或准备脚本，不直接编辑生成的 `src/vendor/`、`dist/temp/vendor/` 或打包后的文件。
- 构建中间文件和验证日志放在 `dist/temp/`。`dist/` 根目录保留安装包与 `SHA256SUMS.txt`，正式签名后还包含同版 `.blockmap` 和 `latest.yml`。同版本重建可能覆盖旧文件，发布时使用同一次构建的包和校验值。
- 依赖变更同步更新 `package-lock.json`，复核 `overrides` 和 `scripts/dist/licenses.cjs`。保留 Apache-2.0 项目许可，按实际分发内容更新[第三方声明](THIRD_PARTY_NOTICES.md)和[补充许可](licenses/ADDITIONAL-NOTICES.txt)。
- 用户可见的变化写入 [CHANGELOG.md](CHANGELOG.md) 的「未发布」段，缺少时在顶部新增。首页保留快速入门，具体用法、快捷键和限制按主题更新 `docs/manual/`。

## 提交与远端同步

1. 先检查当前分支、差异和待提交文件。核对 `git var GIT_AUTHOR_IDENT` 与 `git var GIT_COMMITTER_IDENT` 使用项目的公开隐私邮箱。仓库会公开，避免提交内部地址、凭据、工作邮箱、日志和构建产物。
2. **同一改动只提交一次**。按明确路径暂存，执行 `git diff --cached --check` 并检查暂存差异。用户授权推送时，默认仅同步 [GitHub](https://github.com/chenyidu/inkleaf) 和 [Gitee](https://gitee.com/chen_yidu/inkleaf)。
3. 本地 `master` 默认推送到 `publish`。推送前用 `git config --get branch.master.pushRemote` 和 `git remote get-url --push --all publish` 确认目标仅为上述 GitHub、Gitee 两个仓库。新克隆不会继承本地配置，若配置缺失或不符，先核实各远端地址，再分别向两个目标推送。
4. 在已核对配置的 `master` 上执行 `git push --dry-run --verbose`，确认只列出 GitHub 和 Gitee 后执行 `git push`。用 `git ls-remote github refs/heads/master` 和 `git ls-remote gitee refs/heads/master` 分别核对结果与 `git rev-parse HEAD` 一致。若只有一端成功，先检查分歧，再向缺失端补推同一提交。不要用强推处理普通同步失败。

## 正式发布

- 按用户指定版本执行 `npm version <版本号> --no-git-tag-version`。将未发布记录整理为带日期的版本条目，更新 README 和安装手册中的文件名、链接，确认 GitHub 和 Gitee 均未占用目标标签。
- 完整验证通过后，核对安装包和主程序的产品版本、许可文件与 SHA-256。创建一次发布提交和版本标签（如 `v1.2.3`）。确认 `publish` 仅包含 GitHub 和 Gitee 后执行 `git push --atomic publish refs/heads/master:refs/heads/master refs/tags/v1.2.3:refs/tags/v1.2.3`，替换示例版本。原子性仅限单个远端，逐端核对分支和标签。
- `npm run dist` 只构建本地产物。按授权分别创建 GitHub 和 Gitee 正式发行版，确认非草稿、非预发布。按[签名与验收步骤](.agents/skills/inkleaf-release/SKILL.md)运行 `npm run release:sign`。GitHub 草稿上传安装包、校验文件、同版差量文件和已签名清单并核对后再公开。若 Gitee 附件超限，在发行说明中提供 GitHub 同版本直链和哈希值。
- 发布后验证发行页、附件大小和摘要，说明签名状态。向用户报告提交号、测试结果、下载链接和仍存在的限制。
