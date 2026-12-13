import {
    ActionMatch,
    ActionMatchKey,
    ActionMatchRegex,
    ActionMatchText,
    ActionMatchTypeEnum,
    ActionRecord,
    ActionTypeEnum,
    PluginEnv,
    PluginRecord,
    PluginType,
} from '../../../../src/types/Manager'
import { ConfigLang } from '../../../config/lang'
import { Files } from '../../file/main'
import { preloadDefault, preloadPluginDefault, rendererDistPath, rendererIsUrl } from '../../../lib/env-main'
import { SystemEventBus } from '../../event/systemEventBus'
import fs from 'node:fs'
import { join } from 'node:path'
import { KVDBMain } from '../../kvdb/main'
import { CommonConfig } from '../../../config/common'
import { MemoryCacheUtil, StrUtil, UIUtil, VersionUtil } from '../../../lib/util'
import { platformName } from '../../../lib/env'
import { AppConfig } from '../../../../src/config'
import { WindowConfig } from '../../../config/window'
import { AppsMain } from '../../app/main'
import { ManagerConfig } from '../config/config'
import { ManagerBackend } from '../backend'
import { session } from 'electron'
import { PluginHttp } from './http'
import { isValidRange } from '../runtime/semver'
import { Log } from '../../log/main'
import { ManagerPluginState } from './state'
import { ManagerPluginData } from './data'
import { installFromDir, installFromFileOrDir, installPackage, inspectPackage, PluginInstallHost } from './install'

type PluginInfo = {
    type: PluginType
    name: string
    version: string
    root: string
    config: PluginRecord
    /** 安装时间（毫秒），旧记录没有时用 config.json 的修改时间兜底 */
    installedAt?: number
    /** 安装来源（ZIP 包路径），只用于展示 */
    sourceFile?: string | null
}

export type PluginUninstallResult = {
    name: string
    /** 真正删掉的路径（安装目录、数据目录） */
    removed: string[]
    /** 保留下来的路径（开发目录，或按选择保留的数据目录） */
    kept: string[]
    /** 删掉的数据目录里的数据库文档数 */
    docsRemoved: number
    /** 保留的数据概况（默认保留，方便日后「清理插件数据」） */
    data: {
        dir: string
        dirExists: boolean
        dirSize: number
        storageKeys: number
        docCount: number
    }
}

/** 归一化插件声明的运行时依赖：补默认值、去掉非法项 */
const normalizeRuntimes = (input: any): PluginRecord['runtimes'] => {
    if (!Array.isArray(input)) return []
    const out: NonNullable<PluginRecord['runtimes']> = []
    for (const item of input) {
        if (!item || typeof item.name !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/.test(item.name)) continue
        out.push({
            name: item.name,
            version: typeof item.version === 'string' && item.version.trim() ? item.version.trim() : '*',
            optional: !!item.optional,
            platform:
                Array.isArray(item.platform) && item.platform.length
                    ? item.platform.filter((p: any) => ['win', 'osx', 'linux'].includes(p))
                    : ['win', 'osx', 'linux'],
            title: typeof item.title === 'string' ? item.title : undefined,
            reason: typeof item.reason === 'string' ? item.reason : undefined,
        })
    }
    return out
}

export const ManagerPlugin = {
    installingMap: {} as {
        [name: string]: {
            version: string
            startTime: number
        }
    },
    async clearCache() {
        MemoryCacheUtil.forgetPrefix('Plugins')
        MemoryCacheUtil.forgetPrefix('PluginActions')
    },
    async getInfo(plugin: PluginRecord) {
        // nodeIntegration
        let nodeIntegration = false
        if (plugin.type === PluginType.SYSTEM) {
            nodeIntegration = true
        } else if (plugin.setting && plugin.setting.nodeIntegration) {
            nodeIntegration = true
        }
        // preloadBase
        let preloadBase = preloadPluginDefault
        if (plugin.setting && plugin.setting.preloadBase) {
            preloadBase = plugin.setting.preloadBase
            if (preloadBase === '<system>') {
                preloadBase = preloadDefault
            }
        }
        // preload
        let preload = plugin.preload || null
        if (preload) {
            if (preload === '<system>') {
                preload = preloadDefault
            } else {
                preload = join(plugin.runtime?.root, preload)
            }
        }
        if (preload && preloadBase === preload) {
            preload = null
        }
        // main && mainView
        let main = plugin.main || null
        if (main && plugin.setting?.httpEntry) {
            main = await PluginHttp.url(plugin.name, main)
        }
        if (!main) {
            main = rendererDistPath('static/pluginEmpty.html')
        }
        let mainView = plugin.mainView || null
        if (!mainView) {
            mainView = main
        }
        if (mainView && plugin.setting?.httpEntry) {
            mainView = await PluginHttp.url(plugin.name, mainView)
        }
        if (plugin.runtime?.root) {
            if (!rendererIsUrl(main)) {
                main = join(plugin.runtime?.root, main)
            }
        } else if (main.includes('<root>')) {
            main = main.replace('<root>/', '')
            main = rendererDistPath(main)
        }
        if (!rendererIsUrl(main)) {
            main = `file://${main}`
        }
        // 截图模式下通过本地 HTTP 服务加载插件，解决 file:// 下模块脚本受限的问题
        const screenshotServer = process.env.FOCUSANY_SCREENSHOT_SERVER
        const screenshotRoot = process.env.FOCUSANY_SCREENSHOT_ROOT
        if (screenshotServer && screenshotRoot && main.startsWith('file://')) {
            const mainPath = main.replace(/^file:\/\//, '')
            if (mainPath.startsWith(screenshotRoot)) {
                const relPath = mainPath.slice(screenshotRoot.length).replace(/^[/\\]+/, '')
                main = `${screenshotServer.replace(/\/+$/, '')}/${relPath}`
            }
        }
        if (plugin.runtime?.root) {
            if (!rendererIsUrl(mainView)) {
                mainView = join(plugin.runtime?.root, mainView)
            }
        } else if (mainView.includes('<root>')) {
            mainView = mainView.replace('<root>/', '')
            mainView = rendererDistPath(mainView)
        }
        if (!rendererIsUrl(mainView)) {
            mainView = `file://${mainView}`
        }
        if (screenshotServer && screenshotRoot && mainView.startsWith('file://')) {
            const mainViewPath = mainView.replace(/^file:\/\//, '')
            if (mainViewPath.startsWith(screenshotRoot)) {
                const relPath = mainViewPath.slice(screenshotRoot.length).replace(/^[/\\]+/, '')
                mainView = `${screenshotServer.replace(/\/+$/, '')}/${relPath}`
            }
        }

        // auto detach
        let autoDetach = false
        if (plugin.setting && plugin.setting.autoDetach) {
            autoDetach = true
        }
        if (!autoDetach && plugin.runtime.config && plugin.runtime.config.autoDetach) {
            autoDetach = true
        }
        // width & height
        let width = WindowConfig.pluginWidth
        let height = WindowConfig.pluginHeight
        if (plugin.setting) {
            const display = AppsMain.getCurrentScreenDisplay()
            if (plugin.setting.width) {
                width = UIUtil.sizeToPx(plugin.setting.width + '', display.workArea.width)
                autoDetach = true
            }
            if (plugin.setting.height) {
                height = UIUtil.sizeToPx(plugin.setting.height + '', display.workArea.height)
                autoDetach = true
            }
        }
        // singleton
        let singleton = true
        if (plugin.setting && typeof plugin.setting.singleton === 'boolean') {
            singleton = plugin.setting.singleton
        }
        // zoom
        let zoom = 100
        if (plugin.setting && plugin.setting.zoom) {
            zoom = plugin.setting.zoom
        }
        if (plugin.runtime.config && plugin.runtime.config.zoom) {
            zoom = plugin.runtime.config.zoom
        }
        // console.log('Plugin.getInfo', {
        //     nodeIntegration,
        //     preloadBase,
        //     preload,
        //     main,
        //     mainView,
        //     width,
        //     height,
        //     autoDetach,
        //     singleton,
        //     zoom,
        // })
        return {
            nodeIntegration,
            preloadBase,
            preload,
            main,
            mainView,
            width,
            height,
            autoDetach,
            singleton,
            zoom,
        }
    },
    normalAction(action: ActionRecord, plugin: PluginRecord) {
        const matches: ActionMatch[] = []
        for (let m of action.matches) {
            if (typeof m === 'string') {
                m = {
                    type: ActionMatchTypeEnum.TEXT,
                    text: m,
                } as any
            }
            if (!m.name) {
                switch (m.type) {
                    case ActionMatchTypeEnum.TEXT:
                        m.name = (m as ActionMatchText).text
                        break
                    case ActionMatchTypeEnum.KEY:
                        m.name = (m as ActionMatchKey).key
                        break
                    case ActionMatchTypeEnum.REGEX:
                        m.name = (m as ActionMatchRegex).regex
                        break
                    case ActionMatchTypeEnum.FILE:
                    case ActionMatchTypeEnum.IMAGE:
                    case ActionMatchTypeEnum.WINDOW:
                        m.name = StrUtil.hashCode(JSON.stringify(m))
                        break
                }
            }
            matches.push(m)
        }
        if (!('trackHistory' in action)) {
            action.trackHistory = true
        }
        const normalAction = {
            fullName: `${plugin.name}/${action.name}`,
            pluginName: plugin.name,
            name: action.name,
            // Getter so titles of built-in plugins follow the current language.
            get title() {
                return action.title || plugin.title
            },
            icon: action.icon || plugin.logo,
            trackHistory: action.trackHistory,
            type: action.type || ActionTypeEnum.WEB,
            pluginType: plugin.type,
            matches: matches,
            data: action.data || {},
            platform: action.platform || ['win', 'osx', 'linux'],
        } as ActionRecord
        if (plugin.runtime.root) {
            if (normalAction.icon && !normalAction.icon.startsWith('file://')) {
                normalAction.icon = `file://${plugin.runtime.root}/${normalAction.icon}`
            }
        }
        return normalAction
    },
    async initIfNeed(
        plugin: PluginRecord,
        option: {
            type: PluginType
            root?: string
            configJson?: any
        },
    ): Promise<PluginRecord> {
        option = Object.assign(
            {
                type: null,
            },
            option,
        )

        if (!option.type) {
            throw 'PluginTypeError'
        }

        // console.log('ManagerPlugin.init', plugin.name, !plugin.runtime)

        if (plugin.runtime) {
            return plugin
        }

        plugin.platform = plugin.platform || ['win', 'osx', 'linux']
        plugin.versionRequire = plugin.versionRequire || '*'
        plugin.editionRequire = plugin.editionRequire || ['open', 'pro']

        plugin.logo = plugin.logo || null
        plugin.main = plugin.main || null
        plugin.mainView = plugin.mainView || plugin.main
        plugin.preload = plugin.preload || null
        plugin.author = plugin.author || null
        plugin.homepage = plugin.homepage || null

        if (!plugin.mcp) {
            plugin.mcp = {}
        }
        if (!plugin.mcp.tools) {
            plugin.mcp.tools = []
        }

        plugin.setting = Object.assign(
            {
                remoteWebCacheEnable: false,
                httpEntry: false,
                moreMenu: [],
            },
            plugin.setting || {},
        )

        plugin.development = Object.assign(
            {
                showDevTools: false,
                showCodeDevTools: false,
                keepCodeDevTools: false,
            },
            plugin.development,
        )

        if (plugin.runtimes !== undefined) {
            plugin.runtimes = normalizeRuntimes(plugin.runtimes)
        }

        plugin.type = option.type
        plugin.env = PluginEnv.PROD

        plugin.runtime = {
            root: option.root,
            config: await ManagerConfig.getPluginConfig(plugin.name),
        }

        if (plugin.runtime.root) {
            if (plugin.logo && !plugin.logo.startsWith('file://')) {
                plugin.logo = `file://${plugin.runtime.root}/${plugin.logo}`
            }
        }

        for (let aIndex = 0; aIndex < plugin.actions.length; aIndex++) {
            const a = this.normalAction(plugin.actions[aIndex], plugin)
            if (!a.platform.includes(platformName())) {
                continue
            }
            plugin.actions[aIndex] = a
        }

        const configJson = option.configJson || null
        // 生产模式（ELECTRON_ENV_PROD=1）时忽略 development 配置，
        // 确保插件使用打包后的静态资源而非 dev server
        const skipDevelopment = process.env.ELECTRON_ENV_PROD === '1'
        if (configJson && !skipDevelopment) {
            if (configJson['development']) {
                plugin.env = PluginEnv.DEV
                if (configJson['development'].env) {
                    plugin.env = configJson['development'].env as any
                }
                if (PluginEnv.DEV === plugin.env) {
                    if (configJson['development'].main) {
                        plugin.main = configJson['development'].main
                    }
                    if (configJson['development'].mainView) {
                        plugin.mainView = configJson['development'].mainView
                    }
                }
            }
        }

        return plugin
    },
    async configCheck(config: any, option?: { ignoreExists?: boolean }) {
        option = Object.assign(
            {
                ignoreExists: false,
            },
            option,
        )
        if (!config) {
            throw `PluginFormatError:-1`
        }
        if (!config.name || !config.version) {
            throw `PluginFormatError:-2`
        }
        if (!option.ignoreExists) {
            const existsP = await this.get(config.name)
            if (existsP) {
                throw `PluginAlreadyExists : ${config.name}`
            }
        }
        if (!config.platform) {
            config.platform = ['win', 'osx', 'linux']
        }
        if (!config.platform.includes(platformName())) {
            throw `PluginNotSupportPlatform : ${config.name}`
        }
        if (!config.versionRequire) {
            config.versionRequire = '*'
        }
        if (!VersionUtil.match(AppConfig.version, config.versionRequire)) {
            throw `PluginVersionNotMatch:-2:${config.name}`
        }
        if (!config.editionRequire) {
            config.editionRequire = ['open', 'pro']
        }
        if (!config.editionRequire.includes('pro')) {
            throw `PluginEditionNotMatch:-1:${config.name}`
        }
        // 运行时声明只做结构校验，不联网（ZIP 离线安装不能被网络卡住）
        if (config.runtimes !== undefined) {
            if (!Array.isArray(config.runtimes)) {
                throw `PluginRuntimesInvalid:${config.name}`
            }
            for (const item of config.runtimes) {
                if (!item || typeof item.name !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/.test(item.name)) {
                    throw `PluginRuntimesInvalid:${config.name}`
                }
                if (item.version !== undefined && !isValidRange(String(item.version))) {
                    throw `PluginRuntimesInvalid:${config.name}:${item.name}`
                }
                if (
                    item.platform !== undefined &&
                    (!Array.isArray(item.platform) ||
                        item.platform.some((p: any) => !['win', 'osx', 'linux'].includes(p)))
                ) {
                    throw `PluginRuntimesInvalid:${config.name}:${item.name}`
                }
            }
        }
    },
    async installFromFileOrDir(
        fileOrPath: string,
        type?: PluginType,
        option?: {
            /** 允许用同 id 的新包覆盖升级（界面安装默认允许） */
            upgrade?: boolean
            /** 来源展示用（ZIP 包路径等） */
            sourceFile?: string
        },
    ) {
        return await installFromFileOrDir(this.installHost(), fileOrPath, type, option)
    },
    /** 只查看插件包信息（不落盘安装）：用于安装前的「覆盖升级」确认 */
    async inspectPackage(file: string) {
        return await inspectPackage(this.installHost(), file)
    },
    /** 安装 ZIP 包（覆盖升级语义见 install.ts） */
    async installPackage(file: string, option: { upgrade: boolean; sourceFile?: string }) {
        return await installPackage(this.installHost(), file, option)
    },
    installHost(): PluginInstallHost {
        return {
            get: (name: string) => this.get(name),
            readPluginInfo: (root: string) => this._readPluginInfo(root),
            configCheck: (config: any, checkOption?: { ignoreExists?: boolean }) =>
                this.configCheck(config, checkOption),
            initIfNeed: (plugin: PluginRecord, initOption: any) => this.initIfNeed(plugin, initOption),
            saveRecord: (plugin: PluginRecord, recordOption: any) => this.saveRecord(plugin, recordOption),
            clearCache: () => this.clearCache(),
        }
    },
    /** 写入插件登记记录（安装 / 升级 / 刷新共用），并触发 installed 钩子与事件 */
    async saveRecord(
        plugin: PluginRecord,
        option: { type: PluginType; root: string; sourceFile?: string | null; installedAt?: number },
    ) {
        const runtime = plugin.runtime
        const config = { ...plugin }
        delete config.runtime
        const info: PluginInfo = {
            type: option.type,
            version: plugin.version,
            name: plugin.name,
            root: option.root,
            config,
            installedAt: option.installedAt || Date.now(),
            sourceFile: option.sourceFile || null,
        }
        await KVDBMain.putForce(CommonConfig.dbSystem, {
            _id: `${CommonConfig.dbPluginIdPrefix}/${info.name}`,
            ...info,
        })
        await this.clearCache()
        setTimeout(async () => {
            plugin.runtime = runtime
            await ManagerBackend.run(plugin, 'hook', 'installed', {})
        }, 1000)
        SystemEventBus.emit('plugin:installed', {
            name: info.name,
            version: info.version,
        })
        return info
    },
    async install(root: string, type: PluginType) {
        return await installFromDir(this.installHost(), root, type)
    },
    async refreshInstall(name: string) {
        const doc = await KVDBMain.get(CommonConfig.dbSystem, `${CommonConfig.dbPluginIdPrefix}/${name}`)
        if (!doc) {
            throw `PluginNotExists : ${name}`
        }
        const pluginInfo: PluginInfo = doc as any
        const root = pluginInfo.root
        const p = await this._readPluginInfo(root)
        // console.log('refreshInstall', JSON.stringify({name, root, p}, null, 2))
        if (!p) {
            throw `PluginNotValid : ${root}`
        }
        const plugin = await this.initIfNeed(p, {
            type: pluginInfo.type,
            root,
            configJson: p,
        })
        await this.saveRecord(plugin, {
            type: pluginInfo.type,
            root,
            sourceFile: pluginInfo.sourceFile || null,
            installedAt: pluginInfo.installedAt,
        })
    },
    async uninstall(name: string, option?: { deleteData?: boolean }): Promise<PluginUninstallResult> {
        option = Object.assign(
            {
                deleteData: false,
            },
            option,
        )
        const plugin = await this.get(name)
        if (plugin?.type === PluginType.SYSTEM) {
            throw `PluginSystemProtected:${name}`
        }
        // 内置插件（system / store / workflow / app / file）不在插件登记表里，
        // 直接从名字判定，保证后端也一律拒绝卸载
        const { ManagerSystem } = await import('../system')
        if (ManagerSystem.match(name)) {
            throw `PluginSystemProtected:${name}`
        }
        if (!plugin) {
            throw `PluginNotExists:-1:${name}`
        }
        const pi = await KVDBMain.get(CommonConfig.dbSystem, `${CommonConfig.dbPluginIdPrefix}/${name}`)
        if (!pi) {
            throw `PluginNotExists:-2:${name}`
        }
        const info: PluginInfo = pi as any
        if (!info.name || !info.version || !info.type || !info.config) {
            throw `PluginNotExists:-3:${name}`
        }
        if (info.type === PluginType.SYSTEM) {
            throw `PluginSystemProtected:${name}`
        }
        const data = await ManagerPluginData.info(name)
        await ManagerBackend.run(plugin, 'hook', 'beforeUninstall', {})
        const removed: string[] = []
        const kept: string[] = []
        if (info.type === PluginType.STORE || info.type === PluginType.ZIP) {
            if (info.root) {
                await Files.deletes(info.root, {
                    isDataPath: false,
                })
                removed.push(info.root)
            }
        } else if (info.root) {
            // 开发目录只解除登记，绝不删用户源码
            kept.push(info.root)
        }
        await KVDBMain.remove(CommonConfig.dbSystem, pi)
        await ManagerConfig.clearCustomAction(name)
        await this.clearCache()
        await this.clearViewSession(plugin)
        // 卸载后不能再留着它的窗口/视图：否则主窗口渲染层停在已卸载插件上，
        // 主输入框会把输入都路由给已经不存在的插件（表现就是「所有插件都搜不到」）
        const { ManagerWindow } = await import('../window')
        try {
            await ManagerWindow.closePluginWindows(name)
        } catch (e) {
            Log.error('ManagerPlugin.uninstall.closeWindows', e + '')
        }
        let docsRemoved = 0
        if (option.deleteData) {
            const res = await ManagerPluginData.remove(name)
            removed.push(...res.removed)
            docsRemoved = res.docsRemoved
        } else if (data.dirExists) {
            kept.push(data.dir)
        }
        SystemEventBus.emit('plugin:uninstalled', {
            name: info.name,
        })
        const dataAfter = option.deleteData ? await ManagerPluginData.info(name) : data
        return {
            name: info.name,
            removed,
            kept,
            docsRemoved,
            data: {
                dir: dataAfter.dir,
                dirExists: dataAfter.dirExists,
                dirSize: dataAfter.dirSize,
                storageKeys: dataAfter.storageKeys,
                docCount: dataAfter.docCount,
            },
        }
    },
    /** 只清理插件数据（不动插件本身）：用于重复装卸后的残留 */
    async cleanData(name: string) {
        const info = await ManagerPluginData.info(name)
        const res = await ManagerPluginData.remove(name)
        return {
            name,
            ...res,
            before: {
                dirSize: info.dirSize,
                storageKeys: info.storageKeys,
                docCount: info.docCount,
            },
        }
    },
    async listData() {
        const installedPlugins = await this.list()
        const installed = new Set(installedPlugins.map((p) => p.name))
        const map = new Map<string, any>()
        for (const item of await ManagerPluginData.list()) {
            map.set(item.name, item)
        }
        // 只有数据库键、没有数据目录的残留（例如插件用 $mapi.dbStorage 存过设置）也要能收拾
        for (const plugin of installedPlugins) {
            if (map.has(plugin.name)) continue
            const info = await ManagerPluginData.info(plugin.name)
            if (info.dirExists || info.docCount) {
                map.set(plugin.name, info)
            }
        }
        return [...map.values()]
            .filter((item) => item.dirExists || item.docCount)
            .map((item) => ({ ...item, installed: installed.has(item.name) }))
            .sort((a, b) => b.dirSize - a.dirSize || a.name.localeCompare(b.name))
    },
    async dataInfo(name: string) {
        return await ManagerPluginData.info(name)
    },
    async setEnabled(name: string, enabled: boolean) {
        const plugin = await this.get(name)
        if (!plugin) {
            const { ManagerSystem } = await import('../system')
            if (ManagerSystem.match(name)) {
                throw `PluginSystemProtected:${name}`
            }
            throw `PluginNotExists:${name}`
        }
        const disabled = await ManagerPluginState.setEnabled(name, enabled, plugin.type)
        await this.clearCache()
        if (disabled) {
            const { ManagerWindow } = await import('../window')
            try {
                await ManagerWindow.closePluginWindows(name)
            } catch (e) {
                Log.error('ManagerPlugin.setEnabled.closeWindows', e + '')
            }
        }
        SystemEventBus.emit('plugin:enabled', {
            name,
            enabled: !disabled,
        })
        return !disabled
    },
    async getPluginInstalledVersion(name: string) {
        const plugin = await this.get(name)
        if (!plugin) {
            return null
        }
        return plugin.version
    },
    async isPluginInstalling(name: string) {},
    async list(): Promise<PluginRecord[]> {
        const plugins = await MemoryCacheUtil.remember<PluginRecord[]>(
            `Plugins.${ConfigLang.getLocale()}`,
            async () => {
                // await this.install(`${process.cwd()}/plugin-examples/plugin-example`, 'system')
                let plugins: PluginRecord[] = []
                const pluginInfos = await KVDBMain.allDocs(CommonConfig.dbSystem, `${CommonConfig.dbPluginIdPrefix}/`)
                for (const pi of pluginInfos) {
                    const info: PluginInfo = pi as any
                    if (!info.name || !info.version || !info.type || !info.config) {
                        await KVDBMain.remove(CommonConfig.dbSystem, pi)
                        continue
                    }
                    let configJson = null
                    if (info.type === PluginType.DIR) {
                        configJson = await this._readPluginInfo(info.root)
                        info.config = configJson
                        if (!info.config) {
                            // 本地插件可能已经被删除
                            await KVDBMain.remove(CommonConfig.dbSystem, pi)
                            continue
                        }
                    }
                    const record = await this.initIfNeed(info.config, {
                        type: info.type,
                        root: info.root,
                        configJson,
                    })
                    record.installedAt = info.installedAt || (await this._installedAtFallback(info.root))
                    record.sourceFile = info.sourceFile || null
                    plugins.push(record)
                }
                // console.log('plugins', JSON.stringify(plugins))
                return plugins
            },
        )
        // 有开发选项并且是开发环境的插件，每次都重新读取 config
        for (let pIndex = 0; pIndex < plugins.length; pIndex++) {
            const p = plugins[pIndex]
            if (p.type === PluginType.DIR && p.env === 'dev' && p.runtime.root) {
                const configJson = await this._readPluginInfo(p.runtime.root)
                plugins[pIndex] = await this.initIfNeed(p, {
                    type: p.type,
                    root: p.runtime.root,
                    configJson,
                })
            }
        }
        // 停用状态是独立的系统配置，每次返回时叠加（缓存里存的是插件原始记录）
        const disabled = new Set(await ManagerPluginState.list())
        return plugins.map((p) => ({ ...p, enabled: !disabled.has(p.name) }))
    },
    /** 旧记录没有 installedAt 时，用 config.json 的修改时间近似安装时间 */
    async _installedAtFallback(root: string | null | undefined): Promise<number> {
        if (!root) return 0
        try {
            const file = join(root.replace(/[\\/]+$/, ''), 'config.json')
            return Math.round(fs.statSync(file).mtimeMs)
        } catch {
            return 0
        }
    },
    async get(name: string) {
        for (const p of await this.list()) {
            if (p.name === name) {
                return p
            }
        }
        return null
    },
    async _readPluginInfo(root: string) {
        root = root.replace(/[\\/]+$/, '')
        const configPath = root + '/config.json'
        const config = await Files.read(configPath, {
            isDataPath: false,
        })
        if (!config) {
            return null
        }
        try {
            let configJson = JSON.parse(config)
            if (!configJson) {
                return null
            }
            return configJson
        } catch (e) {}
        return null
    },
    async listAction() {
        return await MemoryCacheUtil.remember<ActionRecord[]>(`PluginActions.${ConfigLang.getLocale()}`, async () => {
            let actions: ActionRecord[] = []
            const plugins = await this.list()
            for (const p of plugins) {
                // 停用的插件不进入搜索 / 启动器
                if (p.enabled === false) continue
                actions = actions.concat(p.actions)
            }
            return actions
        })
    },
    async getViewSession(plugin: PluginRecord, name: string = null) {
        if (name) {
            return session.fromPartition('<' + plugin.name + `:${name}>`)
        }
        return session.fromPartition('<' + plugin.name + '>')
    },
    async clearViewSession(plugin: PluginRecord) {
        const viewSession = await this.getViewSession(plugin)
        if (viewSession) {
            await viewSession.clearStorageData()
        }
    },
    isDevelopmentCheck(plugin: PluginRecord, key: keyof NonNullable<PluginRecord['development']>) {
        if (!plugin.development || plugin.development.env !== PluginEnv.DEV) {
            return false
        }
        return !!plugin.development[key]
    },
}
