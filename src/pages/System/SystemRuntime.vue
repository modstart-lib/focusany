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
    formatTime,
    getRuntimeInfo,
    installRuntime,
    listInstalled,
    pathExists,
    readInstallProgress,
    removeRuntime,
    runtimeRoot,
} from '../../lib/runtime'
import { resolveDeclarations, updateInfoOf, usersOfVersion } from '../../lib/runtimeVersion'
import { testActionSet, testActionUnset } from '../../utils/test'
import { PluginRecord } from '../../types/Manager'
import SystemRuntimeRemoveDialog from './components/SystemRuntimeRemoveDialog.vue'
import { runtimeFocusName } from './state'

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

const installed = ref<RuntimeInstalled[]>([])
const plugins = ref<PluginRecord[]>([])
const registry = ref<Record<string, RuntimeRegistryInfo>>({})
const platformName = ref<'win' | 'osx' | 'linux'>('linux')
const loading = ref(false)
const installStates = ref<Record<string, InstallState>>({})
const installErrors = ref<Record<string, string>>({})
/** 这次安装是从「可安装」还是「更新」发起的（决定进度条画在哪） */
const installOrigin = ref<Record<string, 'install' | 'update'>>({})
/** 更新发起时记录的旧版本，用于成功提示 */
const updateFrom = ref<Record<string, string>>({})
const checking = ref<Record<string, boolean>>({})
const checkResults = ref<Record<string, CheckResult>>({})
/** 运行环境的真实磁盘占用（name@version → 字节），列表加载后统计 */
const diskSizes = ref<Record<string, number>>({})
const removeDialog = ref<InstanceType<typeof SystemRuntimeRemoveDialog> | null>(null)
/** 卡片「详情」折叠（安装路径 / 版本自检 / 安装于 / 使用情况），默认收起 */
const expandedKeys = ref<Record<string, boolean>>({})

const keyOf = (name: string, version: string) => `${name}@${version}`

/** 从插件详情「去安装」跳进来时要定位的环境名（高亮几秒后取消） */
const focusedName = ref('')

watch(
    runtimeFocusName,
    async (name) => {
        if (!name) return
        focusedName.value = name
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

/** 已装 + 被插件声明的环境名：清单里的版本靠它来查（不额外新增枚举接口） */
const knownNames = computed(() => {
    const names = new Set<string>()
    installed.value.forEach((item) => names.add(item.name))
    Object.keys(dependenciesByRuntime.value).forEach((name) => names.add(name))
    return [...names]
})

/** 本机认识的运行环境名（已装 + 插件声明）；一个都没有时给出提示而不是「都已安装」 */
const hasKnownRuntime = computed(() => knownNames.value.length > 0)

const installable = computed<InstallTask[]>(() => {
    const tasks: InstallTask[] = []
    for (const name of knownNames.value) {
        const info = registry.value[name]
        if (!info) continue
        const versions = new Set(installed.value.filter((item) => item.name === name).map((item) => item.version))
        for (const version of info.registryVersions) {
            if (versions.has(version)) continue
            tasks.push({
                key: keyOf(name, version),
                name,
                version,
                title: runtimeTitle(name),
                sourceCount: info.sources.find((item) => item.version === version)?.urls.length || 0,
            })
        }
    }
    return tasks
})

const sizeOf = (item: RuntimeInstalled): number => diskSizes.value[keyOf(item.name, item.version)] ?? item.size ?? 0

const totalSize = computed(() => installed.value.reduce((sum, item) => sum + sizeOf(item), 0))

const updateCount = computed(() => installed.value.filter((item) => updateOf(item)?.canUpdate).length)

/** 已装版本相对清单最新版本的更新状态 */
const updateOf = (item: RuntimeInstalled) =>
    updateInfoOf(
        item.version,
        registry.value[item.name]?.registryVersions || [],
        installed.value.filter((ent) => ent.name === item.name).map((ent) => ent.version),
    )

/** 某个已装版本被哪些插件解析使用 */
const usersOf = (item: RuntimeInstalled) => usersOfVersion(uses.value, item.name, item.version)

const versionsOf = (item: RuntimeInstalled): Record<string, string> => {
    const fresh = checkResults.value[keyOf(item.name, item.version)]
    return fresh?.versions || item.binsVersion || {}
}

const errorsOf = (item: RuntimeInstalled): Record<string, string> => {
    return checkResults.value[keyOf(item.name, item.version)]?.errors || {}
}

const depsOf = (item: RuntimeInstalled): RuntimeDependency[] => dependenciesByRuntime.value[item.name] || []

const isExpanded = (item: RuntimeInstalled) => !!expandedKeys.value[keyOf(item.name, item.version)]

const toggleExpanded = (item: RuntimeInstalled) => {
    const key = keyOf(item.name, item.version)
    expandedKeys.value = { ...expandedKeys.value, [key]: !expandedKeys.value[key] }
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

/** 正在安装的环境（name → 进度），同一环境同时只会有一个版本在装 */
const activeInstalls = computed(() => {
    const map: Record<string, { key: string; state: InstallState; origin?: 'install' | 'update' }> = {}
    for (const [key, state] of Object.entries(installStates.value)) {
        const name = key.split('@')[0]
        if (!map[name]) map[name] = { key, state, origin: installOrigin.value[key] }
    }
    return map
})

const inUseHint = (message: string) =>
    /RuntimeLocked|EBUSY|EPERM|EACCES|被占用/.test(message)
        ? '目录正被占用（例如正在录屏、正在合并音视频），请先停止相关任务后重试。'
        : ''

const doLoad = async () => {
    loading.value = true
    try {
        platformName.value = (await window.$mapi.app.platformName()) || 'linux'
        const [list, pluginList] = await Promise.all([listInstalled(), window.$mapi.manager.listPlugin()])
        installed.value = list
        plugins.value = pluginList
        await doLoadDiskSizes()
        await doLoadRegistry()
    } catch (e: any) {
        Dialog.tipError(`读取运行环境失败：${e?.message || e}`)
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

const doLoadRegistry = async () => {
    const names = new Set<string>(installed.value.map((item) => item.name))
    for (const item of dependencies.value) names.add(item.runtimeName)
    const next: Record<string, RuntimeRegistryInfo> = {}
    await Promise.all(
        [...names].map(async (name) => {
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

const doCopyPath = async (text: string) => {
    await window.$mapi.app.setClipboardText(text)
    Dialog.tipSuccess('路径已复制到剪贴板')
}

const doOpenPlugin = async (pluginName: string) => {
    await window.$mapi.manager.openPlugin(pluginName)
}

const doInstall = async (task: InstallTask, option: { origin?: 'install' | 'update'; fromVersion?: string } = {}) => {
    if (installStates.value[task.key]) return
    const origin = option.origin || 'install'
    installErrors.value = { ...installErrors.value, [task.key]: '' }
    installOrigin.value = { ...installOrigin.value, [task.key]: origin }
    if (option.fromVersion) updateFrom.value = { ...updateFrom.value, [task.key]: option.fromVersion }
    installStates.value = {
        ...installStates.value,
        [task.key]: { phase: 'waiting', percent: 0, completed: 0, total: 0, speed: 0, startedAt: Date.now() },
    }
    let lastCompleted = 0
    let lastAt = Date.now()
    const timer = window.setInterval(async () => {
        const state = installStates.value[task.key]
        if (!state) return
        try {
            const snapshot = await readInstallProgress(task.name, task.version)
            const now = Date.now()
            const delta = Math.max(0, snapshot.completed - lastCompleted)
            const elapsed = Math.max(1, now - lastAt) / 1000
            installStates.value = {
                ...installStates.value,
                [task.key]: {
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
    try {
        await installRuntime(task.name, task.version)
        if (origin === 'update') {
            const from = updateFrom.value[task.key] || ''
            Dialog.tipSuccess(`新版 ${task.title} ${task.version} 已安装，旧版 ${from} 仍保留，可在列表中手动删除`)
        } else {
            Dialog.tipSuccess(`已安装 ${task.title} ${task.version}`)
        }
    } catch (e: any) {
        installErrors.value = { ...installErrors.value, [task.key]: e?.message || String(e) }
    } finally {
        window.clearInterval(timer)
        const next = { ...installStates.value }
        delete next[task.key]
        installStates.value = next
        await doLoad()
    }
}

const doUpdate = async (item: RuntimeInstalled) => {
    const task = updateTaskOf(item)
    if (!task) return
    await doInstall(task, { origin: 'update', fromVersion: item.version })
}

const installPhaseText = (state: InstallState): string => {
    switch (state.phase) {
        case 'waiting':
            return '准备下载'
        case 'downloading':
            return `下载中 ${formatSize(state.completed)} / ${formatSize(state.total)}`
        case 'extracting':
            return '下载完成，正在解压'
        default:
            return '正在校验可执行文件'
    }
}

const doAskRemove = async (item: RuntimeInstalled) => {
    const size = await dirSizeOf(item.root)
    removeDialog.value?.show(item, depsOf(item), { title: runtimeTitle(item.name), size, users: usersOf(item) })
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
            Dialog.tipError(`自检未通过：${failed.map((bin) => `${bin}（${result.errors[bin]}）`).join('，')}`)
        } else {
            Dialog.tipSuccess('版本自检通过')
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
        updates: toRaw(installed.value).filter((item) => updateOf(item)?.canUpdate).length,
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
    testActionSet('systemRuntime.refresh', () => doLoad())
    testActionSet('systemRuntime.install', (option: { name: string; version: string }) => {
        const task = installable.value.find((item) => item.name === option.name && item.version === option.version)
        return task ? doInstall(task) : Promise.reject(new Error(`NoInstallTask: ${option.name}@${option.version}`))
    })
    testActionSet('systemRuntime.update', async (option: { name: string; version: string }) => {
        const item = installed.value.find((ent) => ent.name === option.name && ent.version === option.version)
        if (!item) throw new Error(`NoRuntime: ${option.name}@${option.version}`)
        await doUpdate(item)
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
        <div class="flex items-start justify-between">
            <div>
                <div class="font-bold">
                    运行环境
                    <span class="runtime-meta font-normal text-gray-500 dark:text-gray-400 ml-2">
                        插件按需下载的二进制依赖（FFmpeg / Python 等）
                    </span>
                </div>
            </div>
            <div class="flex gap-2">
                <a-button @click="doOpenRoot">
                    <template #icon><icon-folder /></template>
                    打开目录
                </a-button>
                <a-button type="primary" :loading="loading" @click="doLoad">
                    <template #icon><icon-refresh /></template>
                    刷新
                </a-button>
            </div>
        </div>

        <!-- 一行摘要：三张大卡改成一句话，不占满整行 -->
        <div class="runtime-body mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-gray-500 dark:text-gray-400">
            <span
                >已装 <span class="font-semibold text-default">{{ installed.length }}</span> 个</span
            >
            <span class="text-gray-300 dark:text-gray-600">·</span>
            <span
                >占用 <span class="font-semibold text-default">{{ formatSize(totalSize) }}</span></span
            >
            <span class="text-gray-300 dark:text-gray-600">·</span>
            <span
                ><span class="font-semibold text-default">{{ updateCount }}</span> 个可更新</span
            >
            <span class="text-gray-300 dark:text-gray-600">·</span>
            <span
                ><span class="font-semibold text-default">{{ installable.length }}</span> 个可安装</span
            >
        </div>

        <!-- 已安装 -->
        <div class="mt-6 text-[15px] font-semibold">已安装</div>
        <MEmpty v-if="!installed.length" text="还没有安装任何运行环境，插件需要时会先征求你的同意再下载" />
        <div
            v-for="item in installed"
            :key="keyOf(item.name, item.version)"
            :data-runtime="item.name"
            class="relative mt-3 overflow-hidden rounded-lg border border-default px-4 py-3"
            :class="[
                focusedName === item.name ? 'ring-2 ring-blue-400' : '',
                updateOf(item)?.canUpdate ? 'bg-orange-50 dark:bg-orange-500/10' : '',
            ]"
        >
            <div
                v-if="updateOf(item)?.canUpdate"
                class="absolute inset-y-0 left-0 w-1 bg-orange-400 dark:bg-orange-500"
            />
            <div class="flex items-start justify-between gap-3">
                <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <span class="text-[14px] font-medium">{{ runtimeTitle(item.name) }}</span>
                    <span
                        class="text-[16px] font-semibold leading-none"
                        :class="updateOf(item)?.canUpdate ? 'text-orange-600 dark:text-orange-400' : ''"
                    >
                        v{{ item.version }}
                    </span>
                    <span class="runtime-meta text-gray-500 dark:text-gray-400">
                        {{ item.platform }}-{{ item.arch }} · {{ formatSize(sizeOf(item)) }}
                    </span>
                    <a-tag v-if="updateOf(item)?.canUpdate" color="orange">可更新</a-tag>
                    <a-tag v-else-if="updateOf(item)?.isLatest" color="green">已是最新</a-tag>
                    <a-tag v-else-if="updateOf(item)?.newerInstalled" color="gray">
                        已装更高版本 v{{ updateOf(item)?.newerInstalled }}
                    </a-tag>
                </div>
                <div class="flex flex-shrink-0 items-center gap-2">
                    <a-button
                        v-if="updateOf(item)?.canUpdate"
                        type="primary"
                        :loading="!!installStates[keyOf(item.name, updateOf(item)?.latest || '')]"
                        @click="doUpdate(item)"
                    >
                        更新到 v{{ updateOf(item)?.latest }}
                    </a-button>
                    <a-button :loading="!!checking[keyOf(item.name, item.version)]" @click="doRecheck(item)">
                        重新检测
                    </a-button>
                    <a-dropdown trigger="click" position="br">
                        <a-button aria-label="更多操作">
                            <template #icon><icon-more /></template>
                        </a-button>
                        <template #content>
                            <a-doption class="text-red-500" @click="doAskRemove(item)">卸载</a-doption>
                        </template>
                    </a-dropdown>
                </div>
            </div>

            <div
                v-if="updateOf(item)?.canUpdate"
                class="runtime-body mt-1.5 flex items-center gap-1.5 font-medium text-default"
            >
                <icon-arrow-rise class="text-orange-500" />
                <span>{{ item.version }}</span>
                <span class="text-gray-400">→</span>
                <span class="text-orange-600 dark:text-orange-400">{{ updateOf(item)?.latest }}</span>
            </div>

            <div v-if="activeInstalls[item.name]?.origin === 'update'" class="mt-3">
                <a-progress
                    :percent="(activeInstalls[item.name]?.state.percent || 0) / 100"
                    :show-text="false"
                    size="small"
                />
                <div class="runtime-meta mt-1 text-gray-500 dark:text-gray-400">
                    正在更新到 v{{ updateTaskOf(item)?.version }} ·
                    {{ installPhaseText(activeInstalls[item.name].state) }}
                    <span v-if="(activeInstalls[item.name]?.state.speed || 0) > 0">
                        · {{ formatSize(activeInstalls[item.name].state.speed) }}/s
                    </span>
                    <span> · {{ activeInstalls[item.name].state.percent }}%</span>
                </div>
            </div>

            <!-- 详情：安装路径 / 版本自检 / 安装于 / 使用情况，默认收起 -->
            <div class="mt-2">
                <a-button
                    type="text"
                    class="runtime-quiet-btn px-1"
                    :aria-expanded="isExpanded(item)"
                    @click="toggleExpanded(item)"
                >
                    <template #icon>
                        <icon-down :class="isExpanded(item) ? 'rotate-180' : ''" />
                    </template>
                    详情
                </a-button>
            </div>

            <div v-if="isExpanded(item)" class="mt-1 space-y-2 rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-700/30">
                <div class="flex flex-wrap items-center gap-2">
                    <span
                        class="runtime-meta w-[5.5rem] flex-shrink-0 whitespace-nowrap text-gray-500 dark:text-gray-400"
                        >安装路径</span
                    >
                    <span class="runtime-meta min-w-0 break-all font-mono text-gray-700 dark:text-gray-300">
                        {{ item.root }}
                    </span>
                    <div class="flex flex-shrink-0 items-center">
                        <a-tooltip content="复制路径" mini>
                            <a-button
                                type="text"
                                shape="circle"
                                class="runtime-icon-btn runtime-quiet-btn"
                                aria-label="复制路径"
                                @click="doCopyPath(item.root)"
                            >
                                <template #icon><icon-copy /></template>
                            </a-button>
                        </a-tooltip>
                        <a-tooltip content="打开目录" mini>
                            <a-button
                                type="text"
                                shape="circle"
                                class="runtime-icon-btn runtime-quiet-btn"
                                aria-label="打开目录"
                                @click="doOpenRuntimeDir(item)"
                            >
                                <template #icon><icon-folder /></template>
                            </a-button>
                        </a-tooltip>
                    </div>
                </div>

                <div class="flex gap-2">
                    <span
                        class="runtime-meta w-[5.5rem] flex-shrink-0 whitespace-nowrap text-gray-500 dark:text-gray-400"
                        >版本自检</span
                    >
                    <div class="runtime-meta flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        <span
                            v-for="(version, binName) in versionsOf(item)"
                            :key="binName"
                            class="break-all font-mono text-gray-700 dark:text-gray-300"
                        >
                            {{ binName }}: {{ version }}
                        </span>
                        <span v-if="!Object.keys(versionsOf(item)).length" class="text-gray-400">未记录</span>
                        <span v-for="(reason, binName) in errorsOf(item)" :key="`err-${binName}`" class="text-red-500">
                            {{ binName }} 自检失败：{{ reason }}
                        </span>
                    </div>
                </div>

                <div class="flex gap-2">
                    <span
                        class="runtime-meta w-[5.5rem] flex-shrink-0 whitespace-nowrap text-gray-500 dark:text-gray-400"
                        >安装于</span
                    >
                    <span class="runtime-meta min-w-0 text-gray-700 dark:text-gray-300">
                        {{ formatTime(item.installedAt) }}
                    </span>
                </div>

                <div v-if="item.channels?.length" class="flex gap-2">
                    <span
                        class="runtime-meta w-[5.5rem] flex-shrink-0 whitespace-nowrap text-gray-500 dark:text-gray-400"
                        >下载通道</span
                    >
                    <span class="runtime-meta min-w-0 break-all text-gray-700 dark:text-gray-300">
                        {{ item.channels.join('、') }}
                    </span>
                </div>

                <div v-if="Object.keys(item.bins || {}).length" class="flex gap-2">
                    <span
                        class="runtime-meta w-[5.5rem] flex-shrink-0 whitespace-nowrap text-gray-500 dark:text-gray-400"
                        >可执行文件</span
                    >
                    <span class="runtime-meta min-w-0 break-all text-gray-700 dark:text-gray-300">
                        {{ Object.keys(item.bins).join('、') }}
                    </span>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                    <span
                        class="runtime-meta w-[5.5rem] flex-shrink-0 whitespace-nowrap text-gray-500 dark:text-gray-400"
                        >插件使用情况</span
                    >
                    <template v-if="usersOf(item).length">
                        <span class="runtime-meta text-gray-700 dark:text-gray-300">
                            {{ usersOf(item).length }} 个插件解析到此版本（按声明范围取最高版本）：
                        </span>
                        <a-tag
                            v-for="use in usersOf(item)"
                            :key="use.pluginName"
                            class="cursor-pointer"
                            :color="use.optional ? 'gray' : 'orange'"
                            @click="doOpenPlugin(use.pluginName)"
                        >
                            {{ use.pluginTitle }}（{{ use.range }}）
                        </a-tag>
                    </template>
                    <span v-else class="runtime-meta text-gray-500 dark:text-gray-400">
                        当前没有插件解析到此版本，可安全删除
                    </span>
                </div>
            </div>
        </div>

        <!-- 可安装 -->
        <div class="mt-6 flex items-center justify-between">
            <div class="text-[15px] font-semibold">可安装</div>
            <div class="runtime-meta text-gray-500 dark:text-gray-400">清单里有、本机还没装的版本</div>
        </div>
        <MEmpty
            v-if="!installable.length"
            :text="hasKnownRuntime ? '清单中的版本都已安装' : '暂无运行环境：插件需要时会在首次使用前征求同意再下载'"
        />
        <div
            v-for="task in installable"
            :key="task.key"
            :data-runtime="task.name"
            class="mt-3 rounded-lg border border-default px-4 py-3"
            :class="focusedName === task.name ? 'ring-2 ring-blue-400' : ''"
        >
            <div class="flex items-start justify-between gap-3">
                <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <span class="text-[14px] font-medium">{{ task.title }}</span>
                    <span class="text-[16px] font-semibold leading-none">v{{ task.version }}</span>
                    <span class="runtime-meta text-gray-500 dark:text-gray-400">
                        将尝试 {{ task.sourceCount }} 个下载源（官方直连 + 国内加速通道）
                    </span>
                </div>
                <a-button
                    class="flex-shrink-0"
                    type="primary"
                    :loading="!!installStates[task.key]"
                    :disabled="!!installStates[task.key]"
                    @click="doInstall(task)"
                >
                    安装
                </a-button>
            </div>
            <div v-if="installStates[task.key] && installOrigin[task.key] !== 'update'" class="mt-3">
                <a-progress :percent="installStates[task.key].percent / 100" :show-text="false" size="small" />
                <div class="runtime-meta mt-1 text-gray-500 dark:text-gray-400">
                    {{ installPhaseText(installStates[task.key]) }}
                    <span v-if="installStates[task.key].speed > 0">
                        · {{ formatSize(installStates[task.key].speed) }}/s
                    </span>
                    <span> · {{ installStates[task.key].percent }}%</span>
                </div>
            </div>
            <div v-if="installErrors[task.key]" class="mt-3">
                <a-alert type="error" :show-icon="true">
                    <div class="font-bold">
                        {{ installOrigin[task.key] === 'update' ? '更新失败，旧版本未受影响' : '安装失败' }}
                    </div>
                    <div class="runtime-meta mt-1 break-all">
                        {{
                            /源|通道|下载|校验/.test(installErrors[task.key])
                                ? '下面是从下载层带回来的尝试记录（试过的通道与各自原因）：'
                                : '错误详情：'
                        }}
                    </div>
                    <div class="runtime-meta mt-1 break-all">{{ installErrors[task.key] }}</div>
                    <div v-if="inUseHint(installErrors[task.key])" class="runtime-meta mt-1">
                        {{ inUseHint(installErrors[task.key]) }}
                    </div>
                </a-alert>
            </div>
        </div>

        <!-- 谁在依赖它 -->
        <div class="mt-6 flex items-center justify-between">
            <div class="text-[15px] font-semibold">插件依赖</div>
            <div class="runtime-meta text-gray-500 dark:text-gray-400">来自已装插件 config.json 里的 runtimes 声明</div>
        </div>
        <MEmpty v-if="!Object.keys(dependenciesByRuntime).length" text="还没有插件声明运行环境依赖" />
        <div
            v-for="(deps, runtimeName) in dependenciesByRuntime"
            :key="runtimeName"
            class="mt-3 rounded-lg border border-default px-4 py-3"
        >
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span class="text-[14px] font-medium">{{ runtimeTitle(String(runtimeName)) }}</span>
                <a-tag v-if="!installed.some((item) => item.name === runtimeName)" color="red">未安装</a-tag>
                <span class="runtime-meta text-gray-500 dark:text-gray-400">{{ deps.length }} 个插件依赖它</span>
            </div>
            <div v-for="dep in deps" :key="dep.pluginName" class="mt-2 flex items-center justify-between gap-3">
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                    <span class="runtime-body">{{ dep.pluginTitle }}</span>
                    <a-tag :color="dep.optional ? 'gray' : 'orange'">{{ dep.optional ? '可选' : '必需' }}</a-tag>
                    <a-tag>声明 {{ dep.range }}</a-tag>
                    <a-tag color="arcoblue">
                        解析到
                        {{
                            uses.find((use) => use.pluginName === dep.pluginName && use.runtimeName === dep.runtimeName)
                                ?.resolved || '无可用版本'
                        }}
                    </a-tag>
                    <a-tooltip v-if="dep.reason" :content="dep.reason" position="top">
                        <icon-info-circle class="text-gray-400" />
                    </a-tooltip>
                </div>
                <a-button type="text" class="flex-shrink-0" @click="doOpenPlugin(dep.pluginName)">打开插件</a-button>
            </div>
        </div>

        <SystemRuntimeRemoveDialog ref="removeDialog" @confirm="doRemove" />
    </div>
</template>

<style scoped lang="less">
/* 本页字号阶梯：正文 13px / 元信息 12px，行高统一 1.5 */
.runtime-body {
    font-size: 13px;
    line-height: 1.5;
}

.runtime-meta {
    font-size: 12px;
    line-height: 1.5;
}

/* 次要工具按钮（详情 / 复制路径 / 打开目录）：颜色跟主题变量走。
   Arco 的文本按钮色不随本项目 data-theme 切换，深色模式下会黑到看不见。 */
.arco-btn.runtime-quiet-btn {
    color: var(--color-text);
    opacity: 0.7;

    &:hover,
    &:focus-visible {
        opacity: 1;
    }
}

/* 图标按钮的键盘焦点环走主题色，深浅色都可见 */
.runtime-icon-btn:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 1px;
}
</style>
