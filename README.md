# InkLeaf

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

InkLeaf 是 Windows x64 上的本地 Markdown 与通用文本阅读和编辑器。可以在排版后的正文里写作，也可以对照预览修改源码。内置 Mermaid、KaTeX、代码高亮和 Git 变更批注。

**代码仓库**　[GitHub](https://github.com/chenyidu/inkleaf) · [Gitee](https://gitee.com/chen_yidu/inkleaf)

## 快速开始

1. 从 [GitHub](https://github.com/chenyidu/inkleaf/releases/tag/v1.4.0) 或 [Gitee](https://gitee.com/chen_yidu/inkleaf/releases/tag/v1.4.0) 下载 InkLeaf 1.4.0 的 Windows x64 安装包 `InkLeaf.Setup.1.4.0.exe`。安装包尚未数字签名，校验方法见[安装说明](docs/manual/getting-started.md)。
2. 按 `Ctrl+O` 打开文档。点击新标签页的「新建文档」或按 `Ctrl+N` 直接创建 Markdown 草稿。在右下角选择 MD、JSON、YAML、XML 或 TXT，草稿后缀同步更新。
3. Markdown 文档按 `Ctrl+E` 在「即时 → 分屏 → 源码 → 阅读」间循环。点击标题栏的 **T** 打开格式工具栏，按 `Ctrl+Shift+M` 选择图表或公式。
4. 点击 Markdown 文件链接即可在新标签页打开代码和其他[文本文件](docs/manual/text.md)，无后缀也可以打开。已保存文件可在底栏切换编辑语言，文件名不变。JSON、YAML、XML 支持语法检查和 `Shift+Alt+F` 格式化。
5. 按 `Ctrl+S` 保存。自动保存默认关闭，可在底栏开启。编辑已保存文件时按 `Ctrl+Shift+D` 创建本地版本，按 `Ctrl+D` [查看历史与对比差异](docs/manual/git.md)。
6. 1.1.2 起默认从 GitHub 自动更新，也可在「设置 → 版本与更新」手动检查。更早版本请先手动安装 1.4.0。

选中文字，按 `Alt+Q` 即可就近向 [AI](docs/manual/ai.md) 提问。输入 `@` 选择指令并补充要求，例如 `@扩写 增加一个案例`。自定义 API 支持在选区旁预览改写，按 `Tab` 接受或 `Esc` 放弃。也可以按 `Alt+Q` 在光标处生成内容，或对选区逐段比较、继续修改。侧栏支持自定义指令，输入 `#` 可引用已打开的文档或章节。点击「展开」可检查本次提示词。网页版会自动加载，点击「发送」直接提交。自定义 API 支持在同一会话切换模型、`@批注` 和 `@审阅全文`。

[使用手册](docs/manual/README.md) · [快捷键](docs/manual/shortcuts.md) · [更新日志](CHANGELOG.md) · [本地开发与构建](docs/build.md)

## 开源许可

InkLeaf 采用 [Apache License 2.0](LICENSE)。随附组件和字体的许可见[第三方软件声明](THIRD_PARTY_NOTICES.md)。
