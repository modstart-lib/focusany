# 跨平台

## 路径

| 事项 | Windows | macOS | Linux |
| --- | --- | --- | --- |
| 数据目录 | `%USERPROFILE%\.focusany\data` | `~/.focusany/data` | `~/.focusany/data` |
| CLI | `%USERPROFILE%\.focusany\bin\focusany.exe` | `~/.focusany/bin/focusany` | `~/.focusany/bin/focusany` |
| 分隔符 | `\` | `/` | `/` |
| 大小写 | 不敏感 | 默认不敏感 | 敏感 |

- 命令行参数含空格、中文、括号时整体加引号。
- 插件内引用资源统一用 `/`，不要写盘符、反斜杠或 `file://` 绝对路径。
- `config.json` 用 UTF-8 无 BOM；Windows 记事本保存时注意编码。
- 大小写：macOS 上 `Logo.png` 可能能读到，Linux 上必须和 `logo` 字段完全一致。

## 权限与安全

- macOS：从网络下载的插件可能带隔离属性，必要时 `xattr -dr com.apple.quarantine <目录>`。
- Linux：CLI 需要 `chmod +x`；AppImage 需要 `--no-sandbox` 时才在容器里跑。
- Windows：首次运行可能被 Defender 拦截，让用户选择「仍要运行」。

## 环境

- CLI 查找顺序：`--cli` → `FOCUSANY_CLI` → PATH → `~/.focusany/bin` → `/usr/local/bin` → `/opt/homebrew/bin`。
- 自定义数据目录：`FOCUSANY_DATA_ROOT`（三个系统通用）。
- 路径太长：Windows 默认 260 字符限制，作品目录尽量放在浅层路径。

## 发布

- 每个平台单独跑 `focusany plugin check`；`plugin` 里声明的 `platform` 会限制可安装平台。
- `plugin package` 产出的 zip 在三个平台上通用，不要放进 `node_modules`、`.git`、`.DS_Store`。
