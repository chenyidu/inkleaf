# 开发与构建

Windows 客户端使用 Electron。选型依据和实测数据见[桌面引擎选型与对比验证](architecture/desktop-engine-selection.md)。

在 Windows x64 安装 Node.js 24、npm 和 Git。在仓库根目录执行以下命令。首次安装和打包可能需要下载 Electron 与 NSIS。

```powershell
npm ci
npm start
```

## 开发与测试临时目录

开发启动、打包工具和自动化测试默认使用仓库内的 `dist/temp/runtime/` 存放临时文件。若要换盘，在仓库根目录创建 `.qa/temp-dir.txt`，用 UTF-8 写入一行本机绝对路径。该文件已被 Git 忽略。需要临时覆盖时，在启动命令的终端设置 `INKLEAF_TEMP_DIR`，其优先级高于文件配置。

只调整当前开发进程及子进程的 `TEMP`、`TMP` 和 `TMPDIR`。不会更改 Windows 全局设置、已安装应用的用户数据、npm 共享缓存或正式安装包目录。测试进程正常通过后，自动清理自己创建的临时工作目录。构建中间产物、截图和回归记录仍在 `dist/temp/`。

## 项目布局

| 路径 | 内容 |
| --- | --- |
| `src/main.cjs`、`src/preload.cjs` | Electron 主进程与预加载桥接 |
| `src/ui/` | 界面、文档模式、模板、查找和批注 |
| `src/source-entry.js`、`src/source-format.js` | CodeMirror 入口与 Markdown 格式操作 |
| `src/git.cjs`、`src/links.cjs` | Git 基线读取与文件链接解析 |
| `src/files.cjs`、`src/ui/text.js` | 文件类型、编码、分页读取和通用文本模式 |
| `scripts/dist/` | 离线资源、打包配置、Windows 图标、安装器与校验文件 |
| `tests/` | 以临时用户目录运行的 Electron 集成测试 |
| `src/vendor/` | 本地启动与测试使用的离线资源 |
| `dist/temp/` | 打包用的离线资源、解包目录、调试配置与差分更新文件 |
| `dist/` 根目录 | 安装包、SHA-256 校验文件和正式发布的签名清单与差量文件 |

## 验证与分发

在 PowerShell 中清除遗留的 `INK_BIN` 和 `ELECTRON_OVERRIDE_DIST_PATH`。先用 `npm run test:plan` 查看变更范围，按目的选择一个命令。

| 目的 | 命令 |
| --- | --- |
| 日常回归 | `npm run test:quick` |
| 生成本地安装包并验证受影响功能 | `npm run test:local` |
| 常规发布前完整业务回归 | `npm run test:release` |
| Electron、构建规则变更或要求双轮完整验证 | `npm run test:deep` |

日常与本地流程默认比较 HEAD 和工作区，可用 `-- --base v1.5.5` 指定其他起点。发布与深度流程始终覆盖全部业务组，包括全新依赖安装、检查和审计。测试完成后查看 `dist/temp/tests/` 下对应的 JSON。遇到可解释的环境中断，输入和产物未变时可用原命令加 `-- --resume` 续跑。详细范围见[测试约定](../tests/AGENTS.md)。

也可使用 `npm test` 单独执行完整源码回归，用 `npm test -- text general` 手动选组，或用 `npm run test:packed` 验证已有解包程序。

启动、源码测试和打包会运行 `scripts/dist/prepare.cjs`，复制字体、渲染依赖并生成源码编辑器脚本。源码测试自动运行知识库结构校验，单独检查可执行 `npm run check:knowledge`。打包回归跳过源码准备。升级 Vditor 时需重新确认 Mermaid strict 模式与渲染测试。

打包配置见 `scripts/dist/electron-builder.cjs`。`after-pack.cjs` 写入图标与版本信息，`installer.nsh` 注册当前用户的文件打开方式并在卸载时清理。打包时，离线资源写入 `dist/temp/vendor/`，在应用内仍使用 `src/vendor/`。单独执行 `npm run dist` 会自动调用 `checksum.cjs` 将安装包移至 `dist/` 根目录并生成 `dist/SHA256SUMS.txt`。分层验证把安装包留在 `dist/temp/`，校验当前 ASAR、离线资源、许可、终端、更新配置和安装包摘要。仅在正式发行时，验证通过后立即运行一次 `npm run postdist` 转入分发目录。不要重新构建。

分发安装包时附上同一次构建的校验文件。免安装运行时需保留完整的 `dist/temp/win-unpacked/` 目录。当前流程不执行数字签名，也不自动上传产物。

## Windows 自动更新发布

同一提交与标签同步至 GitHub 和 Gitee。仅在 GitHub 创建发行版并上传附件。Gitee 只同步代码和标签，保留已有历史发行记录。

普通构建无需发布密钥。正式发布时，在本次构建完成后使用 PowerShell 7 运行 `npm run release:sign`，从 CHANGELOG 对应版本提取说明。签名脚本通过 Windows CNG 使用当前用户已有的 InkLeaf.Update.v1 密钥。私钥不写入仓库。客户端在 [manifest.cjs](../src/manifest.cjs) 内置验证公钥，签名不匹配时停止发布。此签名仅用于自动更新清单，不能代替 Windows 代码签名。

将 dist 根目录同一版本的安装包、同名 .exe.blockmap、SHA256SUMS.txt 和 latest.yml 一起上传 GitHub Release。请勿上传 dist/temp 内的未签名清单。差量下载不可用时会尝试完整下载。正式版使用 GitHub Latest，预发布版仅供主动开启预发布的客户端选择。独立分发的派生项目应替换仓库地址并配置自己的密钥对。

## 构建依赖检查

更新打包工具后执行 `npm run test:deep`。流程已包含 `npm ci`、`npm ls --all` 和 `npm audit`，审计只需执行一次。

当前 electron-builder 26.18.1 的部分传递依赖仍要求存在安全公告的旧版本。package.json 的 overrides 为打包工具指定了修复版本，涉及 ASAR、Universal、semver、minimatch、tar 和 temp 使用的 rimraf。升级 electron-builder 时逐项检查能否移除这些约束，并同步更新锁文件。

项目验证范围为 Windows x64 的 NSIS 安装包。Squirrel.Windows 和 macOS Universal 未做目标平台验证。

## 许可文件

运行 `npm run dist` 时，`scripts/dist/licenses.cjs` 读取 esbuild 实际打包的模块、离线依赖和字体，生成 `dist/temp/DEPENDENCIES.txt`。如所列依赖缺少许可文件，构建将停止，并显示对应包名。

打包后可在 `dist/temp/win-unpacked/resources/` 核对项目许可、第三方声明和依赖许可全文。升级 Vditor、markdown-it、图标等预构建资源时，需复核内嵌组件及其声明，并同步更新[第三方软件声明](../THIRD_PARTY_NOTICES.md)和[补充许可](../licenses/ADDITIONAL-NOTICES.txt)。

[项目首页](../README.md)
