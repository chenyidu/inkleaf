# InkLeaf Lab · Tauri + WebView2 验证

此目录为独立的 Windows x64 原型。正式客户端、版本号、关联、发布脚本和自动更新渠道保持不变。程序标识为 `local.inkleaf.webviewlab`。

**原型不会保存编辑。** 点击工具栏文件夹可打开 UTF-8 文本的内存副本，关闭程序即丢弃。在预装 WebView2 的电脑上直接运行 `inkleaf-lab.exe` 即可。点击「导出 PDF」将生成文件并显示路径，默认目录为 `%LOCALAPPDATA%\local.inkleaf.webviewlab\exports`。目前仅覆盖基本正文和内嵌渲染，不支持从磁盘加载相对路径图片。

## 验证范围

- 直接复用现有 `src/ui`、Vditor、CodeMirror、Mermaid、KaTeX、字体和网页填入函数。仅在暂存副本中替换 Electron 预加载桥接。Rust 提供三个命令，分别处理网页窗格、输入框操作和 PDF。
- 「AI」默认使用离线模拟页。选「离线测试 · 元宝」或「离线测试 · 千问」，输入 `@总结文档`，可在模拟页查看实际组合的输入。切换到真实网站时只允许填入预设的固定测试文本，真实网页不能自动发送。登录跳转、第三方弹窗和会话持久化尚未打通。
- 除已列出的功能外，主进程能力尚未迁移。请勿用原型处理重要内容或登录生产账号。没有安装、卸载、升级或签名验收。

## 复现

在仓库根目录使用 PowerShell 7，准备 Node.js 24、Windows x64 Rust MSVC 工具链、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。依赖版本由本目录的 Cargo.lock 和主仓库 package-lock.json 固定。验证机使用 Rust 1.100.1、Tauri CLI 2.13.1 和 WebView2 150.0.4078.96。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$lab = Join-Path $PWD 'dist/temp/tauri'
New-Item -ItemType Directory -Force $lab | Out-Null
$env:CARGO_TARGET_DIR = Join-Path $lab 'target'
npm ci
node scripts/dist/prepare.cjs --package
npm install --prefix $lab --no-audit --no-fund @tauri-apps/cli@2.13.1
node prototypes/tauri/prepare.cjs
Push-Location prototypes/tauri
try {
    & "$lab/node_modules/.bin/tauri.cmd" build --bundles nsis --ci
} finally {
    Pop-Location
}
node prototypes/tauri/verify.cjs
Get-ChildItem "$lab/target/release/bundle/nsis/*.exe" | Select-Object Name,Length
```

如需验证真实网站的匿名访问，可在验证命令后追加 `--live`。脚本使用隔离的 WebView2 数据目录和临时回环调试端口，输出 `results.json`、`editor.png`、`sample.pdf` 和 `multi.pdf`。真实网页状态独立记录，需查看 `live` 字段。安装 PyMuPDF 后运行 `python prototypes/tauri/verify_pdf.py` 可检查页数、A4 尺寸和关键文本，再打开生成的 PNG 复核版面。

初次构建需要下载 Rust 依赖和 NSIS 工具。网络无法自动获取 NSIS 时，使用匹配 Tauri CLI 的 NSIS 3.13 和 nsis_tauri_utils 0.6.1，按 CLI 给出的摘要核验后放入 `$env:CARGO_TARGET_DIR/.tauri` 对应缓存位置。测试结果与工期见[迁移评估](assessment.md)。
