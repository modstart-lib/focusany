---
name: focusany-cli
description: Drive the FocusAny desktop app from the command line on Windows, macOS and Linux — locate or install the `focusany` CLI, self-check environment and auth (`doctor` / `info`), read app and plugin logs, list and call plugin MCP tools, install the AI skill packages, and debug connection or data-directory problems. Use when the user says "focusany 命令"、"用命令行操作 FocusAny"、"focusany 连不上 / 401"、"看 FocusAny 日志 / 插件日志"、"调用 MCP 工具"、"安装 FocusAny 技能"，或任何 FocusAny 任务需要 CLI 路径、数据目录、端口或登录态。
---

# FocusAny CLI

`focusany` 是桌面应用的命令行外壳：它读 `~/.focusany` 下的配置与令牌，用两个本地通道操作正在运行的 FocusAny。

| 通道 | 地址 | 认证 | 用途 |
| --- | --- | --- | --- |
| 本地 HTTP API | `http://127.0.0.1:<port>`，端口取自 `<dataRoot>/cli-auth.json` | `Authorization: Bearer <token>` | 插件、模型、导入、日志等 |
| 内置 MCP | `http://127.0.0.1:61000/mcp`（JSON-RPC 2.0） | 无 | 插件的 MCP 工具 |

插件怎么开发、导入、打包、发布，见 `focusany-plugin` 技能（`skills/focusany-plugin-dev`）；这个技能只讲 CLI 本身。

## 一、找到 CLI

1. 安装版：`~/.focusany/bin/focusany`（Windows 为 `%USERPROFILE%\.focusany\bin\focusany.exe`）。
2. 仓库构建：`make build-cli` 产出 `dist-cli/focusany-<os>-<arch>`（如 `focusany-linux-x64`、`focusany-win-arm64.exe`）。
3. 已装 `focusany-sdk` 的项目里转调：`npx focusany cli <命令>`；桥接仍要求本机已有 CLI 二进制，且直接 `npx focusany skill` 不可用（SDK 没这个命令）。
4. 不在 PATH：直接用绝对路径，或 `export FOCUSANY_CLI=<路径>`。`FOCUSANY_CLI` 由 SDK 的 `findCLI()` 和 `focusany-sdk/test` 读取，CLI 自身不认这个变量。

## 二、自检与环境

```bash
focusany doctor     # 数据目录、CLI 端口、API 认证、MCP、模型、插件、最近插件 ERROR
focusany info       # JSON：dataRoot / logsDir / kvdbDir / pluginDir / plugins / cliApi
focusany version
```

- `doctor` 有失败项时退出码非 0；先跑它，比逐个命令试错快。
- 数据目录优先级：`FOCUSANY_DATA_ROOT` > `~/.focusany/client.json` 的 `dataRoot` > 默认 `~/.focusany/data`。桌面端与 CLI 用同一规则，改的时候两边要指向同一目录，否则 CLI 看不到已装插件。
- 目录布局：`<dataRoot>/plugin/<Name>/` 是已安装插件，`logs/` 是日志，`kvdb/` 是数据库，`cli-auth.json` 是端口与令牌，`client.json` 是数据目录。

## 三、命令总览

| 分组 | 命令 | 需要桌面端运行 |
| --- | --- | --- |
| 环境 | `doctor`、`info`、`version` | 否（应用没启动时 `doctor` 会判失败） |
| 技能 | `skill`、`skill list`、`skill install`、`skill uninstall` | 否 |
| 插件 | `plugin list/info/install/uninstall/run/close/windows/eval/event/screenshot/smoke`、`plugin import/context` | 是 |
| 插件离线 | `plugin check`、`plugin release-prepare`、`plugin package` | 否（只读/写本地目录） |
| MCP | `mcp tools`、`mcp call` | 是 |
| 日志 | `log` | 否 |

插件命令的参数和语义见 `focusany-plugin` 技能；完整 flag 见 `references/commands.md`。

## 四、MCP 通道（调插件工具）

```bash
focusany mcp tools                                          # 全部工具，名字为 <PluginName>-<tool.name>
focusany mcp call BentoSlides bento.new_deck '{"title":"demo"}'
```

- 工具名按第一个 `-` 切插件名，所以插件 `name` 不能带连字符。
- MCP 端口不校验令牌，但要求桌面端在运行；`61000` 连不上先 `focusany doctor`。
- 只想验证插件后端逻辑、不开窗口时，用 `focusany plugin event <name> <event> '<json>'`（见插件技能）。

## 五、日志

```bash
focusany log                        # 今天的全局日志尾部
focusany log --lines 200            # 指定行数
focusany log --follow               # 持续跟随
focusany log --level ERROR          # 只看 ERROR
focusany log --plugin MyPlugin      # Plugin_<Name>_YYYYMMDD.log
focusany log --plugin MyPlugin --date 2026-01-02
focusany log --list                 # 列出插件日志文件
```

日志文件在 `<dataRoot>/logs/log_YYYYMMDD.log`（全局）和 `Plugin_<Name>_YYYYMMDD.log`（单插件）。应用没运行也能读。

## 六、分发技能包

```bash
focusany skill                      # 打印面向用户的使用说明（无需应用与网络）
focusany skill install --target claude   # claude / cursor / agents
focusany skill install --print           # 先看 SKILL.md，不写入
focusany skill install --dry-run
focusany skill list
focusany skill uninstall --target claude
```

- 安装两个技能包：`focusany-plugin`（插件开发）与 `focusany-cli`（本技能），分别落到 `<tool>/skills/focusany-plugin`、`<tool>/skills/focusany-cli`。
- 源目录查找顺序：`FOCUSANY_SKILL_DIR`（插件包）/ `FOCUSANY_CLI_SKILL_DIR`（CLI 包）→ `<dataRoot>/skills/` → 当前目录 → CLI 可执行文件所在目录、上一级、`Resources`/`resources`，每个位置下找 `skills/<目录名>`。

## 七、输出与错误

- 大多数命令输出 JSON；只读单值命令（`check`、`package`、`install` 等）输出一行人类可读结果。
- 返回体 `code != 0` 时命令以非 0 退出并打印 `msg`；`plugin event` 输出 `{ event, name, result }`，业务数据在 `.result`。
- `401 unauthorized`：`cli-auth.json` 的令牌和桌面端不一致，重启 FocusAny 让它重写，再重试。
- 其余连接类问题见 `references/troubleshooting.md`。

## 不做

- 不手写或伪造 `cli-auth.json` / `client.json`，不直接把令牌贴进聊天、脚本输出或提交。
- 不直接改 `kvdb/`、注册表或插件安装目录来"修状态"，优先用 CLI 与插件管理。
- 不替用户安装/卸载桌面应用或用 `sudo` 写系统目录。
- 不执行作品或插件里的脚本、`postinstall`（见 `focusany-plugin` 技能的 `references/security.md`）。

## 参考

- `references/commands.md`：全部命令与 flag、输出形状。
- `references/cross-platform.md`：三系统路径、CLI 位置、权限与编码。
- `references/troubleshooting.md`：找不到命令、连不上、401、MCP 不可达、数据目录不一致。
