# 命令参考

`focusany <命令>`；无参数时打印 cobra 帮助。除 `skill` 外都输出 JSON 或一行结果，失败时退出码非 0。

## 环境

### `focusany doctor`

逐项检查并打印 `ok` / `warn` / `FAIL`：

- `data dir`：`<dataRoot>`，以及 `FOCUSANY_DATA_ROOT` 覆盖提示。
- `cli api` / `api auth`：`127.0.0.1:<port>` 与 `GET /api/plugin/list` 的令牌校验。
- `mcp server`：`http://127.0.0.1:61000/mcp`。
- `llm models`：`GET /api/llm/models`，无启用模型时为 FAIL。
- `plugins`：已安装插件列表；`BentoSlides` 缺失只 warn。
- `plugin logs`：近 24 小时插件日志里的 ERROR 行数。

有 FAIL 时以非 0 退出。

### `focusany info`

```json
{
  "dataRoot": "...",
  "logsDir": "...",
  "kvdbDir": "...",
  "pluginDir": "...",
  "plugins": ["..."],
  "cliApi": { "endpoint": "http://127.0.0.1:xxxxx", "token": "abcd…wxyz" },
  "envOverride": "...",
  "pluginLogs": ["Plugin_X_20260102.log"]
}
```

`plugins`、`pluginDir`、`pluginLogs`、`cliApi` 在对应目录/文件存在时才出现；令牌只露首尾 4 位。

### `focusany version`

`{"version": "x.y.z"}`；源码构建未注入时为 `dev`。

## 技能包

| 命令 | 说明 |
| --- | --- |
| `focusany skill` | 打印使用说明（别名 `usage`、`guide`），不需要应用 |
| `focusany skill list` | 三个目标的安装状态与路径 |
| `focusany skill install --target claude\|cursor\|agents` | 复制 `focusany-plugin` 与 `focusany-cli` 两个技能包 |
| `focusany skill install --print` | 打印两个 SKILL.md，不写文件 |
| `focusany skill install --dry-run` | 列出源目录、目标目录与文件 |
| `focusany skill uninstall --target ...` | 删除两个技能包目录 |

目标目录：`~/.claude/skills/<包名>`、`~/.cursor/skills/<包名>`、`~/.agents/skills/<包名>`。

源目录查找：`FOCUSANY_SKILL_DIR`（插件包）/ `FOCUSANY_CLI_SKILL_DIR`（CLI 包）→ `<dataRoot>/skills/<目录>` → 当前目录 → 可执行文件目录、上一级、`Resources`/`resources`。插件包目录名优先 `focusany-plugin-dev`，兼容旧名 `focusany-plugin`。

## 插件

完整语义见 `focusany-plugin` 技能的 `references/`。需要桌面端运行的命令走 HTTP API。

| 命令 | 说明 |
| --- | --- |
| `plugin list` | 已安装插件 JSON |
| `plugin info <name>` | 动作、MCP 工具、root、开发环境 |
| `plugin import <path> [--title T] [--no-install] [--no-open]` | 导入 HTML / 构建目录 / ZIP / URL，生成并安装 |
| `plugin context <path>` | 导入前查看入口、资源、是否需构建 |
| `plugin install <dir-or-zip> [--type dir\|zip]` | 安装；改过 config.json 后重新执行 |
| `plugin uninstall <name>` | 卸载；目录插件不删源码 |
| `plugin run <name> [action] [--file PATH ...]` | 打开插件，`--file` 把文件作为 actionMatchFiles 传入 |
| `plugin close <name>` | 关闭该插件全部窗口/视图 |
| `plugin windows [name]` | 列出打开的窗口/视图 |
| `plugin eval <name> [script] [--file PATH]` | 在插件窗口执行 JS，字符串原样输出，其它值输出 JSON |
| `plugin event <name> <event> [jsonData]` | 无窗口调用 `backend.cjs` 事件，输出 `{event,name,result}` |
| `plugin screenshot <name> [--output FILE] [--raw]` | 截插件窗口为 base64 PNG；Wayland/无头可能挂起 |
| `plugin smoke <dir-or-name> [--keep] [--call TOOL] [--args JSON] [--type ...]` | 未装则安装 → 启动 → 列 MCP 工具 → 可选调用 → 默认卸载 |
| `plugin check <dir>` | 校验 config.json、入口、logo/preload、matches、MCP、权限、env；输出 `WARN` / `ERROR` / `OK` |
| `plugin release-prepare <dir>` | `development.env` 改 `prod` 并关掉调试开关，幂等 |
| `plugin package <dir> [-o OUT] [--prod]` | 打包 zip（根目录放 config.json，按 `.faignore` 排除）；`--prod` 先 release-prepare |
| `plugin publish <name> [--version V] [--info-only]` | 由桌面端打包上传插件商店；需已登录，目录插件且 env=prod |

## MCP

| 命令 | 说明 |
| --- | --- |
| `mcp tools` | `tools/list`，工具名 `<PluginName>-<tool.name>` |
| `mcp call <plugin> <tool> [jsonArgs]` | `tools/call`，参数省略时传 `{}` |

端点固定 `http://127.0.0.1:61000/mcp`，JSON-RPC 2.0，无需令牌；插件名与工具名分两个参数传，中间自动拼 `-`。

## 日志

| Flag | 说明 |
| --- | --- |
| `-n, --lines` | 尾部行数，默认 50 |
| `-f, --follow` | 持续跟随新增行（Ctrl+C 退出） |
| `--plugin NAME` | 读 `Plugin_<Name>_<date>.log` |
| `--date YYYYMMDD\|YYYY-MM-DD` | 指定日期，默认今天 |
| `--level INFO\|WARN\|ERROR` | 按级别过滤 |
| `--list` | 列出插件日志文件名 |
