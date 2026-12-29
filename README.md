# InkLeaf

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

InkLeaf 是 Windows x64 上的本地 Markdown 与通用文本阅读和编辑器。可以在排版后的正文里写作，也可以对照预览修改源码。内置 Mermaid、KaTeX、代码高亮和 Git 变更批注。

**代码仓库**　[GitHub](https://github.com/chenyidu/inkleaf) · [Gitee](https://gitee.com/chen_yidu/inkleaf)

正式版本和自动更新由 GitHub 提供。Gitee 同步代码与标签。

## 快速开始

1. 从 [GitHub](https://github.com/chenyidu/inkleaf/releases/tag/v1.6.1) 下载 InkLeaf 1.6.1 的 Windows x64 安装包 `InkLeaf.Setup.1.6.1.exe`。安装包尚未数字签名，校验方法见[安装说明](docs/manual/getting-started.md)。
2. 按 `Ctrl+O` 打开文档。点击新标签页的「新建文档」或按 `Ctrl+N` 直接创建 Markdown 草稿。在右下角选择 MD、JSON、YAML、XML 或 TXT，草稿后缀同步更新。
3. Markdown 文档按 `Ctrl+E` 在「即时 → 分屏 → 源码 → 阅读」间循环。点击标题栏的 **T** 打开格式工具栏，按 `Ctrl+Shift+M` 选择图表或公式。
4. 点击 Markdown 文件链接即可在新标签页打开代码和其他[文本文件](docs/manual/text.md)，无后缀也可以打开。已保存文件可在底栏切换编辑语言，文件名不变。JSON、YAML、XML 支持语法检查和 `Shift+Alt+F` 格式化。
5. 按 `Ctrl+S` 保存。自动保存默认关闭，可在底栏开启。文件保存后，在任一模式按 `Ctrl+Shift+D` 创建本地版本，按 `Ctrl+D` [查看历史与对比差异](docs/manual/git.md)。
6. 1.1.2 起默认从 GitHub 自动更新，也可在「设置 → 版本与更新」手动检查。更早版本请先手动安装 1.6.1。

点击 [AI](docs/manual/ai.md) 选择 Claude Code 或 Codex。选中文字后按 `Alt+Q` 打开面板并复制源码，在终端粘贴提问。两个客户端均可搜索和恢复历史会话，使用 MCP 与 Skill 起草文档、审阅批注。

按 **F1** 打开操作指引，按任务或快捷键搜索用法。

[使用手册](docs/manual/README.md) · [快捷键](docs/manual/shortcuts.md) · [更新日志](CHANGELOG.md) · [本地开发与构建](docs/build.md)

## 开源许可

InkLeaf 采用 [Apache License 2.0](LICENSE)。随附组件和字体的许可见[第三方软件声明](THIRD_PARTY_NOTICES.md)。
