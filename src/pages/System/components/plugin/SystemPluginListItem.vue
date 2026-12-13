<script setup lang="ts">
import { computed } from 'vue'
import { PluginRecord } from '../../../../types/Manager'
import { pluginSourceOf } from '../../pluginMeta'

const props = defineProps<{
    record: PluginRecord
    active: boolean
}>()

const source = computed(() => pluginSourceOf(props.record))
const disabled = computed(() => props.record.enabled === false)
</script>

<template>
    <div
        :data-plugin-name="record.name"
        class="flex items-center rounded-lg cursor-pointer select-none px-2 py-1.5 hover:bg-gray-100 dark:hover:bg-gray-600"
        :class="active ? 'bg-gray-200 dark:bg-gray-700 text-primary' : disabled ? 'opacity-60' : ''"
    >
        <div class="w-7 h-7 rounded-lg mr-2 flex-shrink-0 flex items-center justify-center">
            <img
                :src="record.logo"
                class="max-w-7 max-h-7"
                :class="record.type === 'system' ? 'dark:invert' : 'plugin-logo-filter'"
            />
        </div>
        <div class="flex-grow w-0">
            <div class="truncate leading-5">{{ record.title }}</div>
            <div class="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400 leading-4">
                <span class="truncate">v{{ record.version }}</span>
                <span class="text-gray-300 dark:text-gray-600">·</span>
                <span class="truncate">{{ source.label }}</span>
            </div>
        </div>
        <a-tag v-if="disabled" color="gray" class="ml-1 flex-shrink-0">{{ $t('plugin.stopped') }}</a-tag>
        <a-tag v-else-if="source.key === 'dir'" color="orange" class="ml-1 flex-shrink-0">DEV</a-tag>
        <a-tag v-else-if="source.key === 'zip'" color="green" class="ml-1 flex-shrink-0">ZIP</a-tag>
    </div>
</template>
