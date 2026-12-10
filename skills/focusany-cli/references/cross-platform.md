# 跨平台（CLI 与路径）

## 位置

| 事项 | Windows | macOS | Linux |
| --- | --- | --- | --- |
| 应用配置根 | `%USERPROFILE%\.focusany` | `~/.focusany` | `~/.focusany` |
| 数据目录 | `%USERPROFILE%\.focusany\data` | `~/.focusany/data` | `~/.focusany/data` |
| CLI | `%USERPROFILE%\.focusany\bin\focusany.exe` | `~/.focusany/bin/focusany` | `~/.focusany/bin/focusany` |
| 路径分隔符 | `\` | `/` | `/` |
| 大小写 | 不敏感 | 默认不敏感 | 敏感 |

- 路径含空格、中文、括号时整体加引号；Windows 用 `"C:\path\to\app"`，PowerShell 里 `&` 传参数更稳。
- 自定义数据目录：`FOCUSANY_DATA_ROOT`（三系统通用，优先于 `~/.focusany/client.json`）。

## 查找顺序

CLI 本身没有"自动查找"逻辑，调用方决定路径：

1. 显式路径（脚本里写死或用户给出）。
2. `PATH` 里的 `focusany`。
3. `~/.focusany/bin/focusany`（安装版）。
4. 仓库 `dist-cli/focusany-<os>-<arch>`。

`focusany-sdk` 的 `findCLI()` 按其 README 顺序找：`--cli` → `FOCUSANY_CLI` → `PATH` → `~/.focusany/bin`、`~/.local/bin`、`/usr/local/bin`、`/opt/homebrew/bin`、项目的 `dist-cli/`。只有走 SDK 时 `FOCUSANY_CLI` 才生效。

## 权限

- macOS：首次运行未签名二进制可能被 Gatekeeper 拦；必要时 `xattr -dr com.apple.quarantine <路径>`。CLI 需要访问 `~/.focusany` 时确认终端有「完全磁盘访问」以外的普通读权限即可。
- Linux：`chmod +x ~/.focusany/bin/focusany`；容器里跑 AppImage 需要 `--no-sandbox`，此时 CLI 一样连不上，先让应用正常启动。
- Windows：SmartScreen/Defender 可能拦首次运行，让用户选「仍要运行」。
- 不要用 `sudo` 跑 `focusany`：数据目录会变到 root 的 home 下，插件全都"消失"。

## 编码

- `config.json`、`client.json`、`cli-auth.json` 都是 UTF-8；Windows 记事本保存时确认不是 UTF-16 或带 BOM。
- 终端代码页在中文 Windows 上可能不是 UTF-8，输出乱码时先 `chcp 65001`。

## MCP

- 端口固定 `61000`，三系统一致；被占用时应用会启动失败，先 `focusany doctor` 看 `mcp server` 项。
- 只监听 `127.0.0.1`，没有跨机调用。
