<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, toRaw, watch } from 'vue'
import MEmpty from '../../components/common/MEmpty.vue'
import { Dialog } from '../../lib/dialog'
import {
    RuntimeDependency,
    RuntimeInstalled,
    RuntimeInstallSnapshot,
    RuntimeRegistryInfo,
    checkBinVersions,
    checkRemoved,
    dirSizeOf,
    formatSize,
    getRuntimeInfo,
    installRuntime,
    listInstalled,
    listRegistryRuntimes,
    pathExists,
    readInstallProgress,
    removeRuntime,
    runtimeRoot,
} from '../../lib/runtime'
import {
    compareVersion,
    latestVersion,
    resolveDeclarations,
    updateInfoOf,
    usersOfVersion,
} from '../../lib/runtimeVersion'
import { testActionSet, testActionUnset } from '../../utils/test'
import { PluginRecord } from '../../types/Manager'
import SystemRuntimeRemoveDialog from './components/SystemRuntimeRemoveDialog.vue'
import { runtimeFocusName } from './state'
import { t } from '../../lang'

type InstallTask = {
    key: string
    name: string
    version: string
    title: string
    sourceCount: number
}

type InstallState = {
    phase: RuntimeInstallSnapshot['phase']
    percent: number
    completed: number
    total: number
    speed: number
    startedAt: number
}

type CheckResult = {
    versions: Record<string, string>
    errors: Record<string, string>
    at: number
}

/** 列表里的一个运行环境（同名多个版本归为一行） */
type RuntimeGroup = {
    name: string
    title: string
    description: string
    /** 清单里当前平台的最新版本 */
    latest: string | null
    /** 清单里当前平台的全部版本（降序） */
    versions: string[]
    /** 本机已装版本（降序） */
    installed: RuntimeInstalled[]
    /** 清单有更新版本且本机还没装 */
    canUpdate: boolean
    /** 是否收录在清单里（插件声明了但清单没有的环境会变成 false） */
    inRegistry: boolean
}

/** 展开后的一行版本 */
type VersionRow = {
    name: string
    version: string
    installed: RuntimeInstalled | null
    sourceCount: number
    latest: boolean
}

const installed = ref<RuntimeInstalled[]>([])
const plugins = ref<PluginRecord[]>([])
const registry = ref<Record<string, RuntimeRegistryInfo>>({})
const platformName = ref<'win' | 'osx' | 'linux'>('linux')
const loading = ref(false)
const installStates = ref<Record<string, InstallState>>({})
const installErrors = ref<Record<string, string>>({})
/** 这次安装是从「安装」还是「升级」发起的（决定失败 / 成功提示的文案） */
const installOrigin = ref<Record<string, 'install' | 'update'>>({})
/** 升级发起时记录的旧版本，用于成功提示 */
const updateFrom = ref<Record<string, string>>({})
const checking = ref<Record<string, boolean>>({})
const checkResults = ref<Record<string, CheckResult>>({})
/** 运行环境的真实磁盘占用（name@version → 字节），列表加载后统计 */
const diskSizes = ref<Record<string, number>>({})
const removeDialog = ref<InstanceType<typeof SystemRuntimeRemoveDialog> | null>(null)
/** 展开某个运行环境的版本列表（按环境名，默认收起） */
const expandedKeys = ref<Record<string, boolean>>({})

const keyOf = (name: string, version: string) => `${name}@${version}`

/** 从插件详情「去安装」跳进来时要定位的环境名（高亮几秒后取消） */
const focusedName = ref('')

watch(
    runtimeFocusName,
    async (name) => {
        if (!name) return
        focusedName.value = name
        expandedKeys.value = { ...expandedKeys.value, [name]: true }
        await nextTick()
        const el = document.querySelector(`[data-runtime="${name}"]`) as HTMLElement | null
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        window.setTimeout(() => {
            if (focusedName.value === name) focusedName.value = ''
        }, 4000)
    },
    { immediate: true },
)

/** 插件 config.json 里声明的运行环境依赖（只保留当前平台生效的） */
const dependencies = computed<RuntimeDependency[]>(() => {
    const list: RuntimeDependency[] = []
    for (const plugin of plugins.value) {
        for (const declare of plugin.runtimes || []) {
            if (declare.platform?.length && !declare.platform.includes(platformName.value)) continue
            list.push({
                pluginName: plugin.name,
                pluginTitle: plugin.title || plugin.name,
                runtimeName: declare.name,
                title: declare.title || declare.name,
                range: declare.version || '*',
                optional: !!declare.optional,
                reason: declare.reason,
            })
        }
    }
    return list
})

/** 每个插件实际会解析到哪个已装版本（规则：满足范围的最高版本） */
const uses = computed(() => resolveDeclarations(dependencies.value, installed.value))

const dependenciesByRuntime = computed<Record<string, RuntimeDependency[]>>(() => {
    const map: Record<string, RuntimeDependency[]> = {}
    for (const item of dependencies.value) {
        if (!map[item.runtimeName]) map[item.runtimeName] = []
        map[item.runtimeName].push(item)
    }
    return map
})

/**
 * 展示名：清单里的 title；宿主的旧清单里可能还写着「运行时」，
 * 界面统一显示「运行环境」（重启后清单本身已改名，这里只是兜底）。
 */
const runtimeTitle = (name: string) => {
    const title = registry.value[name]?.title
    return title ? title.replace(/运行时/g, '运行环境') : name
}

/**
 * 列表：清单里登记的全部环境 + 本机已装的 + 插件声明的。
 * 关键点是不再只枚举「已装 / 被插件声明」的环境，否则 mac 上全新安装时整页空白。
 */
const groups = computed<RuntimeGroup[]>(() => {
    const names = new Set<string>()
    Object.keys(registry.value).forEach((name) => names.add(name))
    installed.value.forEach((item) => names.add(item.name))
    Object.keys(dependenciesByRuntime.value).forEach((name) => names.add(name))
    const list: RuntimeGroup[] = []
    for (const name of names) {
        const info = registry.value[name]
        const versions = info?.registryVersions || []
        const installedOf = installed.value
            .filter((item) => item.name === name)
            .sort((a, b) => compareVersion(b.version, a.version))
        const latest = latestVersion(versions)
        const installedLatest = !!latest && installedOf.some((item) => item.version === latest)
        list.push({
            name,
            title: runtimeTitle(name),
            description: info?.description || '',
            latest,
            versions: [...versions],
            installed: installedOf,
            canUpdate: !!latest && installedOf.length > 0 && !installedLatest,
            inRegistry: !!info,
        })
    }
    return list
})

const buildRows = (group: RuntimeGroup): VersionRow[] => {
    const versions = new Set<string>(group.versions)
    group.installed.forEach((item) => versions.add(item.version))
    return [...versions]
        .sort((a, b) => compareVersion(b, a))
        .map((version) => ({
            name: group.name,
            version,
            installed: group.installed.find((item) => item.version === version) || null,
            sourceCount:
                registry.value[group.name]?.sources?.find((entry) => entry.version === version)?.urls?.length || 0,
            latest: group.latest === version,
        }))
}

/** 每个环境展开后要显示的版本行（清单版本 + 只存在于本机的旧版本） */
const rowsByGroup = computed<Record<string, VersionRow[]>>(() => {
    const map: Record<string, VersionRow[]> = {}
    for (const group of groups.value) map[group.name] = buildRows(group)
    return map
})

/** 清单里有、本机还没装的版本（测试与摘要用） */
const installable = computed<InstallTask[]>(() => {
    const tasks: InstallTask[] = []
    for (const group of groups.value) {
        for (const row of rowsByGroup.value[group.name] || []) {
            if (row.installed) continue
            tasks.push({
                key: keyOf(row.name, row.version),
                name: row.name,
                version: row.version,
                title: group.title,
                sourceCount: row.sourceCount,
            })
        }
    }
    return tasks
})

const sizeOf = (item: RuntimeInstalled): number => diskSizes.value[keyOf(item.name, item.version)] ?? item.size ?? 0

const totalSize = computed(() => installed.value.reduce((sum, item) => sum + sizeOf(item), 0))

const updateCount = computed(() => groups.value.filter((group) => group.canUpdate).length)

/** 已装版本相对清单最新版本的更新状态 */
const updateOf = (item: RuntimeInstalled) =>
    updateInfoOf(
        item.version,
        registry.value[item.name]?.registryVersions || [],
        installed.value.filter((ent) => ent.name === item.name).map((ent) => ent.version),
    )

/** 某个已装版本被哪些插件解析使用 */
const usersOf = (item: RuntimeInstalled) => usersOfVersion(uses.value, item.name, item.version)

const errorsOf = (item: RuntimeInstalled): Record<string, string> => {
    return checkResults.value[keyOf(item.name, item.version)]?.errors || {}
}

const checkErrorsOf = (row: VersionRow): [string, string][] =>
    row.installed ? Object.entries(errorsOf(row.installed)) : []

/** 这个已装版本正被插件解析使用（没有插件声明时一律为 false） */
const isInUse = (item: RuntimeInstalled): boolean => usersOf(item).length > 0

const depsOf = (name: string): RuntimeDependency[] => dependenciesByRuntime.value[name] || []

const isExpanded = (group: RuntimeGroup) => !!expandedKeys.value[group.name]

const toggleExpanded = (group: RuntimeGroup) => {
    expandedKeys.value = { ...expandedKeys.value, [group.name]: !expandedKeys.value[group.name] }
}

const updateTaskOf = (item: RuntimeInstalled): InstallTask | null => {
    const info = updateOf(item)
    if (!info?.canUpdate) return null
    const registryInfo = registry.value[item.name]
    return {
        key: keyOf(item.name, info.latest),
        name: item.name,
        version: info.latest,
        title: runtimeTitle(item.name),
        sourceCount: registryInfo?.sources.find((entry) => entry.version === info.latest)?.urls.length || 0,
    }
}

const inUseHint = (message: string) =>
    /RuntimeLocked|EBUSY|EPERM|EACCES|被占用/.test(message) ? t('runtime.inUseHint') : ''

const doLoad = async () => {
    loading.value = true
    try {
        platformName.value = (await window.$mapi.app.platformName()) || 'linux'
        const [list, pluginList] = await Promise.all([listInstalled(), window.$mapi.manager.listPlugin()])
        installed.value = list
        plugins.value = pluginList
        await Promise.all([doLoadDiskSizes(), doLoadRegistry()])
    } catch (e: any) {
        Dialog.tipError(t('runtime.loadFailed', { error: e?.message || e }))
    } finally {
        loading.value = false
    }
}

const doLoadDiskSizes = async () => {
    const next: Record<string, number> = {}
    await Promise.all(
        installed.value.map(async (item) => {
            next[keyOf(item.name, item.version)] = await dirSizeOf(item.root)
        }),
    )
    diskSizes.value = next
}

/** 清单枚举：优先整体拉取（含本机没装过的环境），失败时再按名字补已知的 */
const doLoadRegistry = async () => {
    const next: Record<string, RuntimeRegistryInfo> = {}
    try {
        const list = await listRegistryRuntimes()
        list.forEach((info) => {
            next[info.name] = info
        })
    } catch {
        // 宿主没有清单枚举接口时退回逐个查询，至少让已装 / 插件声明的环境可见
    }
    const names = new Set<string>()
    installed.value.forEach((item) => names.add(item.name))
    dependencies.value.forEach((item) => names.add(item.runtimeName))
    await Promise.all(
        [...names]
            .filter((name) => !next[name])
            .map(async (name) => {
                try {
                    next[name] = await getRuntimeInfo(name)
                } catch {
                    // 清单里没有该环境（例如插件声明了尚未收录的名字），忽略
                }
            }),
    )
    registry.value = next
}

const doOpenRoot = async () => {
    await window.$mapi.app.openPath(await runtimeRoot())
}

const doOpenRuntimeDir = async (item: RuntimeInstalled) => {
    await window.$mapi.app.openPath(item.root)
}

const doOpenPlugin = async (pluginName: string) => {
    await window.$mapi.manager.openPlugin(pluginName)
}

const doInstallVersion = async (
    name: string,
    version: string,
    option: { origin?: 'install' | 'update'; fromVersion?: string } = {},
) => {
    const key = keyOf(name, version)
    if (installStates.value[key]) return
    const origin = option.origin || 'install'
    installErrors.value = { ...installErrors.value, [key]: '' }
    installOrigin.value = { ...installOrigin.value, [key]: origin }
    if (option.fromVersion) updateFrom.value = { ...updateFrom.value, [key]: option.fromVersion }
    // 进度显示在展开的版本行上，这里顺手展开对应环境
    expandedKeys.value = { ...expandedKeys.value, [name]: true }
    installStates.value = {
        ...installStates.value,
        [key]: { phase: 'waiting', percent: 0, completed: 0, total: 0, speed: 0, startedAt: Date.now() },
    }
    let lastCompleted = 0
    let lastAt = Date.now()
    const timer = window.setInterval(async () => {
        const state = installStates.value[key]
        if (!state) return
        try {
            const snapshot = await readInstallProgress(name, version)
            const now = Date.now()
            const delta = Math.max(0, snapshot.completed - lastCompleted)
            const elapsed = Math.max(1, now - lastAt) / 1000
            installStates.value = {
                ...installStates.value,
                [key]: {
                    ...state,
                    phase: snapshot.phase,
                    percent: snapshot.percent,
                    completed: snapshot.completed,
                    total: snapshot.total,
                    speed: snapshot.phase === 'downloading' ? delta / elapsed : 0,
                },
            }
            lastCompleted = snapshot.completed
            lastAt = now
        } catch {
            // 暂存目录正在被写入，忽略这一轮
        }
    }, 500)
    const title = runtimeTitle(name)
    try {
        await installRuntime(name, version)
        if (origin === 'update') {
            const from = updateFrom.value[key] || ''
            Dialog.tipSuccess(t('runtime.updateSuccess', { title, version, from }))
        } else {
            Dialog.tipSuccess(t('runtime.installSuccess', { title, version }))
        }
    } catch (e: any) {
        installErrors.value = { ...installErrors.value, [key]: e?.message || String(e) }
    } finally {
        window.clearInterval(timer)
        const next = { ...installStates.value }
        delete next[key]
        installStates.value = next
        await doLoad()
    }
}

const doUpdate = async (group: RuntimeGroup) => {
    if (!group.latest) return
    await doInstallVersion(group.name, group.latest, {
        origin: 'update',
        fromVersion: group.installed[0]?.version || '',
    })
}

const doInstallLatest = async (group: RuntimeGroup) => {
    if (!group.latest) return
    await doInstallVersion(group.name, group.latest)
}

const installPhaseText = (state: InstallState): string => {
    switch (state.phase) {
        case 'waiting':
            return t('runtime.phaseWaiting')
        case 'downloading':
            return t('runtime.phaseDownloading', {
                done: formatSize(state.completed),
                total: formatSize(state.total),
            })
        case 'extracting':
            return t('runtime.phaseExtracting')
        default:
            return t('runtime.phaseVerifying')
    }
}

const doAskRemove = async (item: RuntimeInstalled) => {
    const size = await dirSizeOf(item.root)
    removeDialog.value?.show(item, depsOf(item.name), {
        title: runtimeTitle(item.name),
        size,
        users: usersOf(item),
    })
}

const doRemove = async (item: RuntimeInstalled) => {
    removeDialog.value?.setWorking()
    try {
        const result = await removeRuntime(item.name, item.version)
        const dirs = result?.removed?.length ? result.removed : [item.root]
        const leftovers = await checkRemoved(dirs)
        removeDialog.value?.setResult({ removed: dirs, leftovers })
        await doLoad()
    } catch (e: any) {
        removeDialog.value?.setResult({ removed: [], leftovers: [], failure: e?.message || String(e) })
    }
}

const doRecheck = async (item: RuntimeInstalled) => {
    const key = keyOf(item.name, item.version)
    checking.value = { ...checking.value, [key]: true }
    try {
        const result = await checkBinVersions(item)
        checkResults.value = { ...checkResults.value, [key]: { ...result, at: Date.now() } }
        const failed = Object.keys(result.errors)
        if (failed.length) {
            Dialog.tipError(
                t('runtime.checkFailedSummary', {
                    items: failed
                        .map((bin) => t('runtime.checkFailedInline', { bin, reason: result.errors[bin] }))
                        .join('、'),
                }),
            )
        } else {
            Dialog.tipSuccess(t('runtime.checkPassed'))
        }
    } finally {
        const next = { ...checking.value }
        delete next[key]
        checking.value = next
    }
}

onMounted(async () => {
    await doLoad()
    testActionSet('systemRuntime.loaded', () => ({
        installed: toRaw(installed.value).length,
        installable: toRaw(installable.value).length,
        updates: updateCount.value,
        dependencies: toRaw(dependencies.value),
        totalSize: totalSize.value,
    }))
    testActionSet('systemRuntime.state', () => ({
        installed: toRaw(installed.value),
        installable: toRaw(installable.value),
        registry: toRaw(registry.value),
        dependencies: toRaw(dependencies.value),
        uses: toRaw(uses.value),
        updates: toRaw(installed.value).map((item) => ({
            name: item.name,
            version: item.version,
            ...(updateOf(item) || {}),
            users: toRaw(usersOf(item)).map((use) => use.pluginName),
        })),
    }))
    // 列表视图的数据（每个环境一行，含清单版本 / 已装版本 / 能否升级）
    testActionSet('systemRuntime.groups', () =>
        toRaw(groups.value).map((group) => ({
            name: group.name,
            title: group.title,
            inRegistry: group.inRegistry,
            latest: group.latest,
            versions: group.versions,
            installed: group.installed.map((item) => item.version),
            canUpdate: group.canUpdate,
        })),
    )
    testActionSet('systemRuntime.expand', (option: { name: string; expanded?: boolean }) => {
        expandedKeys.value = { ...expandedKeys.value, [option.name]: option.expanded !== false }
        return true
    })
    testActionSet('systemRuntime.refresh', () => doLoad())
    testActionSet('systemRuntime.install', (option: { name: string; version: string }) => {
        const task = installable.value.find((item) => item.name === option.name && item.version === option.version)
        if (!task) return Promise.reject(new Error(`NoInstallTask: ${option.name}@${option.version}`))
        return doInstallVersion(task.name, task.version)
    })
    testActionSet('systemRuntime.update', async (option: { name: string; version: string }) => {
        const group = groups.value.find(
            (item) => item.name === option.name && item.installed.some((ent) => ent.version === option.version),
        )
        if (!group) throw new Error(`NoRuntime: ${option.name}@${option.version}`)
        await doUpdate(group)
        return true
    })
    testActionSet('systemRuntime.updateTask', (option: { name: string; version: string }) => {
        const item = installed.value.find((ent) => ent.name === option.name && ent.version === option.version)
        return item ? toRaw(updateTaskOf(item)) : null
    })
    testActionSet('systemRuntime.remove', async (option: { name: string; version: string }) => {
        const item = installed.value.find((ent) => ent.name === option.name && ent.version === option.version)
        if (!item) throw new Error(`NoRuntime: ${option.name}@${option.version}`)
        const result = await removeRuntime(item.name, item.version)
        const dirs = result?.removed?.length ? result.removed : [item.root]
        const leftovers = await checkRemoved(dirs)
        await doLoad()
        return { removed: dirs, leftovers }
    })
    testActionSet('systemRuntime.removeDialog.show', (option: { name: string; version: string }) => {
        const item = installed.value.find((ent) => ent.name === option.name && ent.version === option.version)
        if (!item) throw new Error(`NoRuntime: ${option.name}@${option.version}`)
        doAskRemove(item)
        return true
    })
    testActionSet('systemRuntime.recheck', async (option: { name: string; version: string }) => {
        const item = installed.value.find((ent) => ent.name === option.name && ent.version === option.version)
        if (!item) throw new Error(`NoRuntime: ${option.name}@${option.version}`)
        await doRecheck(item)
        return toRaw(checkResults.value[keyOf(item.name, item.version)]) || null
    })
    testActionSet('systemRuntime.installError', (option: { name: string; version: string }) => {
        return installErrors.value[keyOf(option.name, option.version)] || ''
    })
    testActionSet('systemRuntime.exists', (option: { path: string }) => pathExists(option.path))
})

onUnmounted(() => {
    testActionUnset([
        'systemRuntime.loaded',
        'systemRuntime.state',
        'systemRuntime.groups',
        'systemRuntime.expand',
        'systemRuntime.refresh',
        'systemRuntime.install',
        'systemRuntime.update',
        'systemRuntime.updateTask',
        'systemRuntime.remove',
        'systemRuntime.removeDialog.show',
        'systemRuntime.recheck',
        'systemRuntime.installError',
        'systemRuntime.exists',
    ])
})
</script>

<template>
    <div class="p-4">
        <div class="flex items-start justify-between gap-3">
            <div>
                <div class="font-bold">{{ $t('system.runtime') }}</div>
                <div class="mt-1 text-sm text-gray-500 dark:text-gray-400">{{ $t('runtime.subtitle') }}</div>
            </div>
            <div class="flex flex-shrink-0 gap-2">
                <a-button @click="doOpenRoot">
                    <template #icon><icon-folder /></template>
                    {{ $t('runtime.openDir') }}
                </a-button>
                <a-button :loading="loading" @click="doLoad">
                    <template #icon><icon-refresh /></template>
                    {{ $t('common.refresh') }}
                </a-button>
            </div>
        </div>

        <!-- 一行摘要 -->
        <div class="mt-3 flex flex-wrap items-center gap-x-2 text-sm text-gray-500 dark:text-gray-400">
            <i18n-t keypath="runtime.installedCount" tag="span">
                <template #count>
                    <span class="font-semibold text-default">{{ installed.length }}</span>
                </template>
            </i18n-t>
            <template v-if="totalSize">
                <span class="text-gray-300 dark:text-gray-600">·</span>
                <i18n-t keypath="runtime.diskUsage" tag="span">
                    <template #size>
                        <span class="font-semibold text-default">{{ formatSize(totalSize) }}</span>
                    </template>
                </i18n-t>
            </template>
            <template v-if="updateCount">
                <span class="text-gray-300 dark:text-gray-600">·</span>
                <i18n-t keypath="runtime.updatableCount" tag="span">
                    <template #count>
                        <span class="font-semibold text-orange-600 dark:text-orange-400">{{ updateCount }}</span>
                    </template>
                </i18n-t>
            </template>
        </div>

        <MEmpty v-if="!groups.length && !loading" :text="$t('runtime.emptyNone')" />

        <!-- 一个环境一行：右侧是安装 / 升级 / 版本 / 更多，展开后按版本安装或删除 -->
        <div
            v-for="group in groups"
            :key="group.name"
            :data-runtime="group.name"
            class="mt-3 rounded-lg border border-default px-4 py-3"
            :class="focusedName === group.name ? 'ring-2 ring-blue-400' : ''"
        >
            <div class="flex items-start gap-3">
                <div class="min-w-0 flex-grow">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="text-[15px] font-semibold">{{ group.title }}</span>
                        <a-tag v-if="group.installed.length" color="green">v{{ group.installed[0].version }}</a-tag>
                        <a-tag v-if="group.installed.length > 1" color="gray">
                            {{ $t('runtime.moreVersionsTag', { count: group.installed.length - 1 }) }}
                        </a-tag>
                        <a-tag v-if="!group.installed.length" color="gray">{{ $t('runtime.notInstalled') }}</a-tag>
                        <a-tag v-if="!group.inRegistry" color="red">{{ $t('runtime.listMissing') }}</a-tag>
                    </div>
                    <div
                        v-if="group.description"
                        class="mt-1 line-clamp-2 text-sm text-gray-500 dark:text-gray-400"
                        :title="group.description"
                    >
                        {{ group.description }}
                    </div>
                </div>
                <div class="flex flex-shrink-0 items-center gap-2">
                    <a-button
                        v-if="group.canUpdate"
                        type="primary"
                        :loading="!!installStates[keyOf(group.name, group.latest || '')]"
                        @click="doUpdate(group)"
                    >
                        {{ $t('runtime.updateTo', { version: group.latest }) }}
                    </a-button>
                    <a-button
                        v-else-if="!group.installed.length && group.latest"
                        type="primary"
                        :loading="!!installStates[keyOf(group.name, group.latest)]"
                        @click="doInstallLatest(group)"
                    >
                        {{ $t('runtime.install') }}
                    </a-button>
                    <a-button
                        type="text"
                        class="runtime-quiet-btn"
                        :aria-expanded="isExpanded(group)"
                        @click="toggleExpanded(group)"
                    >
                        <template #icon><icon-down :class="isExpanded(group) ? 'rotate-180' : ''" /></template>
                        {{ $t('runtime.versionsCount', { count: (rowsByGroup[group.name] || []).length }) }}
                    </a-button>
                    <a-dropdown v-if="group.installed.length" trigger="click" position="br">
                        <a-button :aria-label="$t('runtime.moreActions')">
                            <template #icon><icon-more /></template>
                        </a-button>
                        <template #content>
                            <a-doption
                                v-for="item in group.installed"
                                :key="item.version"
                                class="text-red-500"
                                @click="doAskRemove(item)"
                            >
                                {{ $t('runtime.removeVersion', { version: item.version }) }}
                            </a-doption>
                        </template>
                    </a-dropdown>
                </div>
            </div>

            <!-- 版本列表 -->
            <div v-if="isExpanded(group)" class="mt-3 border-t border-default pt-2">
                <div v-for="row in rowsByGroup[group.name]" :key="row.version" class="py-1">
                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span class="text-sm font-medium">v{{ row.version }}</span>
                        <a-tag v-if="row.installed" color="green">{{ $t('runtime.installedSection') }}</a-tag>
                        <a-tag v-if="row.installed && isInUse(row.installed)" color="arcoblue">
                            {{ $t('runtime.inUseTag') }}
                        </a-tag>
                        <a-tag v-if="row.installed && row.latest" color="gray">{{ $t('runtime.isLatest') }}</a-tag>
                        <a-tag v-if="!row.installed" color="gray">{{ $t('runtime.installableSection') }}</a-tag>
                        <span v-if="row.installed" class="text-sm text-gray-500 dark:text-gray-400">
                            {{ formatSize(sizeOf(row.installed)) }}
                        </span>
                        <div class="ml-auto flex items-center gap-1">
                            <template v-if="row.installed">
                                <a-button
                                    type="text"
                                    class="runtime-quiet-btn"
                                    :loading="!!checking[keyOf(row.name, row.version)]"
                                    @click="doRecheck(row.installed)"
                                >
                                    {{ $t('runtime.recheck') }}
                                </a-button>
                                <a-button
                                    type="text"
                                    class="runtime-quiet-btn"
                                    @click="doOpenRuntimeDir(row.installed)"
                                >
                                    {{ $t('runtime.openDir') }}
                                </a-button>
                                <a-button type="text" status="danger" @click="doAskRemove(row.installed)">
                                    {{ $t('runtime.remove') }}
                                </a-button>
                            </template>
                            <a-button
                                v-else
                                type="primary"
                                :loading="!!installStates[keyOf(row.name, row.version)]"
                                @click="doInstallVersion(row.name, row.version)"
                            >
                                {{ $t('runtime.install') }}
                            </a-button>
                        </div>
                    </div>

                    <div v-if="installStates[keyOf(row.name, row.version)]" class="mt-2">
                        <a-progress
                            :percent="installStates[keyOf(row.name, row.version)].percent / 100"
                            :show-text="false"
                        />
                        <div class="mt-1 text-sm text-gray-500 dark:text-gray-400">
                            {{ installPhaseText(installStates[keyOf(row.name, row.version)]) }}
                            <span v-if="installStates[keyOf(row.name, row.version)].speed > 0">
                                · {{ formatSize(installStates[keyOf(row.name, row.version)].speed) }}/s
                            </span>
                            <span> · {{ installStates[keyOf(row.name, row.version)].percent }}%</span>
                        </div>
                    </div>

                    <a-alert
                        v-if="installErrors[keyOf(row.name, row.version)]"
                        class="mt-2"
                        type="error"
                        :show-icon="true"
                    >
                        <div class="font-bold">
                            {{
                                installOrigin[keyOf(row.name, row.version)] === 'update'
                                    ? $t('runtime.updateFailedKeepOld')
                                    : $t('runtime.installFailed')
                            }}
                        </div>
                        <div class="mt-1 break-all text-sm">{{ installErrors[keyOf(row.name, row.version)] }}</div>
                        <div v-if="inUseHint(installErrors[keyOf(row.name, row.version)])" class="mt-1 text-sm">
                            {{ inUseHint(installErrors[keyOf(row.name, row.version)]) }}
                        </div>
                    </a-alert>

                    <div
                        v-for="entry in checkErrorsOf(row)"
                        :key="entry[0]"
                        class="mt-1 break-all text-sm text-red-500"
                    >
                        {{ $t('runtime.checkFailed', { bin: entry[0], reason: entry[1] }) }}
                    </div>
                </div>

                <div
                    v-if="depsOf(group.name).length"
                    class="mt-2 flex flex-wrap items-center gap-2 border-t border-default pt-2"
                >
                    <span class="text-sm text-gray-500 dark:text-gray-400">{{ $t('runtime.pluginUsage') }}</span>
                    <a-tag
                        v-for="dep in depsOf(group.name)"
                        :key="dep.pluginName"
                        class="cursor-pointer"
                        :color="dep.optional ? 'gray' : 'orange'"
                        @click="doOpenPlugin(dep.pluginName)"
                    >
                        {{ $t('runtime.pluginRange', { title: dep.pluginTitle, range: dep.range }) }}
                    </a-tag>
                </div>
            </div>
        </div>

        <SystemRuntimeRemoveDialog ref="removeDialog" @confirm="doRemove" />
    </div>
</template>

<style scoped lang="less">
/* Arco 的文本按钮不跟随本项目 body[data-theme=dark]，深色模式下会灰到看不清 */
.arco-btn.runtime-quiet-btn {
    color: var(--color-text);
    opacity: 0.72;

    &:hover,
    &:focus-visible {
        opacity: 1;
    }
}
</style>
