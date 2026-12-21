# 格式工具栏的布局与验证

InkLeaf 有三套工具栏。即时模式使用 Vditor 生成的 `#work .vditor-toolbar`，Markdown 源码和分屏使用 [source-tools.js](../../src/ui/source-tools.js) 创建的 `#sourceToolbar`，通用文本使用 [text.js](../../src/ui/text.js) 控制的 `#textToolbar`。

- 即时模式工具栏在 `#work` 内，源码和通用文本工具栏在其外。阅读批注栏以正文视口顶部为起点，编号相对同一视口定位。用 `npm test -- notes toolbar` 检查展开和收起后批注总数按钮避开工具栏、编号仍与选文对齐。
- 底栏的 `#encoding`、`#eol`、`#whitespace` 分别控制字符集、换行和缩进。字符集默认重开文件，保存转码在「更多操作」里。不要给字符集入口加回固定的重开提示。即时编辑通过 Vditor 的 tab 选项设置，源码和文本通过 CodeMirror 的 indentUnit 与 Tab 键绑定设置。切换后也要更新已挂载但暂时隐藏的编辑器。底栏的 `#language` 对无路径草稿切换实际格式，对已有路径的文档（含 MD）切换当前页签的编辑语言，原文件名不变。用 `t.path` 区分两者，`t.draft` 只记录自动保存的内容。跨编辑器切换前用 `documentValue(t)` 获取实时原文，重建后按空白草稿基线、待保存编码和换行符重新判断修改状态。
- 状态栏使用 `appearance: base-select` 和 `::picker(select)` 控制菜单向上展开。点击「更多操作…」时在下一帧打开弹窗，防止同一次点击触发弹窗的外部点击关闭。参考 [checkStatusMenus](../../tests/text.test.cjs)，用实际点击验证菜单位置和弹窗是否保持打开，单用 `selectOption` 无法覆盖这个问题。
- 撤销、重做图标由文本工具栏提供。Vditor 挂载后只替换按钮内的 SVG，再由源码工具栏复用，避免丢失原始事件。正文右键菜单使用 Electron 原生菜单，可用 [测试辅助函数](../../tests/status-helpers.cjs) 模拟勾选。
- [不可见字符](../../src/ui/whitespace.js)在 CodeMirror 使用装饰，在 Vditor 使用正文外的画布。显示标记时不要向可编辑节点写入字符。验证时应同时检查未修改标志和保存后的文件字节。
- 在 [style.css](../../src/ui/style.css) 的共用选择器中维护对齐和内边距。显隐条件分开处理，Markdown 和通用文本各自记忆工具栏开关。
- [toolbar.test.cjs](../../tests/toolbar.test.cjs) 用首个可见按钮与工具栏容器的横坐标差检查左边距。TXT 隐藏了前几个结构化工具按钮，不能直接测第一个 DOM 子元素。
- 验证时保留足够的窗口宽度。按钮接近占满一行时，居中和左对齐的视觉差异很小。切换侧栏时容器本身会移动，应以容器边界为基准。
