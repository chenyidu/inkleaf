# Agent 终端与批注协作

顶部 AI 只打开终端，选择 Claude Code 或 Codex。选区快捷键及复制按钮只写剪贴板，禁止自动粘贴和发送。行号使用 Markdown 源码的 1 基坐标，结束在下一行行首时排除该行。无法定位时要求在源码中重选。保留 aiNotes 数据与历史批注，原有网页及 API 的配置、对话不再读取或修改。

## 增量接入、互不干扰、可独立卸载

- 增量接入。先识别客户端及当前项目已有的 MCP、Skill。Claude Code 新建和 --resume 均按缺项组合 --plugin-dir 和 --mcp-config，禁止 strict 模式、替换用户主目录或重写项目配置。无法判定、同名冲突时不注入。Codex 仅提供永久安装。未确认增量接入方式的客户端不提供临时选项。DSH 尚无适配。
- 互不干扰。设置里的永久安装按客户端分别调用原生 MCP 命令，Claude 只操作 user 范围。用户数据 agents 下的 mcp、skills、adapters 是应用资源，runtime 存运行凭据，不写入日志或仓库。客户端注册脚本、Skill 目录及 installed 记录独立。永久开关和终端临时使用分别计数，收起面板不释放，等待终端宿主实际退出才撤销临时通道并返回首页，避免立即恢复时误判会话占用。自动开启的服务在最后一个已知注册移除后才可停用，手动开启保持原样。连接时间来自实际 MCP 请求。工具发现允许离线使用，不能以 tools/list 成功作为连通证据。设置中单独以 --check-connection 启动受管脚本，等待本地服务应答并核验对应客户端的请求时间。
- 可独立卸载。每个客户端分别管理 MCP、Review Skill、Writing Skill。安装和删除前重新核验目标、注册内容与文件散列。外部同内容只复用，无可靠归属、内容改变、冲突或检测失败都不覆盖、不删除。只移除受管文件和空目录，不递归删除客户端目录。回归覆盖用户修改、同名复用、单项缺失、跨客户端卸载、临时服务与永久安装并存。
- 历史只按需读取 Claude projects 或 Codex sessions 的 JSONL 首尾及会话索引，在 [历史查询](../../src/claude-history.cjs) 中按时间及 ID 排序，每页 50 条，多读一个匹配判定能否继续。按目录、关键词搜索整个快照，完整 UUID 优先按文件名筛选。同一面板复用已读摘要，刷新、切换客户端或范围时重建快照。新查询使旧请求失效，追加页保留选择和恢复目录。原目录和 UUID 交给原生 --resume 或 resume。无法确认使用状态时不宣称会话空闲，列表不完整时保留原生选择器及完整 ID 入口。

## 旧版 Codex 安装归属

- 启动及重新检查时，旧 MCP 必须匹配用户数据根目录的 inkleaf-review-client.cjs、已知发行脚本散列、原 Node 启动参数及仅含 command 和 args 的用户级注册。审阅和写作分别核对旧版 review-skill.hash、writing-skill.hash 与各自 SKILL.md 的实际字节。缺失凭据时不凭名称接管。修改过的文件和额外配置保留。
- 迁移只补 agents/installed/codex 下缺失的组件记录，保留原注册、服务开关、脚本和 Skill 内容。更新由用户主动触发，旧 MCP 原位更新后读取 agents/runtime/codex.json，旧进程仍可用 review-endpoint.json。卸载以实际注册的入口为准，不删除其他入口。旧版 Skill 校验记录仅在对应组件更新或卸载且散列仍匹配时清理。
- 所有客户端新建与恢复共用插件提示。临时加载选项依据主进程返回的会话缺项生成，全缺显示插件，部分缺失只列缺项，完整安装、冲突或不支持时隐藏且取消勾选。MCP、审阅和写作 Skill 均可用时显示已安装，部分可用时列出已有组件并建议补齐，全部缺失时引导安装。已复用和可更新计为可用，冲突和检测失败单独提示。分开显示本地服务及可用更新，终端连接状态以收到 MCP 请求为准。

## 设置与恢复会话

- Agent 协作表按客户端分行，首次可见时检查，点击版本重新定位命令并检测。版本失败时禁用整行组件，主进程安装前再次检查版本及目标归属。Codex 配置摘要按文件状态缓存，手动检测强制刷新，实际增删不依赖缓存。复用与冲突项只读，最近请求移至悬浮卡。连接测试只对匹配内置脚本的注册发送 tools/list，核对服务收到请求。首次仅记录版本，后续升级只更新仍为可更新状态的组件。
- 恢复会话的搜索范围限定列表，记录的原工作目录决定启动位置。原目录失效才要求替代目录。列表占用剩余空间，搜索框不伸缩。空结果、所有目录和跨项目恢复都需覆盖。

## Claude Code 终端

- [终端](../../src/ui/claude.js)按需加载 xterm。Alt+Q 使用 aiRangeMarkdown，引用文件只传已保存路径。终端接受原生键盘事件，填入不自动回车。收起终端不关闭进程，不能记录终端输出、用户输入或路径。
- [主进程](../../src/claude.cjs)只启动固定程序，工作目录来自已打开文件或系统对话框。恢复用 --resume，禁止从 InkLeaf 自建历史推测 session ID。Claude Code 2.1.337 实测交互会话可在选择器恢复，外部 -p 生成的 sdk-cli 记录可能被选择器过滤，但传入完整 UUID 仍可续接。原生 ConPTY 由独立 Node 进程管理，打包时复制 win32-x64 conpty 模块、工作线程和宿主到 resources，避免 asar 路径及退出阻塞。
- 用 --plugin-dir 和 --mcp-config 加载 InkLeaf 管理的本地模板与 stdio 入口，不改 Claude 全局设置。仅当加载写作 Skill 时开放临时写作能力。Claude 自带编辑工具不受 InkLeaf 提案门控，禁止宣称受限审阅。协作回复沿用历史 codex 字段，界面显示 Agent。
- [专项](../../tests/claude-terminal.cjs)需本机安装 Claude Code，临时配置、真实 CLI、回环模拟模型，与其他 UI 测试串行运行。模型线上测试需另行授权。

## Codex 原会话审阅

- [配置](../../src/review-config.cjs)使用 codex mcp list/add/remove 维护用户级 stdio 注册，Skill 模板随应用打包，勾选组件后独立安装，安装 MCP 自动开启服务。不能覆盖同名外部配置。测试隔离 CODEX_HOME 和 USERPROFILE，保留 APPDATA 查找 npm 安装的 Codex CLI。
- [stdio 服务](../../src/inkleaf-review-client.cjs)无外部依赖，通过用户数据中的临时端口和密钥连接[主进程](../../src/codex-review.cjs)。服务仅绑定回环，拒绝 Origin。默认列出当前文件待处理与新解决待落实的批注。显式 scope 通过 list_comments 分页查询摘要，按客户端短期记录已列出的 documentId，仅允许按目标 ID 和独立快照读取正文、提交回复或落实已解决讨论。当前客户端可用的写作 Skill 或本次临时加载该 Skill 的 Claude 会话额外开放六项工具。仅活动讨论稿可在无待处理或待落实批注时读取正文，用 get_active_document 的 includeDiscussion 查看含已解决项的讨论。待决策问题由用户回复后才交给审阅。无监听、无心跳、不拉起模型。Skill 在用户原会话按需调用。
- [渲染层](../../src/ui/note-review.js)仅收集人工批注，未解决的新增批注和追问标为待处理。仅高亮、AI 批注不参与。提交时核验文件身份、全文与讨论快照、范围唯一性及跨条目重叠，回复纯文本展示、加密存储。普通 submit_batch_review 只写自然语言回复。仅用户新标记解决时置 awaitingChange，重开、追问、重新关联时取消。旧 resolved 和历史 edits 不授予权限。apply_resolved 只处理带该标志的已解决项，空修改只回复。按原文坐标一次拼接，先核验磁盘和基线，再保存正文并清除标志。
- [审阅 Skill](../../src/ui/inkleaf-review.md) 按文件、按提交调用 create_review_baseline，只传需修改的已解决且已定位的 commentIds。复核 verified 和 baselineId，以同一 snapshot 和 baselineId 调用 apply_resolved。跨文件两步传同一 documentId。版本准备不改变快照或批注，重复请求复用已核验版本。无正文改动不建版本。旧客户端未传标识时仍在写前兜底创建，明确传错标识时必须拒绝，不能回退。成功后按 when 和 source 指引用户用 Ctrl+D 核对。详见[版本规则](versions.md#文件身份与保留规则)。
- 讨论稿只接受 userData/discussions 下的普通 Markdown 文件。重命名保留物理身份、历史绑定和批注，更新监视及页签路径。归档始终由用户预览和选址，主进程再次核对原稿，独占新建目标，不能把 pending_user_confirmation 当作归档成功。
- npm test -- collaboration notes ai 使用临时目录、真实 Codex 配置子命令和 stdio 协议，不运行模型或读取工作文档。线上联调需单独授权。

## 来源关联与审阅

- 会话 ID 来自明确启动参数、客户端环境或用户选择。缺失时只按目录筛选，禁止猜测最近会话或自动执行。讨论稿关联按 vault.historyKey 存储在用户数据 agents/discussions，不能写入正文、归档或对外列出的草稿。测试需覆盖改名。
- reviewId 标识讨论。未读标志不影响快照。写入后 documentId 可能改变，按原范围重新获取，不复用旧授权。回归使用 collaboration、notes 和独立 Claude 终端联调。

## 结构性修改的审阅分流

- 两份模板由 review-config.cjs 分发给 Codex、Claude Code 和临时插件。审阅按影响范围分流，结构性批注短答且不传 edits，完整方案只进同主题讨论稿。当前已有 draftId 时原地迭代。Skill 是行为指引，MCP 不按字数截断回复。
- list_drafts 不切换文档，create_draft 和 open_document 会切换活动文档。先核对写作能力和同主题稿，读取所需原文并准备内容，再提交一次原文回复，最后打开稿件。非讨论稿无待处理和待落实批注后不能再调用 get_document。两步非原子，失败时核对是否已创建，不重复提交。切换后使用目标稿自己的 snapshot，每次 add_comment 后重新取快照。
- collaboration 回归覆盖短答无 edits、原文件字节不变、旧快照拒绝、提问回复与复用。协议测试不等同于真实模型遵循率验证。

## 跨文件审阅

- [工具定义](../../src/inkleaf-review-client.cjs)和[审阅模板](../../src/ui/inkleaf-review.md)共用 current、opened、directory、all。先收集分页结果再提交，避免待处理列表缩短后跳项。documentId 只从已关联的加密批注记录产生，返回后 30 分钟内有效。不得直接接受调用者提供的本地路径读取正文。
- [审阅](../../src/ui/note-review.js)优先取已挂载编辑器的当前值，未打开及节能文件只在定向请求时读取磁盘。提交检查文件身份、快照、批注版本和选区，后台回复不激活标签或直接写正文。关联方案用 topic，跨文件的 create_review_baseline 和 apply_resolved 逐文件核验各自基线，未打开文件走 reviewTarget 检查身份、批注修订和正文，再复用带冲突检查的保存流程。测试见[跨文件协作](../../tests/collaboration.test.cjs)。
- 审阅状态由 reviewPhase 映射旧字段。apply_resolved 每次生成一个轮次，只有具体改动的回复保存 change 及修改前后片段并设置 acceptance。待验收不在默认 MCP 待办中，普通回复、仅高亮不能触发验收。单条或按文件与轮次验收只更新加密批注，重新讨论清除待验收标记并保留历史。未打开文件需校验批注 revision 和身份。
- 对比稳定时，默认当前页签和指定 documentId 使用相同检查。inspect 始终以当前版本的 documentValue 生成快照，历史批注带版本标签和原选文，at 为 -1。允许读取、原线程回复和对当前已保存正文执行 create_review_baseline、apply_resolved。历史引文不能直接用于编辑。对比写入必须提供核验过的 baselineId，在原子保存成功后才调用 projectReviewedText 更新编辑器并清除旧恢复栈。refreshAfterReview 异步刷新对比，按源码行映射当前阅读位置，保留历史选择、分屏和忽略选项。禁止在对比中新增决策或归档。加载对比和未确认恢复时拒绝以上文档请求，范围目录仍只能返回摘要。异步读取批注前后都要核对活动目标和文件身份。

## Agent 正文与批注同步

- 已打开和未打开文件复用 `src/notes.cjs` 中的 prepareReview 与 reconcile。已验证基线后、原子替换前写入受系统加密保护的操作记录，含原文件和目标身份、原始字节摘要、批注版本及更新结果。正文落盘后只补批注，完成即清理。中断后启动、读取时检查，禁止重放正文或覆盖后来的修改。
- 侧栏「待 Agent 处理」筛选 resolved 和 awaitingChange 同时成立的讨论。历史批注关联到当前正文时保留 linkedFrom，撤回已解决条目的待执行标记。历史原文不能直接授权写入。

## 查询和定位性能

- 当前、已打开范围按物理身份直接查找，去重后只解密相应的批注。目录和全部文件复用主进程内存索引，以密文文件大小累计限制为 16 MiB。记录时间戳和文件身份只校验查询缓存，跨文件写入仍按最新字节与 revision 复核。新建、替换、删除、失联及恢复同步都必须反映在结果里。不要持久化明文原文或回复。
- MCP 翻页复用上次筛选排序。每次仍核对范围、搜索、文件身份状态、批注版本与编辑器中的实时记录。正文和渲染投影各有定位缓存，严格核对引文、偏移和上下文，重复内容无法消歧时保留未定位状态。
