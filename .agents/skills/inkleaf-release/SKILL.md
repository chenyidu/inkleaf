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

在 Windows 上，若下载 Electron 时遇到 `self-signed certificate in certificate chain`，先确认系统信任该证书链。可在当前 PowerShell 进程中执行 `Remove-Item Env:NODE_TLS_REJECT_UNAUTHORIZED -ErrorAction SilentlyContinue` 和 `$env:NODE_USE_SYSTEM_CA = "1"`，再用 Node.js 24 重试构建，保留 TLS 校验。

## 验证跨版本自动更新

- 构建前记录已安装客户端版本，核对旧安装包的公开摘要。保留旧版应用归档供核对公钥和验签代码。只在用户授权的环境执行实际升级。
- 发布后正常启动旧版，保留自动检查设置。指定 --user-data-dir 的测试进程会禁用更新。等待客户端自行发现和下载新版，核对待安装文件摘要与同版本发行附件一致。
- 正常退出触发安装，遇到未保存提示时尊重用户的处理要求。安装完成后重开客户端，核对运行版本和应用归档摘要。分别记录自动下载和实际安装是否通过。
