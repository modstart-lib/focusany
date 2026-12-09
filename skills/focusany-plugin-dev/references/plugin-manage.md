# 管理插件

## 命令

```bash
focusany plugin list                 # 列出全部插件
focusany plugin info <name>          # 详情：动作、MCP 工具、root、env
focusany plugin run <name>           # 打开插件（可指定 action）
focusany plugin close <name>         # 关闭全部窗口/视图
focusany plugin uninstall <name>     # 卸载
focusany plugin windows <name>       # 当前打开的窗口
focusany plugin eval <name> '<js>'   # 在插件窗口执行 JS 并返回结果
focusany plugin event <name> <event> '<json>'  # 无窗口调用 backend.cjs 事件
focusany log --plugin <name> --lines 100
```

## 状态

- `dir`：本地目录插件，root 指向源码目录；改完 config 后重新 install。
- `zip` / `store`：解压到 `dataRoot/plugin/<name>`；卸载会删这些文件。
- DEV 标记：开发目录插件在插件管理列表里显示，方便和商店插件区分。

## 常见操作

- **改了不生效**：重新 `focusany plugin install <目录> --type dir`（安装时缓存 config）；`run` 只重开窗口。FocusAny 2.4 的 CLI 没有 `refresh` 命令。
- **打不开**：`focusany plugin info <name>` 看 `main` 是否存在；再 `focusany log --plugin <name>`。
- **想删干净**：`uninstall` 后，目录插件还要手动删源码目录；商店/zip 插件由卸载自动清理。
- **想换图标**：替换 `logo.*` 后重新 install。
- **插件名冲突**：安装会报 `PluginAlreadyExists`，先卸载旧插件或改 `name`。
- **调试 backend**：`focusany plugin event <name> <event> '<json>'` 无需窗口；输出是 `{ event, name, result }`，业务数据取 `.result`。
- **调试页面**：`focusany plugin eval <name> "document.title"`；先 `run` 打开窗口。
- **发布**：`focusany plugin publish <name>` 需要桌面端登录；未登录会报「还没有登录」。

## 与「小应用」的关系

通过 `focusany plugin import` 导入的作品，就是普通的 `dir` 插件：同样用上面的命令管理，不需要另一套概念。
