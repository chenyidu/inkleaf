# 自动更新的信任边界

[发布流程](../skills/inkleaf-release/SKILL.md)只在 GitHub 建立发行版、上传附件和签名清单。Gitee 只同步代码与标签，不作为更新源或下载回退。

[更新源](../../src/updates.cjs)从 GitHub Latest 读取 latest.yml，预发布选项开启时按语义版本选择带清单的发行版。清单采用 JSON 格式。验签数据是去掉 signature 字段后按原字段顺序 JSON.stringify 编码的 UTF-8 字节。不要调整已签名清单的字段顺序。签名为 ECDSA P-256 / SHA-256，采用 IEEE P1363 编码。

[签名脚本](../../scripts/dist/sign.ps1)使用 Windows 当前用户已有的 CNG 密钥。Initialize 仅供首次建立独立信任根。换机或丢失密钥后，用新密钥签名的包无法通过既有客户端验证。轮换需在原密钥仍可用时，先用原密钥发布包含新公钥的过渡版本。失去原密钥时需手动安装受信任的新版。

关闭 electron-updater 自带的退出自动安装，由 requestQuit 依次完成保存确认和会话持久化。主进程复核缓存文件 SHA-512 后再调用 quitAndInstall。测试隔离目录禁用真实更新，使用临时签名和模拟下载，安装动作由替身记录。
