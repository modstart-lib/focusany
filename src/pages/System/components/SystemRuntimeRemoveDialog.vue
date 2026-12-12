<script setup lang="ts">
import { computed, ref } from 'vue'
import { RuntimeDependency, RuntimeInstalled, formatSize } from '../../../lib/runtime'
import type { RuntimeDeclarationUse } from '../../../lib/runtimeVersion'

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

const show = (
    item: RuntimeInstalled,
    deps: RuntimeDependency[],
    extra?: {title?: string; size?: number; users?: RuntimeDeclarationUse[]},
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

const setResult = (result: {removed: string[]; leftovers: string[]; failure?: string}) => {
    removedDirs.value = result.removed || []
    leftovers.value = result.leftovers || []
    failure.value = result.failure || ''
    stage.value = 'done'
}

const doConfirm = () => {
    if (!record.value) return
    emit('confirm', record.value)
}

defineExpose({show, setWorking, setResult, visible})
</script>

<template>
    <a-modal v-model:visible="visible" width="min(580px, 92vw)" :footer="false" title-align="start" :mask-closable="false">
        <template #title>
            <div class="font-bold">卸载运行环境</div>
        </template>
        <div v-if="record" class="py-2">
            <div class="flex items-center flex-wrap gap-2">
                <span class="text-lg font-bold">{{ displayTitle }}</span>
                <span class="text-sm text-gray-500 dark:text-gray-400">{{ record.name }}</span>
                <a-tag color="arcoblue">v{{ record.version }}</a-tag>
                <a-tag>{{ record.platform }}-{{ record.arch }}</a-tag>
            </div>
            <div class="mt-4 rounded-lg bg-gray-100 dark:bg-gray-700 px-4 py-3">
                <div class="text-gray-600 dark:text-gray-300 text-sm">卸载后会释放磁盘空间</div>
                <div class="text-2xl font-bold mt-1">{{ formatSize(releaseSize) }}</div>
            </div>

            <div v-if="dependents.length" class="mt-4">
                <a-alert type="warning" :show-icon="true">
                    <div class="font-bold">还有 {{ dependents.length }} 个插件声明使用它</div>
                    <div v-if="users.length" class="mt-1 text-sm">
                        卸载后这些插件会失效：{{ users.map((item) => item.pluginTitle).join('、') }}
                        （它们当前正解析到这个版本）
                    </div>
                    <div v-else class="mt-1 text-sm">
                        这些插件当前解析到别的版本，卸载这一版不会影响它们：{{
                            dependents.map((item) => item.pluginTitle).join('、')
                        }}
                    </div>
                    <div v-if="requiredDependents.length" class="mt-1 text-sm">
                        其中 {{ requiredDependents.map((item) => item.pluginTitle).join('、') }} 为必需依赖，
                        卸载后这些插件将无法正常工作。
                    </div>
                    <div v-else class="mt-1 text-sm">这些都是可选依赖，缺失时会退回系统安装的版本。</div>
                </a-alert>
            </div>

            <div class="mt-4 text-xs text-gray-500 dark:text-gray-400 break-all">
                安装路径：{{ record.root }}
            </div>

            <div v-if="stage === 'working'" class="mt-4 flex items-center text-gray-600 dark:text-gray-300">
                <a-spin :size="16" class="mr-2" />
                正在删除安装目录…
            </div>

            <div v-if="stage === 'done'" class="mt-4">
                <a-alert v-if="failure" type="error" :show-icon="true">
                    <div class="font-bold">卸载失败</div>
                    <div class="mt-1 text-sm break-all">{{ failure }}</div>
                    <div v-if="locked" class="mt-1 text-sm">
                        目录正被占用（例如正在录屏、正在合并音视频），请先停止相关任务后重试。
                    </div>
                </a-alert>
                <a-alert v-else-if="leftovers.length" type="error" :show-icon="true">
                    <div class="font-bold">目录没有删干净</div>
                    <div class="mt-1 text-sm">下面这些路径仍然存在，可能正被使用，请停止相关任务后手动清理：</div>
                    <div v-for="item in leftovers" :key="item" class="text-xs mt-1 break-all">{{ item }}</div>
                </a-alert>
                <a-alert v-else type="success" :show-icon="true">
                    <div class="font-bold">已卸载，安装目录与 runtime.json 都已清理</div>
                    <div v-for="item in removedDirs" :key="item" class="text-xs mt-1 break-all">{{ item }}</div>
                </a-alert>
            </div>
        </div>
        <div class="flex justify-end gap-2 mt-5">
            <a-button v-if="stage !== 'working'" @click="visible = false">
                {{ stage === 'done' ? '关闭' : '取消' }}
            </a-button>
            <a-button v-if="stage === 'confirm'" type="primary" status="danger" @click="doConfirm">
                确认卸载
            </a-button>
        </div>
    </a-modal>
</template>
