import { BrowserWindow, screen, shell } from 'electron'
import os from 'os'
import path from 'path'
import { PluginRecord } from '../../../../src/types/Manager'
import { t } from '../../../config/lang'
import { EncodeUtil, FileUtil, StrUtil, TimeUtil } from '../../../lib/util'
import { PluginContext } from '../type'
import { ManagerPluginEvent } from './event'
import { PluginLog } from './log'

export const PluginSdkCreate = (plugin: PluginRecord) => {
    const context = {
        _window: null,
        _plugin: plugin,
    } as PluginContext
    const sdk = {
        async isMacOs() {
            return os.type() === 'Darwin'
        },
        async isWindows() {
            return os.type() === 'Windows_NT'
        },
        async isLinux() {
            return os.type() === 'Linux'
        },
        async getPlatformArch() {
            return ManagerPluginEvent.getPlatformArch(context, {})
        },
        async isMainWindowShown() {
            return ManagerPluginEvent.isMainWindowShown(context, {})
        },
        async hideMainWindow() {
            return ManagerPluginEvent.hideMainWindow(context, {})
        },
        async showMainWindow() {
            return ManagerPluginEvent.showMainWindow(context, {})
        },
        async isFastPanelWindowShown() {
            return ManagerPluginEvent.isFastPanelWindowShown(context, {})
        },
        async showFastPanelWindow() {
            return ManagerPluginEvent.showFastPanelWindow(context, {})
        },
        async hideFastPanelWindow() {
            return ManagerPluginEvent.hideFastPanelWindow(context, {})
        },
        async showOpenDialog() {
            return ManagerPluginEvent.showOpenDialog(context, {})
        },
        async showSaveDialog() {
            return ManagerPluginEvent.showSaveDialog(context, {})
        },
        async getPluginRoot() {
            return plugin.runtime?.root
        },
        async getPluginConfig() {
            return ManagerPluginEvent.getPluginConfig(context, {})
        },
        async getPluginInfo() {
            return ManagerPluginEvent.getPluginInfo(context, {})
        },
        async getPluginEnv() {
            return ManagerPluginEvent.getPluginEnv(context, {})
        },
        async getPath(
            name:
                | 'home'
                | 'appData'
                | 'userData'
                | 'temp'
                | 'exe'
                | 'desktop'
                | 'documents'
                | 'downloads'
                | 'music'
                | 'pictures'
                | 'videos'
                | 'logs',
        ) {
            return ManagerPluginEvent.getPath(context, { name })
        },
        async showToast(
            body: string,
            options?: {
                duration?: number
                status?: 'info' | 'success' | 'error'
            },
        ) {
            ManagerPluginEvent.showToast(context, { body, options }).then()
        },
        async showNotification(body: string, clickActionName: string) {
            return ManagerPluginEvent.showNotification(context, { body, clickActionName })
        },
        async showMessageBox(
            message: string,
            options: {
                title?: string
                yes?: string
                no?: string
            },
        ) {
            return ManagerPluginEvent.showMessageBox(context, { message, ...options })
        },
        async copyImage(img: string) {
            return ManagerPluginEvent.copyImage(context, { img })
        },
        async copyText(text: string) {
            return ManagerPluginEvent.copyText(context, { text })
        },
        async copyFile(file: string) {
            return ManagerPluginEvent.copyFile(context, { file })
        },
        async getClipboardText() {
            return ManagerPluginEvent.getClipboardText(context, {})
        },
        async getClipboardImage() {
            return ManagerPluginEvent.getClipboardImage(context, {})
        },
        async getClipboardFiles(): Promise<
            {
                name: string
                pathname: string
                isDirectory: boolean
                size: number
                lastModified: number
            }[]
        > {
            return (await ManagerPluginEvent.getClipboardFiles(context, {})) as any
        },
        async listClipboardItems(option?: { limit?: number }): Promise<
            {
                type: 'file' | 'image' | 'text'
                timestamp: number
                files?: FileItem[]
                image?: string
                text?: string
            }[]
        > {
            return ManagerPluginEvent.listClipboardItems(context, option || {})
        },
        async deleteClipboardItem(timestamp: number): Promise<void> {
            return ManagerPluginEvent.deleteClipboardItem(context, { timestamp })
        },
        async clearClipboardItems(): Promise<void> {
            return ManagerPluginEvent.clearClipboardItems(context, {})
        },
        async shellOpenExternal(url: string) {
            await shell.openExternal(url)
        },
        async shellOpenPath(path: string) {
            await shell.openPath(path).then()
        },
        async shellShowItemInFolder(path: string) {
            await ManagerPluginEvent.shellShowItemInFolder(context, { path })
        },
        async shellBeep() {
            return ManagerPluginEvent.shellBeep(context, {})
        },
        async getFileIcon(path: string) {
            return ManagerPluginEvent.getFileIcon(context, { path })
        },
        simulate: {
            async keyboardTap(key: string, modifiers: ('ctrl' | 'shift' | 'command' | 'option' | 'alt')[]) {
                await ManagerPluginEvent.simulateKeyboardTap(context, { key, modifiers })
            },
            async typeString(text: string) {
                await ManagerPluginEvent.simulateTypeString(context, { text })
            },
            async mouseToggle(type: 'down' | 'up', button: 'left' | 'right' | 'middle') {
                await ManagerPluginEvent.simulateMouseToggle(context, { type, button })
            },
            async mouseMove(x: number, y: number) {
                await ManagerPluginEvent.simulateMouseMove(context, { x, y })
            },
            async mouseClick(button: 'left' | 'right' | 'middle', double?: boolean) {
                await ManagerPluginEvent.simulateMouseClick(context, { button, double })
            },
        },
        async getCursorScreenPoint() {
            return screen.getCursorScreenPoint()
        },
        async getDisplayNearestPoint(point: { x: number; y: number }) {
            return screen.getDisplayNearestPoint(point)
        },
        // sendTo
        async createBrowserWindow(url: string, options: any, callback: any) {
            const pluginRoot = await this.getPluginRoot()
            url = path.join(pluginRoot, url)
            let preloadPath = null
            if (options.webPreferences && options.webPreferences.preload) {
                preloadPath = path.join(pluginRoot, options.webPreferences.preload)
            }
            if (url.startsWith('http://') || url.startsWith('https://')) {
                // do nothing
            } else {
                url = `file://${url}`
            }
            options = options || {}
            let win = new BrowserWindow({
                useContentSize: true,
                resizable: true,
                title: options.title || t('plugin.newWindow'),
                show: true,
                backgroundColor: '#fff',
                ...options,
                webPreferences: {
                    webSecurity: false,
                    backgroundThrottling: false,
                    contextIsolation: false,
                    webviewTag: true,
                    nodeIntegration: true,
                    spellcheck: false,
                    partition: null,
                    ...(options.webPreferences || {}),
                    preload: preloadPath,
                },
            })
            win.loadURL(url)
            win.on('closed', () => {
                win = undefined
            })
            // Electron 没有 isSkipTaskbar() / isTransparent() getter，挂件插件无法自证，
            // 这里记录创建时的取值并补上两个 getter
            const windowState = {
                skipTaskbar: !!(options as any).skipTaskbar,
                transparent: !!(options as any).transparent,
            }
            const rawSetSkipTaskbar = win.setSkipTaskbar.bind(win)
            ;(win as any).setSkipTaskbar = (flag: boolean) => {
                windowState.skipTaskbar = !!flag
                rawSetSkipTaskbar(!!flag)
            }
            ;(win as any).isSkipTaskbar = () => windowState.skipTaskbar
            ;(win as any).isTransparent = () => windowState.transparent
            win.once('ready-to-show', () => {
                win.show()
            })
            win.webContents.on('dom-ready', () => {
                callback && callback()
            })
            return win
        },
        async screenCapture(cb: Function) {
            context['_screenCaptureCallback'] = (data: { image: string }) => {
                cb && cb(data.image)
            }
            return ManagerPluginEvent.screenCapture(context, { cb })
        },
        getNativeId() {
            return ManagerPluginEvent.getNativeId(context, {})
        },
        getAppVersion() {
            return ManagerPluginEvent.getAppVersion(context, {})
        },
        async isDarkColors() {
            return ManagerPluginEvent.isDarkColors(context, {})
        },
        async redirect(keywordsOrAction: string | string[], payload: any) {
            return ManagerPluginEvent.redirect(context, { keywordsOrAction, payload })
        },
        async getActions(names?: string[]) {
            return ManagerPluginEvent.getActions(context, { names })
        },
        async setAction(action: string) {
            return ManagerPluginEvent.setAction(context, { action })
        },
        async removeAction(name: string) {
            return ManagerPluginEvent.removeAction(context, { name })
        },
        async sendBackendEvent(
            event: string,
            data?: any,
            option?: {
                timeout: number
            },
        ): Promise<any> {
            throw new Error('Only can be called in plugin web')
        },
        registerCallPage(
            type: string,
            callback: (resolve: (data: any) => void, reject: (error: string) => void, data: any) => void,
            option?: {
                timeout?: number
            },
        ) {
            throw new Error('Only can be called in plugin web')
        },
        callPage(type: string, data?: any, option?: CallPageOption): Promise<any> {
            return ManagerPluginEvent.callPage(context, { type, data, option })
        },
        setRemoteWebRuntime(info: {
            userAgent: string
            urlMap: Record<string, string>
            types: string[]
            domains: string[]
            blocks: string[]
        }): Promise<undefined> {
            throw new Error('Only can be called in plugin web')
        },
        async llmListModels(): Promise<
            {
                providerId: string
                providerLogo: string
                providerTitle: string
                modelId: string
                modelName: string
                /** 模型能力：vision 视觉识别 / tools 工具调用 */
                modelCaps?: {
                    vision?: boolean
                    tools?: boolean
                }
            }[]
        > {
            return ManagerPluginEvent.llmListModels(context, {})
        },

        async llmChat(callInfo: {
            providerId: string
            modelId: string
            systemPrompt?: string
            prompt?: string
            messages?: Array<{
                role: string
                content: string | Array<{ type: string; text?: string; image_url?: { url: string; detail?: string } }>
            }>
            reasoning?: boolean | { enabled?: boolean; effort?: 'low' | 'medium' | 'high' }
            maxTokens?: number
            temperature?: number
            topP?: number
            stop?: string | string[]
            presencePenalty?: number
            frequencyPenalty?: number
            seed?: number
            tools?: Array<{
                type: 'function'
                function: { name: string; description?: string; parameters?: Record<string, any> }
            }>
            toolChoice?: 'auto' | 'none' | 'required' | { type: 'function'; function: { name: string } }
        }): Promise<{
            code: number
            msg: string
            data?: {
                message: string
                toolCalls?: Array<{ id?: string; type?: string; name?: string; arguments?: string }>
            }
        }> {
            return ManagerPluginEvent.llmChat(context, { callInfo })
        },

        async llmChatJson(callInfo: {
            providerId: string
            modelId: string
            systemPrompt?: string
            prompt?: string
            messages?: Array<{
                role: string
                content: string | Array<{ type: string; text?: string; image_url?: { url: string; detail?: string } }>
            }>
            reasoning?: boolean | { enabled?: boolean; effort?: 'low' | 'medium' | 'high' }
            maxTokens?: number
            temperature?: number
            topP?: number
            stop?: string | string[]
            presencePenalty?: number
            frequencyPenalty?: number
            seed?: number
            tools?: Array<{
                type: 'function'
                function: { name: string; description?: string; parameters?: Record<string, any> }
            }>
            toolChoice?: 'auto' | 'none' | 'required' | { type: 'function'; function: { name: string } }
        }): Promise<{
            code: number
            msg: string
            data?: {
                json: any
                message: string
            }
        }> {
            return ManagerPluginEvent.llmChatJson(context, { callInfo })
        },

        logInfo(label: string, data?: any): void {
            ManagerPluginEvent.logInfo(context, { label, logData: data })
        },

        logError(label: string, data?: any): void {
            ManagerPluginEvent.logError(context, { label, logData: data })
        },

        async logPath(): Promise<string> {
            return ManagerPluginEvent.logPath(context, {})
        },

        logShow(): void {
            ManagerPluginEvent.logShow(context, {})
        },

        async addLaunch(keyword: string, name: string, hotkey: HotkeyType): Promise<void> {
            return ManagerPluginEvent.addLaunch(context, { keyword, name, hotkey })
        },

        async removeLaunch(keyword: string): Promise<void> {
            return ManagerPluginEvent.removeLaunch(context, { keyword })
        },

        async activateLatestWindow(): Promise<void> {
            return ManagerPluginEvent.activateLatestWindow(context, {})
        },

        async getUser(): Promise<{
            avatar: string
            nickname: string
            vipFlag: string
            deviceCode: string
        } | null> {
            return ManagerPluginEvent.getUser(context, {})
        },
        async getUserAccessToken(): Promise<{ token: string; expireAt: number }> {
            return ManagerPluginEvent.getUserAccessToken(context, {})
        },
        file: {
            async exists(path: string): Promise<boolean> {
                return ManagerPluginEvent.fileExists(context, { path })
            },
            async read(path: string): Promise<string> {
                return ManagerPluginEvent.fileRead(context, { path })
            },
            async write(path: string, data: string): Promise<void> {
                return ManagerPluginEvent.fileWrite(context, { path, data })
            },
            async remove(path: string): Promise<void> {
                return ManagerPluginEvent.fileRemove(context, { path })
            },
            async ext(path: string): Promise<string> {
                return ManagerPluginEvent.fileExt(context, { path })
            },
            async writeTemp(
                ext: string,
                data: string | Uint8Array,
                option?: {
                    isBase64?: boolean
                },
            ): Promise<string> {
                return ManagerPluginEvent.fileWriteTemp(context, { ext, data, option })
            },
        },
        db: {
            async put(doc: { _id: string; data: any; _rev?: string }) {
                return ManagerPluginEvent.dbPut(context, { doc })
            },
            async get(id: string) {
                return ManagerPluginEvent.dbGet(context, { id })
            },
            async remove(
                doc:
                    | {
                          _id: string
                      }
                    | string,
            ) {
                return ManagerPluginEvent.dbRemove(context, { doc })
            },
            async bulkDocs(
                docs: {
                    _id: string
                    data: any
                    _rev?: string
                }[],
            ) {
                return ManagerPluginEvent.dbBulkDocs(context, { docs })
            },
            async allDocs(key: string | string[]) {
                return ManagerPluginEvent.dbAllDocs(context, { key })
            },
            async postAttachment(docId: string, attachment: Buffer | Uint8Array, type: string) {
                return ManagerPluginEvent.dbPostAttachment(context, { docId, attachment, type })
            },
            async getAttachment(docId: string) {
                return ManagerPluginEvent.dbGetAttachment(context, { docId })
            },
            async getAttachmentType(docId: string) {
                return ManagerPluginEvent.dbGetAttachmentType(context, { docId })
            },
        },
        dbStorage: {
            async setItem(key: string, value: any) {
                return ManagerPluginEvent.dbStorageSetItem(context, { key, value })
            },
            async getItem(key: string) {
                return ManagerPluginEvent.dbStorageGetItem(context, { key })
            },
            async removeItem(key: string) {
                return ManagerPluginEvent.dbStorageRemoveItem(context, { key })
            },
        },
        /** 运行时依赖（ffmpeg / python 等）：只给路径，URL 与哈希由宿主掌握 */
        runtime: {
            async list(): Promise<any[]> {
                return ManagerPluginEvent.runtimeList(context, {})
            },
            async status(name: string): Promise<any | null> {
                return ManagerPluginEvent.runtimeStatus(context, { name })
            },
            async get(name: string, option?: { version?: string }): Promise<any | null> {
                return ManagerPluginEvent.runtimeGet(context, { name, option })
            },
            async ensure(name: string, option?: { version?: string; force?: boolean; silent?: boolean }): Promise<any> {
                return ManagerPluginEvent.runtimeEnsure(context, { name, option })
            },
            async install(name: string, option?: { version?: string }): Promise<any> {
                return ManagerPluginEvent.runtimeInstall(context, { name, option })
            },
            async bin(name: string, binName: string, option?: { version?: string }): Promise<string> {
                return ManagerPluginEvent.runtimeBin(context, { name, bin: binName, option })
            },
            async remove(name: string, version?: string): Promise<{ removed: string[] }> {
                return ManagerPluginEvent.runtimeRemove(context, { name, version })
            },
            async progress(name: string, version?: string): Promise<any | null> {
                return ManagerPluginEvent.runtimeProgress(context, { name, version })
            },
        },
        util: {
            randomString(length: number) {
                return StrUtil.randomString(length)
            },
            bufferToBase64(buffer: Buffer) {
                return FileUtil.bufferToBase64(buffer)
            },
            datetimeString() {
                return TimeUtil.datetimeString()
            },
            base64Encode(data: any) {
                return EncodeUtil.base64Encode(data)
            },
            base64Decode(data: string) {
                return EncodeUtil.base64Decode(data)
            },
            md5(data: string) {
                return EncodeUtil.md5(data)
            },
        },
    }

    const createDeepProxy = (target: any, cache = new WeakMap()) => {
        if (typeof target !== 'object' || target === null) {
            return target
        }
        if (cache.has(target)) {
            return cache.get(target)
        }
        const proxy = new Proxy(target, {
            get(obj, prop) {
                const value = Reflect.get(obj, prop)
                if (typeof value === 'function') {
                    return async function (...args: any[]) {
                        try {
                            return await Promise.resolve(value.apply(obj, args))
                        } catch (error: any) {
                            // 运行时依赖与权限错误码是插件判断安装状态 / 提示用户所必需的，不能被吞掉
                            if (
                                typeof error?.code === 'string' &&
                                /^(Runtime|[\w.]*PermissionDenied)/.test(error.code)
                            ) {
                                throw error
                            }
                            PluginLog.error(plugin.name, `SDK-${prop.toString()}`, {
                                error: error + '',
                            })
                        }
                    }
                }
                if (typeof value === 'object' && value !== null) {
                    return createDeepProxy(value, cache)
                }
                return value
            },
        })
        cache.set(target, proxy)
        return proxy
    }

    return createDeepProxy(sdk)
}
