import { RuntimeError } from './errors'
import { t } from '../../../config/lang'
import { askConsent } from './consent'
import { getRuntimeDefinition, registryVersions, runtimeNames } from './registry'
import { activeGithubMirrors } from '../download/github-mirror'
import { getProgress, installedInfo, installRuntime, resolveVersionToInstall } from './installer'
import { runtimePlatformKey } from './platform'
import { hasConsent, listInstalled, removeInstalled, writeConsent } from './store'
import { maxSatisfying } from './semver'
import { RuntimeInfo, RuntimeListEntry, RuntimeProgress } from './types'

export { getProgress }

export type RuntimeGetOption = {
    version?: string
    /** 版本范围；与 version 二选一 */
    range?: string
}

export type RuntimeEnsureOption = RuntimeGetOption & {
    /** 发起方插件名（用于同意记录）；为空表示宿主自己 */
    owner?: string
    /** 为什么不装就不行（中文，展示在确认框） */
    reason?: string
    /** 不需要确认（CLI 显式安装 / 已同意过） */
    silent?: boolean
    force?: boolean
    onProgress?: (progress: RuntimeProgress) => void
    signal?: AbortSignal
}

const withProgress = (callback?: (progress: RuntimeProgress) => void) => (progress: RuntimeProgress) => {
    callback?.(progress)
}

/** 已安装运行时列表（CLI / 管理页） */
export const listRuntimes = (): RuntimeListEntry[] =>
    listInstalled().map((item) => ({
        ...installedInfo(item.record.name, `=${item.record.version}`)!,
        usedBy: [],
    }))

/** 获取已安装运行时；未安装返回 null（绝不触发安装） */
export const getRuntime = (name: string, option: RuntimeGetOption = {}): RuntimeInfo | null => {
    if (!getRuntimeDefinition(name)) {
        throw new RuntimeError('RuntimeUnknown', t('runtimeError.unknownRuntime', { name }))
    }
    if (option.version) {
        return installedInfo(name, `=${option.version}`)
    }
    return installedInfo(name, option.range || '*')
}

/** 未安装时安装（需要确认时弹确认框）；取消抛 RuntimeDenied */
export const ensureRuntime = async (name: string, option: RuntimeEnsureOption = {}): Promise<RuntimeInfo> => {
    const def = getRuntimeDefinition(name)
    if (!def) {
        throw new RuntimeError('RuntimeUnknown', t('runtimeError.unknownRuntime', { name }))
    }
    const range = option.version ? `=${option.version}` : option.range || '*'
    const installed = installedInfo(name, range)
    if (installed && !option.force) {
        return installed
    }
    const platformKey = runtimePlatformKey()
    const version = option.version || resolveVersionToInstall(name, range, platformKey)
    const artifact = def.versions[version]?.platforms[platformKey]
    if (!artifact) {
        throw new RuntimeError(
            'RuntimePlatformUnsupported',
            t('runtimeError.platformUnsupported', { title: def.title, version, platform: platformKey }),
            'platform',
        )
    }
    const size = artifact.archives.reduce((sum, item) => sum + (item.size || 0), 0)

    const owner = option.owner || 'focusany'
    const needsConsent = !option.silent && !!option.owner && !hasConsent(owner, name)
    if (needsConsent) {
        const result = await askConsent({
            owner,
            name,
            title: def.title,
            version,
            size,
            reason: option.reason,
            versionRange: range,
        })
        if (!result.approved) {
            throw new RuntimeError('RuntimeDenied', t('runtimeError.userCancelled', { title: def.title }), 'cancelled')
        }
        if (result.remember) {
            writeConsent(owner, name, version, true)
        }
    }

    return await installRuntime({
        name,
        version,
        force: option.force,
        onProgress: withProgress(option.onProgress),
        signal: option.signal,
    })
}

/**
 * 供 CLI / 管理页直接安装（显式命令即视为同意，不弹框）。
 * version 支持 `3.11` / `3.11.18` 这种写法，未给则装该平台最新版本。
 */
export const installRuntimeByCommand = async (spec: string, option: { force?: boolean } = {}): Promise<RuntimeInfo> => {
    const { name, version } = parseRuntimeSpec(spec)
    const def = getRuntimeDefinition(name)
    if (!def) {
        throw new RuntimeError('RuntimeUnknown', t('runtimeError.unknownRuntime', { name }), 'unknown')
    }
    let target = version
    if (target) {
        const platformKey = runtimePlatformKey()
        const matched = maxSatisfying(registryVersions(name, platformKey), `=${target}`) || null
        if (matched) {
            target = matched
        } else {
            // 允许 `3.11` 这类前缀写法
            const candidates = registryVersions(name, platformKey).filter(
                (v) => v === target || v.startsWith(`${target}.`),
            )
            if (!candidates.length) {
                throw new RuntimeError(
                    'RuntimeVersionUnavailable',
                    t('runtimeError.noVersionAvailable', {
                        title: def.title,
                        target,
                        versions: registryVersions(name, platformKey).join(', '),
                    }),
                    'no-version',
                )
            }
            target = candidates[0]
        }
    }
    return await installRuntime({
        name,
        version: target,
        force: !!option.force,
        onProgress: withProgress(),
    })
}

export const removeRuntime = (spec: string): string[] => {
    const { name, version } = parseRuntimeSpec(spec)
    if (!getRuntimeDefinition(name) && !listInstalled(name).length) {
        throw new RuntimeError('RuntimeUnknown', t('runtimeError.unknownRuntime', { name }), 'unknown')
    }
    return removeInstalled(name, version)
}

/** `python@3.11` / `python` → {name, version} */
export const parseRuntimeSpec = (spec: string): { name: string; version?: string } => {
    const text = String(spec || '').trim()
    const at = text.indexOf('@')
    if (at < 0) return { name: text }
    return { name: text.slice(0, at), version: text.slice(at + 1) || undefined }
}

/** 清单里登记的全部运行环境（含当前平台可用版本与本机已装版本），供管理页枚举 */
export const registryRuntimes = () => runtimeNames().map((name) => infoRuntime(name))

/** CLI info：清单 + 已安装情况（含当前平台实际会尝试的下载地址与生效通道） */
export const infoRuntime = (name: string) => {
    const def = getRuntimeDefinition(name)
    if (!def) {
        throw new RuntimeError('RuntimeUnknown', t('runtimeError.unknownRuntime', { name }), 'unknown')
    }
    const platformKey = runtimePlatformKey()
    return {
        name,
        title: def.title,
        description: def.description,
        license: def.license,
        homepage: def.homepage,
        kind: def.kind,
        platform: platformKey,
        registryVersions: registryVersions(name, platformKey),
        /** 当前生效的 GitHub 加速通道（FOCUSANY_GH_MIRRORS 可覆盖） */
        mirrors: activeGithubMirrors().map((mirror) => mirror.name),
        /** 当前平台各版本会尝试的下载地址（直连 + 加速通道 + npmmirror） */
        sources: registryVersions(name, platformKey).map((version) => ({
            version,
            urls: (def.versions[version]?.platforms[platformKey]?.archives || []).flatMap((item) => item.sources),
        })),
        installed: listInstalled(name).map((item) => installedInfo(item.record.name, `=${item.record.version}`)!),
    }
}
