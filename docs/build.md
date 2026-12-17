# 开发与构建

在 Windows x64 安装 Node.js 24、npm 和 Git。在仓库根目录执行以下命令。首次安装和打包可能需要下载 Electron 与 NSIS。

```powershell
npm ci
npm start
```

## 项目布局

| 路径 | 内容 |
| --- | --- |
| `src/main.cjs`、`src/preload.cjs` | Electron 主进程与预加载桥接 |
| `src/ui/` | 界面、文档模式、模板、查找和批注 |
| `src/source-entry.js`、`src/source-format.js` | CodeMirror 入口与 Markdown 格式操作 |
| `src/git.cjs`、`src/links.cjs` | Git 基线读取与文件链接解析 |
| `scripts/dist/` | 离线资源、打包配置、Windows 图标、安装器与校验文件 |
| `tests/` | 以临时用户目录运行的 Electron 集成测试 |
| `src/vendor/`、`dist/` | 自动生成的资源与分发产物，不纳入 Git |

## 验证与分发

```powershell
npm test
npm run dist
$env:INK_BIN = (Resolve-Path 'dist/win-unpacked/InkLeaf.exe').Path
npm test
Remove-Item Env:INK_BIN
```

启动、测试、打包都会先运行 `scripts/dist/prepare.cjs`，复制字体、渲染依赖并生成源码编辑器脚本。此脚本将 Mermaid 设为 strict 模式，升级 Vditor 时需重新确认配置与渲染测试。

打包配置见 `scripts/dist/electron-builder.cjs`。`after-pack.cjs` 写入图标与版本信息，`installer.nsh` 注册当前用户的文件打开方式并在卸载时清理。打包后 `checksum.cjs` 为当前版本安装包生成 `dist/SHA256SUMS.txt`。

分发安装包时附上同一次构建的校验文件。免安装运行时需保留完整的 `dist/win-unpacked/` 目录。当前流程不执行数字签名，也不自动上传产物。

[项目首页](../README.md)
