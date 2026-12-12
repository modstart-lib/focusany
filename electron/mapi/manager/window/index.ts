import * as remoteMain from '@electron/remote/main'
import { BrowserView, BrowserWindow, desktopCapturer, nativeImage, screen, shell, WebContents } from 'electron'
import { ActionRecord, PluginRecord, PluginState } from '../../../../src/types/Manager'
import { t } from '../../../config/lang'
import { WindowConfig } from '../../../config/window'
import { DevToolsManager } from '../../../lib/devtools'
import { isMac } from '../../../lib/env'
import { preloadDefault, rendererIsUrl, rendererLoadPath } from '../../../lib/env-main'
import { HotKeyUtil } from '../../../lib/util'
import { AppsMain } from '../../app/main'
import { AppEnv, AppRuntime } from '../../env'
import { Events } from '../../event/main'
import { Log } from '../../log/main'
import StorageMain from '../../storage/main'
import { executeDarkMode, executeHooks, executePluginHooks } from '../lib/hooks'
import { ManagerPlugin } from '../plugin'
import { ManagerPluginEvent } from '../plugin/event'
import { PluginLog } from '../plugin/log'
import { ManagerSystem } from '../system'
import { PluginContext } from '../type'
import { RemoteWebManager } from './remoteWeb'
import { ManagerDebug } from '../debug'
import { isWebContentsAlive } from '../lib/ipc'

const browserViews = new Map<WebContents, BrowserView>()
const detachWindows = new Map<WebContents, BrowserWindow>()
let mainWindowView: BrowserView | null = null
const mainPluginActionCode = {
    view: null as BrowserView | null,
    action: null as ActionRecord | null,
    codeData: null,
    items: [] as {
        id: string
        [key: string]: any
    }[],
}

type OpenOptionType = {
    type: 'action' | 'callPage'
    callPage?: {
        type: string
        data: any
        option: CallPageOption
        onResult: (result: { code: number; msg: string; data?: any }) => void
    }
}

type OpenShowWindowOption = {
    loadUrl: () => void
    pluginState: PluginState
    width: number
    height: number
    option: OpenOptionType
}

const addBrowserViews = (view: BrowserView) => {
    browserViews.set(view.webContents, view)
}

const removeBrowserViews = (view: BrowserView) => {
    browserViews.delete(view.webContents)
}

const addDetachWindows = (win: BrowserWindow) => {
    detachWindows.set(win.webContents, win)
}

const removeDetachWindows = (win: BrowserWindow) => {
    detachWindows.delete(win.webContents)
}

const isBrowserViewAlive = (view?: BrowserView | null) => {
    try {
        return !!view?.webContents && !view.webContents.isDestroyed()
    } catch {
        return false
    }
}

const isBrowserWindowAlive = (win?: BrowserWindow | null) => {
    try {
        return !!win && !win.isDestroyed()
    } catch {
        return false
    }
}

/**
 * 按 URL 归属插件窗口：createBrowserWindow 由插件页/插件后端直接创建，
 * 主进程没有注册表，只能靠「窗口 URL 落在插件根目录下」或 httpEntry 路径反推。
 */
const pluginOfWindow = (plugins: PluginRecord[], win: BrowserWindow): PluginRecord | null => {
    let url = ''
    try {
        url = win.webContents.getURL()
    } catch {
        return null
    }
    if (url.startsWith('file://')) {
        let urlPath = url.slice('file://'.length)
        try {
            urlPath = decodeURIComponent(urlPath)
        } catch {}
        for (const p of plugins) {
            const root = p.runtime?.root
            if (!root) {
                continue
            }
            const cleanRoot = root.replace(/[\\/]+$/, '')
            if (urlPath === cleanRoot || urlPath.startsWith(cleanRoot + '/')) {
                return p
            }
        }
        return null
    }
    // httpEntry 插件：/plugin/<Name>/...
    for (const p of plugins) {
        if (url.includes(`/plugin/${p.name}/`)) {
            return p
        }
    }
    return null
}

/**
 * 检测窗口 bounds 是否至少部分落在某个显示器的可见区域内，
 * 用于判断缓存的窗口位置在重新打开时是否仍然有效（防止显示器变更后窗口出现在屏幕外）。
 */
const isBoundsVisible = (bounds: Electron.Rectangle | null | undefined): boolean => {
    if (!bounds || typeof bounds.x !== 'number' || typeof bounds.y !== 'number') {
        return false
    }
    if (
        typeof bounds.width !== 'number' ||
        typeof bounds.height !== 'number' ||
        bounds.width <= 0 ||
        bounds.height <= 0
    ) {
        return false
    }
    const minVisible = 50
    return screen.getAllDisplays().some((display) => {
        const area = display.workArea
        const overlapWidth = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
        const overlapHeight = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
        return overlapWidth >= minVisible && overlapHeight >= minVisible
    })
}

const DETACH_WINDOW_BOUNDS_GROUP = 'detachWindowBounds'
const detachWindowBoundsCache: Record<string, Electron.Rectangle> = {}

// detach 窗口底部圆角半径（macOS）。BrowserView 内容底部留出该高度，
// 由外壳背景填充圆角区域，使窗口四角圆角一致（顶部系统红绿灯已是圆角）。
const DETACH_WINDOW_CORNER_RADIUS = 12

/** 获取某个插件分离窗口上次保存的窗口 bounds，无缓存或已不在可见区域内时返回 null */
const getDetachWindowBounds = async (pluginName: string): Promise<Electron.Rectangle | null> => {
    const bounds = await StorageMain.get(DETACH_WINDOW_BOUNDS_GROUP, pluginName, null)
    if (!isBoundsVisible(bounds)) {
        return null
    }
    return bounds as Electron.Rectangle
}

/** 保存某个插件分离窗口的窗口 bounds（内存缓存 + 落盘） */
const saveDetachWindowBounds = (pluginName: string, bounds: Electron.Rectangle) => {
    detachWindowBoundsCache[pluginName] = bounds
    StorageMain.set(DETACH_WINDOW_BOUNDS_GROUP, pluginName, bounds).then()
}

/** 读取某个插件分离窗口的窗口 bounds（优先内存缓存） */
const readDetachWindowBounds = async (pluginName: string): Promise<Electron.Rectangle | null> => {
    if (isBoundsVisible(detachWindowBoundsCache[pluginName])) {
        return detachWindowBoundsCache[pluginName]
    }
    return getDetachWindowBounds(pluginName)
}

const checkForHotkey = async (view: PluginContext, input: Electron.Input) => {
    if (view._event && view._event['Hotkey']) {
        const hotkey = HotKeyUtil.getFromEvent(input)
        if (hotkey) {
            view._event['Hotkey'].forEach(({ id, hotkeys }) => {
                if (HotKeyUtil.match(hotkeys, hotkey)) {
                    executePluginHooks(view as BrowserView, 'Hotkey', { id, hotkey })
                }
            })
        }
    }
}

export const ManagerWindow = {
    listBrowserViews(): BrowserView[] {
        return Array.from(browserViews.values())
    },
    listDetachWindows(): BrowserWindow[] {
        return Array.from(detachWindows.values())
    },
    getViewByWebContents: (webContents: any) => {
        // console.log('getViewByWebContents.value', webContents)
        let view = browserViews.get(webContents)
        if (view) {
            return view
        }
        const iterator = browserViews.entries()
        while (true) {
            const { value, done } = iterator.next()
            if (done) {
                break
            }
            // console.log('getViewByWebContents.value.start', value[1], value[1]._window)
            if (isBrowserWindowAlive(value[1]._window) && value[1]._window.webContents === webContents) {
                return value[1]
            }
        }
        return null
    },
    async detachWindowOperate(type: 'open' | 'close', action: ActionRecord) {
        let win = null
        for (const w of ManagerWindow.listDetachWindows()) {
            if (w.id === action.runtime.windowId) {
                win = w
                break
            }
        }
        if (!win) {
            throw 'DetachWindowNotFound'
        }
        if (type === 'open') {
            win.show()
            win.focus()
        } else {
            win.close()
        }
        AppRuntime.mainWindow.setSize(WindowConfig.mainWidth, WindowConfig.mainHeight)
        setTimeout(() => {
            AppRuntime.mainWindow.hide()
        }, 100)
    },
    async _logPluginViewError(view: BrowserView, plugin: PluginRecord) {
        view.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
            PluginLog.error(plugin.name, 'Load.Error-did-fail-load', {
                errorCode,
                errorDescription,
                validatedURL,
            })
        })
        view.webContents.on('did-fail-provisional-load', (event, errorCode, errorDescription, validatedURL) => {
            PluginLog.error(plugin.name, 'Load.Error-did-fail-provisional-load', {
                errorCode,
                errorDescription,
                validatedURL,
            })
        })
        view.webContents.on('preload-error', (event, preloadPath, error) => {
            PluginLog.error(plugin.name, 'Load.Error-preload-error', {
                error: error + '',
                preloadPath,
            })
        })
        view.webContents.on('render-process-gone', () => {
            PluginLog.error(plugin.name, 'Load.Error-render-process-gone', {
                error: 'render-process-gone',
            })
        })
        // 监听 console-message（捕获 console.error / console.warn）
        view.webContents.on('console-message', (_event, level, message) => {
            // level: 0=verbose, 1=info, 2=warn, 3=error
            if (level >= 2) {
                ManagerDebug.pushViewError(plugin.name, `[level=${level}] ${message}`)
            }
        })
    },
    async _pluginViewLoad(view: BrowserView, main: string) {
        const pluginName = view._plugin?.name || 'Unknown'
        try {
            if (!isBrowserViewAlive(view)) {
                return
            }
            if (rendererIsUrl(main)) {
                await view.webContents.loadURL(main)
            } else {
                await view.webContents.loadFile(main)
            }
        } catch (e) {
            if (isBrowserViewAlive(view)) {
                await view.webContents.loadURL('about:blank').catch(() => {})
            }
            PluginLog.error(pluginName, 'Load.Error-loadUrl', {
                error: e + '',
                main,
            })
        }
    },
    async _pluginActionCodeEnd() {
        const view = mainPluginActionCode.view
        const plugin = view?._plugin || null
        if (view) {
            try {
                AppRuntime.mainWindow.removeBrowserView(view)
            } catch {}
            removeBrowserViews(view)
            if (plugin && ManagerPlugin.isDevelopmentCheck(plugin, 'keepCodeDevTools')) {
                PluginLog.info(plugin.name, 'ManagerWindow.KeepCodeDevTools', {
                    action: mainPluginActionCode.action,
                    codeData: mainPluginActionCode.codeData,
                })
            } else {
                try {
                    // @ts-ignore
                    view.webContents?.destroy()
                } catch {}
            }
        }
        mainPluginActionCode.view = null
        mainPluginActionCode.action = null
        mainPluginActionCode.codeData = null
        mainPluginActionCode.items = []
        if (view) {
            // 代码列表视图已经销毁：必须通知渲染层退出 code 模式，
            // 否则主输入框会把后续输入全部路由给已销毁的视图（所有插件都搜不到）
            try {
                await executeHooks(AppRuntime.mainWindow, 'PluginCodeExit', {})
            } catch (e) {
                Log.error('ManagerWindow.PluginCodeExit', e + '')
            }
        }
    },
    /** 只关闭主窗口里的代码列表视图（不影响同样在主窗口里打开的插件窗口） */
    async closeCodeView() {
        if (!mainPluginActionCode.view) {
            return false
        }
        await this._pluginActionCodeEnd()
        return true
    },
    async _viewCodeCallJs(js: string) {
        const view = mainPluginActionCode.view
        if (!isBrowserViewAlive(view)) {
            throw 'CodeViewNotReady'
        }
        try {
            return await view.webContents.executeJavaScript(`(async()=>{ ${js} })();`)
        } catch (e) {
            // 视图在求值途中被销毁（插件 close / 重载）是正常时序，给稳定的错误码
            if (!isBrowserViewAlive(view)) {
                throw 'CodeViewDisposed'
            }
            throw e
        }
    },
    async actionCodeExecute(id: string | null = null, keywords: string | null = null) {
        // 代码列表关闭后，渲染层仍可能有一次 debounce 的 searchActionCode 到达
        if (!mainPluginActionCode.view || !mainPluginActionCode.action) {
            return
        }
        let item: ActionCodeExecuteResultItem | null = null
        if (id) {
            item = mainPluginActionCode.items.find((i) => i.id === id) as ActionCodeExecuteResultItem
        }
        try {
            let hasLoading = false
            if (!(item && 'loading' in item && !item['loading'])) {
                await executeHooks(AppRuntime.mainWindow, 'PluginCodeSetting', {
                    loading: true,
                })
                hasLoading = true
            }
            let value: ActionCodeExecuteResult = await this._viewCodeCallJs(
                `return await window.exports.code['${mainPluginActionCode.action.name}'].execute(
                    ${JSON.stringify(item)},
                    ${JSON.stringify(keywords)},
                    ${JSON.stringify(mainPluginActionCode.codeData)}
                );`,
            )
            if (!value) {
                value = { command: 'none' } as ActionCodeExecuteResult
            }
            // 插件可能在 execute 里 redirect / 关闭自己，视图此时已经销毁
            if (!isBrowserViewAlive(mainPluginActionCode.view)) {
                return
            }
            if (hasLoading) {
                await executeHooks(AppRuntime.mainWindow, 'PluginCodeSetting', {
                    loading: false,
                })
            }
            // console.log('ManagerWindow.openActionCode.value', JSON.stringify(value))
            const plugin: PluginRecord = mainPluginActionCode.view._plugin
            if (value.placeholder) {
                await executeHooks(AppRuntime.mainWindow, 'PluginCodeSetting', {
                    placeholder: value.placeholder,
                })
            }
            if ('data' === value.command) {
                mainPluginActionCode.items = value.items || []
                // icon path
                mainPluginActionCode.items.forEach((item) => {
                    if (
                        item.icon &&
                        !item.icon.startsWith('http:') &&
                        !item.icon.startsWith('file:') &&
                        !item.icon.startsWith('data:')
                    ) {
                        item.icon = `file://${plugin.runtime.root}/${item.icon}`
                    }
                })
                await executeHooks(AppRuntime.mainWindow, 'PluginCodeData', {
                    items: value.items,
                })
            } else if ('close' === value.command) {
                // 只关代码列表视图：插件可能在同一个 execute 里 redirect 打开了别的窗口，
                // 不能把刚打开的窗口一起关掉
                if (!(await this.closeCodeView())) {
                    await this.close()
                }
                AppRuntime.mainWindow.hide()
            } else if ('error' === value.command) {
                await executeHooks(AppRuntime.mainWindow, 'PluginCodeSetting', {
                    error: value.error,
                })
            } else if ('clear' === value.command) {
                await this.closeCodeView()
            } else if ('none' === value.command) {
                // do nothing
            } else {
                throw `ManagerWindow.OpenActionCode.CommandError:${value.command}`
            }
        } catch (e) {
            try {
                await executeHooks(AppRuntime.mainWindow, 'PluginCodeSetting', {
                    error: e + '',
                })
            } catch {}
            PluginLog.error(mainPluginActionCode.view?._plugin?.name || 'Unknown', 'Code.Error', {
                error: e + '',
                action: mainPluginActionCode.action,
            })
        }
    },
    async openForCode(
        plugin: PluginRecord,
        action: ActionRecord,
        option?: {
            codeData?: any
        },
    ) {
        const { nodeIntegration, preloadBase, preload, main } = await ManagerPlugin.getInfo(plugin)
        // console.log('openForCode', {preload, main})
        const viewSession = await ManagerPlugin.getViewSession(plugin)
        if (preloadBase) {
            viewSession.setPreloads([preloadBase])
        }
        const view = new BrowserView({
            webPreferences: {
                webSecurity: false,
                nodeIntegration,
                contextIsolation: false,
                sandbox: false,
                devTools: true,
                webviewTag: true,
                preload,
                session: viewSession,
                defaultFontSize: 14,
                defaultFontFamily: {
                    standard: 'system-ui',
                    serif: 'system-ui',
                },
                spellcheck: false,
            },
        })
        mainPluginActionCode.view = view
        mainPluginActionCode.action = action
        mainPluginActionCode.codeData = option?.codeData || null
        await ManagerWindow._logPluginViewError(view, plugin)
        addBrowserViews(view)
        view._plugin = plugin
        view._window = AppRuntime.mainWindow
        remoteMain.enable(view.webContents)
        AppRuntime.mainWindow.addBrowserView(view)
        ManagerWindow._pluginViewLoad(view, main).then()
        DevToolsManager.register(`MainCodeView.${plugin.name}`, view)
        const logPluginError = (e) => {
            PluginLog.error(plugin.name, 'Code.Error', {
                error: e + '',
                action,
                option,
            })
        }
        const endView = () => {
            setTimeout(() => {
                this._pluginActionCodeEnd()
            }, 1000)
            AppRuntime.mainWindow.hide()
        }
        AppRuntime.mainWindow.setSize(WindowConfig.pluginWidth, WindowConfig.mainHeight)
        return new Promise((resolve, reject) => {
            view.webContents.once('dom-ready', async () => {
                DevToolsManager.autoShow(view)
                if (ManagerPlugin.isDevelopmentCheck(plugin, 'showCodeDevTools')) {
                    view.webContents.openDevTools({
                        mode: 'detach',
                        activate: true,
                        title: `MainPluginCodeView.${plugin.name}`,
                    })
                }
                view.setBounds({
                    x: 0,
                    y: 0,
                    width: 0,
                    height: 0,
                })
                try {
                    const codeType = await this._viewCodeCallJs(`return typeof window.exports.code['${action.name}'];`)
                    if ('function' === codeType) {
                        const value = await this._viewCodeCallJs(
                            `return await window.exports.code['${action.name}'](${JSON.stringify(mainPluginActionCode.codeData)});`,
                        )
                        resolve(value)
                        endView()
                    } else {
                        const codeSetting = await this._viewCodeCallJs(
                            `return window.exports.code['${action.name}'].setting;`,
                        )
                        if (!codeSetting) {
                            throw `ManagerWindow.OpenForCode.SettingEmpty`
                        }
                        await executeHooks(AppRuntime.mainWindow, 'PluginCodeInit', {
                            plugin: plugin,
                            type: codeSetting.type || 'list',
                            placeholder: codeSetting.placeholder || t('store.searchPlaceholder'),
                        })
                        this.actionCodeExecute().then()
                        resolve(null)
                    }
                } catch (e) {
                    logPluginError(e)
                    reject(e)
                    endView()
                }
            })
        })
    },
    async open(plugin: PluginRecord, action?: ActionRecord, option?: OpenOptionType) {
        option = Object.assign(
            {
                type: 'action',
                callPage: {},
            },
            option,
        )
        const { nodeIntegration, preloadBase, preload, main, width, height, autoDetach, singleton, zoom } =
            await ManagerPlugin.getInfo(plugin)
        // console.log('ManagerWindow.open', {nodeIntegration, preload, main, width, height, autoDetach})
        const readyData = {}
        readyData['actionName'] = action?.name || null
        readyData['actionMatch'] = action?.runtime?.match || null
        readyData['actionMatchFiles'] = action?.runtime?.matchFiles || []
        readyData['requestId'] = action?.runtime?.requestId || null
        readyData['reenter'] = false
        readyData['isView'] = false
        readyData['type'] = option.type
        if (option.type === 'action' && singleton) {
            for (const v of this.listBrowserViews()) {
                // 代码列表视图不算「插件已打开」：它只是主输入框里的内联列表，
                // 插件在 code 动作里 redirect 时应该照常打开插件窗口
                if (v === mainPluginActionCode.view) {
                    continue
                }
                if (v._plugin.name === plugin.name) {
                    if (!v._window) {
                        continue
                    }
                    v._window.show()
                    v._window.focus()
                    await executeHooks(AppRuntime.mainWindow, 'PluginAlreadyOpened', {})
                    readyData['reenter'] = true
                    await executePluginHooks(v, 'PluginReady', readyData)
                    return
                }
            }
        }
        const viewSession = await ManagerPlugin.getViewSession(plugin)
        if (preloadBase) {
            viewSession.setPreloads([preloadBase])
        }
        if (plugin.setting.remoteWebCacheEnable) {
            await RemoteWebManager.create(plugin)
        }
        // console.log('preload', {preloadPluginDefault, preload})
        const view = new BrowserView({
            webPreferences: {
                webSecurity: false,
                nodeIntegration,
                contextIsolation: false,
                allowRunningInsecureContent: true,
                sandbox: false,
                devTools: true,
                webviewTag: true,
                preload,
                session: viewSession,
                defaultFontSize: 14,
                defaultFontFamily: {
                    standard: 'system-ui',
                    serif: 'system-ui',
                },
                spellcheck: false,
                // 隐藏窗口也持续渲染：否则主窗口隐藏时 capturePage 只能得到初始帧
                backgroundThrottling: false,
            },
        })
        await ManagerWindow._logPluginViewError(view, plugin)
        addBrowserViews(view)
        view._plugin = plugin
        remoteMain.enable(view.webContents)
        DevToolsManager.register(`PluginView.${plugin.name}`, view)
        view.webContents.once('dom-ready', async () => {
            await executeDarkMode(view, {
                plugin,
                isSystem: ManagerSystem.match(plugin.name),
            })
            Events.sendRaw(view.webContents, 'APP_READY', {
                name: plugin.name,
                AppEnv,
            })
        })
        view.webContents.once('did-frame-finish-load', () => {
            // console.log('setZoomFactor', zoom / 100)
            setTimeout(() => {
                view.webContents.setZoomFactor(zoom / 100)
            }, 0)
        })
        view.webContents.setWindowOpenHandler(({ url }) => {
            if (url.startsWith('https://') || url.startsWith('http://')) {
                shell.openExternal(url)
            }
            return { action: 'deny' }
        })
        view.setAutoResize({ width: true, height: true })
        // console.log('ManagerWindow.open', {nodeIntegration, preload, main, width, height, autoDetach})
        view.webContents.once('dom-ready', async () => {
            DevToolsManager.autoShow(view)
            if (ManagerPlugin.isDevelopmentCheck(plugin, 'showDevTools')) {
                view.webContents.openDevTools({
                    mode: 'detach',
                    activate: true,
                    title: `PluginView.${plugin.name}`,
                })
            }
            if (option.type === 'callPage') {
                Events.callPage(view.webContents, option.callPage.type, option.callPage.data, option.callPage.option)
                    .then((result) => {
                        option.callPage.onResult(result)
                    })
                    .catch((e) => {
                        option.callPage.onResult({ code: -1, msg: e + '' })
                    })
                    .finally(() => {
                        if (option.callPage.option.autoClose) {
                            setTimeout(() => {
                                view._window.close()
                            }, 1000)
                        }
                    })
                readyData['isView'] = true
            }
        })
        view.webContents.on('before-input-event', (event, input) => {
            // console.log('Load.Error-before-input-event', input)
            if (input.type === 'keyUp') {
                // exit when Escape key is pressed
                if (mainWindowView === view) {
                    if (input.key === 'Escape') {
                        if (!(input.meta || input.control || input.shift || input.alt)) {
                            if (mainWindowView) {
                                ManagerWindow.close()
                                AppRuntime.mainWindow.webContents.focus()
                            }
                        }
                    }
                } else {
                    if (input.key === 'Escape') {
                        if (!(input.meta || input.control || input.shift || input.alt)) {
                            view._window.isFullScreen() && view._window.setFullScreen(false)
                        }
                    }
                }
            } else if (input.type === 'keyDown') {
                checkForHotkey(view as any, input)
            }
        })
        const windowOption: OpenShowWindowOption = {
            width,
            height,
            pluginState: {
                value: '',
                placeholder: '',
                isVisible: false,
            },
            loadUrl: async () => {
                await ManagerWindow._pluginViewLoad(view, main)
            },
            option,
        }
        // 分离模式窗口打开前先同步隐藏主窗口，避免 Alt+C 等快捷唤起时主窗口闪现
        if (autoDetach && !process.env.FOCUSANY_SCREENSHOT_SERVER && AppRuntime.mainWindow?.isVisible()) {
            AppRuntime.mainWindow.hide()
        }
        setTimeout(async () => {
            try {
                if (!isBrowserViewAlive(view)) {
                    return
                }
                if (autoDetach || option.type === 'callPage') {
                    await this._showInDetachWindow(view, windowOption)
                } else {
                    await this._showInMainWindow(view, windowOption)
                }
                if (!isBrowserViewAlive(view)) {
                    return
                }
                // Log.info('open.PluginReady', JSON.stringify({readyData, action}))
                await executePluginHooks(view, 'PluginReady', readyData)
            } catch (e) {
                PluginLog.error(view._plugin.name, 'Load.Error-showWindow', {
                    error: e + '',
                })
            }
        }, 0)
    },
    async subInputChange(win: BrowserWindow, keywords: string) {
        const views = win.getBrowserViews()
        for (const view of views) {
            if (AppRuntime.mainWindow === win && view !== mainWindowView) {
                continue
            }
            await executePluginHooks(view, 'SubInputChange', keywords)
        }
    },
    async close(
        plugin?: PluginRecord,
        option?: {
            window?: BrowserWindow
            openForNext?: boolean
        },
    ) {
        option = Object.assign(
            {
                openForNext: false,
            },
            option,
        )
        if (mainWindowView && (!plugin || mainWindowView._plugin?.name === plugin.name)) {
            await executePluginHooks(mainWindowView, 'PluginExit', null).then()
            await executeHooks(AppRuntime.mainWindow, 'PluginExit', {
                openForNext: option.openForNext,
            })
            removeBrowserViews(mainWindowView)
            AppRuntime.mainWindow.removeBrowserView(mainWindowView)
            // @ts-ignore
            mainWindowView.webContents?.destroy()
            mainWindowView = null
        } else if (mainPluginActionCode.view && (!plugin || mainPluginActionCode.view._plugin?.name === plugin.name)) {
            // _pluginActionCodeEnd 内部会广播 PluginCodeExit 并复位代码列表状态
            await this._pluginActionCodeEnd()
        } else {
            // detach的插件窗口
            if (option.window) {
                option.window.close()
            } else {
                Log.error('ManagerWindow.close', 'windowNotFound')
            }
        }
    },
    async openMainPluginDevTools(option?: {}) {
        const devToolsWin = DevToolsManager.getWindow(mainWindowView)
        if (devToolsWin) {
            devToolsWin.close()
        } else if (mainWindowView) {
            if (mainWindowView.webContents.isDevToolsOpened()) {
                mainWindowView.webContents.closeDevTools()
            } else {
                mainWindowView.webContents.openDevTools({
                    mode: 'detach',
                    activate: true,
                    title: `MainPluginView`,
                })
            }
        } else if (mainPluginActionCode.view) {
            if (mainPluginActionCode.view.webContents.isDevToolsOpened()) {
                mainPluginActionCode.view.webContents.closeDevTools()
            } else {
                mainPluginActionCode.view.webContents.openDevTools({
                    mode: 'detach',
                    activate: true,
                    title: `MainPluginCodeView.${mainPluginActionCode.view._plugin.name}`,
                })
            }
        } else {
            Log.error('ManagerWindow.openMainPluginDevTools', 'mainWindowViewNotFound')
        }
    },
    async _showInMainWindow(view: BrowserView, option: OpenShowWindowOption) {
        if (!isBrowserViewAlive(view)) {
            return
        }
        if (!(await ManagerPluginEvent.isMainWindowShown(null, null))) {
            await ManagerPluginEvent.showMainWindow(null, null)
        }
        if (!isBrowserViewAlive(view)) {
            return
        }
        // console.log('showInMainWindow', view._plugin.name, option)
        if (mainWindowView) {
            await this.close(mainWindowView._plugin, {
                openForNext: true,
            })
            mainWindowView = null
        }
        if (!isBrowserViewAlive(view)) {
            return
        }
        view._window = AppRuntime.mainWindow
        mainWindowView = view
        AppRuntime.mainWindow.addBrowserView(view)
        AppRuntime.mainWindow.setSize(option.width, WindowConfig.mainHeight + option.height)
        const pluginParam = {}
        const pluginState: PluginState = {
            value: '',
            placeholder: '',
            isVisible: false,
        }
        const pluginInitReadyParam = {
            plugin: view._plugin,
            state: pluginState,
            param: pluginParam,
        }
        await executeHooks(view._window, 'PluginInit', pluginInitReadyParam)
        if (!isBrowserViewAlive(view)) {
            return
        }
        view.webContents.once('dom-ready', async () => {
            if (!isBrowserViewAlive(view)) {
                return
            }
            await executeHooks(view._window, 'PluginInitReady', pluginInitReadyParam)
            if (!isBrowserViewAlive(view)) {
                return
            }
            view.setBounds({
                x: 0,
                y: WindowConfig.mainHeight,
                width: option.width,
                height: option.height,
            })
            AppRuntime.mainWindow.focus()
        })
        await option.loadUrl()
    },
    async _showInDetachWindow(view: BrowserView, option: OpenShowWindowOption) {
        if (!isBrowserViewAlive(view)) {
            return
        }
        const plugin = view._plugin
        let alwaysOnTop = false
        if (plugin.setting?.detachAlwaysOnTop) {
            alwaysOnTop = true
        }
        const { x, y } = AppsMain.calcPositionInCurrentDisplay(
            plugin.setting?.detachPosition || 'center',
            option.width,
            option.height + WindowConfig.detachWindowTitleHeight,
        )
        // 优先恢复该插件上次关闭时的窗口位置与大小，否则使用配置的默认位置/大小
        let winX = x
        let winY = y
        let winWidth = option.width
        let winHeight = option.height + WindowConfig.detachWindowTitleHeight
        const savedBounds = await readDetachWindowBounds(plugin.name)
        if (savedBounds) {
            winX = savedBounds.x
            winY = savedBounds.y
            winWidth = savedBounds.width
            winHeight = savedBounds.height
        }
        let win: BrowserWindow | undefined = new BrowserWindow({
            height: winHeight,
            width: winWidth,
            autoHideMenuBar: true,
            titleBarStyle: 'hidden',
            trafficLightPosition: { x: 10, y: 11 },
            title: plugin.title,
            resizable: true,
            frame: false,
            show: false,
            transparent: isMac,
            enableLargerThanScreen: true,
            backgroundColor: '#fff',
            roundedCorners: true,
            alwaysOnTop,
            x: winX,
            y: winY,
            webPreferences: {
                webSecurity: false,
                allowRunningInsecureContent: true,
                backgroundThrottling: false,
                nodeIntegration: true,
                contextIsolation: false,
                webviewTag: true,
                devTools: true,
                navigateOnDragDrop: true,
                spellcheck: false,
                preload: preloadDefault,
            },
        })
        win._name = `DetachWindow.${view._plugin.name}`
        win._plugin = view._plugin
        win._type = option.option.type
        view._window = win
        remoteMain.enable(win.webContents)
        win.on('close', () => {
            if (isBrowserWindowAlive(win)) {
                saveDetachWindowBounds(view._plugin.name, win.getBounds())
            }
            executePluginHooks(view, 'PluginExit', null)
            removeBrowserViews(view)
            removeDetachWindows(win)
        })
        // 窗口移动/缩放时（防抖）保存位置与大小，保证进程被异常结束/直接退出时也能恢复
        let boundsSaveTimer: ReturnType<typeof setTimeout> = null
        const scheduleSaveDetachWindowBounds = () => {
            if (boundsSaveTimer) {
                clearTimeout(boundsSaveTimer)
            }
            boundsSaveTimer = setTimeout(() => {
                boundsSaveTimer = null
                if (isBrowserWindowAlive(win)) {
                    saveDetachWindowBounds(view._plugin.name, win.getBounds())
                }
            }, 300)
        }
        win.on('move', scheduleSaveDetachWindowBounds)
        win.on('resize', scheduleSaveDetachWindowBounds)
        win.on('closed', async () => {
            // @ts-ignore
            view.webContents?.destroy()
            win = undefined
            await executeHooks(AppRuntime.mainWindow, 'DetachWindowClosed', {})
        })
        win.on('focus', () => {
            if (isBrowserViewAlive(view) && isBrowserWindowAlive(win)) {
                win.webContents?.focus()
            }
        })
        DevToolsManager.register(`DetachWindow.${view._plugin.name}`, win)
        win.on('maximize', () => {
            if (!isBrowserWindowAlive(win)) {
                return
            }
            executeHooks(win, 'Maximize')
            const display = screen.getDisplayMatching(win.getBounds())
            view.setBounds({
                x: 0,
                y: WindowConfig.detachWindowTitleHeight,
                width: display.workArea.width,
                height: display.workArea.height - WindowConfig.detachWindowTitleHeight - DETACH_WINDOW_CORNER_RADIUS,
            })
        })
        win.on('unmaximize', () => {
            if (!isBrowserWindowAlive(win)) {
                return
            }
            executeHooks(win, 'Unmaximize')
            const bounds = win.getBounds()
            const display = screen.getDisplayMatching(bounds)
            const width = (display.scaleFactor * bounds.width) % 1 == 0 ? bounds.width : bounds.width - 2
            const height = (display.scaleFactor * bounds.height) % 1 == 0 ? bounds.height : bounds.height - 2
            view.setBounds({
                x: 0,
                y: WindowConfig.detachWindowTitleHeight,
                width,
                height: height - WindowConfig.detachWindowTitleHeight - DETACH_WINDOW_CORNER_RADIUS,
            })
        })
        win.webContents.once('render-process-gone', () => {
            // console.log('detach.render-process-gone')
            if (isBrowserWindowAlive(win)) {
                win.close()
            }
        })
        win.webContents.on('before-input-event', (event, input) => {
            if (input.type === 'keyDown') {
                checkForHotkey(view as any, input)
            }
        })
        if (isMac) {
            win.on('enter-full-screen', () => {
                executeHooks(win, 'EnterFullScreen')
            })
            win.on('leave-full-screen', () => {
                executeHooks(win, 'LeaveFullScreen')
            })
        }
        win.webContents.on('will-navigate', (event) => {
            event.preventDefault()
        })
        win.webContents.setWindowOpenHandler(() => {
            return { action: 'deny' }
        })
        if (option.loadUrl) {
            await option.loadUrl()
        }
        const pluginJson = JSON.parse(JSON.stringify(view._plugin))
        return new Promise((resolve, reject) => {
            win.webContents.once('dom-ready', async () => {
                if (!isBrowserViewAlive(view)) {
                    resolve(undefined)
                    return
                }
                await executeDarkMode(win, {
                    plugin,
                    isSystem: true,
                })
                view.setAutoResize({ width: true, height: true })
                win.setBrowserView(view)
                // 按窗口实际大小设置视图区域（分离窗口顶部为标题栏、底部预留圆角）
                const winBounds = win.getBounds()
                view.setBounds({
                    x: 0,
                    y: WindowConfig.detachWindowTitleHeight,
                    width: winBounds.width,
                    height: Math.max(
                        winBounds.height - WindowConfig.detachWindowTitleHeight - DETACH_WINDOW_CORNER_RADIUS,
                        0,
                    ),
                })
                DevToolsManager.autoShow(win)
                const pluginParam = {
                    alwaysOnTop,
                }
                await executeHooks(win, 'PluginInit', {
                    plugin: pluginJson,
                    state: option.pluginState,
                    param: pluginParam,
                })
                if (
                    option.option.type === 'action' ||
                    (option.option.type === 'callPage' && option.option.callPage?.option.showWindow)
                ) {
                    win.show()
                }
                resolve(undefined)
            })
            rendererLoadPath(win, 'page/detachWindow.html')
            addDetachWindows(win)
        })
    },
    async detach(option?: {}) {
        if (!mainWindowView) {
            throw 'MainViewNotFound'
        }
        const pluginState: PluginState = await executeHooks(AppRuntime.mainWindow, 'PluginState')
        AppRuntime.mainWindow.removeBrowserView(mainWindowView)
        const bounds = mainWindowView.getBounds()
        await this._showInDetachWindow(mainWindowView, {
            pluginState,
            width: bounds.width,
            height: bounds.height,
            option: {
                type: 'action',
            },
        })
        mainWindowView = null
        await executeHooks(AppRuntime.mainWindow, 'PluginDetached')
        AppRuntime.mainWindow.hide()
    },
    async toggleDetachPluginAlwaysOnTop(view: BrowserView, alwaysOnTop: boolean, option?: {}) {
        view._window.setAlwaysOnTop(alwaysOnTop)
        return alwaysOnTop
    },
    async setDetachPluginZoom(view: BrowserView, zoom: number, option?: {}) {
        view.webContents.setZoomFactor(zoom / 100)
    },
    async firePluginMoreMenuClick(view: BrowserView, name: string, option?: {}) {
        await executePluginHooks(view, 'MoreMenuClick', { name })
    },
    async fireDetachOperateClick(view: BrowserView, name: string, option?: {}) {
        await executePluginHooks(view, 'DetachOperateClick', { name })
    },
    async closeDetachPlugin(view: BrowserView, option?: {}) {
        view._window.close()
    },
    async testCallMainPluginAction(name: string, arg?: any) {
        if (!mainWindowView) {
            throw new Error('MainPluginViewNotFound')
        }
        return mainWindowView.webContents.executeJavaScript(
            `(() => {
                if (!window.__test) throw new Error('TestRegistryNotFound')
                if (!window.__test.listActions().includes(${JSON.stringify(name)})) {
                    throw new Error('TestActionNotFound: ${name}')
                }
                return window.__test.callAction(${JSON.stringify(name)}, ${JSON.stringify(arg)})
            })()`,
        )
    },
    async testCaptureMainPluginView() {
        if (!mainWindowView) {
            throw new Error('MainPluginViewNotFound')
        }
        const wc = mainWindowView.webContents
        // prepare 阶段刚修改 DOM（例如工作流从列表切到编辑态）时，渲染进程可能尚未提交新帧，
        // 直接 capturePage 会拿到上一帧（表现为 workflow_edit 与 workflow 完全相同）。
        // 先关闭 backgroundThrottling 并主动 invalidate 触发重绘，等新帧提交后再截。
        const wasThrottled = wc.getBackgroundThrottling()
        wc.setBackgroundThrottling(false)
        try {
            wc.invalidate()
            await new Promise((resolve) => setTimeout(resolve, 350))
            const image = await wc.capturePage()
            return image.toPNG().toString('base64')
        } finally {
            wc.setBackgroundThrottling(wasThrottled)
        }
    },
    /**
     * 截取指定插件当前打开的窗口画面，返回 base64 PNG。
     * 查找顺序：分离窗口（detach）→ 主窗口内嵌视图（browser view）→ 当前主插件视图。
     *
     * 渲染前提：Electron 对隐藏窗口默认启用 backgroundThrottling，渲染会被暂停，
     * capturePage 只会得到初始帧（白底+logo）。因此截图前必须：
     *   1. 临时关闭 backgroundThrottling（强制持续渲染）
     *   2. 若窗口隐藏则 show + focus（触发真实绘制）
     *   3. 等待渲染帧稳定后再截
     * @param name 插件 name（如 BentoSlides）
     */
    async capture(name: string, mode: 'composite' | 'content' = 'composite') {
        if (!name) {
            throw new Error('PluginNameRequired')
        }
        const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

        const snapshot = async (wc: Electron.WebContents, win?: BrowserWindow | null, wasVisible?: boolean) => {
            if (!wc || wc.isDestroyed()) {
                return null
            }
            const wasThrottled = wc.getBackgroundThrottling()
            wc.setBackgroundThrottling(false)
            let lastState: any = null
            try {
                // 隐藏窗口先显示，触发真实渲染
                if (win && isBrowserWindowAlive(win) && !win.isVisible()) {
                    win.show()
                    win.focus()
                    await sleep(500)
                }
                // 轮询页面状态：等待 readyState=complete 且 body 有实际内容
                // （隐藏窗口初帧只有白底/logo，必须等真实渲染完成）
                const deadline = Date.now() + 20000
                while (Date.now() < deadline) {
                    try {
                        const state = await wc.executeJavaScript(
                            `({readyState: document.readyState, len: (document.body ? document.body.innerText.length : 0), htmlLen: document.documentElement ? document.documentElement.innerHTML.length : 0, bentoReady: !!(window && window.bento), url: location.href, title: document.title})`,
                            true,
                        )
                        lastState = state
                        if (state && state.readyState === 'complete' && state.len > 20) {
                            break
                        }
                    } catch {
                        // 页面尚未就绪，继续等
                    }
                    await sleep(500)
                }
                // 等一帧渲染稳定
                await sleep(800)
                try {
                    wc.invalidate()
                } catch {
                    /* not supported — fine */
                }
                await sleep(150)
                const image = await wc.capturePage()
                if (image && !image.isEmpty()) {
                    return { base64: image.toPNG().toString('base64'), state: lastState }
                }
                return { base64: '', state: lastState }
            } finally {
                wc.setBackgroundThrottling(wasThrottled)
                // 恢复窗口原有可见状态
                if (win && isBrowserWindowAlive(win) && !wasVisible && win.isVisible()) {
                    win.hide()
                }
            }
        }

        // 把两张 nativeImage 合成一张：shell 为底（含标题栏/红绿灯），
        // content 按 (offsetX, offsetY)（DIP）覆盖上去。
        // 返回 { base64, width, height }；失败返回 null。
        const composeImages = (
            shell: Electron.NativeImage,
            content: Electron.NativeImage,
            offsetX: number,
            offsetY: number,
            opts?: { contentFirst?: boolean; titleBarHeight?: number },
        ): { base64: string; width: number; height: number } | null => {
            if (shell.isEmpty() || content.isEmpty()) {
                return null
            }
            // A BrowserView's capturePage() contains only the view content, not
            // the BrowserWindow title bar. Composite it at the view bounds rather
            // than stretching it over the full window; otherwise the first rows
            // of page content are hidden behind the macOS traffic-light bar.
            const shellNativeSize = shell.getSize()
            const shellNativeScale = shell.getScaleFactors()[0] || 1
            const outputWidth = Math.round(shellNativeSize.width * shellNativeScale)
            const outputHeight = Math.round(shellNativeSize.height * shellNativeScale)
            const viewLeft = Math.round(offsetX * shellNativeScale)
            const viewTop = Math.round(offsetY * shellNativeScale)
            const viewWidth = Math.max(1, outputWidth - viewLeft)
            const viewHeight = Math.max(1, outputHeight - viewTop)
            const viewNative = content.resize({ width: viewWidth, height: viewHeight })
            if (!viewNative.isEmpty()) {
                const output = Buffer.from(shell.toBitmap())
                const viewBitmap = viewNative.toBitmap()
                const sourceWidth = viewNative.getSize().width
                const sourceHeight = viewNative.getSize().height
                const copyWidth = Math.min(sourceWidth, outputWidth - viewLeft)
                const copyHeight = Math.min(sourceHeight, outputHeight - viewTop)
                for (let y = 0; y < copyHeight; y++) {
                    const sourceStart = y * sourceWidth * 4
                    const targetStart = ((viewTop + y) * outputWidth + viewLeft) * 4
                    viewBitmap.copy(output, targetStart, sourceStart, sourceStart + copyWidth * 4)
                }
                const composed = nativeImage.createFromBitmap(output, { width: outputWidth, height: outputHeight })
                if (!composed.isEmpty()) {
                    return {
                        base64: composed.toPNG().toString('base64'),
                        width: shellNativeSize.width,
                        height: shellNativeSize.height,
                    }
                }
            }
            const shellSize = shell.getSize()
            const contentSize = content.getSize()
            const outW = shellSize.width
            const outH = shellSize.height
            const shellScale = shell.getScaleFactors()[0] || 1
            const contentScale = content.getScaleFactors()[0] || 1
            // content（webContents）通常比 shell（desktopCapturer）有更高
            // scaleFactor（Retina 2x vs 系统帧 1x）。统一缩放到 shell 分辨率。
            let contentNative = content
            const contentOrigSize = content.getSize()
            const contentOrigScale = content.getScaleFactors()[0] || 1
            // content（webContents capturePage）的尺寸可能与 shell 不一致：
            // shell 是 1200x800（desktopCapturer），content 可能是 2400x1496
            // （Retina 物理像素，getSize 返回物理尺寸且 scale=1）。
            // 只要 content 的物理尺寸 != shell 的物理尺寸，就缩放到 shell 尺寸。
            const shellPhysW = Math.round(outW * shellScale)
            const shellPhysH = Math.round(outH * shellScale)
            const contentPhysW = Math.round(contentOrigSize.width * contentOrigScale)
            const contentPhysH = Math.round(contentOrigSize.height * contentOrigScale)
            if (contentPhysW !== shellPhysW || contentPhysH !== shellPhysH) {
                const resized = content.resize({ width: shellPhysW, height: shellPhysH })
                if (!resized.isEmpty()) {
                    contentNative = resized
                }
            }
            const contentAfterSize = contentNative.getSize()
            const contentAfterScale = contentNative.getScaleFactors()[0] || 1
            Log.info('capture.compose', {
                contentOrig: { w: contentOrigSize.width, h: contentOrigSize.height, s: contentOrigScale },
                contentAfter: { w: contentAfterSize.width, h: contentAfterSize.height, s: contentAfterScale },
                shellSize: { w: outW, h: outH },
                shellScale,
                contentScale,
            })
            // 逐行拷贝需要物理像素宽高：DIP × scaleFactor。
            const contentW = Math.round(contentAfterSize.width * contentAfterScale)
            const contentH = Math.round(contentAfterSize.height * contentAfterScale)
            const bytesPerRow = Math.round(outW * shellScale) * 4
            const bw = Math.round(outW * shellScale)
            const bh = Math.round(outH * shellScale)

            // 以 content 为基底（保留全部 webContents 渲染，含 AI 面板等 overlay），
            // 再把 shell 的顶部标题栏（红绿灯）区域叠加覆盖上来。
            const contentRaw = contentNative.toBitmap()
            const outRaw = Buffer.alloc(bw * bh * 4)
            outRaw.fill(255)
            const copyW = Math.min(contentW, bw)
            const copyH = Math.min(contentH, bh)
            for (let y = 0; y < copyH; y++) {
                const src = y * contentW * 4
                const dst = y * bw * 4
                contentRaw.copy(outRaw, dst, src, src + copyW * 4)
            }

            // 叠加 shell 的顶部标题栏（红绿灯区域）到 content 之上
            if (opts?.contentFirst) {
                const titleBarH = Math.round((opts.titleBarHeight ?? offsetY) * shellScale)
                const shellRaw = shell.toBitmap()
                for (let y = 0; y < Math.min(titleBarH, bh); y++) {
                    const src = y * bw * 4
                    const dst = y * bw * 4
                    shellRaw.copy(outRaw, dst, src, src + bw * 4)
                }
            }

            const composed = nativeImage.createFromBitmap(outRaw, { width: bw, height: bh })
            if (composed.isEmpty()) {
                return null
            }
            ;(composed as any).__contentAfter = {
                width: contentAfterSize.width,
                height: contentAfterSize.height,
                scale: contentAfterScale,
            }
            ;(composed as any).__contentOrig = {
                width: contentOrigSize.width,
                height: contentOrigSize.height,
                scale: contentOrigScale,
            }
            // 修正透明窗口圆角：desktopCapturer 系统截图会把窗口透明角落
            // （圆角外区域）渲染成不透明的近黑像素，这里把四角近黑像素的
            // alpha 置 0（透明），还原 macOS 圆角窗口的透明角落。
            const fixCornerBlack = (raw: Buffer, cornerW: number, cornerH: number) => {
                const bw = Math.round(outW * shellScale)
                const bh = Math.round(outH * shellScale)
                const rowBytes = bw * 4
                const isNearBlack = (i: number) => {
                    const b = raw[i]
                    const g = raw[i + 1]
                    const r = raw[i + 2]
                    return r < 40 && g < 40 && b < 40
                }
                const patch = (x0: number, y0: number, w: number, h: number) => {
                    for (let y = 0; y < h; y++) {
                        for (let x = 0; x < w; x++) {
                            const i = (y0 + y) * rowBytes + (x0 + x) * 4
                            if (isNearBlack(i)) {
                                // BGRA：alpha 是第 4 个字节
                                raw[i + 3] = 0
                            }
                        }
                    }
                }
                patch(0, 0, cornerW, cornerH) // top-left
                patch(bw - cornerW, 0, cornerW, cornerH) // top-right
                patch(0, bh - cornerH, cornerW, cornerH) // bottom-left
                patch(bw - cornerW, bh - cornerH, cornerW, cornerH) // bottom-right
            }
            const cornerPx = Math.round(DETACH_WINDOW_CORNER_RADIUS * shellScale) + 4
            fixCornerBlack(outRaw, cornerPx, cornerPx)
            const fixed = nativeImage.createFromBitmap(outRaw, {
                width: Math.round(outW * shellScale),
                height: Math.round(outH * shellScale),
            })
            return { base64: fixed.toPNG().toString('base64'), width: outW, height: outH }
        }

        // 系统级截取指定窗口的画面（含 macOS 红绿灯等系统 overlay）。
        // desktopCapturer 截取的是窗口的完整合成画面（系统录制 API），
        // 与 win.capturePage()（仅 webContents，不含系统 overlay）不同。
        // 需屏幕录制权限；失败时返回 null，由调用方回退。
        const captureWindowSource = async (win: BrowserWindow): Promise<Electron.NativeImage | null> => {
            // DEBUG: FOCUSANY_CAPTURE_NO_DESKTOP=1 forces webContents capture
            // (used to isolate whether desktopCapturer's stale frame hides
            // preload-injected overlays like the bento AI panel).
            if (process.env.FOCUSANY_CAPTURE_NO_DESKTOP === '1') {
                return null
            }
            try {
                const [winW, winH] = win.getSize()
                const sources = await desktopCapturer.getSources({
                    types: ['window'],
                    thumbnailSize: { width: winW, height: winH },
                    fetchWindowIcons: false,
                })
                if (!sources || sources.length === 0) {
                    return null
                }
                // 优先匹配窗口标题（detach 窗口 title = plugin.title）
                const targetTitle = win.getTitle()
                let source = sources.find((s) => s.name === targetTitle) || null
                if (!source) {
                    // 兜底：找尺寸接近的窗口源
                    source =
                        sources.find((s) => {
                            const t = s.thumbnail.getSize()
                            return Math.abs(t.width - winW) < 50 && Math.abs(t.height - winH) < 50
                        }) || null
                }
                if (!source || source.thumbnail.isEmpty()) {
                    return null
                }
                return source.thumbnail
            } catch {
                return null
            }
        }

        // 窗口级截图：截取整个 BrowserWindow（含 macOS 红绿灯标题栏），
        // 再截内嵌 BrowserView 的真实内容，按 view 在窗口内的位置合成。
        // 外壳优先用 desktopCapturer 窗口源（系统级截图，含红绿灯），
        // 失败回退 win.capturePage()（仅 webContents）。
        const snapshotWindowWithView = async (win: BrowserWindow, view: BrowserView) => {
            if (!isBrowserWindowAlive(win) || !isBrowserViewAlive(view)) {
                return null
            }
            const wasVisible = win.isVisible()
            const wc = view.webContents
            const wasThrottled = wc.getBackgroundThrottling()
            wc.setBackgroundThrottling(false)
            try {
                // 隐藏窗口先显示，触发真实渲染（desktopCapturer 也只能截可见窗口）
                if (!wasVisible) {
                    win.show()
                    win.focus()
                    await sleep(500)
                }
                // 等待插件视图渲染完成（readyState=complete 且有实际内容）
                const deadline = Date.now() + 20000
                let lastState: any = null
                while (Date.now() < deadline) {
                    try {
                        const state = await wc.executeJavaScript(
                            `({readyState: document.readyState, len: (document.body ? document.body.innerText.length : 0)})`,
                            true,
                        )
                        lastState = state
                        if (state && state.readyState === 'complete' && state.len > 20) {
                            break
                        }
                    } catch {
                        // continue waiting
                    }
                    await sleep(500)
                }
                await sleep(800)
                // 2) 内容：插件 BrowserView。invalidate() 强制重新合成一帧，
                //    确保 preload 动态注入的 overlay（如 bento 的 AI 面板）被
                //    渲染进 capturePage 的结果（否则可能截到旧帧）。
                try {
                    wc.invalidate()
                } catch {
                    /* not supported — fine */
                }
                await sleep(500)
                const content = await wc.capturePage()
                const contentDbg = content.getSize()
                // 1) 外壳：优先系统级窗口截图（含红绿灯），失败回退 webContents 截图
                let shell = await captureWindowSource(win)
                let shellType = 'desktop'
                if (!shell) {
                    shell = await win.capturePage()
                    shellType = 'webContents'
                }
                const shellDbg = shell.getSize()
                // 3) 合成：以 content（webContents，含 preload overlay 如 AI 面板）
                //    为主图，shell 仅提供顶部标题栏（红绿灯）区域。
                //    这样 AI 面板等动态注入的 DOM 一定保留在结果里。
                const bounds = view.getBounds()
                const composed = composeImages(shell, content, bounds.x, bounds.y, {
                    contentFirst: true,
                    titleBarHeight: bounds.y, // detach 窗口标题栏高度 = view 起点 y
                })
                if (composed) {
                    return {
                        ...composed,
                        state: lastState,
                        shellType,
                        debug: {
                            contentSize: contentDbg,
                            shellSize: shellDbg,
                            shellType,
                            contentAfterSize: (composed as any).__contentAfter,
                            contentOrigSize: (composed as any).__contentOrig,
                        },
                    }
                }
                return null
            } finally {
                wc.setBackgroundThrottling(wasThrottled)
                if (!wasVisible && win.isVisible()) {
                    win.hide()
                }
            }
        }

        // 1) detach windows: capture shell (traffic-light title bar) + BrowserView content.
        for (const win of ManagerWindow.listDetachWindows()) {
            if (win._plugin?.name === name && isBrowserWindowAlive(win)) {
                const views = win.getBrowserViews()
                const view = views.find((v) => isBrowserViewAlive(v)) || null
                if (view) {
                    if (mode === 'content') {
                        // DEBUG: raw webContents capture (no shell merge) —
                        // isolates whether the AI panel overlay renders in
                        // capturePage at all.
                        const shot = await snapshot(view.webContents, win, win.isVisible())
                        if (shot) {
                            return { type: 'detach', ...shot }
                        }
                    } else {
                        const shot = await snapshotWindowWithView(win, view)
                        if (shot) {
                            return { type: 'detach', ...shot }
                        }
                    }
                }
            }
        }
        // 2) browser views embedded in the main window:
        //    shell = mainWindow (search bar + traffic lights), content = BrowserView.
        for (const view of ManagerWindow.listBrowserViews()) {
            if (view._plugin?.name === name && isBrowserViewAlive(view)) {
                const win = view._window && isBrowserWindowAlive(view._window) ? view._window : null
                if (win) {
                    const shot = await snapshotWindowWithView(win, view)
                    if (shot) {
                        return { type: 'view', ...shot }
                    }
                } else {
                    const shot = await snapshot(view.webContents, null, true)
                    if (shot) {
                        return { type: 'view', ...shot }
                    }
                }
            }
        }
        // 3) the current main plugin view (same as #2 without separate loop)
        if (mainWindowView && mainWindowView._plugin?.name === name && isBrowserViewAlive(mainWindowView)) {
            const win =
                mainWindowView._window && isBrowserWindowAlive(mainWindowView._window) ? mainWindowView._window : null
            if (win) {
                const shot = await snapshotWindowWithView(win, mainWindowView)
                if (shot) {
                    return { type: 'view', ...shot }
                }
            } else {
                const shot = await snapshot(mainWindowView.webContents, null, true)
                if (shot) {
                    return { type: 'view', ...shot }
                }
            }
        }
        const liveViews = ManagerWindow.listBrowserViews()
            .filter((v) => isBrowserViewAlive(v))
            .map((v) => v._plugin?.name || '?')
        const liveDetach = ManagerWindow.listDetachWindows()
            .filter((w) => isBrowserWindowAlive(w))
            .map((w) => w._plugin?.name || '?')
        const mainName = mainWindowView && isBrowserViewAlive(mainWindowView) ? mainWindowView._plugin?.name : null
        throw new Error(
            `PluginWindowNotFound:${name} (views=[${liveViews.join(',')}] detach=[${liveDetach.join(',')}] main=${mainName})`,
        )
    },
    async testEvaluateMainPluginView(script: string) {
        if (!mainWindowView) {
            throw new Error('MainPluginViewNotFound')
        }
        return mainWindowView.webContents.executeJavaScript(script)
    },
    async openDetachPluginDevTools(view: BrowserView, option?: {}) {
        const devToolsWin = DevToolsManager.getWindow(view)
        if (devToolsWin) {
            devToolsWin.close()
        } else if (view.webContents.isDevToolsOpened()) {
            view.webContents.closeDevTools()
        } else {
            view.webContents.openDevTools({
                mode: 'detach',
                activate: true,
                title: `DetachView.${view._plugin.name}`,
            })
        }
    },
    // ------------------------------------------------------------------
    //  Test / automation helpers (CLI-driven plugin UI testing)
    // ------------------------------------------------------------------

    /**
     * Find all live windows/views of a plugin. Order: detach windows →
     * embedded browser views → the current main plugin view. Each entry
     * carries the BrowserView (whose webContents is the plugin page) and
     * the owning window (may be null for view-only cases).
     */
    findPluginWindows(name: string) {
        const found: { view: BrowserView; win: BrowserWindow | null; type: 'detach' | 'view' | 'main' }[] = []
        for (const win of ManagerWindow.listDetachWindows()) {
            if (win._plugin?.name === name && isBrowserWindowAlive(win)) {
                for (const v of win.getBrowserViews()) {
                    if (isBrowserViewAlive(v)) {
                        found.push({ view: v, win, type: 'detach' })
                    }
                }
            }
        }
        for (const view of ManagerWindow.listBrowserViews()) {
            if (view._plugin?.name !== name || view === mainWindowView || !isBrowserViewAlive(view)) {
                continue
            }
            const win = view._window && isBrowserWindowAlive(view._window) ? view._window : null
            found.push({ view, win, type: 'view' })
        }
        if (mainWindowView && mainWindowView._plugin?.name === name && isBrowserViewAlive(mainWindowView)) {
            const win =
                mainWindowView._window && isBrowserWindowAlive(mainWindowView._window) ? mainWindowView._window : null
            found.push({ view: mainWindowView, win, type: 'main' })
        }
        return found
    },

    /** Wait until a webContents reaches readyState=complete with a body, or timeout. */
    async waitWindowReady(wc: Electron.WebContents, ms = 15000) {
        const sleep = (t: number) => new Promise((r) => setTimeout(r, t))
        const deadline = Date.now() + ms
        while (Date.now() < deadline) {
            if (wc.isDestroyed()) {
                throw new Error('PluginWindowDestroyed')
            }
            try {
                const state = await wc.executeJavaScript(
                    `({readyState: document.readyState, hasBody: !!(document.body && document.body.children.length)})`,
                    true,
                )
                if (state && state.readyState === 'complete' && state.hasBody) {
                    return
                }
            } catch {
                // page not ready yet
            }
            await sleep(300)
        }
        throw new Error('PluginWindowReadyTimeout')
    },

    /**
     * Execute JS in a plugin's current window (the first live one found).
     *
     * The script is expected to be an **expression** (e.g.
     * `document.querySelectorAll('.card').length`). It runs inside an async
     * wrapper so `await` is allowed, errors are captured and rethrown by the
     * caller, and the result is JSON-safe (functions → "[Function]",
     * HTMLElement → outerHTML).
     */
    async eval(name: string, script: string) {
        const windows = this.findPluginWindows(name)
        if (windows.length === 0) {
            const liveViews = ManagerWindow.listBrowserViews()
                .filter((v) => isBrowserViewAlive(v))
                .map((v) => v._plugin?.name || '?')
            const liveDetach = ManagerWindow.listDetachWindows()
                .filter((w) => isBrowserWindowAlive(w))
                .map((w) => w._plugin?.name || '?')
            const mainName = mainWindowView && isBrowserViewAlive(mainWindowView) ? mainWindowView._plugin?.name : null
            throw new Error(
                `PluginWindowNotFound:${name} (views=[${liveViews.join(',')}] detach=[${liveDetach.join(',')}] main=${mainName})`,
            )
        }
        const { view, type } = windows[0]
        const wc = view.webContents
        await this.waitWindowReady(wc)
        const wrapped = `(async () => {
            try {
                const __r = (${script});
                return JSON.parse(JSON.stringify(await __r, (k, v) => {
                    if (typeof v === 'function') return '[Function]';
                    if (typeof v === 'undefined') return null;
                    if (v instanceof HTMLElement) return v.outerHTML;
                    return v;
                }));
            } catch (e) {
                return { __eval_error__: String((e && e.message) || e) };
            }
        })()`
        let raw: any
        try {
            raw = await wc.executeJavaScript(wrapped, true)
        } catch (e) {
            throw new Error(`PluginEvalFailed:${(e as any)?.message || e}`)
        }
        if (raw && typeof raw === 'object' && '__eval_error__' in raw) {
            throw new Error(`PluginEvalScriptError:${raw.__eval_error__}`)
        }
        return { type, result: raw }
    },

    /** List open windows/views of a plugin (all plugins if name is omitted). */
    async listWindows(name?: string) {
        const result: any[] = []
        const pushView = async (view: BrowserView, type: string) => {
            const wc = view.webContents
            let state: any = {}
            try {
                state = await wc.executeJavaScript(
                    `({readyState: document.readyState, url: location.href, title: document.title})`,
                    true,
                )
            } catch {
                // ignore
            }
            result.push({
                name: view._plugin?.name || '?',
                type,
                url: state.url || '',
                title: state.title || '',
                readyState: state.readyState || '',
                alive: !wc.isDestroyed(),
            })
        }
        for (const win of ManagerWindow.listDetachWindows()) {
            if ((!name || win._plugin?.name === name) && isBrowserWindowAlive(win)) {
                for (const v of win.getBrowserViews()) {
                    if (isBrowserViewAlive(v)) {
                        await pushView(v, 'detach')
                    }
                }
            }
        }
        for (const view of ManagerWindow.listBrowserViews()) {
            if ((!name || view._plugin?.name === name) && isBrowserViewAlive(view) && view !== mainWindowView) {
                await pushView(view, 'view')
            }
        }
        if (mainWindowView && (!name || mainWindowView._plugin?.name === name) && isBrowserViewAlive(mainWindowView)) {
            await pushView(mainWindowView, 'main')
        }
        // 插件用 createBrowserWindow 直接开的窗口（挂件、独立预览等）
        const plugins = await ManagerPlugin.list()
        for (const win of this.listPluginBrowserWindows(plugins, name)) {
            const wc = win.webContents
            let state: any = {}
            try {
                state = await wc.executeJavaScript(
                    `({readyState: document.readyState, url: location.href, title: document.title})`,
                    true,
                )
            } catch {
                // ignore
            }
            result.push({
                name: pluginOfWindow(plugins, win)?.name || '?',
                type: 'browserWindow',
                url: state.url || '',
                title: state.title || '',
                readyState: state.readyState || '',
                alive: isWebContentsAlive(wc),
            })
        }
        return result
    },

    /**
     * 插件用 createBrowserWindow 打开的窗口由渲染层直接创建，主进程没有注册表，
     * 只能按窗口 URL 是否落在插件根目录下来归属。
     */
    listPluginBrowserWindows(plugins: PluginRecord[], name?: string): BrowserWindow[] {
        const windows: BrowserWindow[] = []
        for (const win of BrowserWindow.getAllWindows()) {
            if (!isBrowserWindowAlive(win)) {
                continue
            }
            if (win === AppRuntime.mainWindow || win === AppRuntime.fastPanelWindow) {
                continue
            }
            if (detachWindows.has(win.webContents)) {
                continue
            }
            try {
                if (win.webContents.getType() !== 'window') {
                    continue
                }
            } catch {
                continue
            }
            const plugin = pluginOfWindow(plugins, win)
            if (!plugin) {
                continue
            }
            if (name && plugin.name !== name) {
                continue
            }
            windows.push(win)
        }
        return windows
    },

    /** Close all windows/views of a plugin (detach + main view + embedded views). */
    async closePluginWindows(name: string) {
        const closed: string[] = []
        for (const win of ManagerWindow.listDetachWindows()) {
            if (win._plugin?.name === name && isBrowserWindowAlive(win)) {
                win.close()
                closed.push('detach')
            }
        }
        if (mainWindowView && mainWindowView._plugin?.name === name && isBrowserViewAlive(mainWindowView)) {
            await this.close(mainWindowView._plugin, { openForNext: false })
            closed.push('main')
        }
        for (const view of ManagerWindow.listBrowserViews()) {
            if (view._plugin?.name !== name || view === mainWindowView || !isBrowserViewAlive(view)) {
                continue
            }
            if (mainPluginActionCode.view === view) {
                await this._pluginActionCodeEnd()
            } else {
                try {
                    removeBrowserViews(view)
                    AppRuntime.mainWindow?.removeBrowserView(view)
                } catch {}
                try {
                    // @ts-ignore webContents.destroy exists on BrowserView's webContents
                    view.webContents?.destroy()
                } catch {}
            }
            closed.push('view')
        }
        // createBrowserWindow 开的窗口：不用等插件心跳超时
        const plugins = await ManagerPlugin.list()
        for (const win of this.listPluginBrowserWindows(plugins, name)) {
            try {
                win.close()
                closed.push('browserWindow')
            } catch {}
        }
        return { closed }
    },
}
