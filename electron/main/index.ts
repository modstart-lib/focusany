import { optimizer } from '@electron-toolkit/utils'
import { app, BrowserWindow, desktopCapturer, session, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
/** process.js 必须位于非依赖项的顶部 */
import * as remoteMain from '@electron/remote/main'
import { isDummy } from '../lib/process'

import { AppEnv, AppRuntime } from '../mapi/env'
import { MAPI } from '../mapi/main'
import { SystemEventBus } from '../mapi/event/systemEventBus'

import { AppConfig } from '../../src/config'
import { ConfigContextMenu } from '../config/contextMenu'
import { icnsLogoPath, icoLogoPath, logoPath } from '../config/icon'
import { ConfigLang } from '../config/lang'
import { ConfigMenu } from '../config/menu'
import { ConfigTray } from '../config/tray'
import { WindowConfig } from '../config/window'
import { defaultDataRoot, loadClientConfig } from '../lib/clientConfig'
import { removeDevClaim, writeDevClaim } from '../lib/devClaim'
import { DevToolsManager } from '../lib/devtools'
import { Diagnostics } from '../lib/diagnostics'
import { isMac, isWin, isPackaged } from '../lib/env'
import { InstanceLifecycle } from '../lib/instanceLifecycle'
import { preloadDefault, rendererLoadPath } from '../lib/env-main'
import { AppPosition } from '../mapi/app/lib/position'
import { AppsMain } from '../mapi/app/main'
import { reportError } from '../mapi/log/beacon'
import Log from '../mapi/log/main'
import { ManagerEditor } from '../mapi/manager/editor'
import { executeHooks } from '../mapi/manager/lib/hooks'
import { ProtocolMain } from '../mapi/protocol/main'
import { Page } from '../page'
import { FastPanelMain } from './fastPanel'

const focusanyDataRoot = loadClientConfig().dataRoot
if (!fs.existsSync(focusanyDataRoot)) {
    fs.mkdirSync(focusanyDataRoot, { recursive: true })
}
// 实例生命周期记录必须尽可能早：dataRoot 一确定就初始化（读上次状态 + 挂信号钩子），
// 单实例锁有结果后再落 start 记录。详见 electron/lib/instanceLifecycle.ts
InstanceLifecycle.init(focusanyDataRoot)
// NOTE: do NOT redirect app.setPath('userData') / user-data-dir here.
// Electron/Chromium system data (Cache, Cookies, Preferences, Local Storage,
// Session Storage, ...) stays in the OS-default userData; FocusAny business
// data (logs, config.json, storage, kvdb, database.db, cli-auth.json,
// clipboard, plugin, temp) lives under AppEnv.dataRoot (focusanyDataRoot).
app.commandLine.appendSwitch('enable-experimental-web-platform-features')

const isDummyNew = isDummy

if (process.env['ELECTRON_ENV_PROD']) {
    DevToolsManager.setEnable(false)
}

const logDebugContent = (label: string, content: any) => {
    const filePath = path.join(AppEnv.dataRoot, 'debug.log')
    const msg = label + ' - ' + JSON.stringify(content)
    console.log(msg)
    fs.appendFileSync(filePath, msg + '\n')
}

process.on('uncaughtException', (reason) => {
    let error: any = reason
    if (error instanceof Error) {
        error = [error.message, error.stack].join('\n')
    }
    Log.error('UncaughtException', error)
    reportError(
        reason instanceof Error ? reason.message : String(reason),
        reason instanceof Error ? reason.stack : undefined,
    )
})

process.on('unhandledRejection', (reason) => {
    let error: any = reason
    if (error instanceof Error) {
        error = [error.message, error.stack].join('\n')
    }
    Log.error('UnhandledRejection', error)
    reportError(
        reason instanceof Error ? (reason as Error).message : String(reason),
        reason instanceof Error ? (reason as Error).stack : undefined,
    )
})

// Set application name for Windows 10+ notifications
if (process.platform === 'win32') app.setAppUserModelId(app.getName())

if (!app.requestSingleInstanceLock()) {
    // 第二个实例：记录「拿锁失败」后按原语义退出，方便排查「为什么点了没反应」
    InstanceLifecycle.recordStart({ singleInstanceLock: false, dataRoot: focusanyDataRoot })
    InstanceLifecycle.finish('single-instance-lock-failed')
    app.quit()
    process.exit(0)
}
InstanceLifecycle.recordStart({ singleInstanceLock: true, dataRoot: focusanyDataRoot })

// 归属凭证：只有抢到单实例锁的实例才写。`make dev` / 测试脚本清理上次残留时，
// 依据这份凭证（pid + 启动时间 + owner + CDP 端口）判断「是不是自己人」，
// 避免误杀同机其它会话正在使用的实例。开发模式外不会写。详见 electron/lib/devClaim.ts。
writeDevClaim()

// app.disableHardwareAcceleration();
// app.setAccessibilitySupportEnabled(true)

AppEnv.appRoot = process.env.APP_ROOT
AppEnv.appData = app.getPath('appData')
AppEnv.userData = app.getPath('userData')
AppEnv.dataRoot = focusanyDataRoot
AppEnv.dataRootDefault = defaultDataRoot()

if (!fs.existsSync(AppEnv.dataRoot)) {
    fs.mkdirSync(AppEnv.dataRoot, { recursive: true })
}
for (const dir of ['logs', 'storage']) {
    if (!fs.existsSync(path.join(AppEnv.dataRoot, dir))) {
        fs.mkdirSync(path.join(AppEnv.dataRoot, dir), { recursive: true })
    }
}

AppEnv.isInit = true

MAPI.init()
ConfigContextMenu.init()

Log.info('Starting')
Log.info('LaunchInfo', {
    isPackaged,
    appRoot: AppEnv.appRoot,
    appData: AppEnv.appData,
    userData: AppEnv.userData,
    dataRoot: AppEnv.dataRoot,
})

// Runtime diagnostics: renderer crashes, unresponsive windows, load failures,
// child (GPU/utility) process crashes and periodic memory snapshots, all
// written to the standard log file for post-mortem analysis. Must be
// registered before any window is created.
Diagnostics.register()

async function createWindow() {
    let icon = logoPath
    if (process.platform === 'win32') {
        icon = icoLogoPath
    } else if (process.platform === 'darwin') {
        icon = icnsLogoPath
    }
    const { x: wx, y: wy } = AppPosition.get('main', (screenX, screenY, screenWidth, screenHeight) => {
        // console.log('calculator', {screenX, screenY, screenWidth, screenHeight});
        return {
            x: screenX + screenWidth / 2 - WindowConfig.mainWidth / 2,
            y: screenY + screenHeight / 8,
        }
    })
    const backgroundColor = isWin ? '#ffffff' : await AppsMain.defaultDarkModeBackgroundColor()
    AppRuntime.mainWindow = new BrowserWindow({
        show: true,
        title: AppConfig.title,
        ...(!isPackaged ? { icon } : {}),
        frame: false,
        hasShadow: true,
        // center: true,
        x: wx,
        y: wy,
        useContentSize: true,
        minWidth: WindowConfig.mainWidth,
        minHeight: WindowConfig.mainHeight,
        width: WindowConfig.mainWidth,
        height: WindowConfig.mainHeight,
        skipTaskbar: true,
        resizable: false,
        maximizable: false,
        backgroundColor,
        webPreferences: {
            preload: preloadDefault,
            // Warning: Enable nodeIntegration and disable contextIsolation is not secure in production
            nodeIntegration: true,
            webSecurity: false,
            webviewTag: true,
            // Consider using contextBridge.exposeInMainWorld
            // Read more on https://www.electronjs.org/docs/latest/tutorial/context-isolation
            contextIsolation: false,
            // sandbox: false,
        },
    })

    AppRuntime.mainWindow.on('closed', () => {
        AppRuntime.mainWindow = null
    })
    AppRuntime.mainWindow.on('show', async () => {
        await executeHooks(AppRuntime.mainWindow, 'Show')
    })
    AppRuntime.mainWindow.on('hide', async () => {
        await executeHooks(AppRuntime.mainWindow, 'Hide')
    })

    rendererLoadPath(AppRuntime.mainWindow, 'index.html')

    remoteMain.enable(AppRuntime.mainWindow.webContents)
    AppRuntime.mainWindow.webContents.on('did-finish-load', () => {
        Page.ready('main')
        DevToolsManager.autoShow(AppRuntime.mainWindow)
    })
    AppRuntime.mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith('https://') || url.startsWith('http://')) {
            shell.openExternal(url)
        }
        return { action: 'deny' }
    })
    DevToolsManager.register('Main', AppRuntime.mainWindow)

    FastPanelMain.init()
}

const handleArgsForApp = (argv: string[]) => {
    let filePath = null
    let url = null
    for (let i = 1; i < argv.length; i++) {
        const arg = argv[i]
        if (arg.startsWith('--')) {
            continue
        }
        if (['.'].includes(arg)) {
            continue
        }
        // 跳过 Electron 入口脚本（.js 文件）
        if (arg.endsWith('.js')) {
            continue
        }
        if (arg.startsWith('focusany://')) {
            url = arg
            continue
        }
        filePath = arg
        break
    }
    if (filePath) {
        ManagerEditor.openQueue(filePath).then()
    }
    if (url) {
        ProtocolMain.queue(url).then()
    }
}

app.on('open-file', (event, path) => {
    event.preventDefault()
    ManagerEditor.openQueue(path).then()
})

app.on('open-url', (event, url) => {
    event.preventDefault()
    ProtocolMain.queue(url).then()
})

app.whenReady()
    .then(() => {
        const isRegistered = app.setAsDefaultProtocolClient('focusany')
        Log.info('ProtocolRegistered', isRegistered)
        remoteMain.initialize()
        session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
            desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
                // Grant access to the first screen found.
                callback({ video: sources[0], audio: 'loopback' })
            })
        })
    })
    .then(ConfigLang.readyAsync)
    .then(async () => {
        if (isMac) {
            app.dock.hide()
        }
        MAPI.ready()
        ConfigMenu.ready()
        ConfigTray.ready()
        app.on('browser-window-created', (_, window) => {
            optimizer.watchWindowShortcuts(window)
        })
        createWindow().then()
        handleArgsForApp(process.argv)
        // 系统启动完成
        SystemEventBus.emit('system:started', { timestamp: Date.now() })
    })

app.on('before-quit', (event) => {
    InstanceLifecycle.markQuit('before-quit')
    if (!(app as any).forceQuit && isPackaged) {
        event.preventDefault()
    }
})

app.on('will-quit', () => {
    InstanceLifecycle.finish()
    // 主日志里留一行「确实走到了 will-quit」，与 instance-lifecycle 的 graceful:true 互相印证
    Log.info('Quitting', { reason: InstanceLifecycle.exitReason() })
    removeDevClaim()
    MAPI.destroy()
})

app.on('window-all-closed', () => {
    InstanceLifecycle.markQuit('window-all-closed')
    if (process.platform !== 'darwin') app.quit()
})

app.on('second-instance', (event, argv) => {
    if (AppRuntime.mainWindow) {
        if (AppRuntime.mainWindow.isMinimized()) {
            AppRuntime.mainWindow.restore()
        }
        AppRuntime.mainWindow.show()
        AppRuntime.mainWindow.focus()
    }
    handleArgsForApp(argv)
})

app.on('activate', () => {
    // macOS may promote a running instance back to a foreground app when it is
    // launched again (Finder/Spotlight/open -a), which brings the Dock icon back.
    if (isMac) {
        app.dock.hide()
    }
    const allWindows = BrowserWindow.getAllWindows()
    if (allWindows.length) {
        if (!AppRuntime.mainWindow.isVisible()) {
            AppRuntime.mainWindow.show()
        }
        AppRuntime.mainWindow.focus()
    } else {
        createWindow().then()
    }
})
