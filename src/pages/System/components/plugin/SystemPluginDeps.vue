<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { PluginRecord } from '../../../../types/Manager'
import { RuntimeInstalled, listInstalled } from '../../../../lib/runtime'
import { isVersionInRange } from '../../../../lib/runtimeVersion'
import { pluginPermissionReason, pluginPermissionTitle } from '../../pluginMeta'

const props = defineProps<{
    record: PluginRecord
    platform: 'win' | 'osx' | 'linux'
}>()

const emit = defineEmits<{
    (e: 'goRuntime', name: string): void
}>()

const installed = ref<RuntimeInstalled[]>([])

const declarations = computed(() =>
    (props.record.runtimes || []).filter((item) => !item.platform || item.platform.includes(props.platform)),
)

/** 声明是否已被某个已装版本满足；返回解析到的最高版本 */
const resolvedOf = (name: string, range?: string) => {
    const candidates = installed.value
        .filter((item) => item.name === name && isVersionInRange(item.version, range || '*'))
        .map((item) => item.version)
        .sort((a, b) => (a > b ? 1 : a < b ? -1 : 0))
    return candidates.length ? candidates[candidates.length - 1] : ''
}

const permissions = computed(() => props.record.permissions || [])

onMounted(async () => {
    try {
        installed.value = await listInstalled()
    } catch {
        // 运行环境清单读不到时按「未确认」展示，不影响其它信息
    }
})
</script>

<template>
    <div v-if="declarations.length || permissions.length" class="mt-4 flex flex-col gap-3">
        <div v-if="declarations.length" class="border border-default rounded-lg px-4 py-3">
            <div class="flex items-center justify-between">
                <div class="font-bold">{{ $t('plugin.runtimeDeps') }}</div>
                <div class="text-xs text-gray-500 dark:text-gray-400">
                    {{ $t('plugin.runtimeDepsDesc') }}
                </div>
            </div>
            <div v-for="dep in declarations" :key="dep.name" class="mt-2">
                <div class="flex items-center flex-wrap gap-2">
                    <span class="text-sm">{{ dep.title || dep.name }}</span>
                    <a-tag v-if="dep.optional" color="gray">{{ $t('runtime.optional') }}</a-tag>
                    <a-tag v-else color="orange">{{ $t('runtime.required') }}</a-tag>
                    <a-tag>{{ $t('plugin.requires', { range: dep.version || '*' }) }}</a-tag>
                    <a-tag v-if="resolvedOf(dep.name, dep.version)" color="green">
                        {{ $t('plugin.installedVersion', { version: resolvedOf(dep.name, dep.version) }) }}
                    </a-tag>
                    <a-tag v-else color="red">{{ $t('runtime.notInstalled') }}</a-tag>
                    <a-button
                        v-if="!resolvedOf(dep.name, dep.version)"
                        type="text"
                        @click="emit('goRuntime', dep.name)"
                    >
                        {{ $t('plugin.goInstall') }}
                    </a-button>
                    <a-button v-else type="text" @click="emit('goRuntime', dep.name)">{{ $t('common.view') }}</a-button>
                </div>
                <div v-if="dep.reason" class="text-xs text-gray-500 dark:text-gray-400 mt-1">{{ dep.reason }}</div>
            </div>
        </div>
        <div v-if="permissions.length" class="border border-default rounded-lg px-4 py-3">
            <div class="flex items-center justify-between">
                <div class="font-bold">{{ $t('plugin.permissions') }}</div>
                <div class="text-xs text-gray-500 dark:text-gray-400">
                    {{ $t('plugin.permissionsDesc') }}
                </div>
            </div>
            <div v-for="permission in permissions" :key="permission" class="mt-2">
                <div class="flex items-center flex-wrap gap-2">
                    <span class="text-sm">{{ pluginPermissionTitle(permission) }}</span>
                    <a-tag>{{ permission }}</a-tag>
                </div>
                <div class="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {{ pluginPermissionReason(permission) }}
                </div>
            </div>
        </div>
    </div>
</template>
