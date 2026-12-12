<script setup lang="ts">
import { computed, ref } from 'vue'
import { PluginRecord } from '../../../../types/Manager'
import { describePluginError, formatInstalledAt, formatSizeText, pluginSourceOf } from '../../pluginMeta'

type DataInfo = {
    dir: string
    dirExists: boolean
    dirSize: number
    storageKeys: number
    docCount: number
}

const emit = defineEmits<{
    (e: 'done'): void
}>()

const visible = ref(false)
const record = ref<PluginRecord | null>(null)
const data = ref<DataInfo | null>(null)
const deleteData = ref(false)
const stage = ref<'confirm' | 'working' | 'done'>('confirm')
const result = ref<any>(null)
const failure = ref('')

const source = computed(() => (record.value ? pluginSourceOf(record.value) : null))
const dataSummary = computed(() => {
    if (!data.value) return ''
    const parts: string[] = []
    if (data.value.dirExists) parts.push(`数据目录 ${formatSizeText(data.value.dirSize)}`)
    if (data.value.storageKeys) parts.push(`${data.value.storageKeys} 个存储键`)
    if (data.value.docCount > data.value.storageKeys) {
        parts.push(`另有 ${data.value.docCount - data.value.storageKeys} 条插件数据库记录`)
    }
    return parts.length ? parts.join(' · ') : '没有检测到插件数据'
})

const show = async (plugin: PluginRecord) => {
    record.value = plugin
    deleteData.value = false
    stage.value = 'confirm'
    result.value = null
    failure.value = ''
    data.value = null
    visible.value = true
    try {
        data.value = await window.$mapi.manager.pluginDataInfo(plugin.name)
    } catch {
        data.value = null
    }
}

const doConfirm = async () => {
    if (!record.value) return
    stage.value = 'working'
    try {
        const res = await window.$mapi.manager.uninstallPlugin(record.value.name, { deleteData: deleteData.value })
        result.value = res
        stage.value = 'done'
        emit('done')
    } catch (e) {
        failure.value = describePluginError(e)
        stage.value = 'done'
    }
}

const close = () => {
    if (stage.value === 'working') return
    visible.value = false
}

defineExpose({ show, close, visible, stage })
</script>

<template>
    <a-modal
        v-model:visible="visible"
        width="min(640px, 94vw)"
        :footer="false"
        title-align="start"
        :mask-closable="false"
        :closable="stage !== 'working'"
    >
        <template #title>
            <div class="font-bold">卸载插件</div>
        </template>
        <div v-if="record" class="py-2">
            <div class="flex items-center flex-wrap gap-2">
                <span class="text-lg font-bold">{{ record.title }}</span>
                <span class="text-xs text-gray-500 dark:text-gray-400">{{ record.name }}</span>
                <a-tag color="arcoblue">v{{ record.version }}</a-tag>
                <a-tag v-if="source" :color="source.color">来源：{{ source.label }}</a-tag>
            </div>
            <div class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                安装于 {{ formatInstalledAt(record.installedAt) }}
                <span v-if="record.runtime?.root"> · 安装目录 {{ record.runtime.root }}</span>
            </div>

            <div class="mt-4 border border-default rounded-lg px-4 py-3">
                <div class="flex items-center justify-between flex-wrap gap-2">
                    <div>
                        <div class="font-bold">插件数据</div>
                        <div class="text-xs text-gray-500 dark:text-gray-400 mt-1">{{ dataSummary }}</div>
                    </div>
                    <a-checkbox v-model="deleteData" :disabled="stage !== 'confirm'"> 同时删除插件数据 </a-checkbox>
                </div>
                <div class="mt-3 text-xs text-gray-500 dark:text-gray-400 leading-5">
                    默认<b>保留</b>插件数据（<span class="font-mono break-all">{{
                        data?.dir || 'plugin-data/' + record.name
                    }}</span>
                    与插件自己的存储键），重新安装后设置和历史都还在；勾选后一并删除，下面会列出删掉的路径。
                </div>
            </div>

            <div v-if="stage === 'working'" class="mt-4 flex items-center text-gray-600 dark:text-gray-300">
                <a-spin :size="16" class="mr-2" />
                正在卸载…
            </div>

            <div v-if="stage === 'done'">
                <a-alert v-if="failure" class="mt-4" type="error" :show-icon="true">
                    <div class="font-bold">卸载失败，插件仍然可用</div>
                    <div class="mt-1 text-sm break-all">{{ failure }}</div>
                </a-alert>
                <div v-else-if="result" class="mt-4">
                    <a-alert type="success" :show-icon="true">
                        <div class="font-bold">已卸载「{{ record.title }}」</div>
                        <div v-if="result.removed?.length" class="mt-1 text-xs">
                            已删除：
                            <div v-for="path in result.removed" :key="path" class="font-mono break-all">{{ path }}</div>
                        </div>
                        <div v-if="!deleteData && result.data?.dirExists" class="mt-1 text-xs">
                            保留了数据：<span class="font-mono break-all">{{ result.data.dir }}</span>
                            <span v-if="result.data.storageKeys"> · {{ result.data.storageKeys }} 个存储键</span>
                            （之后可在「清理插件数据」里收拾）
                        </div>
                        <div v-if="result.kept?.length" class="mt-1 text-xs">
                            保留未动：
                            <div v-for="path in result.kept" :key="path" class="font-mono break-all">{{ path }}</div>
                        </div>
                    </a-alert>
                </div>
            </div>
        </div>
        <div class="flex justify-end gap-2 mt-5">
            <a-button v-if="stage !== 'working'" @click="visible = false">
                {{ stage === 'done' ? '关闭' : '取消' }}
            </a-button>
            <a-button v-if="stage === 'confirm'" type="primary" status="danger" @click="doConfirm"> 确认卸载 </a-button>
        </div>
    </a-modal>
</template>
