---
name: inkleaf-verify-ai
description: 修改 AI 终端、复制引用、历史恢复、Agent 审阅或讨论稿时验证。
---
# 终端与协作验证

先读[边界说明](../../notes/ai.md)及[测试约定](../../../tests/AGENTS.md)。运行 `npm test -- agent-config ai collaboration notes` 检查会话筛选、源码选区和行号、批注与写作。隔离 USERPROFILE、CODEX_HOME、CLAUDE_CONFIG_DIR。验证已有内容不被覆盖、仅补缺项、独立卸载和终端退出后临时凭据回收。用模拟剪贴板，避免覆盖用户内容。

单独运行 `node tests/claude-terminal.cjs` 使用真实 Claude Code 和回环模拟模型，确认复制后无发送、主动粘贴并发送后收到原文、选择历史后恢复旧回答、审阅 Skill 调用 MCP。隔离目录，禁止并发 UI 测试，在线请求须独立授权。

涉及旧版归属时，可将 INK_LEGACY_FIXTURE 指向经核对的旧版 inkleaf-review-client.cjs 样本，再运行 agent-config 和 collaboration。样本仅复制到隔离目录。检查配置字节不变、附加参数拒绝接管、无需更新可直接卸载、原位更新后能连接。未提供样本时不得声称验证过旧 MCP 正向迁移。
