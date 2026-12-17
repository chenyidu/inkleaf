---
name: inkleaf-verify-persistence
description: 在 InkLeaf 修改文件读写、外部刷新、自动保存、编码或换行转换时，设计并运行 Electron 回归测试，验证本地编辑和磁盘字节是否保留。
---

# 验证文档保存与刷新

从仓库根目录执行。先读[保存与外部刷新](../../notes/document-persistence.md)，按改动选择以下场景。复用 [text.test.cjs](../../../tests/text.test.cjs) 的临时目录、独立 Electron 配置和对话框替身。测试文档必须位于临时目录。

## 选择观察点

| 改动 | 操作 | 验收条件 |
| --- | --- | --- |
| 编码或换行 | 用带 BOM、混合换行和末尾换行的样本打开、切换模式、原样保存。再仅切换换行符，分别取消和保存 | 原样保存前后字节一致。仅改变换行选择也能标记修改，取消后恢复，保存后编码与 BOM 保留 |
| 外部刷新 | 分别对前台和后台文件进行同长度覆盖、临时文件替换、删除和重建 | 干净标签载入新内容，后台刷新不抢焦点。删除时保留缓冲区，重建后恢复 |
| 冲突处理 | 启用自动保存，编辑后立即从测试进程写入不同内容。等待冲突状态，再触发自动保存并取消手动覆盖 | 内存保留本地编辑，磁盘保留外部版本。撤回本地修改后能加载外部版本 |
| 另存或分页 | 跨 Markdown 与文本类型另存，或在日志最后一页追加内容 | 另存后仅跟踪新路径。分页仍为只读，页码有效时保留当前页 |

## 执行与判定

在独立 PowerShell 终端中运行针对性测试。按改动补充断言，涉及工具栏时再运行 `node tests/toolbar.test.cjs`。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Remove-Item Env:INK_BIN -ErrorAction SilentlyContinue
node scripts/dist/prepare.cjs
node tests/text.test.cjs
```

- 用 Playwright 的 `waitForFunction` 等待目标正文、冲突标志或保存完成，再读取磁盘。避免依赖固定延时或只检查提示文案。
- 构造预期字节时使用明确的样本和换行序列，避免调用被测编码函数生成期望值。失败时核对文件路径、当前模式、编辑器值、修改标志及第一个不同字节。
- 按 [AGENTS.md](../../../AGENTS.md) 的测试与构建要求决定后续回归范围。分开记录源码版和打包版的退出状态。遇到间歇性失败时保留失败场景，单独复测并重跑受影响的整轮测试。
