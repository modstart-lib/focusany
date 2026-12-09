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
focusany plugin check ./MyPlugin
focusany plugin release-prepare ./MyPlugin   # 验证构建产物前切 prod；用 dev server 时保留 dev
focusany plugin install ./MyPlugin --type dir
focusany plugin run MyPlugin
focusany log --plugin MyPlugin --lines 100
focusany plugin smoke MyPlugin --keep
```

- 改 `config.json` 后重新 `focusany plugin install ./MyPlugin --type dir`（安装时缓存配置）；`run` 只重开窗口，不会重读配置。
- `development.env=dev` 时加载 `development.main`（dev server）；没启动 dev server 会白屏并报 `ERR_CONNECTION_REFUSED`。先 `release-prepare` 或 `npm run dev`。
- `backend.cjs` 每次事件都会被宿主重新加载（临时路径随机），模块级变量不保留；跨事件共享的索引、连接池、进度放 `globalThis`。
- `focusany plugin event <name> <event> '<json>'` 返回 `{ event, name, result }`，业务数据在 `.result`。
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

- `cliJSON(['plugin', 'event', ...])` 拿到的是 `{ event, name, result }`，断言前先解包：`const data = out.result ?? out`。
- `plugin screenshot` 在 Wayland/无头环境可能永久挂起；优先用 `plugin eval` 断言 DOM，或对构建产物做浏览器截图。
