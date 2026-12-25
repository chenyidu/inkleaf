# InkLeaf 测试约定

从仓库根目录执行。先清除遗留的 `INK_BIN`，否则源码和打包命令都会启动指定的二进制文件。新脚本命名为 `tests/<组名>.test.cjs`，由[运行器](run.cjs)自动发现。保留独立的 smoke 和性能基准。运行器串行启动进程、按组去重、打印耗时，失败立即停止。

隔离窗口的退出与重启可参考 [modes.test.cjs](modes.test.cjs)。先持久化需恢复的测试状态，订阅 close 后通过应用的 exit 操作关闭，保留退出超时与重启后的断言。打包版从调试连接直接调用 app.exit(0) 曾在退出时超时。需要验证未保存提示的场景仍走正常关闭请求。

## 选组

| 改动 | 推荐命令 |
| --- | --- |
| 查看当前分组，无需启动应用 | `npm test -- --list` |
| 基础交互、会话、保存 | `npm test -- smoke session session-store` |
| 文件读写、类型、页签 | `npm test -- text general tabs` |
| 即时模式行内编辑 | `npm test -- inline reading` |
| 人工批注、高亮和 AI 批注 | `npm test -- notes ai agent-config collaboration` |
| 外观、阅读与滚动 | `npm test -- modes reading memory` |
| 工具栏、表格、查找 | `npm test -- toolbar table find` |
| 图表、缩放和公式 | `npm test -- templates mermaid` |
| 编辑效率、设置、操作指引、运行诊断 | `npm test -- productivity logs` |
| 版本、工作区与导出 | `npm test -- git workspace reliability` |
| AI 终端或自动更新 | `npm test -- ai` 或 `npm test -- updates` |

- Windows 专用工作集测试用 `npm run performance:memory`，需要 x64 Python 3，参数和结果字段见[内存记录](../docs/architecture/reading-memory.md)。该测试独立于常规回归，保持窗口前台并串行执行。
- 阅读跳转专项使用 `npm run performance:jumps`。分别将 INK_145、INK_146、INK_BIN 指向三个解包程序，将 INK_ROUNDS 设为 3，轮换顺序取中位数。清空三个路径时可单测源码。保持测试窗口可见，串行执行。区分混排定位耗时与最终图表就绪耗时。
- 单模块按[索引](../.agents/notes/README.md)选择受影响组。跨模块合并为一条命令。公共基础、测试运行器、风险不明确或用户要求全量时直接运行 `npm test`，避免先重复跑专项。文档变更仅做知识检查和差异检查。性能专项使用 `npm run performance`，长文、后台回收及连续滚动使用 `npm run performance:reading`，重启恢复使用 `npm run performance:startup`，将 INK_BASELINE 和 INK_BIN 分别指向旧版和新版打包程序交替测量，使用 1、10、30、50 个标签各三次的中位数。
- 如需目视核对，追加 `--screenshots`，例如 `npm test -- modes productivity --screenshots`，截图位于 `dist/temp/`。不要依赖截图代替断言。
- 源码测试自动执行知识检查，每次命令只准备一次资源。打包测试直接启动解包应用，不能用另一轮产物。以下流程适用于打包、依赖变动和正式发布。

```powershell
# PowerShell 7.3+
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Remove-Item Env:INK_BIN -ErrorAction SilentlyContinue
npm ci
npm ls --all
npm audit
npm test
npm run dist
npm run test:packed
git diff --check
git status -sb
```

打包专项覆盖启动和离线资源、模板、文本与通用文件、Git、工作线程、终端与历史筛选、更新配置。根据本轮变更在同一命令追加组名，如 `npm run test:packed -- productivity reading`。涉及 Electron、打包规则或要求双轮全量时将上面的打包专项**替换为** `npm run test:packed -- all`。不要连续跑两个打包命令。用 `npm run test:packed -- --list` 确认选择。

## 终端专项

在已安装 Claude Code 的 Windows x64 环境单独运行 `node tests/claude-terminal.cjs`，使用隔离的 Claude 配置、虚构文档和回环模型。设置 INK_BIN 可切到打包版。与其余 UI 组串行执行，线上模型需独立授权。

## Windows 快速检查

冒烟测试固定渲染视口为 1260 × 850，确保云端窄桌面也能验证默认栏宽和分屏拖动距离。涉及布局尺寸的用例应明确设置视口，或根据实际可用宽度计算预期值。

[Windows 工作流](../.github/workflows/windows.yml)在 master 推送、拉取请求和手动触发时运行 `npm test -- session-store reliability smoke session`。源码运行器先检查知识库，纯模块和桌面交互串行执行。工作流只有读取仓库的权限，不安装到用户机器，不发布。正式发版仍按分发约定执行完整回归。

Git 组按仓库与版本读取、启动、版本切换、局部恢复、标识滚动、文本和分页输出耗时。每段单列测试准备仓库所用的同步 Git 命令耗时，交互阶段仍包含应用请求和页面等待。

## 测试质量

- 缺陷优先补可复现的断言。使用 Playwright、临时文件和独立的 `--user-data-dir`。替换系统对话框、回收站、外部服务和更新安装动作。涉及焦点、剪贴板或窗口时严禁并发，不干扰已安装客户端。
- 等待具体状态，核对磁盘字节、正文、焦点或实际渲染结果。超时先定位原因，避免吞掉异常、固定休眠或无条件重试。仅在测试防抖、超时或禁止发生的事件时保留必要观察窗口。
- 依据进程退出码与最终汇总判定，失败记录组名和首个异常。修复后重跑受影响的组，发布前确认最终版本覆盖所需全部组。分开记录源码、打包、实际安装和在线验证，不能用模拟结果代替真实升级。

审阅性能使用 `npm run performance:review`。以 INK_BASELINE、INK_BIN 指定两版解包程序，INK_ROUNDS=3，交替串行运行，避免同时启动其他窗口测试或进行打包。数据口径和样本见[审阅性能](../docs/architecture/review-performance.md)。
