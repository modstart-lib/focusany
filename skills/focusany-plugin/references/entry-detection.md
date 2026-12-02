# 入口识别

## 单个 HTML

- 取文件所在目录作为作品目录，`entry` 为文件名。
- 同目录的 `style.css`、`assets/`、`*.js` 会一起复制；只复制 HTML 会导致白屏。
- 如果是自包含单文件（样式脚本都内联），同样适用。

## 目录

按顺序找：

1. `dist/index.html`
2. `build/index.html`
3. `out/index.html`
4. `index.html`

有 `package.json` 但以上都不存在时，说明还没构建，提示「先执行 build，再导入 dist 目录」，不要静默失败。

## 构建产物的资源路径

- Vite / Webpack 常见 `/assets/...` 绝对路径，`file://` 下会 404。
- FocusAny 用 `httpEntry` 提供本地 HTTP，但 base 仍要匹配。生成器会把绝对路径重写为相对路径；重写不了时，提示用户用 `base: './'` 重新构建。

## 不支持的输入

- ZIP / URL 在桌面端后续版本支持；当前版本让用户先解压或下载到本地目录。
- 原生可执行文件（exe / app）不在本技能范围。
