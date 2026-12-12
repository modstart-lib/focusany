<script setup lang="ts">
import { ref } from 'vue'
import { Dialog } from '../../../../lib/dialog'
import { formatSizeText } from '../../pluginMeta'

type DataRow = {
    name: string
    dir: string
    dirExists: boolean
    dirSize: number
    docCount: number
    storageKeys: number
    installed: boolean
}

const visible = ref(false)
const loading = ref(false)
const rows = ref<DataRow[]>([])
const working = ref('')
const lastResult = ref<{ name: string; removed: string[]; docsRemoved: number; leftovers: string[] } | null>(null)

const doLoad = async () => {
    loading.value = true
    try {
        rows.value = await window.$mapi.manager.listPluginData()
    } catch (e: any) {
        Dialog.tipError(`读取插件数据失败：${e?.message || e}`)
    } finally {
        loading.value = false
    }
}

const show = async () => {
    visible.value = true
    lastResult.value = null
    await doLoad()
}

const doClean = async (row: DataRow) => {
    try {
        await Dialog.confirm(
            `将删除「${row.name}」的数据目录与存储键（${formatSizeText(row.dirSize)}），插件本身不受影响。删除后无法恢复，确定继续？`,
            '清理插件数据',
        )
    } catch {
        return
    }
    working.value = row.name
    try {
        const res = await window.$mapi.manager.cleanPluginData(row.name)
        lastResult.value = {
            name: row.name,
            removed: res.removed || [],
            docsRemoved: res.docsRemoved || 0,
            leftovers: res.leftovers || [],
        }
        await doLoad()
    } catch (e: any) {
        Dialog.tipError(`清理失败：${e?.message || e}`)
    } finally {
        working.value = ''
    }
}

defineExpose({ show, visible })
</script>

<template>
    <a-modal v-model:visible="visible" width="min(700px, 95vw)" :footer="false" title-align="start">
        <template #title>
            <div class="font-bold">清理插件数据</div>
        </template>
        <div class="py-2">
            <div class="text-xs text-gray-500 dark:text-gray-400">
                插件卸载时默认保留自己的数据（目录与存储键），这里可以统一收拾残留。只删数据，不动已安装的插件。
            </div>
            <a-alert v-if="lastResult" class="mt-3" type="success" :show-icon="true">
                <div class="font-bold">已清理「{{ lastResult.name }}」</div>
                <div v-for="path in lastResult.removed" :key="path" class="text-xs font-mono break-all">
                    {{ path }}
                </div>
                <div v-if="lastResult.docsRemoved" class="text-xs">
                    删除了 {{ lastResult.docsRemoved }} 条数据库记录
                </div>
                <div v-if="lastResult.leftovers.length" class="text-xs text-red-500">
                    仍有内容没删掉（可能正被占用）：{{ lastResult.leftovers.join('、') }}
                </div>
            </a-alert>
            <div class="mt-3 max-h-96 overflow-y-auto">
                <a-spin v-if="loading" />
                <div v-else-if="!rows.length" class="text-sm text-gray-500 dark:text-gray-400 py-6 text-center">
                    没有找到插件数据残留
                </div>
                <div
                    v-for="row in rows"
                    :key="row.name"
                    class="border border-default rounded-lg px-3 py-2 mb-2 flex items-center justify-between gap-2"
                >
                    <div class="flex-grow w-0">
                        <div class="flex items-center gap-2 flex-wrap">
                            <span>{{ row.name }}</span>
                            <a-tag :color="row.installed ? 'arcoblue' : 'gray'">
                                {{ row.installed ? '已安装' : '插件已卸载' }}
                            </a-tag>
                            <span class="text-xs text-gray-500 dark:text-gray-400">
                                {{ formatSizeText(row.dirSize) }}
                                <span v-if="row.storageKeys"> · {{ row.storageKeys }} 个存储键</span>
                            </span>
                        </div>
                        <div class="text-xs text-gray-500 dark:text-gray-400 font-mono break-all">
                            {{ row.dirExists ? row.dir : '仅存储键' }}
                        </div>
                    </div>
                    <a-button status="danger" :loading="working === row.name" @click="doClean(row)">清理</a-button>
                </div>
            </div>
        </div>
        <div class="flex justify-end gap-2 mt-4">
            <a-button @click="visible = false">关闭</a-button>
        </div>
    </a-modal>
</template>
