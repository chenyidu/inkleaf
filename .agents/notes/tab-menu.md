# 页签右键菜单

[openTabMenu](../../src/ui/app.js) 的目标是右键命中的页签 t，后台页签与 current 可能不同。对磁盘文件执行操作时，打开菜单就记录路径，没有路径时隐藏入口。点击时关闭菜单，检查页签仍在且路径未变，避免另存后操作旧文件。

在资源管理器中选中文件可复用[主进程](../../src/main.cjs)的 reveal。它只接受 originals 中的路径，通过 shell.showItemInFolder 定位。侧栏和底栏也使用这个入口。

[页签回归](../../tests/tabs.test.cjs)在主进程替换 shell.showItemInFolder，核对传入的完整路径和当前页签。测试后台页签时使用含中文、空格和多个点的文件名，避免实际弹出系统窗口。
