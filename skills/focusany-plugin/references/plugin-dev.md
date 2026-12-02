# 开发插件

## 目录

```
MyPlugin/
  config.json     # 必须
  index.html      # web 入口
  logo.png|svg    # 图标
  content.md      # 插件说明（check 要求）
  release.md      # 更新日志（check 要求）
  preload.cjs     # 可选：code 动作、页面脚本
  backend.cjs     # 可选：backend 动作、MCP 工具
  .faignore       # 可选：打包排除
```

## config.json 字段

| 字段 | 说明 |
| --- | --- |
| `name` | 唯一标识，PascalCase、仅字母数字 |
| `version` | `x.y.z`，与 release.md 顶部一致 |
| `title` / `description` | 用户可见文案 |
| `logo` / `main` | 目录内真实文件 |
| `actions[]` | 动作：`web` / `code` / `backend` / `command` / `view` |
| `actions[].matches` | 搜索关键词或匹配规则 |
| `mcp.tools[]` | 暴露给 AI 的工具（需 backend.cjs 实现） |
| `setting.httpEntry` | 现代前端产物设为 true |
| `development.env` | 发布前设为 prod |
| `permissions` | `File` / `Api` / `ClipboardManage`，按需申请 |

## 动作类型

- `web`：加载 `main`（本地 HTML 或 http(s) URL）。
- `code`：执行 `preload.cjs` 的 `exports.code[actionName]`。
- `backend`：执行 `backend.cjs` 的 `exports.action[actionName]`。
- `command`：执行 shell 命令。
- `view`：在快捷面板/智能视图加载 `mainView`。

## 本地调试

```bash
focusany plugin install ./MyPlugin
focusany plugin run MyPlugin
focusany log --plugin MyPlugin --lines 100
focusany plugin smoke MyPlugin --keep
```

- 改 `config.json` 后 `focusany plugin refresh MyPlugin`。
- 页面报错用 `focusany plugin eval MyPlugin "document.title"` 或窗口 DevTools。
- 开发目录插件在插件管理里显示 DEV。

## 测试

`focusany-sdk/test` 提供 `installPlugin` / `runPlugin` / `evalPlugin` / `assertNoViewErrors`，可以写成可回归用例：

```js
const { it, expect, run, installPlugin, runPlugin } = require('focusany-sdk/test')
it('能安装并打开', async () => {
    expect(await installPlugin('/path/to/MyPlugin')).toBe(true)
    await runPlugin('MyPlugin')
})
run()
```
