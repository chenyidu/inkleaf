# InkLeaf 开发约定

适用于全仓。使用中文，沿用界面术语。面向 Windows x64 的 Electron 编辑器，使用 Node.js 24、npm、Git 和 PowerShell 7。命令从仓库根目录执行。本地启动用 `npm start`。首次克隆或锁文件变化后执行 `npm ci`，发布与深度验证会自动执行。开发和测试沿用[工作区临时目录配置](docs/build.md#开发与测试临时目录)。

长篇方案、评估和待决策报告可用已配置的 `$inkleaf-writing` 创建本地讨论稿，供用户批注。遵循用户指定的交付形式，正式文档按约定路径维护。简短答疑和常规开发汇报直接回复。

## 每次开发的流程

1. 查看 `git status -sb`，保留已有改动。按[知识库索引](.agents/notes/README.md)定位笔记、技能、实现与测试。先核对现状，发现过时约定时一并修正。
2. 修改前确定行为边界和验证范围。保留文档原始字节、未保存内容和进程隔离。按[测试约定](tests/AGENTS.md)用 `npm run test:plan` 预览，按目标选择一次快速、本地、发布或深度验证。失败续跑须核对输入和产物。涉及打包或依赖时另读[分发约定](scripts/dist/AGENTS.md)。
3. 修改后按实际结果同步知识。机制、限制和易错点写入对应主题笔记，重复操作提炼到 [.agents/skills](.agents/skills)，变更入口时更新索引。删除失效结论，不追加流水账。无新知识时说明已核对的主题即可。
4. 用户可见变化写入 [CHANGELOG 未发布](CHANGELOG.md) 和[使用手册](docs/manual/README.md)，首页只留快速入门。收尾时检查知识库（源码或分层流程自动执行，其他情况用 `npm run check:knowledge`）、执行 `git diff --check` 并复查未跟踪文件。报告实测范围、知识同步结果和未验证项。

## 提交与发布

- 仅按本次授权提交、推送、安装或发布。仓库公开，避免提交私密路径、凭据、真实文档、日志和构建产物。
- [远端同步](.agents/notes/sync.md)只提交一次。GitHub 和 Gitee 共用同一提交与标签。**正式发行、附件和自动更新只用 GitHub**。Gitee 只同步代码和标签。
- 正式发布执行[发布技能](.agents/skills/inkleaf-release/SKILL.md)，禁止自动新建签名密钥。
