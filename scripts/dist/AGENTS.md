# 构建与分发

## 构建产物与文档

- 构建和分发实现放在 `scripts/dist/`。`npm start`、源码版 `npm test` 和 `npm run dist` 自动准备离线资源。修改上游入口或准备脚本，不直接编辑生成的 `src/vendor/`、`dist/temp/vendor/` 或打包后的文件。
- 构建中间文件和验证日志放在 `dist/temp/`。`dist/` 根目录保留安装包与 `SHA256SUMS.txt`，正式签名后还包含同版 `.blockmap` 和 `latest.yml`。同版本重建可能覆盖旧文件，发布时使用同一次构建的包和校验值。
- 依赖变更同步更新 `package-lock.json`，复核 `overrides` 和 `scripts/dist/licenses.cjs`。保留 Apache-2.0 项目许可，按实际分发内容更新[第三方声明](../../THIRD_PARTY_NOTICES.md)和[补充许可](../../licenses/ADDITIONAL-NOTICES.txt)。

- 核对 `dist/temp/win-unpacked/resources/` 中的 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`licenses/ADDITIONAL-NOTICES.txt` 和 `DEPENDENCIES.txt`。前三项与仓库原件逐一比较，依赖许可由本轮构建生成。

详见[开发与构建](../../docs/build.md)和[回归要求](../../tests/AGENTS.md)。正式版本只在 GitHub 发布。Gitee 只同步代码和标签，禁止创建发行版或上传附件。按[发布技能](../../.agents/skills/inkleaf-release/SKILL.md)核对版本、签名和远端结果。
