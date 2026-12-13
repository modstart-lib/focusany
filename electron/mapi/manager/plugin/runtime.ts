import { PluginRecord } from '../../../../src/types/Manager'
import { t } from '../../../config/lang'
import { PluginContext } from '../type'
import { RuntimeError } from '../runtime/errors'
import { ensureRuntime, getProgress, getRuntime, removeRuntime } from '../runtime'
import { getRuntimeDefinition, registryVersions } from '../runtime/registry'
import { installedInfo, resolveVersionToInstall } from '../runtime/installer'
import { pluginPlatformName, runtimePlatformKey } from '../runtime/platform'
import { satisfies } from '../runtime/semver'
import { RuntimeInfo } from '../runtime/types'

type Declared = NonNullable<PluginRecord['runtimes']>[number]

/** 当前平台生效的运行时声明 */
const declarations = (plugin: PluginRecord): Declared[] =>
    (plugin.runtimes || []).filter((item) => !item.platform || item.platform.includes(pluginPlatformName()))

const findDeclaration = (plugin: PluginRecord, name: string): Declared => {
    const found = declarations(plugin).find((item) => item.name === name)
    if (!found) {
        throw new RuntimeError(
            'RuntimeNotDeclared',
            t('pluginError.runtimeNotDeclared', { plugin: plugin.name, name }),
            'not-declared',
        )
    }
    return found
}

const rangeOf = (declaration: Declared) => declaration.version || '*'

const assertVersionInRange = (declaration: Declared, version?: string) => {
    if (!version) return
    if (!satisfies(version, rangeOf(declaration))) {
        throw new RuntimeError(
            'RuntimeVersionUnavailable',
            t('pluginError.runtimeOutOfRange', {
                name: declaration.name,
                version,
                range: rangeOf(declaration),
            }),
            'out-of-range',
        )
    }
}

const sizeOf = (name: string, range: string): number => {
    try {
        const version = resolveVersionToInstall(name, range)
        const def = getRuntimeDefinition(name)
        const artifact = def?.versions[version]?.platforms[runtimePlatformKey()]
        if (!artifact) return 0
        return artifact.archives.reduce((sum, item) => sum + (item.size || 0), 0)
    } catch {
        return 0
    }
}

const installedFor = (name: string, range: string): RuntimeInfo | null => installedInfo(name, range)

export const runtimeList = async (context: PluginContext) => {
    const plugin = context._plugin
    const platformKey = runtimePlatformKey()
    return declarations(plugin).map((declaration) => {
        const range = rangeOf(declaration)
        const installed = installedFor(declaration.name, range)
        const progress = getProgress(declaration.name)
        const state = installed
            ? 'installed'
            : progress && (progress.status === 'downloading' || progress.status === 'extracting')
              ? 'installing'
              : 'not-installed'
        const def = getRuntimeDefinition(declaration.name)
        return {
            name: declaration.name,
            title: declaration.title || def?.title || declaration.name,
            required: !declaration.optional,
            versionRange: range,
            state,
            installed,
            size: installed ? installed.size || 0 : sizeOf(declaration.name, range),
            availableVersions: registryVersions(declaration.name, platformKey),
        }
    })
}

export const runtimeStatus = async (context: PluginContext, data: { name: string }) => {
    const list = await runtimeList(context)
    return list.find((item) => item.name === data?.name) || null
}

export const runtimeGet = async (
    context: PluginContext,
    data: { name: string; option?: { version?: string } },
): Promise<RuntimeInfo | null> => {
    const plugin = context._plugin
    const declaration = findDeclaration(plugin, data?.name)
    assertVersionInRange(declaration, data?.option?.version)
    return getRuntime(declaration.name, {
        version: data?.option?.version,
        range: rangeOf(declaration),
    })
}

export const runtimeEnsure = async (
    context: PluginContext,
    data: { name: string; option?: { version?: string; force?: boolean; silent?: boolean } },
): Promise<RuntimeInfo> => {
    const plugin = context._plugin
    const declaration = findDeclaration(plugin, data?.name)
    assertVersionInRange(declaration, data?.option?.version)
    const def = getRuntimeDefinition(declaration.name)
    return await ensureRuntime(declaration.name, {
        version: data?.option?.version,
        range: rangeOf(declaration),
        owner: plugin.name,
        reason: declaration.reason || def?.description,
        force: data?.option?.force,
        silent: data?.option?.silent,
    })
}

export const runtimeInstall = async (
    context: PluginContext,
    data: { name: string; option?: { version?: string } },
): Promise<RuntimeInfo> => {
    const plugin = context._plugin
    const declaration = findDeclaration(plugin, data?.name)
    assertVersionInRange(declaration, data?.option?.version)
    const def = getRuntimeDefinition(declaration.name)
    return await ensureRuntime(declaration.name, {
        version: data?.option?.version,
        range: rangeOf(declaration),
        owner: plugin.name,
        reason: declaration.reason || def?.description,
        force: true,
    })
}

export const runtimeBin = async (
    context: PluginContext,
    data: { name: string; bin?: string; option?: { version?: string } },
): Promise<string> => {
    const info = await runtimeGet(context, { name: data?.name, option: data?.option })
    if (!info) {
        throw new RuntimeError(
            'RuntimeNotInstalled',
            t('pluginError.runtimeNotInstalled', { name: data?.name }),
            'not-installed',
        )
    }
    const binName = data?.bin || Object.keys(info.bins)[0]
    const binPath = info.bins[binName]
    if (!binPath) {
        throw new RuntimeError(
            'RuntimeNotInstalled',
            t('pluginError.runtimeNoBin', { name: data?.name, bin: binName }),
            'no-bin',
        )
    }
    return binPath
}

export const runtimeRemove = async (
    context: PluginContext,
    data: { name: string; version?: string },
): Promise<{ removed: string[] }> => {
    const declaration = findDeclaration(context._plugin, data?.name)
    if (data?.version) {
        assertVersionInRange(declaration, data.version)
        return { removed: removeRuntime(`${declaration.name}@${data.version}`) }
    }
    return { removed: removeRuntime(declaration.name) }
}

export const runtimeProgress = async (context: PluginContext, data: { name: string; version?: string }) => {
    findDeclaration(context._plugin, data?.name)
    return getProgress(data?.name, data?.version)
}
