# 常见问题

## 导入报「找不到入口」

- 目录里没有 `index.html` / `dist/index.html`。
- 有 `package.json` 但没构建：让用户先 `npm run build`，再导入 `dist`。

## 打开后白屏

1. `focusany plugin smoke <插件名> --keep` 看是否启动成功。
2. 检查 `config.json` 的 `main` 是否是真实文件。
3. 构建产物用了绝对路径 `/assets/...`：让用户用 `base: './'` 重新构建。
4. 页面依赖外网 CDN：离线时不可用，提示用户。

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

## 作品失效

原目录被移动/删除后，`focusany plugin uninstall && focusany plugin import <id>` 会失败。让用户重新提供路径，或重新导入。
