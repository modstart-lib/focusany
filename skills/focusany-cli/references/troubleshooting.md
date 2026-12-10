# 故障排查（CLI 与连接）

## 提示不能手写状态

先按顺序确认，再动手：

```bash
focusany doctor      # 环境、认证、MCP、模型、插件
focusany info        # dataRoot、日志目录、CLI 端口
```

## `focusany: command not found`

- 安装版在 `~/.focusany/bin/focusany`，确认已加入 `PATH`。
- 开发机用仓库产物：`focusany-pro/dist-cli/focusany-<os>-<arch>`。
- 在 SDK 项目里：`npx focusany cli <命令>`（仍需本机有 CLI）。
- 需要让 SDK/测试找到它：`export FOCUSANY_CLI=<绝对路径>`（CLI 自身不读这个变量）。

## 报错里出现 `is FocusAny running?`

- 读不到 `<dataRoot>/cli-auth.json`：桌面端没启动，或 CLI 与桌面端用的数据目录不一致。
- 先启动 FocusAny，再 `focusany info` 核对 `dataRoot` 与 `cliApi.endpoint`。
- 设置了 `FOCUSANY_DATA_ROOT` 时，确认启动应用时也带了同一个值（`ss-start-focusany` 这类启动器也读它）。

## `401 unauthorized` / `token mismatch`

- `cli-auth.json` 是桌面端生成的短期令牌；应用重启会重写。
- 重启 FocusAny 后重试，不要手改令牌。

## `connection refused` / 端口被占

- 端口本身就来自 `cli-auth.json`，不要照抄文档里的数字。
- `focusany doctor` 的 `mcp server` 失败说明 `61000` 不可用：多半是另一个 FocusAny 实例或别的进程占着，先退出多余实例。

## MCP 调用失败

- `MCP server unreachable`：桌面端没运行或 `61000` 被占。
- `MCP tool error: ...`：工具存在但执行抛错，看 `focusany log --plugin <name> --level ERROR`。
- `tools/list` 里没有该工具：插件没有 `backend.cjs` 的 `mcp.tools`，或名字拼错（工具全名 `<PluginName>-<tool>`，按第一个 `-` 切插件名）。

## CLI 看不到已安装插件

- 数据目录不一致：`focusany info` 的 `plugins` 与桌面端插件管理里的列表对比。
- 插件是目录插件且源码被移动/删除：`plugin info` 的 `root` 会指向不存在的路径，重新 `plugin install <目录>`。

## 技能安装失败

- `skill package not found`：用 `FOCUSANY_SKILL_DIR`（插件包）/ `FOCUSANY_CLI_SKILL_DIR`（CLI 包）指向技能目录，或把 `skills/` 放到当前目录、数据目录、CLI 可执行文件旁边。
- 只装上一个包：源仓库里缺另一个目录时会警告并继续；补上目录后重跑 `focusany skill install`。

## 日志里没有内容

- 日志按天切分：`log_YYYYMMDD.log`、`Plugin_<Name>_YYYYMMDD.log`，跨天要带 `--date`。
- 用 `focusany log --list` 看当天实际存在的插件日志名，注意插件名大小写。
