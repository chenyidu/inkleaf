---
name: inkleaf-verify-ai
description: 修改 AI 终端、复制引用、历史恢复、Agent 审阅或讨论稿时验证。
---
# 终端与协作验证

先读[边界说明](../../notes/ai.md)及[测试约定](../../../tests/AGENTS.md)。单独排查可运行 `npm test -- agent-config ai collaboration notes`，分层流程已覆盖的组无需重跑。检查会话筛选、源码选区和行号、批注与写作。隔离 USERPROFILE、CODEX_HOME、CLAUDE_CONFIG_DIR。验证已有内容不被覆盖、仅补缺项、独立卸载和终端退出后临时凭据回收。用模拟剪贴板，避免覆盖用户内容。

修改对比批注或审阅权限时，确保同一轮覆盖 collaboration、notes 和 git。手动选组时合并到一条命令。用隔离的 MCP 客户端核对即时浏览、分屏历史侧和查看历史版本的回复，检查当前页签与 documentId 两种请求。不要向个人文档添加测试批注。验证回复保留版本来源、过期快照和未确认恢复被拒绝、对比中允许已解决批注经核验基线后修改当前已保存正文，保留所选版本、阅读位置和展示方式。不得改写历史版本或在外部冲突、未保存时执行。

修改验收流程时，核验同轮多个修改的待验收数量，穿插答疑和重新讨论。跨目录验收未打开文件后核对原文和已完成筛选。

修改 Agent 写入时，用 collaboration 核对 create_review_baseline 后以同一快照和 baselineId 提交 apply_resolved，Ctrl+D 可读回修改前全文。覆盖已打开与未打开文件、多条修改同一版本、复用手动版本、仅回复不建版本、错误或删除版本及旧快照不能写入。修改连接测试时用 `node tests/agent-config.test.cjs` 核对通道缺失和恢复。

单独运行 `node tests/claude-terminal.cjs` 使用真实 Claude Code 和回环模拟模型，确认复制后无发送、主动粘贴并发送后收到原文、选择历史后恢复旧回答、审阅 Skill 读取分屏历史侧批注并通过 MCP 回复。核实原线程出现回复、保留分屏和原始文件。退出对比后核对已解决批注先建版本再改正文，原有历史仍可读。隔离目录，禁止并发 UI 测试，在线请求须独立授权。

涉及旧版归属时，可将 INK_LEGACY_FIXTURE 指向经核对的旧版 inkleaf-review-client.cjs 样本，再运行 agent-config 和 collaboration。样本仅复制到隔离目录。检查配置字节不变、附加参数拒绝接管、无需更新可直接卸载、原位更新后能连接。未提供样本时不得声称验证过旧 MCP 正向迁移。
