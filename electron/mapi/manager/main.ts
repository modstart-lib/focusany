import { BrowserWindow, ipcMain } from 'electron'
import { ActionRecord, ActionTypeEnum, FilePluginRecord, LaunchRecord, PluginEnv } from '../../../src/types/Manager'
import { flattenToWhite } from '../../lib/screenshot'
import { t } from '../../config/lang'
import { Permissions } from '../../lib/permission'
import { Page } from '../../page'
import { AppsMain } from '../app/main'
import { AppRuntime } from '../env'
import ProtocolMain from '../protocol/main'
import { ManagerAutomation } from './automation'
import { ManagerBackend } from './backend'
import { ManagerClipboard } from './clipboard'
import { ManagerConfig } from './config/config'
import { ManagerEditor } from './editor'
import { ManagerHotkey } from './hotkey'
import { Manager } from './manager'
import { ManagerPlugin } from './plugin'
import { PluginImport } from './plugin/import'
import { ManagerPluginEvent } from './plugin/event'
import { PluginHttp } from './plugin/http'
import { PluginHttpMCP } from './plugin/httpMCP'
import { PluginLog } from './plugin/log'
import { ManagerSystem } from './system'
import { ManagerSystemPluginFile } from './system/plugin/file'
import { ManagerPluginStore } from './system/plugin/store/index'
import { PluginContext, SearchQuery } from './type'
import { ManagerWindow } from './window'
import { safeSend } from './lib/ipc'
import { RuntimeHost } from './runtime/dialog'

const init = () => {
    ManagerClipboard.init().then()
    ManagerEditor.init().then()
    PluginHttp.init().then()
    RuntimeHost.init()
}

const ready = async () => {
    const [accessibilityOk, screenOk] = await Promise.all([
        Permissions.checkAccessibilityAccess(),
        Permissions.checkScreenCaptureAccess(),
    ])
    if (accessibilityOk) {
        ManagerHotkey.init()
    }
    if (screenOk) {
        ManagerAutomation.init()
    }
    // 权限未就绪时仅首次自动弹出引导页，之后开机静默启动，
    // 避免每次启动都弹出授权提示窗口（可随时从托盘菜单再次打开引导页）
    if (!accessibilityOk || !screenOk) {
        const guided = await ManagerConfig.getPermissionSetupGuided()
        if (!guided) {
            ManagerConfig.setPermissionSetupGuided(true).then()
            Page.open('setup').then()
        }
    }
    ManagerEditor.ready().then()
}

const destroy = () => {
    ManagerClipboard.monitorStop()
    ManagerHotkey.destroy()
}

ipcMain.handle('manager:getConfig', async (event) => {
    return await ManagerConfig.get()
})

ipcMain.handle('manager:setConfig', async (event, config) => {
    return await ManagerConfig.save(config)
})

ipcMain.handle('manager:getMcpServer', async (event) => {
    return await PluginHttp.getMcpServer()
})

ipcMain.handle('manager:getMcpInfo', async (event) => {
    const toolsResult = await PluginHttpMCP['tools/list']({})
    return {
        tools: toolsResult.tools,
    }
})

ipcMain.handle('manager:isShown', async (event) => {
    return await ManagerPluginEvent.isMainWindowShown(null, null)
})

ipcMain.handle('manager:show', async (event) => {
    return await ManagerPluginEvent.showMainWindow(null, null)
})

ipcMain.handle('manager:hide', async (event) => {
    return await ManagerPluginEvent.hideMainWindow(null, null)
})

ipcMain.handle('manager:getClipboardContent', async (event) => {
    return await ManagerClipboard.getClipboardContent()
})

ipcMain.handle('manager:getClipboardChangeTime', async (event) => {
    return ManagerClipboard.lastChangeTimestamp
})

ipcMain.handle('manager:getSelectedContent', async (event) => {
    return Manager.selectedContent
})

ipcMain.handle('manager:listPlugin', async (event, option?: {}) => {
    return await Manager.listPlugin()
})

ipcMain.handle('manager:installPlugin', async (event, fileOrPath: string, option?: { upgrade?: boolean }) => {
    return await ManagerPlugin.installFromFileOrDir(fileOrPath, null, {
        upgrade: !!option?.upgrade,
        sourceFile: fileOrPath,
    })
})

ipcMain.handle('manager:refreshInstallPlugin', async (event, pluginName: string, option?: {}) => {
    return await ManagerPlugin.refreshInstall(pluginName)
})

ipcMain.handle('manager:uninstallPlugin', async (event, pluginName: string, option?: { deleteData?: boolean }) => {
    return await ManagerPlugin.uninstall(pluginName, { deleteData: !!option?.deleteData })
})

ipcMain.handle('manager:setPluginEnabled', async (event, pluginName: string, enabled: boolean) => {
    return await ManagerPlugin.setEnabled(pluginName, enabled)
})

ipcMain.handle('manager:cleanPluginData', async (event, pluginName: string) => {
    return await ManagerPlugin.cleanData(pluginName)
})

ipcMain.handle('manager:listPluginData', async () => {
    return await ManagerPlugin.listData()
})

ipcMain.handle('manager:pluginDataInfo', async (event, pluginName: string) => {
    return await ManagerPlugin.dataInfo(pluginName)
})

ipcMain.handle('manager:inspectPluginPackage', async (event, file: string) => {
    return await ManagerPlugin.inspectPackage(file)
})

ipcMain.handle('manager:getPluginInstalledVersion', async (event, pluginName: string, option?: {}) => {
    return await ManagerPlugin.getPluginInstalledVersion(pluginName)
})

ipcMain.handle('manager:importPluginApp', async (event, input: string, option?: {}) => {
    return await PluginImport.import(input, option)
})

ipcMain.handle('manager:pluginImportContext', async (event, input: string) => {
    return await PluginImport.context(input)
})

ipcMain.handle('manager:listDisabledActionMatch', async (event, option?: {}) => {
    return await ManagerConfig.listDisabledActionMatch()
})

ipcMain.handle(
    'manager:toggleDisabledActionMatch',
    async (event, pluginName: string, actionName: string, matchName: string, option?: {}) => {
        return await ManagerConfig.toggleDisabledActionMatch(pluginName, actionName, matchName)
    },
)

ipcMain.handle('manager:listPinAction', async (event, option?: {}) => {
    return await ManagerConfig.listPinAction()
})

ipcMain.handle('manager:togglePinAction', async (event, pluginName: string, actionName: string, option?: {}) => {
    return await ManagerConfig.togglePinAction(pluginName, actionName)
})

ipcMain.handle('manager:showLog', async (event, pluginName: string, option?: {}) => {
    await ManagerPluginEvent.logShow(
        {
            _plugin: {
                name: pluginName,
            },
        } as any,
        {},
    )
})

ipcMain.handle('manager:clearCache', async (event, option?: {}) => {
    await ManagerConfig.clearCache()
    await ManagerSystem.clearCache()
    await ManagerPlugin.clearCache()
})

ipcMain.handle('manager:hotKeyWatch', async (event, option?: {}) => {
    await ManagerHotkey.watch()
})

ipcMain.handle('manager:hotKeyUnwatch', async (event, option?: {}) => {
    await ManagerHotkey.unwatch()
})

ipcMain.handle('manager::listAction', async (event) => {
    return Manager.listAction()
})

const mergeViewActionRuntime = async (actions: ActionRecord[]) => {
    for (const a of actions) {
        const plugin = await Manager.getPlugin(a.pluginName)
        const { nodeIntegration, preloadBase, mainView } = await ManagerPlugin.getInfo(plugin)
        a.runtime.view = {
            nodeIntegration,
            preloadBase,
            mainView,
            showViewDevTools: false,
            heightView: 100,
        }
        // console.log('mergeViewActionRuntime', plugin.development)
        if (plugin.development && plugin.development.env === PluginEnv.DEV && plugin.development.showViewDevTools) {
            a.runtime.view.showViewDevTools = true
        }
        if (plugin.setting && plugin.setting.heightView) {
            a.runtime.view.heightView = plugin.setting.heightView
        }
        for (const k of ['preloadBase', 'mainView']) {
            if (
                a.runtime.view[k] &&
                !a.runtime.view[k].startsWith('file://') &&
                !a.runtime.view[k].startsWith('http://')
            ) {
                a.runtime.view[k] = 'file://' + a.runtime.view[k]
            }
        }
    }
}

ipcMain.handle('manager:searchFastPanelAction', async (event, query: SearchQuery, option?: {}) => {
    query = Object.assign(
        {
            keywords: '',
            currentFiles: [],
            currentImage: '',
            currentText: '',
            activeWindow: Manager.activeWindow,
        },
        query,
    )

    // console.log('manager:searchFastPanelAction', query)

    const request = Manager.createSearchRequest(query)
    const result = {
        id: request.id,
        matchActions: [] as ActionRecord[],
        viewActions: [] as ActionRecord[],
    }

    const actions = await Manager.listAction(request)
    const actionFullNameMap = new Map()
    for (const a of actions) {
        actionFullNameMap.set(a.fullName, a)
    }
    const uniqueRemover = new Set<string>()
    result.matchActions = [
        ...(await Manager.matchActions(uniqueRemover, actions, query)),
        ...(await Manager.searchActions(uniqueRemover, actions, query)),
        ...(await Manager.pinActions(uniqueRemover, actionFullNameMap, query)),
        ...(await Manager.historyActions(uniqueRemover, actionFullNameMap, query)),
    ]
    result.viewActions = result.matchActions.filter((a) => a.type === ActionTypeEnum.VIEW && a.data?.showFastPanel)
    result.matchActions = result.matchActions.filter((a) => a.type !== ActionTypeEnum.VIEW)

    await mergeViewActionRuntime(result.viewActions)

    return result
})

ipcMain.handle('manager:searchAction', async (event, query: SearchQuery, option?: {}) => {
    query = Object.assign(
        {
            keywords: '',
            currentFiles: [],
            currentImage: '',
            currentText: '',
            activeWindow: Manager.activeWindow,
        },
        query,
    )
    // console.log('manager:searchAction', query)

    const request = Manager.createSearchRequest(query)
    const result = {
        id: request.id,
        detachWindowActions: [],
        searchActions: [],
        matchActions: [],
        viewActions: [],
        historyActions: [],
        pinActions: [],
    }

    // 所有已知的动作
    const actions = await Manager.listAction(request)
    const actionFullNameMap = new Map()
    for (const a of actions) {
        actionFullNameMap.set(a.fullName, a)
    }
    // Files.write('actions.json', JSON.stringify(actions))

    const uniqueRemover = new Set<string>()
    if (!query.keywords) {
        result.detachWindowActions = await Manager.detachWindowActions(uniqueRemover, actionFullNameMap)
    }
    result.searchActions = await Manager.searchActions(uniqueRemover, actions, query)
    result.matchActions = await Manager.matchActions(uniqueRemover, actions, query)
    result.viewActions = [
        ...result.searchActions.filter((a) => a.type === ActionTypeEnum.VIEW && a.data?.showMainPanel),
        ...result.matchActions.filter((a) => a.type === ActionTypeEnum.VIEW && a.data?.showMainPanel),
    ]
    result.searchActions = result.searchActions.filter((a) => a.type !== ActionTypeEnum.VIEW)
    result.matchActions = result.matchActions.filter((a) => a.type !== ActionTypeEnum.VIEW)
    if (!query.keywords) {
        result.historyActions = await Manager.historyActions(uniqueRemover, actionFullNameMap, query)
        result.pinActions = await Manager.pinActions(new Set(), actionFullNameMap, query)
    }

    const pinedSet = await ManagerConfig.getPinedActionSet()
    result.searchActions.forEach((a) => {
        a.runtime.isPined = pinedSet.has(`${a.pluginName}/${a.name}`)
    })
    result.matchActions.forEach((a) => {
        a.runtime.isPined = pinedSet.has(`${a.pluginName}/${a.name}`)
    })
    result.historyActions.forEach((a) => {
        a.runtime.isPined = pinedSet.has(`${a.pluginName}/${a.name}`)
    })
    result.pinActions.forEach((a) => {
        a.runtime.isPined = true
    })

    await mergeViewActionRuntime(result.viewActions)

    return result
})

ipcMain.handle('manager:listDetachWindowActions', async (event, option?: {}) => {
    const actions = await Manager.listAction()
    const actionFullNameMap = new Map()
    for (const a of actions) {
        actionFullNameMap.set(a.fullName, a)
    }
    const uniqueRemover = new Set<string>()
    const result = await Manager.detachWindowActions(uniqueRemover, actionFullNameMap)
    await mergeViewActionRuntime(result)
    return result
})

ipcMain.handle('manager:subInputChange', async (event, keywords: string, option?: {}) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender)
    await ManagerWindow.subInputChange(senderWindow, keywords)
})

ipcMain.handle('manager:openPlugin', async (event, pluginName: string, option?: {}) => {
    await Manager.openPlugin(pluginName)
})

ipcMain.handle('manager:openAction', async (event, action: ActionRecord) => {
    await Manager.openAction(action)
})

ipcMain.handle('manager:openActionCode', async (event, id: string) => {
    await ManagerWindow.actionCodeExecute(id, null)
})

ipcMain.handle('manager:searchActionCode', async (event, keywords: string) => {
    await ManagerWindow.actionCodeExecute(null, keywords)
})

ipcMain.handle('manager:openActionWindow', async (event, type: 'open' | 'close', action: ActionRecord) => {
    await Manager.openActionWindow(type, action)
})

ipcMain.handle('manager:closeMainPlugin', async (event, option?: {}) => {
    await ManagerWindow.close(null)
})

ipcMain.handle('manager:openMainPluginDevTools', async (event, option?: {}) => {
    await ManagerWindow.openMainPluginDevTools()
})

ipcMain.handle('manager:openMainPluginLog', async (event, option?: {}) => {
    const view = ManagerWindow.getViewByWebContents(event.sender)
    await ManagerPluginEvent.logShow(view, {})
})

ipcMain.handle('manager:detachPlugin', async (event, option) => {
    await ManagerWindow.detach()
})

ipcMain.handle('manager:toggleDetachPluginAlwaysOnTop', async (event, alwaysOnTop: boolean, option?: {}) => {
    const view = ManagerWindow.getViewByWebContents(event.sender)
    return ManagerWindow.toggleDetachPluginAlwaysOnTop(view, alwaysOnTop, option)
})

ipcMain.handle('manager:setDetachPluginZoom', async (event, zoom: number, option?: {}) => {
    const view = ManagerWindow.getViewByWebContents(event.sender)
    await ManagerWindow.setDetachPluginZoom(view, zoom, option)
    await ManagerConfig.setPluginConfigItem(view._plugin.name, 'zoom', zoom)
})

ipcMain.handle('manager:firePluginMoreMenuClick', async (event, name: string, option?: {}) => {
    const view = ManagerWindow.getViewByWebContents(event.sender)
    await ManagerWindow.firePluginMoreMenuClick(view, name, option)
})

ipcMain.handle('manager:fireDetachOperateClick', async (event, name: string, option?: {}) => {
    const view = ManagerWindow.getViewByWebContents(event.sender)
    await ManagerWindow.fireDetachOperateClick(view, name, option)
})

ipcMain.handle('manager:closeDetachPlugin', async (event) => {
    const view = ManagerWindow.getViewByWebContents(event.sender)
    await ManagerWindow.closeDetachPlugin(view)
})

ipcMain.handle('test:callMainPluginAction', async (event, name: string, arg?: any) => {
    return ManagerWindow.testCallMainPluginAction(name, arg)
})

ipcMain.handle('test:captureMainPluginView', async () => {
    const base64 = await ManagerWindow.testCaptureMainPluginView()
    return flattenToWhite(Buffer.from(base64, 'base64')).toString('base64')
})

ipcMain.handle('test:evaluateMainPluginView', async (event, script: string) => {
    return ManagerWindow.testEvaluateMainPluginView(script)
})

/**
 * 按插件名称在其「当前窗口」里求值（分离窗口 / 内嵌视图 / 主窗口内视图都支持）。
 * 供自动化工具（scripts/ui-shot.ts）驱动插件界面，等待页面就绪后执行，返回 {type, result}。
 */
ipcMain.handle('test:evalPluginViewByName', async (event, pluginName: string, script: string) => {
    return ManagerWindow.eval(pluginName, script)
})

/** 插件所在窗口的尺寸（分离窗口 → 该窗口；内嵌 → 主窗口） */
ipcMain.handle('test:pluginWindowBounds', async (event, pluginName: string) => {
    const found = ManagerWindow.findPluginWindows(pluginName)
    if (!found.length) throw new Error(`PluginWindowNotFound: ${pluginName}`)
    const win = found[0].win || AppRuntime.mainWindow
    if (!win || win.isDestroyed()) throw new Error(`PluginWindowDestroyed: ${pluginName}`)
    const b = win.getBounds()
    return { x: b.x, y: b.y, width: b.width, height: b.height, visible: win.isVisible(), type: found[0].type }
})

/** 显示 / 隐藏插件所在窗口（截图工具用：启动器打开插件后自身是隐藏的，隐藏窗口 capturePage 会一直等帧） */
ipcMain.handle('test:pluginWindowShow', async (event, pluginName: string, visible: boolean) => {
    const found = ManagerWindow.findPluginWindows(pluginName)
    if (!found.length) throw new Error(`PluginWindowNotFound: ${pluginName}`)
    const win = found[0].win || AppRuntime.mainWindow
    if (!win || win.isDestroyed()) throw new Error(`PluginWindowDestroyed: ${pluginName}`)
    if (visible) {
        win.show()
        win.focus()
    } else {
        win.hide()
    }
    return win.isVisible()
})

/** 调整插件所在窗口的尺寸（截图工具用：临时放大 → 截完还原） */
ipcMain.handle('test:pluginWindowSetSize', async (event, pluginName: string, width: number, height: number) => {
    const found = ManagerWindow.findPluginWindows(pluginName)
    if (!found.length) throw new Error(`PluginWindowNotFound: ${pluginName}`)
    const win = found[0].win || AppRuntime.mainWindow
    if (!win || win.isDestroyed()) throw new Error(`PluginWindowDestroyed: ${pluginName}`)
    const b = win.getBounds()
    const wasResizable = win.isResizable()
    if (!wasResizable) win.setResizable(true)
    win.setBounds({ x: b.x, y: b.y, width, height })
    if (!wasResizable) win.setResizable(false)
    const after = win.getBounds()
    return { width: after.width, height: after.height }
})

/** 按插件名称截取其 BrowserView 内容（支持主窗口和分离窗口中的插件） */
ipcMain.handle('test:capturePluginViewByName', async (event, pluginName: string) => {
    const views = ManagerWindow.listBrowserViews()
    const view = [...views].reverse().find((v) => v._plugin?.name === pluginName)
    if (!view) throw new Error(`PluginViewNotFound: ${pluginName}`)
    const image = await view.webContents.capturePage()
    return flattenToWhite(Buffer.from(image.toPNG())).toString('base64')
})

ipcMain.handle('test:getPluginViewState', async (event, pluginName: string) => {
    const views = ManagerWindow.listBrowserViews()
    const view = [...views].reverse().find((v) => v._plugin?.name === pluginName)
    if (!view) throw new Error(`PluginViewNotFound: ${pluginName}`)
    return view.webContents.executeJavaScript(`
        (() => {
            const body = document.body
            return {
                readyState: document.readyState,
                title: document.title || '',
                text: (body?.innerText || '').trim(),
                bodyChildCount: body?.children?.length || 0,
            }
        })()
    `)
})

/** 按插件名称关闭对应的分离窗口（DetachWindow） */
ipcMain.handle('test:closeDetachPluginByName', async (event, pluginName: string) => {
    const detachWindows = ManagerWindow.listDetachWindows()
    const detachWin = detachWindows.find((w) => w._name === `DetachWindow.${pluginName}`)
    if (detachWin && !detachWin.isDestroyed()) {
        detachWin.close()
    }
})

ipcMain.handle('manager:openDetachPluginDevTools', async (event, option?: {}) => {
    const view = ManagerWindow.getViewByWebContents(event.sender)
    await ManagerWindow.openDetachPluginDevTools(view)
})

ipcMain.handle('manager:openDetachPluginLog', async (event, option?: {}) => {
    const view = ManagerWindow.getViewByWebContents(event.sender)
    await ManagerPluginEvent.logShow(view, {})
})

ipcMain.handle('manager:setPluginAutoDetach', async (event, autoDetach: boolean, option?: {}) => {
    const view = ManagerWindow.getViewByWebContents(event.sender)
    await ManagerConfig.setPluginConfigItem(view._plugin.name, 'autoDetach', autoDetach)
})

ipcMain.handle('manager:getPluginConfig', async (event, pluginName: string, option?: {}) => {
    return await ManagerConfig.getPluginConfig(pluginName)
})

ipcMain.handle('manager:listFilePluginRecords', async (event, option?: {}) => {
    return await ManagerSystemPluginFile.list()
})

ipcMain.handle('manager:updateFilePluginRecords', async (event, records: FilePluginRecord[], option?: {}) => {
    return await ManagerSystemPluginFile.update(records)
})

ipcMain.handle('manager:listLaunchRecords', async (event, option?: {}) => {
    return await ManagerConfig.listLaunch()
})

ipcMain.handle('manager:updateLaunchRecords', async (event, records: LaunchRecord[], option?: {}) => {
    return await ManagerConfig.updateLaunch(records)
})

ipcMain.handle('manager:storeInstall', async (event, pluginName: string, option?: {}) => {
    return await ManagerPluginStore.install(pluginName, option)
})

ProtocolMain.register('open', async (params) => {
    const pluginName = params.pluginName
    const pluginVersion = params.pluginVersion
    const autoInstall = params.autoInstall
    const plugin = await Manager.getPlugin(pluginName)
    if (!plugin) {
        if (autoInstall) {
            const loading = AppsMain.loading(t('plugin.installing'), {
                percentAuto: true,
            })
            try {
                await ManagerPluginStore.install(pluginName, {
                    version: pluginVersion,
                })
            } catch (e) {
                AppsMain.toast(t('plugin.installFailed'), {
                    status: 'error',
                })
                return
            } finally {
                loading.close()
            }
            AppsMain.toast(t('plugin.opening'), {
                status: 'success',
            })
            await Manager.openPlugin(pluginName)
        } else {
            AppsMain.toast(t('plugin.notExist', { name: pluginName }), {
                status: 'error',
            })
        }
    } else {
        AppsMain.toast(t('plugin.opening'), {
            status: 'success',
        })
        await Manager.openPlugin(pluginName)
    }
})

ipcMain.handle('manager:storePublish', async (event, pluginName: string, option?: {}) => {
    return await ManagerPluginStore.publish(pluginName, option)
})

ipcMain.handle('manager:storePublishInfo', async (event, pluginName: string, option?: {}) => {
    return await ManagerPluginStore.publishInfo(pluginName, option)
})

ipcMain.handle('manager:storeInstallingInfo', async (event, pluginName: string, option?: {}) => {
    return await ManagerPluginStore.storeInstallingInfo(pluginName)
})

ipcMain.handle(
    'manager:clipboardList',
    async (
        event,
        option?: {
            limit?: number
        },
    ) => {
        option = Object.assign(
            {
                limit: -1,
            },
            option,
        )
        return await ManagerClipboard.list(option.limit)
    },
)

ipcMain.handle('manager:clipboardClear', async (event, option?: {}) => {
    return await ManagerClipboard.clear()
})

ipcMain.handle('manager:clipboardDelete', async (event, timestamp: number, option?: {}) => {
    return await ManagerClipboard.delete(timestamp)
})

ipcMain.handle('manager:historyClear', async (event, option?: {}) => {
    return await ManagerConfig.clearHistoryAction()
})

ipcMain.handle('manager:historyDelete', async (event, pluginName: string, actionName: string, option?: {}) => {
    return await ManagerConfig.deleteHistoryAction(pluginName, actionName)
})

const getViewByEvent = (event) => {
    let view = ManagerWindow.getViewByWebContents(event.sender)
    if (!view) {
        try {
            const userAgent = event.sender.getUserAgent()
            const match = userAgent.match(/PluginAction\/([^/]+)\/([^/]+)$/)
            if (match) {
                const pluginName = match[1]
                const actionName = match[2]
                view = {
                    _plugin: Manager.getPluginSync(pluginName),
                } as PluginContext
            }
        } catch (e) {}
    }
    if (view && !view._plugin) {
        view = null
    }
    return view
}

const VIEW_NOT_FOUND = 'PluginViewNotFound'

const viewNotFoundError = (): Error => {
    const error: any = new Error(`${VIEW_NOT_FOUND}: ${t('pluginError.viewNotFound')}`)
    error.code = VIEW_NOT_FOUND
    return error
}

/** 后端事件失败时的回执：页面侧据此区分「失败」与「空结果」 */
const backendErrorResult = (e: any) => {
    const raw = (e && e.message) || String(e)
    // 后端约定用「错误码: 中文说明」的 message；没有 code 属性时从 message 里取
    const matched = raw.match(/^([A-Za-z][A-Za-z0-9_.]{2,}):/)
    const code = (e && e.code) || (matched && matched[1]) || 'BackendError'
    const message = raw.startsWith(`${code}:`) ? raw.slice(code.length + 1).trim() : raw
    return { __focusanyError: { code, message } }
}

ipcMain.on('FocusAny.Event', async (_event, payload: any) => {
    const { id, event, data } = payload
    const reply = (result: any) => {
        safeSend(_event.sender, `FocusAny.Event.${id}`, result)
    }
    // console.log('FocusAny.Event', {id, event, data, view})
    const view = getViewByEvent(_event)
    if (!view) {
        reply(backendErrorResult(viewNotFoundError()))
        return
    }
    const plugin = view._plugin
    try {
        const result = await ManagerBackend.run(plugin, 'event', event, data, {
            rejectIfError: true,
        })
        reply(result)
    } catch (e) {
        PluginLog.error(plugin.name, `ApiError.event.${event}`, { error: '' + e, data })
        reply(backendErrorResult(e))
    }
})

ipcMain.on(
    'FocusAny.Plugin',
    (
        event,
        payload: {
            type: string
            data: any
        },
    ) => {
        const { type, data } = payload
        const view = getViewByEvent(event)
        // 页面可能在请求途中被销毁（插件窗口关闭/重载）：此时不能再写 returnValue，
        // 否则会抛 Render frame was disposed，并变成主进程未处理拒绝
        const reply = (result: any) => {
            try {
                if (!event.sender.isDestroyed()) {
                    event.returnValue = result
                }
            } catch {}
        }
        if (!view) {
            reply(viewNotFoundError())
            return
        }
        const pluginName = view._plugin?.name || '?'
        try {
            const result = ManagerPluginEvent[type](view, data)
            // Clipboard getters answer from the main-process snapshot and must reply
            // synchronously, otherwise ipcRenderer.sendSync receives undefined.
            if (!result || typeof result.then !== 'function') {
                reply(result)
                return
            }
            result
                .then((result) => {
                    reply(result)
                })
                .catch((e) => {
                    PluginLog.error(pluginName, `ApiError.${type}`, {
                        error: '' + e,
                        data,
                    })
                    reply(e instanceof Error ? e : new Error(String(e)))
                })
        } catch (e) {
            PluginLog.error(pluginName, `ApiError.${type}`, {
                error: '' + e,
                data,
            })
            reply(e instanceof Error ? e : new Error(String(e)))
        }
    },
)

ipcMain.handle(
    'FocusAny.Plugin.Async',
    async (
        event,
        payload: {
            type: string
            data: any
        },
    ) => {
        const { type, data } = payload
        const view = getViewByEvent(event)
        if (!view) {
            throw viewNotFoundError()
        }
        try {
            return await ManagerPluginEvent[type](view, data)
        } catch (e) {
            PluginLog.error(view._plugin?.name || '?', `ApiError.${type}`, {
                error: '' + e,
                data,
            })
            throw e
        }
    },
)

ipcMain.on('SendTo', (event, winId: number, type: string, ...args: any) => {
    // console.log('SendTo', event.sender.getType(), event.sender.id, {winId, type, payload})
    BrowserWindow.getAllWindows().forEach((w) => {
        if (w === AppRuntime.fastPanelWindow) {
            return
        }
        // BrowserView 既可能挂在主窗口，也可能挂在分离窗口里，逐个窗口都要看
        for (const v of w.getBrowserViews()) {
            if (v.webContents.id === winId) {
                safeSend(v.webContents, type, event.sender.id, ...args)
            }
        }
        if (w.webContents.id === winId) {
            safeSend(w.webContents, type, event.sender.id, ...args)
        }
    })
})

export default {
    init,
    ready,
    destroy,
}
