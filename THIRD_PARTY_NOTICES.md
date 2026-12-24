# InkLeaf 第三方软件声明

InkLeaf 自有代码使用 Apache License 2.0。下列组件及其资源由各自的权利人授权，保留各自适用的许可条款和版权声明。

## 在安装目录中查阅

- `resources/LICENSE` 为 InkLeaf 的 Apache License 2.0 全文。
- `resources/DEPENDENCIES.txt` 按本次构建的依赖记录组件名称、版本、许可及上游声明，包含源码编辑器实际打包的依赖和字体许可。
- `resources/licenses/ADDITIONAL-NOTICES.txt` 补充 Vditor 预打包组件及图标的声明。仓库中可查阅[相同文件](licenses/ADDITIONAL-NOTICES.txt)。
- `LICENSE.electron.txt` 与 `LICENSES.chromium.html` 随 Electron 运行时分发。

## 应用组件

| 用途 | 组件 | 许可 |
| --- | --- | --- |
| 内嵌终端 | @xterm/xterm、@xterm/addon-fit、node-pty | MIT，详见 DEPENDENCIES.txt |
| 桌面运行时 | Electron | MIT，Chromium 等依赖另见随附声明 |
| 自动更新与版本比较 | electron-updater、semver | MIT、ISC，传递依赖详见随附声明 |
| 即时编辑与阅读 | Vditor、markdown-it | MIT |
| 搜索路径过滤 | ignore | MIT |
| 文本比较 | jsdiff、diff-match-patch | BSD-3-Clause、Apache-2.0 |
| 源码与通用文本编辑 | CodeMirror、Lezer、语言支持及配套模块 | MIT |
| YAML 语法检查与格式化 | Prettier standalone、YAML 插件 | MIT，内含组件许可见随附声明 |
| Word 文档导出 | docx | MIT，传递依赖详见随附声明 |
| 文本编码转换 | iconv-lite、safer-buffer | MIT |
| 图标 | Lucide、Feather | ISC、MIT |
| 正文与代码字体 | Noto Sans SC、Noto Serif SC、霞鹜文楷、Inter、Lora、JetBrains Mono、Fira Code、Source Code Pro | SIL OFL 1.1 |

## Vditor 离线资源

InkLeaf 在构建时将 Vditor 中 Mermaid 的安全级别由 `loose` 修改为 `strict`。Vditor 的 MIT 许可仅适用于其自身代码。随包分发的资源包括以下组件，部分仅在打开相应类型的文档时加载。

- Lute 使用木兰宽松许可证第 2 版。Go 和 GopherJS 运行时代码另附声明。
- Mermaid、KaTeX、MathJax、Highlight.js、ECharts、WaveDrom 等各自保留上游许可。
- Viz.js 2.1.2 内含 Graphviz 2.40.1、Expat 和 zlib。[Graphviz 2.40.1 源码](https://gitlab.com/graphviz/graphviz/-/tree/2.40.1)依据 Eclipse Public License 1.0 提供。
- 其他图表、图标和语法高亮扩展的声明见补充文件。上游文件中保留的许可及版权说明同样适用。
