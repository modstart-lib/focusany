<script setup lang="ts">
import { computed, ref } from 'vue'
import { RuntimeDependency, RuntimeInstalled, formatSize } from '../../../lib/runtime'
import type { RuntimeDeclarationUse } from '../../../lib/runtimeVersion'
import { listSeparator } from '../../../lang'

const emit = defineEmits<{
    (e: 'confirm', record: RuntimeInstalled): void
}>()

const visible = ref(false)
const record = ref<RuntimeInstalled | null>(null)
const displayTitle = ref('')
const releaseSize = ref(0)
const dependents = ref<RuntimeDependency[]>([])
const users = ref<RuntimeDeclarationUse[]>([])
const stage = ref<'confirm' | 'working' | 'done'>('confirm')
const removedDirs = ref<string[]>([])
const leftovers = ref<string[]>([])
const failure = ref('')

const requiredDependents = computed(() => dependents.value.filter((item) => !item.optional))
const optionalDependents = computed(() => dependents.value.filter((item) => item.optional))
const locked = computed(() => /RuntimeLocked|EBUSY|EPERM|EACCES|被占用/.test(failure.value))

/** Join plugin titles with the separator of the current language. */
const joinTitles = (list: RuntimeDependency[] | RuntimeDeclarationUse[]) =>
    list.map((item) => item.pluginTitle).join(listSeparator())

const show = (
    item: RuntimeInstalled,
    deps: RuntimeDependency[],
    extra?: { title?: string; size?: number; users?: RuntimeDeclarationUse[] },
) => {
    record.value = item
    displayTitle.value = extra?.title || item.name
    releaseSize.value = extra?.size || item.size || 0
    dependents.value = deps
    users.value = extra?.users || []
    stage.value = 'confirm'
    removedDirs.value = []
    leftovers.value = []
    failure.value = ''
    visible.value = true
}

const setWorking = () => {
    stage.value = 'working'
}

const setResult = (result: { removed: string[]; leftovers: string[]; failure?: string }) => {
    removedDirs.value = result.removed || []
    leftovers.value = result.leftovers || []
    failure.value = result.failure || ''
    stage.value = 'done'
}

const doConfirm = () => {
    if (!record.value) return
    emit('confirm', record.value)
}

defineExpose({ show, setWorking, setResult, visible })
</script>

<template>
    <a-modal
        v-model:visible="visible"
        width="min(580px, 92vw)"
        :footer="false"
        title-align="start"
        :mask-closable="false"
    >
        <template #title>
            <div class="font-bold">{{ $t('runtime.uninstallTitle') }}</div>
        </template>
        <div v-if="record" class="py-2">
            <div class="flex items-center flex-wrap gap-2">
                <span class="text-lg font-bold">{{ displayTitle }}</span>
                <span class="text-sm text-gray-500 dark:text-gray-400">{{ record.name }}</span>
                <a-tag color="arcoblue">v{{ record.version }}</a-tag>
                <a-tag>{{ record.platform }}-{{ record.arch }}</a-tag>
            </div>
            <div class="mt-4 rounded-lg bg-gray-100 dark:bg-gray-700 px-4 py-3">
                <div class="text-gray-600 dark:text-gray-300 text-sm">{{ $t('runtime.uninstallFreeSpace') }}</div>
                <div class="text-2xl font-bold mt-1">{{ formatSize(releaseSize) }}</div>
            </div>

            <div v-if="dependents.length" class="mt-4">
                <a-alert type="warning" :show-icon="true">
                    <div class="font-bold">{{ $t('runtime.dependentsTitle', { count: dependents.length }) }}</div>
                    <div v-if="users.length" class="mt-1 text-sm">
                        {{ $t('runtime.dependentsUsers', { users: joinTitles(users) }) }}
                        {{ $t('runtime.dependentsUsersNote') }}
                    </div>
                    <div v-else class="mt-1 text-sm">
                        {{ $t('runtime.dependentsOther', { users: joinTitles(dependents) }) }}
                    </div>
                    <div v-if="requiredDependents.length" class="mt-1 text-sm">
                        {{ $t('runtime.dependentsRequired', { users: joinTitles(requiredDependents) }) }}
                    </div>
                    <div v-else class="mt-1 text-sm">{{ $t('runtime.dependentsOptional') }}</div>
                </a-alert>
            </div>

            <div class="mt-4 text-xs text-gray-500 dark:text-gray-400 break-all">
                {{ $t('runtime.installPathWithValue', { path: record.root }) }}
            </div>

            <div v-if="stage === 'working'" class="mt-4 flex items-center text-gray-600 dark:text-gray-300">
                <a-spin :size="16" class="mr-2" />
                {{ $t('runtime.removingDir') }}
            </div>

            <div v-if="stage === 'done'" class="mt-4">
                <a-alert v-if="failure" type="error" :show-icon="true">
                    <div class="font-bold">{{ $t('runtime.uninstallFailed') }}</div>
                    <div class="mt-1 text-sm break-all">{{ failure }}</div>
                    <div v-if="locked" class="mt-1 text-sm">{{ $t('runtime.inUseHint') }}</div>
                </a-alert>
                <a-alert v-else-if="leftovers.length" type="error" :show-icon="true">
                    <div class="font-bold">{{ $t('runtime.leftoversTitle') }}</div>
                    <div class="mt-1 text-sm">{{ $t('runtime.leftoversDesc') }}</div>
                    <div v-for="item in leftovers" :key="item" class="text-xs mt-1 break-all">{{ item }}</div>
                </a-alert>
                <a-alert v-else type="success" :show-icon="true">
                    <div class="font-bold">{{ $t('runtime.uninstalledClean') }}</div>
                    <div v-for="item in removedDirs" :key="item" class="text-xs mt-1 break-all">{{ item }}</div>
                </a-alert>
            </div>
        </div>
        <div class="flex justify-end gap-2 mt-5">
            <a-button v-if="stage !== 'working'" @click="visible = false">
                {{ stage === 'done' ? $t('common.close') : $t('common.cancel') }}
            </a-button>
            <a-button v-if="stage === 'confirm'" type="primary" status="danger" @click="doConfirm">
                {{ $t('runtime.confirmUninstall') }}
            </a-button>
        </div>
    </a-modal>
</template>
