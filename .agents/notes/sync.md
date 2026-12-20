# 提交与远端同步

1. 先检查当前分支、差异和待提交文件。核对 `git var GIT_AUTHOR_IDENT` 与 `git var GIT_COMMITTER_IDENT` 使用项目的公开隐私邮箱。仓库会公开，避免提交内部地址、凭据、工作邮箱、日志和构建产物。
2. **同一改动只提交一次**。按明确路径暂存，执行 `git diff --cached --check` 并检查暂存差异。用户授权推送时，默认仅同步 [GitHub](https://github.com/chenyidu/inkleaf) 和 [Gitee](https://gitee.com/chen_yidu/inkleaf)。
3. 本地 `master` 默认推送到 `publish`。推送前用 `git config --get branch.master.pushRemote` 和 `git remote get-url --push --all publish` 确认目标仅为上述 GitHub、Gitee 两个仓库。新克隆不会继承本地配置，若配置缺失或不符，先核实各远端地址，再分别向两个目标推送。
4. 在已核对配置的 `master` 上执行 `git push --dry-run --verbose`，确认只列出 GitHub 和 Gitee 后执行 `git push`。用 `git ls-remote github refs/heads/master` 和 `git ls-remote gitee refs/heads/master` 分别核对结果与 `git rev-parse HEAD` 一致。若只有一端成功，先检查分歧，再向缺失端补推同一提交。不要用强推处理普通同步失败。

正式版本按[发布技能](../skills/inkleaf-release/SKILL.md)一次推送分支和标签，跳过上述单独推送分支的步骤。Gitee 仅作为代码与标签镜像。
