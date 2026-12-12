<p align="center">
  <img src="./assets/readme/hero.gif" width="100%" alt="FocusAny：按一下快捷键呼出工具条，输入 markdown 后列出匹配的小应用">
</p>

<p align="center">
  <a href="./README.en-US.md">English</a> ·
  <a href="https://focusany.com">官网下载</a> ·
  <a href="./storage/I18nDocument/zh/插件开发/插件开发指南.md">插件开发</a> ·
  <a href="./sdk/README.md">SDK</a> ·
  <a href="./skills/focusany-cli/SKILL.md">CLI</a>
</p>

<p align="center">
  <a href="https://focusany.com"><img src="https://img.shields.io/badge/WEB-focusany.com-blue" alt="官网"/></a>
  <a href="https://github.com/modstart-lib/focusany"><img src="https://img.shields.io/github/stars/modstart-lib/focusany.svg" alt="GitHub Stars"/></a>
  <a href="https://gitee.com/modstart-lib/focusany"><img src="https://gitee.com/modstart-lib/focusany/badge/star.svg" alt="Gitee Stars"/></a>
  <img src="https://img.shields.io/badge/License-Apache%202.0-green" alt="Apache-2.0"/>
</p>

FocusAny 是一个装在桌面上的工具条：按一下全局快捷键唤出，在同一个输入框里搜索文件、打开小应用、向 AI 提问、跑工作流。macOS、Windows、Linux 都有安装包。

## 输入框里能做什么

- **搜索与启动**：本地文件、目录、小应用一起搜，支持拼音和模糊匹配，当前选中的文件、图片、文本会被带进上下文。
- **小应用**：插件商店一键安装，也能用 ZIP 导入或指向本地开发目录。装上之后是一个独立窗口，和普通桌面应用没有区别。
- **AI 对话**：内置 OpenAI、Claude、Gemini、DeepSeek、通义千问、Kimi、豆包、智谱、硅基流动等 40+ 提供商，填好 API Key 就能用；本机的 Ollama 和 LM Studio 也接得进来。
- **工作流**：拖拽编排，触发器可以是手动、定时或事件，节点可以是命令、JavaScript、条件分支、LLM 调用或某个插件的工具。

## 界面

插件商店，小应用都在这里装：

<p align="center">
  <img src="./assets/readme/shots/store.png" width="100%" alt="插件商店：按用途分类，列出热门小应用">
</p>

工作流画布，节点之间用变量传参，运行时能逐节点看日志：

<p align="center">
  <img src="./assets/readme/shots/workflow_edit.png" width="100%" alt="工作流画布：手动触发 → 命令 → JavaScript → 条件分支 → LLM 归档">
</p>

## 插件写一次，AI 也能用

插件用 `config.json` 声明自己的动作、匹配规则和 MCP 工具。FocusAny 把这些工具汇总到本机的 MCP 服务器上，于是同一个工具既能被工具条调用，也能被外面的 MCP 客户端调用：

<p align="center">
  <img src="./assets/readme/how-it-works.svg" width="100%" alt="插件声明工具，FocusAny 通过本机 MCP 服务器暴露给 AI 客户端；工作流节点也能调用同一批工具">
</p>

服务地址是 `http://127.0.0.1:61000/mcp`，POST 走 RPC，GET 走 SSE，只监听本机。把这段地址填进支持 MCP 的客户端（比如 Claude Desktop、Cursor），它就能直接调用插件里已经写好的能力，不用再实现一遍。

<p align="center">
  <img src="./assets/readme/shots/system_mcp.png" width="82%" alt="系统设置里的 MCP 页：服务地址和已注册的工具列表">
</p>

## 插件精选

<table>
  <tr>
    <td align="center" width="50%"><img src="./assets/readme/shots/jsoncrack.png" width="100%" alt="JsonCrack 可视化"/><br/><sub>JsonCrack 可视化</sub></td>
    <td align="center" width="50%"><img src="./assets/readme/shots/markdownwechat.png" width="100%" alt="Markdown 微信排版"/><br/><sub>Markdown 微信排版</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="./assets/readme/shots/kitymindereditor.png" width="100%" alt="脑图编辑器"/><br/><sub>脑图编辑器</sub></td>
    <td align="center"><img src="./assets/readme/shots/imagebeautifier.png" width="100%" alt="图片美化"/><br/><sub>图片美化</sub></td>
  </tr>
</table>

商店里还有超级 Markdown、剪切板、翻译、Excalidraw、Photopea、密码管理、OTP 两步验证、Ctool 工具箱等。开发者用 SDK 写插件，可以自己发布，也可以做成付费插件。

## 快速开始

### 安装

到 [官网](https://focusany.com) 下载对应系统的安装包，装完按提示设置全局快捷键即可。

### 本地开发

需要 Node.js 20，以及编译原生模块的环境：

```bash
# Ubuntu / Debian
sudo apt install -y make gcc g++ python3

# Windows：安装 Visual Studio 2019，勾选 "Desktop Development with C++"
# macOS：安装 Python 3
```

```bash
npm install
npm run dev      # 开发模式
npm run build    # 构建生产版本
```

写插件时用 `npx focusany release-prepare` 做发布前检查，插件通过 `config.json` 声明能力，细节见[插件开发指南](./storage/I18nDocument/zh/插件开发/插件开发指南.md)。

## 限制

- 只在 Node.js 20 下测试通过，更高版本没有验证。
- 插件在独立窗口里运行，可以调用主进程提供的 API，安装前请确认来源可信。
- MCP 服务器只监听 `127.0.0.1`，不支持远程连接。

## 参与

- 在 [GitHub](https://github.com/modstart-lib/focusany) / [Gitee](https://gitee.com/modstart-lib/focusany) / [GitCode](https://gitcode.com/modstart-lib/focusany) 点个 Star
- 报 Bug 或提需求：[Issues](https://github.com/modstart-lib/focusany/issues)
- 改文档、提 PR 都欢迎

<p align="center">
  <img src="https://open.tecmz.com/code_dynamic/wx" width="220" alt="微信交流群，添加好友请备注 FocusAny"/>
  <img src="https://open.tecmz.com/code_dynamic/qq" width="220" alt="QQ 交流群"/>
</p>

## 许可证

Apache-2.0，可自由使用、修改和商用。
