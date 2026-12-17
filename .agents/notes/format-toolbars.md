# 格式工具栏的布局与验证

InkLeaf 有三套工具栏。即时模式使用 Vditor 生成的 `#work .vditor-toolbar`，Markdown 源码和分屏使用 [source-tools.js](../../src/ui/source-tools.js) 创建的 `#sourceToolbar`，通用文本使用 [text.js](../../src/ui/text.js) 控制的 `#textToolbar`。

- [不可见字符](../../src/ui/whitespace.js)在 CodeMirror 使用装饰，在 Vditor 使用正文外的画布。显示标记时不要向可编辑节点写入字符。验证时应同时检查未修改标志和保存后的文件字节。
- 在 [style.css](../../src/ui/style.css) 的共用选择器中维护对齐和内边距。显隐条件分开处理，Markdown 和通用文本各自记忆工具栏开关。
- [toolbar.test.cjs](../../tests/toolbar.test.cjs) 用首个可见按钮与工具栏容器的横坐标差检查左边距。TXT 隐藏了前几个结构化工具按钮，不能直接测第一个 DOM 子元素。
- 验证时保留足够的窗口宽度。按钮接近占满一行时，居中和左对齐的视觉差异很小。切换侧栏时容器本身会移动，应以容器边界为基准。
