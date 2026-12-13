<script setup lang="ts">
import { computed, ref } from 'vue'
import { PluginRecord } from '../../../../types/Manager'
import { describePluginError, formatInstalledAt, formatSizeText, pluginSourceOf } from '../../pluginMeta'
import { t } from '../../../../lang'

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
    if (data.value.dirExists) parts.push(t('plugin.dataDir', { size: formatSizeText(data.value.dirSize) }))
    if (data.value.storageKeys) parts.push(t('plugin.storageKeys', { count: data.value.storageKeys }))
    if (data.value.docCount > data.value.storageKeys) {
        parts.push(t('plugin.extraRecords', { count: data.value.docCount - data.value.storageKeys }))
    }
    return parts.length ? parts.join(' · ') : t('plugin.noDataDetected')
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
            <div class="font-bold">{{ $t('plugin.uninstallTitle') }}</div>
        </template>
        <div v-if="record" class="py-2">
            <div class="flex items-center flex-wrap gap-2">
                <span class="text-lg font-bold">{{ record.title }}</span>
                <span class="text-xs text-gray-500 dark:text-gray-400">{{ record.name }}</span>
                <a-tag color="arcoblue">v{{ record.version }}</a-tag>
                <a-tag v-if="source" :color="source.color">{{ $t('plugin.source', { source: source.label }) }}</a-tag>
            </div>
            <div class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {{ $t('plugin.installedAt', { time: formatInstalledAt(record.installedAt) }) }}
                <span v-if="record.runtime?.root"> · {{ $t('plugin.installDir', { path: record.runtime.root }) }}</span>
            </div>

            <div class="mt-4 border border-default rounded-lg px-4 py-3">
                <div class="flex items-center justify-between flex-wrap gap-2">
                    <div>
                        <div class="font-bold">{{ $t('plugin.dataTitle') }}</div>
                        <div class="text-xs text-gray-500 dark:text-gray-400 mt-1">{{ dataSummary }}</div>
                    </div>
                    <a-checkbox v-model="deleteData" :disabled="stage !== 'confirm'">
                        {{ $t('plugin.deleteDataToo') }}
                    </a-checkbox>
                </div>
                <i18n-t
                    keypath="plugin.dataKeepHint"
                    scope="global"
                    tag="div"
                    class="mt-3 text-xs text-gray-500 dark:text-gray-400 leading-5"
                >
                    <template #keep>
                        <b>{{ $t('plugin.keep') }}</b>
                    </template>
                    <template #path>
                        <span class="font-mono break-all">{{ data?.dir || 'plugin-data/' + record.name }}</span>
                    </template>
                </i18n-t>
            </div>

            <div v-if="stage === 'working'" class="mt-4 flex items-center text-gray-600 dark:text-gray-300">
                <a-spin :size="16" class="mr-2" />
                {{ $t('plugin.uninstalling') }}
            </div>

            <div v-if="stage === 'done'">
                <a-alert v-if="failure" class="mt-4" type="error" :show-icon="true">
                    <div class="font-bold">{{ $t('plugin.uninstallFailedStillUsable') }}</div>
                    <div class="mt-1 text-sm break-all">{{ failure }}</div>
                </a-alert>
                <div v-else-if="result" class="mt-4">
                    <a-alert type="success" :show-icon="true">
                        <div class="font-bold">{{ $t('plugin.uninstalledTitle', { title: record.title }) }}</div>
                        <div v-if="result.removed?.length" class="mt-1 text-xs">
                            {{ $t('plugin.deletedPaths') }}
                            <div v-for="path in result.removed" :key="path" class="font-mono break-all">{{ path }}</div>
                        </div>
                        <div v-if="!deleteData && result.data?.dirExists" class="mt-1 text-xs">
                            {{ $t('plugin.keptData') }}<span class="font-mono break-all">{{ result.data.dir }}</span>
                            <span v-if="result.data.storageKeys">
                                · {{ $t('plugin.storageKeys', { count: result.data.storageKeys }) }}</span
                            >
                            {{ $t('plugin.keptDataNote') }}
                        </div>
                        <div v-if="result.kept?.length" class="mt-1 text-xs">
                            {{ $t('plugin.keptUntouched') }}
                            <div v-for="path in result.kept" :key="path" class="font-mono break-all">{{ path }}</div>
                        </div>
                    </a-alert>
                </div>
            </div>
        </div>
        <div class="flex justify-end gap-2 mt-5">
            <a-button v-if="stage !== 'working'" @click="visible = false">
                {{ stage === 'done' ? $t('common.close') : $t('common.cancel') }}
            </a-button>
            <a-button v-if="stage === 'confirm'" type="primary" status="danger" @click="doConfirm">
                {{ $t('plugin.confirmUninstall') }}
            </a-button>
        </div>
    </a-modal>
</template>
