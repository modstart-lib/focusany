import { PluginRecord, PluginType } from '../../../../src/types/Manager'
import { Files } from '../../file/main'
import { platformName } from '../../../lib/env'
import { AppConfig } from '../../../../src/config'
import { VersionUtil } from '../../../lib/util'
import { ManagerPluginPackage } from './package'

/** 安装流程需要的宿主能力（由 ManagerPlugin 提供，避免与 index.ts 循环依赖） */
export type PluginInstallHost = {
    get(name: string): Promise<PluginRecord | null>
    readPluginInfo(root: string): Promise<any>
    configCheck(config: any, option?: { ignoreExists?: boolean }): Promise<void>
    initIfNeed(
        plugin: PluginRecord,
        option: { type: PluginType; root?: string; configJson?: any },
    ): Promise<PluginRecord>
    saveRecord(
        plugin: PluginRecord,
        option: { type: PluginType; root: string; sourceFile?: string | null; installedAt?: number },
    ): Promise<any>
    clearCache(): Promise<void>
}

export type PluginInstallOption = {
    /** 允许用同 id 的新包覆盖升级（界面安装默认允许） */
    upgrade?: boolean
    /** 来源展示用（ZIP 包路径等） */
    sourceFile?: string
    /** 登记类型：市场安装传 store，普通 ZIP 包默认 zip */
    type?: PluginType
}

const checkTarget = async (host: PluginInstallHost, plugin: PluginRecord) => {
    if (!plugin.platform.includes(platformName())) {
        throw `PluginNotSupportPlatform : ${plugin.name}`
    }
    if (!VersionUtil.match(AppConfig.version, plugin.versionRequire)) {
        throw `PluginVersionNotMatch:-1:${plugin.name}`
    }
    if (!plugin.editionRequire.includes('pro')) {
        throw `PluginEditionNotMatch:-2:${plugin.name}`
    }
}

/** 安装一个目录（开发目录 / 已解压的插件） */
export const installFromDir = async (host: PluginInstallHost, root: string, type: PluginType) => {
    const p = await host.readPluginInfo(root)
    if (!p) {
        throw `PluginNotValid : ${root}`
    }
    const existsP = await host.get(p.name)
    if (existsP) {
        throw `PluginAlreadyExists : ${p.name}`
    }
    const plugin = await host.initIfNeed(p, { type, root, configJson: p })
    await checkTarget(host, plugin)
    await host.saveRecord(plugin, { type, root })
}

/**
 * 只查看插件包信息（不落盘安装）：用于安装前的「覆盖升级」确认。
 * 返回包里声明的 id / 版本与当前已装版本，界面据此显示「新安装 / 覆盖升级」。
 */
export const inspectPackage = async (host: PluginInstallHost, file: string) => {
    const staged = await ManagerPluginPackage.stage(file)
    try {
        await host.configCheck(staged.config, { ignoreExists: true })
        const existing = await host.get(staged.name)
        return {
            file,
            name: staged.name,
            version: staged.version,
            title: staged.config.title || staged.name,
            description: staged.config.description || '',
            existing: existing
                ? {
                      name: existing.name,
                      title: existing.title,
                      version: existing.version,
                      type: existing.type,
                  }
                : null,
            upgradeBlocked: existing && existing.type === PluginType.DIR ? 'dir' : null,
        }
    } finally {
        await ManagerPluginPackage.discard(staged)
    }
}

/**
 * 安装 ZIP 包。同名插件存在时：
 *  - option.upgrade 为真 → 覆盖升级（旧目录先备份，失败回滚，插件数据默认保留）；
 *  - 否则维持老行为，抛 PluginAlreadyExists。
 */
export const installPackage = async (host: PluginInstallHost, file: string, option: PluginInstallOption) => {
    const staged = await ManagerPluginPackage.stage(file)
    try {
        await host.configCheck(staged.config, { ignoreExists: true })
    } catch (e) {
        await ManagerPluginPackage.discard(staged)
        throw e
    }
    const existing = await host.get(staged.name)
    if (existing && !option.upgrade) {
        await ManagerPluginPackage.discard(staged)
        throw `PluginAlreadyExists : ${staged.name}`
    }
    if (existing && existing.type === PluginType.DIR) {
        await ManagerPluginPackage.discard(staged)
        throw `PluginUpgradeDirConflict:${staged.name}`
    }
    const existingRoot = existing?.runtime?.root || null
    const installType = option.type === PluginType.STORE ? PluginType.STORE : PluginType.ZIP
    const backup = await ManagerPluginPackage.replace(staged, existingRoot)
    try {
        const p = await host.readPluginInfo(staged.target)
        if (!p) {
            throw `PluginNotValid : ${staged.target}`
        }
        const plugin = await host.initIfNeed(p, {
            type: installType,
            root: staged.target,
            configJson: p,
        })
        await checkTarget(host, plugin)
        await host.saveRecord(plugin, {
            type: installType,
            root: staged.target,
            sourceFile: option.sourceFile || file,
        })
        await ManagerPluginPackage.dropBackup(backup)
        return {
            name: plugin.name,
            version: plugin.version,
            previousVersion: existing?.version || null,
            upgraded: !!existing,
            root: staged.target,
            type: installType,
        }
    } catch (e) {
        await ManagerPluginPackage.rollback(staged, existingRoot, backup)
        await host.clearCache()
        if (`${e}`.startsWith('PluginUpgrade')) {
            throw e
        }
        throw `PluginUpgradeFailed:${staged.name}:${e}`
    }
}

/** 文件 / 目录入口：ZIP 走暂存替换，config.json 与目录直接登记 */
export const installFromFileOrDir = async (
    host: PluginInstallHost,
    fileOrPath: string,
    type?: PluginType,
    option?: PluginInstallOption,
) => {
    option = Object.assign(
        {
            upgrade: false,
            sourceFile: fileOrPath,
        },
        option,
    )
    const guessType = type || PluginType.DIR
    if (
        !(await Files.isDirectory(fileOrPath, {
            isDataPath: false,
        }))
    ) {
        if (fileOrPath.endsWith('config.json')) {
            fileOrPath = fileOrPath.replace(/[\/\\]config.json$/, '')
        } else {
            return await installPackage(host, fileOrPath, {
                upgrade: !!option.upgrade,
                sourceFile: option.sourceFile,
                type: type || guessType,
            })
        }
    }
    return await installFromDir(host, fileOrPath, type || guessType)
}
