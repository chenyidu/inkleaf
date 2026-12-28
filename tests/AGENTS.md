# InkLeaf 测试约定

从仓库根目录执行。清除遗留的 `INK_BIN` 和 `ELECTRON_OVERRIDE_DIST_PATH`，分层验证会拒绝使用外部程序。首次克隆或依赖变化时，开发和本地流程先执行 `npm ci`，发布和深度流程自行安装。每次只选一个满足需求的层级。桌面组共享焦点与剪贴板，必须串行，失败立即停止。

测试样本和隔离的 Electron 资料目录用 [临时目录工具](../scripts/dev-temp.cjs) 创建。传入简短的目录前缀，结尾加 `-`。本机路径可用 `.qa/temp-dir.txt` 或环境变量 `INKLEAF_TEMP_DIR` 指定，详见[开发与测试临时目录](../docs/build.md#开发与测试临时目录)。不清空公共临时目录及其他进程的文件。

## 选择流程

| 用途 | 命令 | 实际范围 |
| --- | --- | --- |
| 预览 | `npm run test:plan` | 列出分类、各层选组和发布建议，不启动应用 |
| L1 日常开发 | `npm run test:quick` | 按 Git 变更执行源码组。仅文档时只检查知识库，无变更时运行 smoke |
| L2 本地构建验证 | `npm run test:local` | 受影响的纯模块、重新构建、产物校验、打包 smoke 和受影响的桌面组 |
| L3 常规发布、完整业务回归 | `npm run test:release` | 纯模块和源码 smoke、重新构建、产物校验、全部打包桌面组 |
| L4 深度验证 | `npm run test:deep` | 完整源码回归、重新构建、产物校验、全部打包桌面组 |

- 预览、L1 和 L2 默认比较 HEAD 与工作区，含暂存、未暂存、删除和未跟踪文件。可加 `-- --base v1.5.5` 等有效起点纳入已提交改动。发布前用上一个正式标签预览。无法确定起点时直接选完整验证，涉及 Electron、electron-builder、构建规则变更或明确要求双轮全量时用 L4。L3、L4 的覆盖不随 Git 变更缩小。
- 每个分层命令可加 `-- --list` 只看分组。修改[运行器](run.cjs)时用 `npm run test:runner` 检查计划、失败和续跑。L3、L4 已包含这项检查、全新依赖安装、依赖树、审计、知识检查和所需的资源准备。避免另外运行一轮 `npm test`、`npm run dist` 或 `npm run test:packed`。
- 构建及安装包先保留在 `dist/temp/`，不改写根目录的正式发行文件。仅在用户授权发布且本轮通过后，按[发布技能](../.agents/skills/inkleaf-release/SKILL.md)转入正式分发。安装、签名与在线验证分开报告。
- 运行中和结束后查看 `dist/temp/tests/<流程名>.json`。核对退出码、status、各环境计划与通过数、去重后的业务组数、失败步骤和耗时。覆盖数按组计，不能据此推断行覆盖率。
- 先定位失败原因。环境中断且输入未变时，用原分层命令加 `-- --resume`，如 `npm run test:release -- --resume`。保留原来的起点和截图选项。仅复用同层上次未完成流程中已验证通过的组，失败组从头运行。变更源码、测试、依赖或已生成的产物后重新运行整个所选层级。不要手改记录、自动反复重试或沿用已通过的旧轮次。详见[选组和续跑](../.agents/notes/testing.md)。
- 新增业务组放在 `tests/<组名>.test.cjs` 并更新[映射](plan.cjs)及[索引](../.agents/notes/README.md)。默认组要能启动源码和解包应用。仅读取源码的组加入 modules。仅打包环境的检查放入[产物校验](../scripts/dist/verify.cjs)。性能基准、真实终端联调独立运行。

隔离窗口的退出与重启可参考 [modes.test.cjs](modes.test.cjs)。先持久化需恢复的测试状态，订阅 close 后通过应用的 exit 操作关闭，保留退出超时与重启后的断言。打包版从调试连接直接调用 app.exit(0) 曾在退出时超时。需要验证未保存提示的场景仍走正常关闭请求。

## 手动选组与专项

| 改动 | 推荐命令 |
| --- | --- |
| 查看当前分组，无需启动应用 | `npm test -- --list` |
| 基础交互、会话、保存 | `npm test -- smoke session session-store` |
| 文件读写、类型、页签 | `npm test -- text general tabs` |
| 即时模式行内编辑 | `npm test -- inline reading` |
| 人工批注、高亮和 AI 批注 | `npm test -- notes ai agent-config collaboration` |
| 外观、阅读与滚动 | `npm test -- modes reading memory` |
| 工具栏、表格、查找 | `npm test -- toolbar table find` |
| 图表、缩放和公式 | `npm test -- templates mermaid`。mermaid 组先用固定帧时钟检查快速滚动和缓存，再验证真实窗口 |
| 编辑效率、设置、操作指引、运行诊断 | `npm test -- productivity logs` |
| 版本、工作区与导出 | `npm test -- git workspace reliability` |
| AI 终端或自动更新 | `npm test -- ai` 或 `npm test -- updates` |

- Windows 专用工作集测试用 `npm run performance:memory`，需要 x64 Python 3，参数和结果字段见[内存记录](../docs/architecture/reading-memory.md)。该测试独立于常规回归，保持窗口前台并串行执行。
- 阅读跳转专项使用 `npm run performance:jumps`。分别将 INK_145、INK_146、INK_BIN 指向三个解包程序，将 INK_ROUNDS 设为 3，轮换顺序取中位数。清空三个路径时可单测源码。保持测试窗口可见，串行执行。区分混排定位耗时与最终图表就绪耗时。
- 性能专项使用 `npm run performance`，长文、后台回收及连续滚动使用 `npm run performance:reading`，重启恢复使用 `npm run performance:startup`，将 INK_BASELINE 和 INK_BIN 分别指向旧版和新版打包程序交替测量，使用 1、10、30、50 个标签各三次的中位数。启动专项可设 INK_ROUNDS 增加轮次。launch 和 windowMs 从自动化开始启动计时，domMs 和 rendererMs 从页面导航开始计时，两组有重叠。
- 如需目视核对，追加 `--screenshots`，例如 `npm test -- modes productivity --screenshots`，截图位于 `dist/temp/`。不要依赖截图代替断言。
- `npm test` 保留完整源码验证。`npm run test:packed` 可对当前解包程序单独执行原有 8 组专项，追加组名时去重。`npm run test:packed -- all` 只运行可验证解包程序的全部桌面组。手动命令用于排查，不提供续跑，不代替分层发布流程。

检查切换时是否闪白，可在设置 INK_BIN 后单独运行 [切换画面采样](switch-performance.cjs) `node tests/switch-performance.cjs`。可选 INK_BASELINE 和 INK_ROUNDS。仅打开合成样本，先验证能检测刻意隐藏的正文，再分别通过顶部页签和左侧目录切换。采样会增加开销，与计时专项分开串行运行。输出只包含统计值，不能据此保证每一帧都被采到。

## 终端专项

在已安装 Claude Code 的 Windows x64 环境单独运行 `node tests/claude-terminal.cjs`，使用隔离的 Claude 配置、虚构文档和回环模型。恢复旧会话后在分屏右侧新建批注，核对原线程的 MCP 回复。退出对比后解决当前批注，验证 list_comments、create_review_baseline 和 apply_resolved 的顺序及写入前后的完整内容。collaboration 组另验证历史版本标签、跨文件隔离、复用和失效。设置 INK_BIN 可切到打包版。与其余 UI 组串行执行，线上模型需独立授权。

## 安装与卸载

变更 NSIS、资料路径或清单时，执行深度验证和独立的 Windows 安装验证。前者不执行真实安装。后者只使用隔离的测试目录、测试资料和可安全使用的注册项。先确认没有其他安装或用户会话受影响。

1. 全新安装后检查私有 `data` 及标记。放入模拟会话、历史、子目录和安装目录下的无关文件。覆盖升级后核对逐文件摘要、注册表路径与程序版本。
2. 手动卸载时核对默认未勾选，完成后核对程序文件移除、资料和无关文件原样保留。原址重装，核对原资料仍能读取。另检查默认卸载与覆盖升级会移除应用缓存，保留 runtime 中的 Local State 以及其他持久资料。
3. 勾选删除，核对确认框目录和警告。点击「否」后程序与资料应完整。再次确认才删除测试资料，保留无关文件。首次启动并正常退出会留下空的账号目录。确认删除测试资料后再装，检查新安装仍会生成私有 `data`。另验证旧版非空目录升级保留、静默卸载、锁定及目录联接。禁止用真实档案做删除试验。

## Windows 快速检查

冒烟测试固定渲染视口为 1260 × 850，确保云端窄桌面也能验证默认栏宽和分屏拖动距离。涉及布局尺寸的用例应明确设置视口，或根据实际可用宽度计算预期值。

[Windows 工作流](../.github/workflows/windows.yml)在 master 推送、拉取请求和手动触发时先运行 `npm run test:runner`，再运行 `npm test -- session-store reliability smoke session`。源码运行器先检查知识库，纯模块和桌面交互串行执行。工作流只有读取仓库的权限，不安装到用户机器，不发布。正式发版仍按分发约定执行完整回归。

Git 组按仓库与版本读取、启动、版本切换、局部恢复、标识滚动、文本和分页输出耗时。每段单列测试准备仓库所用的同步 Git 命令耗时，交互阶段仍包含应用请求和页面等待。

## 测试质量

- 缺陷优先补可复现的断言。使用 Playwright、临时文件和独立的 `--user-data-dir`。替换系统对话框、回收站、外部服务和更新安装动作。涉及焦点、剪贴板或窗口时严禁并发，不干扰已安装客户端。
- 等待具体状态，核对磁盘字节、正文、焦点或实际渲染结果。同步谓词可用 `page.waitForFunction`。等待异步 IPC 结果使用 [waitForResult](wait-for-result.cjs)，逐次等待实际布尔值，异常直接失败。Playwright 1.66 会把异步谓词返回的 Promise 当成真值提前结束轮询。超时先定位原因，避免吞掉异常、固定休眠或无条件重试。仅在测试防抖、超时或禁止发生的事件时保留必要观察窗口。
- 依据进程退出码与最终汇总判定，失败记录组名和首个异常。修复后按本轮变更重新选组，发布前确认最终版本覆盖所需全部组。分开记录源码、打包、实际安装和在线验证，不能用模拟结果代替真实升级。

审阅性能使用 `npm run performance:review`。以 INK_BASELINE、INK_BIN 指定两版解包程序，INK_ROUNDS=3，交替串行运行，避免同时启动其他窗口测试或进行打包。数据口径和样本见[审阅性能](../docs/architecture/review-performance.md)。

打开与切换专项使用 `npm run performance:open`。INK_BIN 指向待测解包程序，可同时设置 INK_BASELINE 指向旧程序。设置 INK_ROUNDS=3 可逐轮交换先后顺序，默认使用合成样本。输出每轮的 build、round 和测量结果。可用 INK_ARTICLE 指定含 Mermaid 的本机 Markdown 路径，用 INK_TOP 指定恢复滚动高度。只测首次打开可加 INK_FIRST_ONLY=1。固定高度恢复时用 startOffset 和 nearestChart 核对首图出现或截止时的位置，区分图表未进入预加载范围与绘制慢。仅在合成短文上模拟编辑。可选 INK_PROBE=reading、edit、source、split，分别测逐图浏览与切回、即时光标和切换、源码与分屏首次投影。用 INK_PROBE=fling 测连续快速滚动 60 帧至末图、落点图表就绪时间和短暂停留后的图表绘制数量。用 INK_PROBE=return 测滚动到文末后回跳至末图。这两种测试可用 INK_CHART 指定落点图表序号（从 1 起），用 INK_STEP 指定每帧目标像素数，根据初始距离计算帧数，至少 7 帧。停稳 350 毫秒后再检查目标仍可见，shift 为落点至此时图表上沿的有符号位移（像素）。超时和移出视口应单独记录，不能记成零耗时或仅报告重跑后的成功结果。指定外部 Markdown 时无论成败都核对原始字节。默认流程首图观察至 4 秒，保留没有及时出现的记录，另报告是否在 900 毫秒内出现。performance:jumps 单列长文打开和空闲准备耗时，待同等数量的段落启用虚拟渲染后再比较跳转。两版保持环境、文档、滚动位置相同，使用独立配置并串行测试。指标说明见[阅读性能](../docs/architecture/reading-performance.md)。
