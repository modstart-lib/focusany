# 生成规则

`focusany plugin import/build` 生成的是标准 FocusAny 插件，规则与手写插件一致。

## 目录

作品目录就是插件根，安装时 `root = <dataRoot>/plugin/<name>`：

```
plugin/<name>/
  （无独立元信息文件）     # 元信息，不参与插件运行
  config.json
  index.html       # 入口或 URL 本地壳
  assets/...
  logo.svg|png
  content.md       # plugin check 要求
  release.md       # plugin check 要求
  .faignore
```

## config.json

- `name`：字母开头、仅字母数字的 PascalCase，如 `AiPomodoro`。**不能有连字符**：MCP 调用按第一个 `-` 切插件名。
- `version`：`x.y.z`，与 `release.md` 顶部版本一致。
- `title` / `description`：用户可见，写用途不写技术。
- `main`：入口文件，必须是作品目录里的真实文件。
- `actions[0].type`：`web`。
- `actions[0].matches`：搜索关键词，来自 `--keywords`。
- `setting.httpEntry`：`true`。现代前端产物用 `file://` 会拦截 module/fetch，必须走本地 HTTP。
- `development.env`：`prod`。发布链路会校验。
- `miniapp`：来源元信息，仓库内识别用，旧客户端会忽略。

## 不自动做的事

- 不生成 MCP 工具：纯网页作品没有 `backend.cjs`，工具调用会失败。
- 不申请额外权限。
- 不改写作品源码，只做入口识别与必要的资源路径提示。

## 校验

生成后跑 `focusany plugin check <插件目录>`，必须输出 `OK`。缺 `content.md` / `release.md` 会直接报错。
