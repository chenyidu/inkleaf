# Markdown 代码块行号

[设置与预览](../../src/ui/app.js)中的 `cfg.lines` 仅控制 Markdown 代码块。源码、分屏左侧及通用文本的行号由 [CodeMirror](../../src/source-entry.js) 提供。

- Vditor 在异步高亮时读取 `preview.hljs.lineNumber`。只改初始化选项无法刷新现有代码块。保持内置编号关闭，避免两套编号叠加。
- `syncCodeLines` 在开关变化时更新所有标签的已高亮代码块。文档观察器负责后续异步渲染和新插入的代码块。已存在行号容器时跳过，防止观察器因自身的 DOM 修改反复触发。
- [样式](../../src/ui/style.css)使用 CSS 计数器生成行号。自动换行时用不可见的伪元素匹配每行的排版高度，避免依赖后台标签不可用的布局尺寸。行号与测量文本不应混入 `textContent` 或剪贴板。
- [模式回归](../../tests/modes.test.cjs)覆盖重复切换、重启恢复、正文与保存状态。修改布局后用包含长行、空行和短行的同一个代码块核对行号位置。
