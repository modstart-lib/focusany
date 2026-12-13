/**
 * 「运行环境」页面用到的版本判断（纯函数，不依赖 window / electron）。
 *
 * 与宿主保持同一套规则：直接复用 electron/mapi/manager/runtime/semver 的实现，
 * 这样界面显示的「解析到哪个版本」与插件实际 `ensure()` 拿到的版本一致
 * （规则：在满足范围的已装版本里取最高版本）。
 */
import { compareVersion, maxSatisfying, satisfies } from '../../electron/mapi/manager/runtime/semver'
import type { RuntimeDependency, RuntimeInstalled } from './runtime'

export { compareVersion }

/** 清单里的最高版本（registryVersions 已是降序，这里再兜一层） */
export const latestVersion = (versions: string[]): string | null => {
    let picked: string | null = null
    for (const version of versions || []) {
        if (!picked || compareVersion(version, picked) > 0) picked = version
    }
    return picked
}

export type RuntimeUpdateInfo = {
    /** 清单里的最新版本 */
    latest: string
    /** 当前版本是否就是清单最新 */
    isLatest: boolean
    /** 可以更新：清单有更新的版本，且本机还没装它 */
    canUpdate: boolean
    /** 本机已装的更高版本（多版本并存时旧版本的说明） */
    newerInstalled: string | null
}

/**
 * 已装版本的更新状态。
 * 多版本并存是既定设计：只有「清单里有更新版本且本机尚未安装」才算可更新，
 * 否则旧版本只是被保留下来（可手动删除），不重复引导安装。
 */
export const updateInfoOf = (
    version: string,
    registryVersions: string[],
    installedVersions: string[] = [version],
): RuntimeUpdateInfo | null => {
    const latest = latestVersion(registryVersions)
    if (!latest) return null
    const isLatest = compareVersion(version, latest) >= 0
    const installedLatest = installedVersions.some((item) => compareVersion(item, latest) >= 0)
    const newerInstalled =
        installedVersions.filter((item) => compareVersion(item, version) > 0).sort((a, b) => compareVersion(b, a))[0] ||
        null
    return {
        latest,
        isLatest,
        canUpdate: !isLatest && !installedLatest,
        newerInstalled,
    }
}

export type RuntimeDeclarationUse = {
    pluginName: string
    pluginTitle: string
    runtimeName: string
    optional?: boolean
    /** 插件声明的版本范围 */
    range: string
    /** 按「满足范围的最高版本」解析出的已装版本 */
    resolved: string | null
}

/** 插件声明 + 已装版本 → 每个插件实际会解析到哪个版本 */
export const resolveDeclarations = (
    deps: RuntimeDependency[],
    installed: RuntimeInstalled[],
): RuntimeDeclarationUse[] => {
    return deps.map((dep) => {
        const range = dep.range || '*'
        const versions = installed.filter((item) => item.name === dep.runtimeName).map((item) => item.version)
        return {
            pluginName: dep.pluginName,
            pluginTitle: dep.pluginTitle,
            runtimeName: dep.runtimeName,
            optional: dep.optional,
            range,
            resolved: maxSatisfying(versions, range),
        }
    })
}

/** 某个已装版本在当前解析规则下被哪些插件使用 */
export const usersOfVersion = (uses: RuntimeDeclarationUse[], name: string, version: string) => {
    return uses.filter((use) => use.runtimeName === name && use.resolved === version)
}

/** 判断某个版本是否落在插件声明范围内（用于提示「插件找不到可用版本」） */
export const isVersionInRange = (version: string, range: string): boolean => satisfies(version, range || '*')
