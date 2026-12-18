---
name: inkleaf-verify-ai
description: 修改 InkLeaf AI 助手的网页隔离、API 请求、选区或写回时验证隐私与编辑行为。
---

# AI 助手验证

1. 清除 INK_BIN，运行 node scripts/dist/prepare.cjs 和 node tests/ai.test.cjs。用独立用户目录、模拟网页与本机 HTTP 服务，不读取真实密钥或真实文档。
2. 核对选区外的标记没有进入请求。检查网页不存在 desktop 和 require，连接测试不带文档，地址变更不继承密钥，拒绝非本机 HTTP。
3. 验证首次授权、取消、手动复制、元宝与千问的空白编辑器填入、已有草稿保护、等待期间切换标签取消，以及没有触发回车和发送。验证即时、分屏、源码、阅读和 TXT。检查撤销、停止生成、过期回答、流式末段以及关闭面板。
4. 将 INK_BIN 指向解包的 InkLeaf.exe，重复回归。需要验证线上页面时只打开公开首页，不提交用户内容。区分页面能加载、账号能登录和模型能回答三个结果。
