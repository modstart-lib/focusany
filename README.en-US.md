<p align="center">
  <img src="./assets/readme/hero-en.gif" width="100%" alt="FocusAny: one shortcut opens the toolbar, typing markdown lists matching mini apps">
</p>

<p align="center">
  <a href="./README.md">中文</a> ·
  <a href="https://focusany.com">Download</a> ·
  <a href="./storage/I18nDocument/en/插件开发/插件开发指南.md">Plugin guide</a> ·
  <a href="./sdk/README.md">SDK</a> ·
  <a href="./skills/focusany-cli/SKILL.md">CLI</a>
</p>

<p align="center">
  <a href="https://focusany.com"><img src="https://img.shields.io/badge/WEB-focusany.com-blue" alt="Website"/></a>
  <a href="https://github.com/modstart-lib/focusany"><img src="https://img.shields.io/github/stars/modstart-lib/focusany.svg" alt="GitHub Stars"/></a>
  <a href="https://gitee.com/modstart-lib/focusany"><img src="https://gitee.com/modstart-lib/focusany/badge/star.svg" alt="Gitee Stars"/></a>
  <img src="https://img.shields.io/badge/License-Apache%202.0-green" alt="Apache-2.0"/>
</p>

FocusAny is a toolbar for your desktop: one global shortcut opens it, and the same input box searches files, launches mini apps, asks AI and runs workflows. Installers are available for macOS, Windows and Linux.

## What the input box does

- **Search and launch**: files, folders and mini apps in one list, with pinyin and fuzzy matching. The file, image or text you have selected is passed in as context.
- **Mini apps**: install from the plugin store, import a ZIP, or point at a local development folder. Once installed a mini app opens in its own window, like any other desktop app.
- **AI chat**: 40+ providers built in, including OpenAI, Claude, Gemini, DeepSeek, Qwen, Kimi, Doubao, GLM and SiliconFlow. Fill in an API key and it works; local Ollama and LM Studio connect the same way.
- **Workflows**: drag nodes onto a canvas. A flow starts from a manual, scheduled or event trigger, and nodes run commands, JavaScript, conditions, LLM calls or tools from a plugin.

## Screens

The plugin store; everything installs from here:

<p align="center">
  <img src="./assets/readme/shots/store.png" width="100%" alt="Plugin store, grouped by use case with a featured list">
</p>

The workflow canvas, where nodes pass values by variable and each run keeps a log:

<p align="center">
  <img src="./assets/readme/shots/workflow_edit.png" width="100%" alt="Workflow canvas: manual trigger, command, JavaScript, condition, LLM archive">
</p>

## Plugins are written once, then reused by AI

A plugin declares its actions, match rules and MCP tools in `config.json`. FocusAny collects those tools into a local MCP server, so the same tool answers both the toolbar and an outside MCP client:

<p align="center">
  <img src="./assets/readme/how-it-works-en.svg" width="100%" alt="A plugin declares tools, FocusAny exposes them over a local MCP server, and AI clients call them; workflow nodes call the same tools">
</p>

The server listens on `http://127.0.0.1:61000/mcp`, POST for RPC and GET for SSE, bound to localhost only. Point an MCP-capable client at it (Claude Desktop, Cursor, your own agent) and the tools your plugins already ship become callable, without implementing them again.

<p align="center">
  <img src="./assets/readme/shots/system_mcp.png" width="82%" alt="MCP page in settings: the server URL and the list of registered tools">
</p>

## Picked plugins

<table>
  <tr>
    <td align="center" width="50%"><img src="./assets/readme/shots/jsoncrack.png" width="100%" alt="JsonCrack viewer"/><br/><sub>JsonCrack viewer</sub></td>
    <td align="center" width="50%"><img src="./assets/readme/shots/markdownwechat.png" width="100%" alt="Markdown for WeChat"/><br/><sub>Markdown for WeChat</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="./assets/readme/shots/kitymindereditor.png" width="100%" alt="Mind map editor"/><br/><sub>Mind map editor</sub></td>
    <td align="center"><img src="./assets/readme/shots/imagebeautifier.png" width="100%" alt="Image beautifier"/><br/><sub>Image beautifier</sub></td>
  </tr>
</table>

The store also carries Super Markdown, Clipboard, Translate, Excalidraw, Photopea, a password manager, OTP two-factor codes and the Ctool developer toolbox. Plugins are built with the SDK and can be published as free or paid.

## Getting started

### Install

Download the installer for your system from [focusany.com](https://focusany.com) and set your global shortcut on first launch.

### Run from source

Node.js 20 and a toolchain for native modules:

```bash
# Ubuntu / Debian
sudo apt install -y make gcc g++ python3

# Windows: install Visual Studio 2019 with "Desktop Development with C++"
# macOS: install Python 3
```

```bash
npm install
npm run dev      # development
npm run build    # production build
```

For plugin work, `npx focusany release-prepare` checks the configuration before publishing; a plugin declares its capabilities in `config.json`. See the [plugin guide](./storage/I18nDocument/en/插件开发/插件开发指南.md).

## Limits

- Tested on Node.js 20 only; newer versions are unverified.
- Plugins run in their own window and can call the APIs the main process exposes, so check where a plugin comes from before installing it.
- The MCP server binds to `127.0.0.1` and does not accept remote connections.

## Contributing

- Star it on [GitHub](https://github.com/modstart-lib/focusany) / [Gitee](https://gitee.com/modstart-lib/focusany) / [GitCode](https://gitcode.com/modstart-lib/focusany)
- Report a bug or ask for a feature in [Issues](https://github.com/modstart-lib/focusany/issues)
- Documentation fixes and pull requests are welcome

<p align="center">
  <img src="https://open.tecmz.com/code_dynamic/wx" width="220" alt="WeChat group, mention FocusAny when adding"/>
  <img src="https://open.tecmz.com/code_dynamic/qq" width="220" alt="QQ group"/>
</p>

## License

Apache-2.0. Use it, change it, ship it commercially.
