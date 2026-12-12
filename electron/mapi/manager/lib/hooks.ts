import { BrowserView, BrowserWindow } from 'electron'
import { AppsMain } from '../../app/main'
import { PluginRecord } from '../../../../src/types/Manager'
import { isWebContentsAlive } from './ipc'

type PluginHookType =
    | never
    | 'PluginReady'
    | 'PluginExit'
    | 'PluginEvent'
    | 'MoreMenuClick'
    | 'DetachOperateClick'
    | 'SubInputChange'
    | 'ScreenCapture'
    | 'Hotkey'

type HookType =
    | never
    | 'Show'
    | 'Hide'
    | 'SetSubInput'
    | 'RemoveSubInput'
    | 'SetSubInputValue'
    | 'PluginInit'
    | 'PluginInitReady'
    | 'PluginExit'
    | 'PluginAlreadyOpened'
    | 'PluginDetached'
    | 'PluginState'
    | 'PluginCodeInit'
    | 'PluginCodeData'
    | 'PluginCodeSetting'
    | 'PluginCodeExit'
    | 'DetachSet'
    | 'Maximize'
    | 'Unmaximize'
    | 'EnterFullScreen'
    | 'LeaveFullScreen'
    | 'DetachWindowClosed'

export const executePluginHooks = async (view: BrowserView, hook: PluginHookType, data?: any) => {
    const evalJs = `
    if(window.focusany && window.focusany.hooks && typeof window.focusany.hooks.on${hook} === 'function' ) {
        try {
            window.focusany.hooks.on${hook}(${JSON.stringify(data)});
        } catch(e) {
            console.log('executePluginHooks.on${hook}.error', e);
        }
    }`
    // 插件视图/窗口可能在钩子执行途中被销毁（关闭、重装），
    // 这类「Render frame was disposed」不能让调用方变成未处理拒绝
    if (!isWebContentsAlive(view?.webContents)) {
        return
    }
    try {
        return await view.webContents.executeJavaScript(evalJs)
    } catch {
        return
    }
}

export const executeHooks = async (win: BrowserWindow, hook: HookType, data?: any) => {
    const evalJs = `
    if(window.__page && window.__page.hooks && typeof window.__page.hooks.on${hook} === 'function' ) {
        try {
            window.__page.hooks.on${hook}(${JSON.stringify(data)});
        } catch(e) {
            console.log('executeHooks.on${hook}.error', e);
        }
    }`
    if (!isWebContentsAlive(win?.webContents)) {
        return
    }
    try {
        return await win.webContents.executeJavaScript(evalJs)
    } catch {
        return
    }
}

export const executeDarkMode = async (
    view: BrowserWindow | BrowserView,
    data: {
        plugin: PluginRecord
        isSystem: boolean
    },
) => {
    // console.log('executeDarkMode', data.plugin.setting);
    if ((await AppsMain.shouldDarkMode()) && (data.plugin.setting?.darkModeSupport || data.isSystem)) {
        // body and html
        view.webContents.executeJavaScript(`
        document.body.setAttribute('data-theme', 'dark');
        document.documentElement.setAttribute('data-theme', 'dark');
        `)
        if (data.isSystem) {
            view.webContents.executeJavaScript(`document.body.setAttribute('arco-theme', 'dark');`)
        }
    }
}
