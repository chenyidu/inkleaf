---
name: inkleaf-release
description: 在用户授权发布 InkLeaf 正式版本或验证自动更新时使用。同步 GitHub 与 Gitee 的提交和标签，仅在 GitHub 发布并核验签名清单。
---

# 发布 Windows 正式版

1. 确认版本和授权范围。检查[远端同步](../../notes/sync.md)、[构建约定](../../../scripts/dist/AGENTS.md)和[签名密钥](../../notes/updates.md)。确认本地和两个远端的目标标签未占用，GitHub 无冲突发行版。若为中断重试，先比对已有提交、标签和附件，仅补缺项。
2. 需要升级时执行 `npm version <版本号> --no-git-tag-version`。同步 README、安装手册、锁文件和 CHANGELOG。签名脚本读取 `## 版本号 · 日期` 下的发行说明。清除 INK_BIN 和 ELECTRON_OVERRIDE_DIST_PATH，以最近正式发布标签为起点执行 `npm run test:plan -- --base <上版标签>`。按[测试约定](../../../tests/AGENTS.md)选择一次验证。常规执行 `npm run test:release`，涉及 Electron、构建器、分发规则变动或要求双轮全量时改用 `npm run test:deep`。命令已含依赖、审计、知识、构建和回归，禁止另行构建替换已测包。
   - 失败先排查。未改变输入或产物的中断可按[续跑约定](../../notes/testing.md)在原命令后加 `-- --resume`。修复代码后重新验证。
   - 核对退出码、`dist/temp/tests/` 中对应报告的 passed 状态、各环境通过数和业务组无缺项。记录复用数及耗时，检查 `git diff --check` 和 `git status -sb`。仅在授权发行时，紧接着对本轮产物运行一次 `npm run postdist`，将安装包转入 dist 并生成校验文件。若已完成转移则核对原产物，避免再次移动。
3. 核对安装包与主程序产品版本、许可文件和 SHA256SUMS.txt。运行一次 `npm run release:sign`，该脚本会验签并复制差量文件。核对 dist/latest.yml 的 files[0] 名称、大小和 SHA-512。失败时排查密钥或产物，不自动初始化密钥。
   - 涉及安装器、升级清理或用户数据位置时，在推送和发布前用本轮安装包完成[安装与卸载](../../../tests/AGENTS.md#安装与卸载)的隔离验证。核实覆盖升级、卸载保留、明确确认删除，记录结果。禁止对用户原件做删除验证。
4. 在 master 上创建一次发布提交和版本标签。核实 publish 仅指向两家代码仓库后，在 PowerShell 中运行以下命令。如缺少聚合远端，针对两个已核实的远端分别执行同一原子推送。

```powershell
$tag = 'v' + (node -p "require('./package.json').version")
git push --dry-run --atomic publish refs/heads/master "refs/tags/$tag"
git push --atomic publish refs/heads/master "refs/tags/$tag"
git rev-parse HEAD
foreach ($r in 'github','gitee') {
  git ls-remote $r refs/heads/master "refs/tags/$tag" "refs/tags/$tag^{}"
}
```

5. 原子性仅限单端。逐端核对分支与标签指向同一发布提交，附注标签以解引用结果为准。部分失败只补推缺失端，不强推。**Gitee 到此为止**，不创建发行版、上传附件或变更历史发行记录。
6. 仅向 GitHub 草稿上传 dist 根目录本轮 .exe、.exe.blockmap、SHA256SUMS.txt 和 latest.yml。不要上传 dist/temp/latest.yml。逐件比对大小和 SHA-256 后公开为正式版。验证非草稿、非预发布、标签与 Latest。回读 releases/latest/download/latest.yml 并用 src/manifest.cjs 的 verifyManifest 验签。报告提交、标签、测试、GitHub 直链、摘要、清单签名和 Windows 代码签名状态。

在 Windows 上，若下载 Electron 时遇到 `self-signed certificate in certificate chain`，先确认系统信任该证书链。可在当前 PowerShell 进程中执行 `Remove-Item Env:NODE_TLS_REJECT_UNAUTHORIZED -ErrorAction SilentlyContinue` 和 `$env:NODE_USE_SYSTEM_CA = "1"`，再用 Node.js 24 重试构建，保留 TLS 校验。

## 验证跨版本自动更新

- 构建前记录已安装客户端版本，核对旧安装包的公开摘要。保留旧版应用归档供核对公钥和验签代码。只在用户授权的环境执行实际升级。
- 发布后正常启动旧版，保留自动检查设置。指定 --user-data-dir 的测试进程会禁用更新。等待客户端自行发现和下载新版，核对待安装文件摘要与同版本发行附件一致。
- 正常退出触发安装，遇到未保存提示时尊重用户的处理要求。安装完成后重开客户端，核对运行版本和应用归档摘要。分别记录自动下载和实际安装是否通过。
