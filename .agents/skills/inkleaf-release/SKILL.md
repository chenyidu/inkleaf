---
name: inkleaf-release
description: 为 InkLeaf Windows 正式版生成并核验签名更新清单，检查 GitHub 和 Gitee 发行结果。
---

# 验证签名发布

按 [AGENTS.md](../../../AGENTS.md) 完成版本、远端、授权和回归检查。先读[密钥说明](../../notes/updates.md)。

1. 在发布用户的 PowerShell 7 中执行 npm run dist，随后运行 npm run release:sign。普通 npm test 不依赖发布密钥。签名失败时处理密钥或产物问题，不自动初始化新密钥。
2. 对比安装包、主程序和 package.json 的版本。将 dist/latest.yml 解析为 JSON 并交给 src/manifest.cjs 的 verifyManifest。核对 files[0] 的文件名、大小、SHA-512 和安装包实际值，并核对 SHA256SUMS.txt。只取同一轮构建的文件。
3. 在用户授权发布后，向 GitHub 草稿上传 dist 根目录中的同版 .exe、.exe.blockmap、SHA256SUMS.txt 和 latest.yml，逐件比较大小和 SHA-256。不要上传 dist/temp/latest.yml。
4. 正式发布后从 releases/latest/download/latest.yml 回读并验签。确认正式版标记、标签和 commit。核对 Gitee 发行页指向同一提交，超限附件提供 GitHub 下载链接和 SHA-256。明确区分清单签名和 Windows 代码签名。
