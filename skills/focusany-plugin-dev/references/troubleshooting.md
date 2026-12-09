# 常见问题

## 导入报「找不到入口」

- 目录里没有 `index.html` / `dist/index.html`。
- 有 `package.json` 但没构建：让用户先 `npm run build`，再导入 `dist`。

## 打开后白屏

1. 先看 `focusany log --plugin <插件名> --lines 100`：
   - `ERR_CONNECTION_REFUSED ... http://localhost:5173/`：`development.env=dev` 时加载的是 dev server，但没启动。先 `focusany plugin release-prepare <目录>` 切 prod，或 `npm run dev`。
2. `focusany plugin smoke <插件名> --keep` 看是否启动成功。
3. 检查 `config.json` 的 `main` 是否是真实文件。
4. 构建产物用了绝对路径 `/assets/...`：让用户用 `base: './'` 重新构建。
5. 页面依赖外网 CDN：离线时不可用，提示用户。

## 改了代码/config 不生效

- `config.json` 在安装时被缓存：改完重新 `focusany plugin install <目录> --type dir`（或卸载重装）；`run` 只重开窗口。
- 只改页面资源：重新 build 后重新安装，FocusAny 加载的是安装目录/构建产物，不是 dev 源码（除非 env=dev + dev server）。

## backend.cjs 状态丢失 / 进度不动

- 现象：重建索引、连接池、定时器、进度在下一个 `plugin event` 里归零或看不到。
- 原因：宿主每次调用都创建新的临时目录再 `import(backend.cjs)`，模块级 `let/const` 会重新求值。
- 处理：把共享状态挂到 `globalThis`（如 `globalThis.__MyPluginState`），同一 Electron 主进程内可跨事件复用；不要依赖模块级变量。

## plugin event 拿不到返回值

- `focusany plugin event <name> <event>` 输出是 `{ event, name, result }`，不是 handler 的裸返回值；取 `.result`。
- handler 抛错时 event 会失败并返回非 0；先看 `focusany log --plugin <name>`。

## 找不到 focusany 命令

- 开发机没有把 CLI 装进 PATH：用 `focusany-pro/dist-cli/focusany-<os>-<arch>`，或 `export FOCUSANY_CLI=<路径>`。
- 安装版可用 `~/.focusany/bin/focusany`；仍失败时先 `focusany doctor` 确认桌面端在运行。

## 403 / 404

- `httpEntry` 只服务插件根目录，`main` 不能跨出 root。
- 资源路径大小写：macOS 不敏感、Linux 敏感，按实际文件名。

## 图标不对

- 生成器优先取页面 `favicon` / `logo.*`，取不到用内置图标。
- 用户想换：替换作品目录里的 `logo.svg` 后重新 `focusany plugin import <id>`。

## 安装失败

- 插件名冲突会自动加数字后缀；仍失败时看 `focusany plugin list` 是否已有同名。
- `plugin check` 报缺 `content.md` / `release.md`：重新 `build` 会补齐。
- 应用没运行：先 `focusany doctor`。

## 截图卡住 / 测试卡死

- `focusany plugin screenshot <name>` 在 Wayland/无头环境可能因 `webContents.capturePage()` 不出帧而永久挂起。
- 处理：改用 `focusany plugin eval <name>` 断言 DOM/文本，或对构建产物 `dist/index.html` 用浏览器截图；不要把截图当成唯一验收手段。

## 发布版本被拦

- `focusany plugin publish` 报「还没有登录」：先在桌面端登录 FocusAny 账号。
- 站点提供管理端接口时，可用 `POST /api/admin/focusany_plugin/publish`（`admin-api-key` 头）上传 zip 并发布；需要 zip 根目录的 `config.json` 名称/版本与请求一致。

## 作品失效

原目录被移动/删除后，`focusany plugin uninstall && focusany plugin import <原路径>` 会失败。让用户重新提供路径，或重新导入。
