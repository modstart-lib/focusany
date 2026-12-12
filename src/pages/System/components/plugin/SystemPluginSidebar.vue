<script setup lang="ts">
import { computed } from 'vue'
import { PluginRecord } from '../../../../types/Manager'
import MEmpty from '../../../../components/common/MEmpty.vue'
import { PLUGIN_SORT_OPTIONS, PLUGIN_SOURCE_FILTERS } from '../../pluginMeta'
import SystemPluginListItem from './SystemPluginListItem.vue'

const props = defineProps<{
    records: PluginRecord[]
    currentName: string
    filterSource: string
    sortMode: string
    devCount: number
    devExpanded: boolean
    keyword: string
    totalCount: number
}>()

const emit = defineEmits<{
    (e: 'select', name: string): void
    (e: 'update:filterSource', value: string): void
    (e: 'update:sortMode', value: string): void
    (e: 'toggleDev'): void
    (e: 'installZip'): void
    (e: 'installFolder'): void
    (e: 'installConfig'): void
    (e: 'market'): void
    (e: 'cleanData'): void
}>()

const devHiddenHint = computed(() => {
    if (props.devExpanded) return ''
    return `开发目录 ${props.devCount} 个默认折叠`
})
</script>

<template>
    <div class="w-72 flex-shrink-0 border-r border-default h-full flex flex-col relative select-none">
        <div class="p-2 pb-2 flex items-center gap-1">
            <a-select
                :model-value="filterSource"
                class="flex-grow min-w-0"
                size="small"
                @change="(value: any) => emit('update:filterSource', String(value))"
            >
                <a-option v-for="item in PLUGIN_SOURCE_FILTERS" :key="item.key" :value="item.key">
                    {{ item.label }}
                </a-option>
            </a-select>
            <a-tooltip content="排序方式">
                <a-select
                    :model-value="sortMode"
                    class="w-32"
                    size="small"
                    @change="(value: any) => emit('update:sortMode', String(value))"
                >
                    <a-option v-for="item in PLUGIN_SORT_OPTIONS" :key="item.key" :value="item.key">
                        {{ item.label }}
                    </a-option>
                </a-select>
            </a-tooltip>
            <a-dropdown>
                <a-button size="small" title="更多安装方式">
                    <template #icon><icon-more /></template>
                </a-button>
                <template #content>
                    <a-doption @click="emit('installZip')">选择 ZIP（可多选）</a-doption>
                    <a-doption @click="emit('installFolder')">选择文件夹（安装其中所有 ZIP）</a-doption>
                    <a-doption @click="emit('installConfig')">选择 config.json（开发目录）</a-doption>
                </template>
            </a-dropdown>
        </div>
        <div class="px-3 pb-1 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between">
            <span>共 {{ totalCount }} 个插件</span>
            <span v-if="keyword" class="text-primary">搜索结果 {{ records.length }} 个</span>
        </div>
        <div class="flex-grow overflow-y-auto px-1 pb-2">
            <m-empty v-if="!records.length" :text="keyword ? $t('plugin.notFound') : '这个来源下还没有插件'" />
            <SystemPluginListItem
                v-for="r in records"
                :key="r.name"
                :record="r"
                :active="currentName === r.name"
                @click="emit('select', r.name)"
            />
            <div
                v-if="devCount && !devExpanded && !keyword && filterSource !== 'dir'"
                class="mt-1 px-2 py-1.5 rounded-lg cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between"
                @click="emit('toggleDev')"
            >
                <span>开发目录（{{ devCount }} 个，默认折叠）</span>
                <icon-down />
            </div>
            <div
                v-else-if="devCount && devExpanded && !keyword && filterSource !== 'dir'"
                class="mt-1 px-2 py-1.5 rounded-lg cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between"
                @click="emit('toggleDev')"
            >
                <span>开发目录（{{ devCount }} 个）</span>
                <icon-up />
            </div>
            <div v-if="devHiddenHint && keyword" class="px-2 text-xs text-gray-400">{{ devHiddenHint }}</div>
        </div>
        <div class="border-t border-solid border-default p-2 flex flex-col gap-2">
            <a-button long @click="emit('cleanData')">
                <template #icon><icon-delete /></template>
                清理插件数据
            </a-button>
            <div class="flex items-center gap-2">
                <a-button type="primary" long class="flex-1 min-w-0" @click="emit('installZip')">
                    <template #icon><icon-upload /></template>
                    安装插件
                </a-button>
                <a-button long class="flex-1 min-w-0" @click="emit('market')">
                    <template #icon><icon-apps /></template>
                    {{ $t('plugin.market') }}
                </a-button>
            </div>
        </div>
    </div>
</template>
