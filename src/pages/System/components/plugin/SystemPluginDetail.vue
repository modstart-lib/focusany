<script setup lang="ts">
import { computed } from 'vue'
import IconPin from '~icons/mdi/pin'
import { SystemIcons } from '../../../../../electron/mapi/manager/system/asset/icon'
import {
    ActionMatchBase,
    ActionMatchEditor,
    ActionMatchKey,
    ActionMatchRegex,
    ActionMatchText,
    ActionMatchWindow,
    ActionRecord,
    PluginEnv,
    PluginRecord,
    PluginType,
} from '../../../../types/Manager'
import MEmpty from '../../../../components/common/MEmpty.vue'
import ActionTypeIcon from '../ActionTypeIcon.vue'
import { formatInstalledAt, pluginSourceOf } from '../../pluginMeta'
import SystemPluginDeps from './SystemPluginDeps.vue'

const props = defineProps<{
    record: PluginRecord
    actionsKeyword: ActionRecord[]
    actionsMatch: ActionRecord[]
    mcpTools: any[]
    tab: string
    developerPlugins: string[]
    platform: 'win' | 'osx' | 'linux'
    busy: boolean
}>()

const emit = defineEmits<{
    (e: 'update:tab', value: string): void
    (e: 'uninstall'): void
    (e: 'toggleEnabled', enabled: boolean): void
    (e: 'installUpgrade'): void
    (e: 'openDir'): void
    (e: 'copyPath'): void
    (e: 'refresh'): void
    (e: 'publish'): void
    (e: 'publishInfo'): void
    (e: 'showLog'): void
    (e: 'open', action: ActionRecord): void
    (e: 'toggleDisable', action: ActionRecord, matchName: string): void
    (e: 'togglePin', action: ActionRecord): void
    (e: 'showMatch', action: ActionRecord, match: any): void
    (e: 'goRuntime', name: string): void
}>()

const source = computed(() => pluginSourceOf(props.record))
const isSystem = computed(() => props.record.type === PluginType.SYSTEM)
const isDevDir = computed(() => props.record.type === PluginType.DIR)
const disabled = computed(() => props.record.enabled === false)
const installPath = computed(() => props.record.runtime?.root || '')
const isDeveloper = computed(() => props.developerPlugins.includes(props.record.name))
const canOpenDir = computed(() => !!installPath.value)
/** 路径按目录分隔符断行（零宽空格只影响显示，复制仍用原路径），避免把插件名从中间切开 */
const displayPath = computed(() => installPath.value.replace(/([\\/])/g, '$1\u200b'))

const doOpenDir = () => emit('openDir')
const doToggleEnabled = () => emit('toggleEnabled', disabled.value)
</script>

<template>
    <div>
        <div class="flex flex-wrap items-start gap-2">
            <div class="w-12 h-12 rounded-lg flex-shrink-0 flex items-center justify-center">
                <img
                    class="max-w-12 max-h-12"
                    :src="record.logo"
                    :class="record.type === PluginType.SYSTEM ? 'dark:invert' : 'plugin-logo-filter'"
                />
            </div>
            <div class="grow min-w-[15rem] max-w-[56em]">
                <div class="flex items-center flex-wrap gap-2">
                    <span class="font-bold text-lg">{{ record.title }}</span>
                    <a-tag color="arcoblue">v{{ record.version }}</a-tag>
                    <a-tag :color="source.color">{{ source.label }}</a-tag>
                    <a-tag v-if="disabled" color="gray">{{ $t('plugin.stopped') }}</a-tag>
                </div>
                <div class="text-gray-500 dark:text-gray-400 text-xs mt-1 flex items-center flex-wrap gap-2">
                    <span v-if="!isSystem">{{ record.name }}</span>
                    <span v-if="!isSystem">{{
                        $t('plugin.installedAt', { time: formatInstalledAt(record.installedAt) })
                    }}</span>
                    <span v-else>{{ $t('plugin.bundledWithApp') }}</span>
                </div>
                <div class="text-gray-500 dark:text-gray-400 text-sm mt-1 leading-5 break-words max-w-[52em]">
                    {{ record.description }}
                </div>
            </div>
            <div class="ml-auto flex items-center gap-2 flex-wrap justify-end">
                <a-switch
                    v-if="!isSystem"
                    :model-value="!disabled"
                    :disabled="busy"
                    :before-change="
                        () => {
                            doToggleEnabled()
                            return true
                        }
                    "
                >
                    <template #checked>{{ $t('plugin.enabled') }}</template>
                    <template #unchecked>{{ $t('plugin.stopped') }}</template>
                </a-switch>
                <a-button v-if="!isSystem && isDevDir === false" :loading="busy" @click="emit('installUpgrade')">
                    {{ $t('plugin.overwriteUpgrade') }}
                </a-button>
                <a-button v-if="!isSystem" type="primary" status="danger" :loading="busy" @click="emit('uninstall')">
                    {{ $t('plugin.uninstall') }}
                </a-button>
                <a-dropdown v-if="record.runtime">
                    <a-button>
                        <template #icon><icon-down /></template>
                    </a-button>
                    <template #content>
                        <a-doption v-if="isDevDir && record.env === PluginEnv.DEV" @click="doOpenDir">
                            {{ $t('plugin.openPluginDir') }}
                        </a-doption>
                        <a-doption v-if="isDevDir" @click="emit('refresh')">{{ $t('common.refresh') }}</a-doption>
                        <a-doption v-if="isDeveloper" @click="emit('publish')">{{ $t('plugin.publish') }}</a-doption>
                        <a-doption v-if="isDeveloper" @click="emit('publishInfo')">
                            {{ $t('plugin.updateInfo') }}
                        </a-doption>
                        <a-doption v-if="isDeveloper" @click="emit('showLog')">{{ $t('nav.log') }}</a-doption>
                    </template>
                </a-dropdown>
            </div>
        </div>

        <a-alert v-if="isSystem" class="mt-3" type="info" :show-icon="true">
            {{ $t('plugin.builtinReadonly') }}
        </a-alert>
        <a-alert v-else-if="disabled" class="mt-3" type="warning" :show-icon="true">
            <div class="flex items-center justify-between flex-wrap gap-2">
                <span>{{ $t('plugin.disabledHint') }}</span>
                <a-button type="primary" @click="doToggleEnabled">{{ $t('plugin.enableNow') }}</a-button>
            </div>
        </a-alert>

        <div v-if="installPath" class="mt-3 flex items-center text-xs flex-wrap">
            <span class="text-gray-500 dark:text-gray-400 mr-2 flex-shrink-0">{{ $t('runtime.installPath') }}</span>
            <span class="font-mono break-words text-gray-700 dark:text-gray-300 flex-1 min-w-0" :title="installPath">{{
                displayPath
            }}</span>
            <a-button type="text" class="ml-1 flex-shrink-0" @click="emit('copyPath')">{{
                $t('plugin.copy')
            }}</a-button>
            <a-button v-if="canOpenDir" type="text" class="flex-shrink-0" @click="doOpenDir">{{
                $t('runtime.openDir')
            }}</a-button>
        </div>

        <SystemPluginDeps
            :record="record"
            :platform="platform"
            @goRuntime="(name: string) => emit('goRuntime', name)"
        />

        <div class="border-default border-t my-4"></div>
        <div class="text-center pb-4">
            <a-radio-group
                type="button"
                size="large"
                :model-value="tab"
                @change="(value: any) => emit('update:tab', String(value))"
            >
                <a-radio value="keyword">
                    <div class="flex items-center">
                        <img class="w-6 h-6 mr-1 object-contain dark:invert" :src="SystemIcons.searchKeyword" />
                        {{ $t('action.searchAction') }}
                    </div>
                </a-radio>
                <a-radio value="match">
                    <div class="flex items-center">
                        <img class="w-6 h-6 mr-1 object-contain dark:invert" :src="SystemIcons.searchMatch" />
                        {{ $t('action.matchAction') }}
                    </div>
                </a-radio>
                <a-radio value="mcp">
                    <div class="flex items-center">
                        <img class="w-6 h-6 mr-1 object-contain dark:invert" :src="SystemIcons.mcp" />
                        MCP
                    </div>
                </a-radio>
            </a-radio-group>
        </div>
        <div v-if="tab === 'keyword'">
            <m-empty v-if="!actionsKeyword.length" />
            <div v-for="a in actionsKeyword" :key="a.name" class="py-2">
                <div class="mb-4 flex items-center">
                    <img
                        class="w-6 h-6 object-contain mr-2"
                        :class="record.type === PluginType.SYSTEM ? 'dark:invert' : 'plugin-logo-filter'"
                        :src="a.icon"
                    />
                    <div class="mr-2">{{ a.title }}</div>
                    <ActionTypeIcon class="mr-2" :type="a.type" />
                    <a-tooltip
                        :content="a['_pin'] ? $t('action.pinToSearch') : $t('action.unpinFromSearch')"
                        position="left"
                    >
                        <a
                            href="javascript:;"
                            class="inline-block w-6 h-6 mr-2 bg-gray-100 dark:bg-gray-600 text-center leading-6 rounded-full"
                            :class="a['_pin'] ? 'bg-gray-600 dark:bg-gray-200 text-white dark:text-black' : ''"
                            @click="emit('togglePin', a)"
                        >
                            <IconPin />
                        </a>
                    </a-tooltip>
                </div>
                <div
                    v-for="m in a.matches.filter((m) => ['text', 'key'].includes((m as ActionMatchBase).type))"
                    :key="m.name"
                    class="mr-1 mb-1 inline-block"
                >
                    <a-dropdown>
                        <a-button-group>
                            <a-button
                                v-if="(m as ActionMatchBase).type === 'text'"
                                :type="m['_disable'] ? undefined : 'primary'"
                                @click.stop="emit('showMatch', a, m)"
                            >
                                {{ (m as ActionMatchText).text }}
                            </a-button>
                            <a-button
                                v-else-if="(m as ActionMatchBase).type === 'key'"
                                :type="m['_disable'] ? undefined : 'primary'"
                                @click.stop="emit('showMatch', a, m)"
                            >
                                {{ (m as ActionMatchKey).key }}
                            </a-button>
                            <a-button :type="m['_disable'] ? undefined : 'primary'">
                                <template #icon>
                                    <icon-down />
                                </template>
                            </a-button>
                        </a-button-group>
                        <template #content>
                            <a-doption @click="emit('open', a)">{{ $t('common.open') }}</a-doption>
                            <a-doption v-if="m['_disable']" @click="emit('toggleDisable', a, m.name as string)">
                                {{ $t('common.enable') }}
                            </a-doption>
                            <a-doption v-else @click="emit('toggleDisable', a, m.name as string)">
                                {{ $t('common.disable') }}
                            </a-doption>
                            <a-doption @click="emit('showMatch', a, m)">{{ $t('common.detail') }}</a-doption>
                        </template>
                    </a-dropdown>
                </div>
            </div>
        </div>
        <div v-else-if="tab === 'match'">
            <m-empty v-if="!actionsMatch.length" />
            <div v-for="a in actionsMatch" :key="a.name" class="py-2">
                <div class="mb-4 flex items-center">
                    <img
                        class="w-6 h-6 object-contain mr-2"
                        :class="record.type === PluginType.SYSTEM ? 'dark:invert' : 'plugin-logo-filter'"
                        :src="a.icon"
                    />
                    <div class="mr-2">{{ a.title }}</div>
                    <ActionTypeIcon class="mr-2" :type="a.type" />
                </div>
                <div
                    v-for="m in a.matches.filter((m) =>
                        ['regex', 'image', 'file', 'window', 'editor'].includes((m as ActionMatchBase).type),
                    )"
                    :key="m.name"
                    class="mr-1 mb-1 inline-block"
                >
                    <a-dropdown>
                        <a-button-group>
                            <a-button
                                v-if="(m as ActionMatchBase).type === 'regex'"
                                :type="m['_disable'] ? undefined : 'primary'"
                                @click.stop="emit('showMatch', a, m)"
                            >
                                {{ $t('action.regex') }}
                                <div class="inline-block max-w-32 overflow-hidden truncate">
                                    {{ (m as ActionMatchRegex).regex }}
                                </div>
                            </a-button>
                            <a-button
                                v-else-if="(m as ActionMatchBase).type === 'image'"
                                :type="m['_disable'] ? undefined : 'primary'"
                                @click.stop="emit('showMatch', a, m)"
                            >
                                {{ $t('common.image') }}
                            </a-button>
                            <a-button
                                v-else-if="(m as ActionMatchBase).type === 'file'"
                                :type="m['_disable'] ? undefined : 'primary'"
                                @click.stop="emit('showMatch', a, m)"
                            >
                                {{ $t('common.file') }}
                            </a-button>
                            <a-button
                                v-else-if="(m as ActionMatchBase).type === 'window'"
                                :type="m['_disable'] ? undefined : 'primary'"
                                @click.stop="emit('showMatch', a, m)"
                            >
                                {{ $t('action.window') }}
                                <div class="inline-block max-w-32 overflow-hidden truncate">
                                    {{ (m as ActionMatchWindow).nameRegex }}
                                    {{ (m as ActionMatchWindow).titleRegex }}
                                    {{ (m as ActionMatchWindow).attrRegex }}
                                </div>
                            </a-button>
                            <a-button
                                v-else-if="(m as ActionMatchBase).type === 'editor'"
                                :type="m['_disable'] ? undefined : 'primary'"
                                @click.stop="emit('showMatch', a, m)"
                            >
                                {{ $t('common.openFile') }}
                                <div class="inline-block max-w-32 overflow-hidden truncate">
                                    <span v-if="(m as ActionMatchEditor).fadTypes">
                                        {{ (m as ActionMatchEditor).fadTypes?.join(',') }}
                                    </span>
                                    <span v-if="(m as ActionMatchEditor).extensions">
                                        {{ (m as ActionMatchEditor).extensions.join(',') }}
                                    </span>
                                </div>
                            </a-button>
                            <a-button :type="m['_disable'] ? undefined : 'primary'">
                                <template #icon>
                                    <icon-down />
                                </template>
                            </a-button>
                        </a-button-group>
                        <template #content>
                            <a-doption v-if="m['_disable']" @click="emit('toggleDisable', a, m.name as string)">
                                {{ $t('common.enable') }}
                            </a-doption>
                            <a-doption v-else @click="emit('toggleDisable', a, m.name as string)">
                                {{ $t('common.disable') }}
                            </a-doption>
                            <a-doption @click="emit('showMatch', a, m)">{{ $t('common.detail') }}</a-doption>
                        </template>
                    </a-dropdown>
                </div>
            </div>
        </div>
        <div v-else-if="tab === 'mcp'">
            <m-empty v-if="mcpTools.length === 0" />
            <div
                v-for="tool in mcpTools"
                :key="tool.name"
                class="mb-2 p-2 border border-default rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
            >
                <div class="font-bold">{{ tool.name }}</div>
                <div class="text-sm text-gray-600 dark:text-gray-300">{{ tool.description }}</div>
            </div>
        </div>
    </div>
</template>
