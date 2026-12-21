# Markdown 预览与图表

## 大纲阅读进度

[进度](../../src/ui/progress.js)按正文视口底部的累计非空白字数计算，章节跟随仍按原有位置。分屏用左侧 CodeMirror，源码通过坐标取偏移，渲染区用 Range 二分定位文字。不要按滚动高度换算字数或改变选区。大纲重建和切换面板时释放观察器。用 [模式回归](../../tests/modes.test.cjs)核对无标题长段落、回滚、悬停、空文和短文。

## 即时模式的行内源码

- [行内编辑](../../src/ui/inline.js)只处理即时编辑区，先锁定最外层行内节点，再通过块映射和克隆节点中的临时标记定位源码。无法唯一对应时保留原编辑行为。首次点击的坐标要在收起旧片段之前计算，提前收起长链接会改变下一处点击目标。
- 临时编辑区放在 Shadow DOM，原节点保留。通过 [documentValue](../../src/ui/source.js) 获取含编辑结果的源码，保存时不能用旧渲染值覆盖基线。退出后才将修改投影回正文。Vditor 的延迟撤销记录可能在编辑期间触发，必须延后到临时控件移除后再记录。
- [点击分发](../../src/ui/reading.js)保留阅读、分屏预览和 Ctrl+单击打开链接的行为。[补全](../../src/ui/author.js)按所在编辑区读取光标和选区，不能把 Shadow DOM 的 Range 写回主文档。
- [行内回归](../../tests/inline.test.cjs)检查单字符、相邻与嵌套、拖选、延迟快照、撤销、输入法事件、保存和补全。[阅读回归](../../tests/reading.test.cjs)连续单击不同链接，核对编辑目标和跳转。即时模式的 `#inkHint` 保留「单击编辑链接，Ctrl+单击打开」。Vditor 的 `a` 面板由 `customWysiwygToolbar` 区分，主动新建链接会同步聚焦输入框，自动弹出的三栏编辑框则隐藏。阅读与分屏预览悬停显示目标地址，模式切换时清理延时任务和已显示的提示。

## 只读预览中的 Mermaid 源码

[模式切换](../../src/ui/source.js)复用 Vditor 编辑器。阅读模式和分屏右侧都使用 .readonly，分屏左侧的 CodeMirror 独立显示源码。

点击 Mermaid 图表时，Vditor 在预览节点前的同级 pre 上写入行内显示样式。禁用编辑器不会清除该样式。[只读样式](../../src/ui/blocks.css)覆盖紧邻块级预览的源码块，避免重新设置编辑器内容或影响撤销记录。

升级 Vditor 后运行[阅读回归](../../tests/reading.test.cjs)，确认实际点击能展开源码，再检查只读区仅显示图表、分屏左侧保留源码、文档原文与修改状态不变。

## 长标签与缩放

Mermaid 会先在临时 SVG 中测量 HTML 标签，再把生成的 SVG 插入正文。仅为正文设置换行会使测量高度与实际行数不一致。在 175% 页面缩放下曾测得 200.00003 像素的标签宽度，Mermaid 与 200 做严格比较时未进入换行分支。两处 SVG 都需应用相同的换行规则。

[资源准备脚本](../../scripts/dist/prepare.cjs)在渲染前加载图表所需的内置字体子集。升级 Vditor 时核对 strict 安全模式及调用点，同时运行[缩放回归](../../tests/mermaid.test.cjs)与[模板回归](../../tests/templates.test.cjs)。判断是否裁剪时，比较文字 Range 和 foreignObject 的实际边界，仅检查 textContent 无法发现视觉裁剪。

时序图的 `Note over A,B` 使用 SVG `text`，注释宽度由参与者间距决定，流程图的 foreignObject 样式对它无效。资源准备脚本在 Mermaid 计算注释高度之前测量并换行，保留显式换行，让后续消息使用新的纵坐标。升级依赖时核对 `drawNote` 的纯文本调用点。回归时同时检查文字与背景框、SVG 边界、下一条消息的间距。

[图表预览](../../src/ui/diagram.js)将 SVG 副本置于独立的 Shadow DOM，隔离同名标记和样式。主文档与预览复用 [diagram.css](../../src/ui/diagram.css) 中的标签换行规则。预览副本中的 SVG 子元素可能重新启用鼠标命中和文字选择。在 Shadow DOM 内限定禁选规则，并在拖动开始时阻止默认选择。回归时从节点文字上起拖，检查位移量和选区。不要直接从编辑器移走原图，避免干扰文档变化检测和阅读定位。

## 块级预览窗格

[窗格控件](../../src/ui/blocks.js)放在正文外，通过 CSS anchor-name 跟随块的位置。控件容器保持 display: contents，定位由 Vditor 外层承担。将容器改成独立绝对定位层会使锚点失效，多个标题栏叠在左上角。外层用 overflow: clip，避免文末的控件撑出第二个页面滚动区域。

Vditor 为高亮代码写入行内 max-height。固定高度时覆盖该值，由预览窗格处理纵向滚动。用长于一屏的代码块做[阅读回归](../../tests/reading.test.cjs)，检查滚轮实际改变窗格的 scrollTop。分屏重建正文时根据块类型和源码匹配已有状态，不能仅按块序号复用。

## 通用文本排版

通用文本和 Markdown 源码共用 CodeMirror。用 [source.css](../../src/ui/source.css) 中的 .textFile 区分文件类型，不能只看源码或阅读模式。通用文本的栏宽把手以 current.pane 为可用区域，Markdown 以 current.node 为准。空行用行内的 br 占位符识别，间距用 padding 以便 CodeMirror 测量行高。修改后用 [通用文本回归](../../tests/text.test.cjs) 检查数值和滑块同步、只读切换、拖动、恢复与原文。

## 正文栏宽

即时与阅读模式的编辑器占满工作区，分屏右侧只占一半。[拖动处理](../../src/ui/navigation.js)应使用当前预览容器的宽度计算上限。正文居中，拖动一个像素改变两个像素的栏宽。双击切换铺满时保留固定宽度。
