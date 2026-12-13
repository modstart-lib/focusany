<script setup lang="ts">
import { computed, ref } from 'vue'
import { describePluginError } from '../../pluginMeta'
import { t } from '../../../../lang'

type InstallItem = {
    id: number
    file: string
    fileName: string
    title: string
    name: string
    version: string
    existingVersion: string | null
    action: 'install' | 'upgrade' | 'blocked'
    blockReason: string
    status: 'inspecting' | 'pending' | 'running' | 'success' | 'failed'
    error: string
    elapsed: number
    startedAt: number
    result: any
}

const emit = defineEmits<{
    (e: 'installed', name: string): void
    (e: 'finished'): void
}>()

const visible = ref(false)
const items = ref<InstallItem[]>([])
const running = ref(false)
const stage = ref<'confirm' | 'running' | 'done'>('confirm')
let timer: number | null = null
let seq = 0

const total = computed(() => items.value.length)
const doneCount = computed(
    () =>
        items.value.filter((item) => item.status === 'success' || item.status === 'failed' || item.action === 'blocked')
            .length,
)
const successCount = computed(() => items.value.filter((item) => item.status === 'success').length)
const failedCount = computed(() => items.value.filter((item) => item.status === 'failed').length)
const upgradeCount = computed(() => items.value.filter((item) => item.action === 'upgrade').length)

/** 覆盖升级的展示文案：版本相同说明是重新安装同一个包 */
const upgradeLabel = (item: InstallItem) =>
    item.existingVersion && item.existingVersion !== item.version
        ? t('plugin.upgradeFromTo', { from: item.existingVersion, to: item.version })
        : t('plugin.overwriteSameVersion', { version: item.version })
const percent = computed(() => (total.value ? Math.round((doneCount.value / total.value) * 100) : 0))
const allInspected = computed(() => items.value.every((item) => item.status !== 'inspecting'))
const canStart = computed(
    () =>
        allInspected.value &&
        !running.value &&
        items.value.some((item) => item.status === 'pending' || item.status === 'failed'),
)

const fileNameOf = (file: string) =>
    file
        .replace(/[\\/]+$/, '')
        .split(/[\\/]/)
        .pop() || file

const resetItem = (file: string): InstallItem => ({
    id: ++seq,
    file,
    fileName: fileNameOf(file),
    title: fileNameOf(file),
    name: '',
    version: '',
    existingVersion: null,
    action: 'install',
    blockReason: '',
    status: 'inspecting',
    error: '',
    elapsed: 0,
    startedAt: 0,
    result: null,
})

const stopTimer = () => {
    if (timer !== null) {
        window.clearInterval(timer)
        timer = null
    }
}

const startTimer = () => {
    stopTimer()
    timer = window.setInterval(() => {
        const runningItems = items.value.filter((item) => item.status === 'running')
        if (!runningItems.length) return
        items.value = items.value.map((item) =>
            item.status === 'running' ? { ...item, elapsed: Date.now() - item.startedAt } : item,
        )
    }, 500)
}

const doInspectAll = async () => {
    await Promise.all(
        items.value.map(async (item) => {
            try {
                const info = await window.$mapi.manager.inspectPluginPackage(item.file)
                const existingVersion = info.existing?.version || null
                const update = (patch: Partial<InstallItem>) => {
                    items.value = items.value.map((ent) => (ent.id === item.id ? { ...ent, ...patch } : ent))
                }
                if (info.upgradeBlocked === 'dir') {
                    update({
                        title: info.title,
                        name: info.name,
                        version: info.version,
                        existingVersion,
                        action: 'blocked',
                        blockReason: t('plugin.blockedFromDevDir'),
                        status: 'pending',
                    })
                    return
                }
                update({
                    title: info.title,
                    name: info.name,
                    version: info.version,
                    existingVersion,
                    action: existingVersion ? 'upgrade' : 'install',
                    status: 'pending',
                })
            } catch (e) {
                items.value = items.value.map((ent) =>
                    ent.id === item.id
                        ? {
                              ...ent,
                              status: 'failed',
                              error: describePluginError(e),
                          }
                        : ent,
                )
            }
        }),
    )
}

const show = async (files: string[]) => {
    stopTimer()
    visible.value = true
    stage.value = 'confirm'
    running.value = false
    items.value = files.map(resetItem)
    await doInspectAll()
}

const doInstallOne = async (item: InstallItem): Promise<void> => {
    const update = (patch: Partial<InstallItem>) => {
        items.value = items.value.map((ent) => (ent.id === item.id ? { ...ent, ...patch } : ent))
    }
    update({ status: 'running', error: '', startedAt: Date.now(), elapsed: 0 })
    try {
        const result = await window.$mapi.manager.installPlugin(item.file, { upgrade: true })
        update({ status: 'success', result, version: result?.version || item.version })
        emit('installed', result?.name || item.name)
    } catch (e) {
        update({ status: 'failed', error: describePluginError(e) })
    }
}

const doStart = async (only?: InstallItem[]) => {
    if (running.value) return
    const queue = (only || items.value).filter((item) => item.action !== 'blocked')
    if (!queue.length) return
    running.value = true
    stage.value = 'running'
    startTimer()
    for (const item of queue) {
        if (item.status === 'success') continue
        await doInstallOne(item)
    }
    stopTimer()
    running.value = false
    stage.value = 'done'
}

const doRetry = async (item: InstallItem) => {
    if (running.value) return
    running.value = true
    stage.value = 'running'
    startTimer()
    await doInstallOne(item)
    stopTimer()
    running.value = false
    stage.value = 'done'
}

const doClose = () => {
    if (running.value) return
    visible.value = false
    stopTimer()
    emit('finished')
}

/** 测试 / 程序化关闭（不通知父组件刷新） */
const close = () => {
    if (running.value) return
    visible.value = false
    stopTimer()
}

const statusText = (item: InstallItem) => {
    if (item.action === 'blocked') return t('plugin.statusSkipped')
    switch (item.status) {
        case 'inspecting':
            return t('plugin.statusInspecting')
        case 'pending':
            return item.action === 'upgrade' ? t('plugin.statusPendingUpgrade') : t('plugin.statusPendingInstall')
        case 'running':
            return item.action === 'upgrade' ? t('plugin.statusUpgrading') : t('plugin.statusInstalling')
        case 'success':
            return item.action === 'upgrade' ? t('plugin.statusUpgraded') : t('plugin.statusInstalled')
        case 'failed':
            return t('plugin.statusFailed')
        default:
            return ''
    }
}

const statusColor = (item: InstallItem) => {
    if (item.action === 'blocked') return 'gray'
    if (item.status === 'success') return 'green'
    if (item.status === 'failed') return 'red'
    if (item.status === 'running') return 'arcoblue'
    return 'gray'
}

defineExpose({ show, doStart, close, visible, stage, items })
</script>

<template>
    <a-modal
        v-model:visible="visible"
        width="min(760px, 95vw)"
        :footer="false"
        title-align="start"
        :mask-closable="false"
        :closable="!running"
    >
        <template #title>
            <div class="font-bold">
                {{ $t('plugin.installTitle') }}
                <span class="text-xs font-normal text-gray-500 dark:text-gray-400 ml-2">
                    {{ $t('plugin.packageProgress', { total, done: doneCount }) }}
                </span>
            </div>
        </template>
        <div class="py-2">
            <a-progress :percent="percent / 100" :show-text="false" />
            <div class="mt-1 text-xs text-gray-500 dark:text-gray-400 flex items-center flex-wrap gap-3">
                <span>{{ $t('plugin.overallProgress', { done: doneCount, total, percent }) }}</span>
                <span v-if="successCount">{{ $t('plugin.successCount', { count: successCount }) }}</span>
                <span v-if="failedCount" class="text-red-500">{{
                    $t('plugin.failedCount', { count: failedCount })
                }}</span>
                <span v-if="upgradeCount">{{ $t('plugin.upgradeCountHint', { count: upgradeCount }) }}</span>
            </div>

            <div class="mt-3 max-h-96 overflow-y-auto">
                <div v-for="item in items" :key="item.id" class="border border-default rounded-lg px-3 py-2 mb-2">
                    <div class="flex items-center justify-between gap-2">
                        <div class="flex-grow w-0">
                            <div class="flex items-center flex-wrap gap-2">
                                <span class="truncate">{{ item.title }}</span>
                                <span v-if="item.version" class="text-xs text-gray-500 dark:text-gray-400">
                                    v{{ item.version }}
                                </span>
                                <a-tag v-if="item.action === 'upgrade'" color="orange">{{ upgradeLabel(item) }}</a-tag>
                                <a-tag v-else-if="item.action === 'install'" color="arcoblue">{{
                                    $t('plugin.newInstall')
                                }}</a-tag>
                            </div>
                            <div class="text-xs text-gray-500 dark:text-gray-400 truncate">{{ item.file }}</div>
                        </div>
                        <div class="flex items-center gap-2 flex-shrink-0">
                            <a-tag :color="statusColor(item)">{{ statusText(item) }}</a-tag>
                            <a-button v-if="item.status === 'failed' && !running" type="primary" @click="doRetry(item)">
                                {{ $t('plugin.retry') }}
                            </a-button>
                        </div>
                    </div>
                    <div v-if="item.status === 'running'" class="mt-2">
                        <a-progress :percent="0.5" :show-text="false" status="normal" />
                        <div class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                            {{ $t('plugin.elapsedExtracting', { seconds: (item.elapsed / 1000).toFixed(1) }) }}
                        </div>
                    </div>
                    <div v-if="item.error" class="mt-1 text-xs text-red-500 break-all">{{ item.error }}</div>
                    <div v-if="item.action === 'blocked'" class="mt-1 text-xs text-gray-500 break-all">
                        {{ item.blockReason }}
                    </div>
                </div>
            </div>

            <a-alert v-if="stage === 'done'" class="mt-1" :type="failedCount ? 'warning' : 'success'" :show-icon="true">
                <div class="font-bold">
                    {{ $t('plugin.finishedSuccess', { count: successCount })
                    }}<span v-if="failedCount">{{ $t('plugin.finishedFailed', { count: failedCount }) }}</span>
                    <span v-if="upgradeCount">{{ $t('plugin.finishedUpgraded', { count: upgradeCount }) }}</span>
                </div>
                <div class="mt-1 text-xs">
                    {{ $t('plugin.upgradeHint') }}
                </div>
            </a-alert>
        </div>
        <div class="flex justify-end gap-2 mt-4">
            <a-button @click="doClose">{{ stage === 'done' ? $t('plugin.done') : $t('common.cancel') }}</a-button>
            <a-button v-if="canStart" type="primary" :loading="running" @click="doStart()">
                {{ $t('plugin.startInstall', { count: total }) }}
            </a-button>
        </div>
    </a-modal>
</template>
