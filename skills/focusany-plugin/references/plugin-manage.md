# 管理插件

## 命令

```bash
focusany plugin list                 # 列出全部插件
focusany plugin info <name>          # 详情：动作、MCP 工具、root、env
focusany plugin run <name>           # 打开插件（可指定 action）
focusany plugin uninstall <name>     # 卸载
focusany plugin refresh <name>       # 重新读取 config.json
focusany plugin windows <name>       # 当前打开的窗口
focusany log --plugin <name> --lines 100
```

## 状态

- `dir`：本地目录插件，root 指向源码目录；改完 `refresh` 即可。
- `zip` / `store`：解压到 `dataRoot/plugin/<name>`；卸载会删这些文件。
- DEV 标记：开发目录插件在插件管理列表里显示，方便和商店插件区分。

## 常见操作

- **改了不生效**：`focusany plugin refresh <name>`，再 `run`。
- **打不开**：`focusany plugin info <name>` 看 `main` 是否存在；再 `focusany log --plugin <name>`。
- **想删干净**：`uninstall` 后，目录插件还要手动删源码目录；商店/zip 插件由卸载自动清理。
- **想换图标**：替换 `logo.*` 后 `refresh`。
- **插件名冲突**：安装会报 `PluginAlreadyExists`，先卸载旧插件或改 `name`。

## 与「小应用」的关系

通过 `focusany plugin import` 导入的作品，就是普通的 `dir` 插件：同样用上面的命令管理，不需要另一套概念。
