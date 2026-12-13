<script setup lang="ts">
import { computed } from 'vue'
import { PluginRecord } from '../../../../types/Manager'
import MEmpty from '../../../../components/common/MEmpty.vue'
import { pluginSortOptions, pluginSourceFilters } from '../../pluginMeta'
import { t } from '../../../../lang'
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
    return t('plugin.devFolderCollapsed', { count: props.devCount })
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
                <a-option v-for="item in pluginSourceFilters()" :key="item.key" :value="item.key">
                    {{ item.label }}
                </a-option>
            </a-select>
            <a-tooltip :content="$t('plugin.sortBy')">
                <a-select
                    :model-value="sortMode"
                    class="w-36"
                    size="small"
                    @change="(value: any) => emit('update:sortMode', String(value))"
                >
                    <a-option v-for="item in pluginSortOptions()" :key="item.key" :value="item.key">
                        {{ item.label }}
                    </a-option>
                </a-select>
            </a-tooltip>
            <a-dropdown>
                <a-button size="small" :title="$t('plugin.moreInstallWays')">
                    <template #icon><icon-more /></template>
                </a-button>
                <template #content>
                    <a-doption @click="emit('installZip')">{{ $t('plugin.selectZipMulti') }}</a-doption>
                    <a-doption @click="emit('installFolder')">{{ $t('plugin.selectFolderZip') }}</a-doption>
                    <a-doption @click="emit('installConfig')">{{ $t('plugin.selectDevConfig') }}</a-doption>
                </template>
            </a-dropdown>
        </div>
        <div class="px-3 pb-1 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between">
            <span>{{ $t('plugin.totalPlugins', { count: totalCount }) }}</span>
            <span v-if="keyword" class="text-primary">{{ $t('plugin.searchResults', { count: records.length }) }}</span>
        </div>
        <div class="flex-grow overflow-y-auto px-1 pb-2">
            <m-empty v-if="!records.length" :text="keyword ? $t('plugin.notFound') : $t('plugin.emptySource')" />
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
                <span>{{ $t('plugin.devFolderCountCollapsed', { count: devCount }) }}</span>
                <icon-down />
            </div>
            <div
                v-else-if="devCount && devExpanded && !keyword && filterSource !== 'dir'"
                class="mt-1 px-2 py-1.5 rounded-lg cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-600 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between"
                @click="emit('toggleDev')"
            >
                <span>{{ $t('plugin.devFolderCount', { count: devCount }) }}</span>
                <icon-up />
            </div>
            <div v-if="devHiddenHint && keyword" class="px-2 text-xs text-gray-400">{{ devHiddenHint }}</div>
        </div>
        <div class="border-t border-solid border-default p-2 flex flex-col gap-2">
            <a-button long @click="emit('cleanData')">
                <template #icon><icon-delete /></template>
                {{ $t('plugin.cleanData') }}
            </a-button>
            <div class="flex items-center gap-2">
                <a-button type="primary" long class="flex-1 min-w-0" @click="emit('installZip')">
                    <template #icon><icon-upload /></template>
                    {{ $t('plugin.installShort') }}
                </a-button>
                <a-button long class="flex-1 min-w-0" @click="emit('market')">
                    <template #icon><icon-apps /></template>
                    {{ $t('plugin.marketShort') }}
                </a-button>
            </div>
        </div>
    </div>
</template>
