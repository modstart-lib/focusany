<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, toRaw } from 'vue'
import { useManagerStore } from '../../store/modules/manager'
import { useSettingStore } from '../../store/modules/setting'
import { changeLocale, i18n, listLocales, t } from '../../lang'
import { Dialog } from '../../lib/dialog'
import { doCopy } from '../../components/common/util'
import { testActionSet, testActionUnset } from '../../utils/test'
import HotkeyInput from './components/HotkeyInput.vue'

const setting = useSettingStore()
const manager = useManagerStore()

const isMacOs = focusany.isMacOs()
const isWindows = focusany.isWindows()
const isLinux = focusany.isLinux()
const fastPanelTriggerType = ref('Ctrl')
const autoLaunchEnable = ref(false)
const dataRoot = ref('')
const dataRootDefault = ref('')
const cliStatus = ref<Awaited<ReturnType<typeof window.$mapi.app.cliStatus>> | null>(null)
const cliAction = ref<'install' | 'uninstall' | null>(null)
const cliBusy = computed(() => cliAction.value !== null)

const collapseHome = (value: string) => {
    if (!value) return ''
    try {
        const home = focusany.getPath('home')
        if (home && value.startsWith(home)) {
            return `~${value.slice(home.length)}`
        }
    } catch {}
    return value
}

const cliStatusText = computed(() => {
    const status = cliStatus.value
    if (!status) return ''
    if (!status.binaryPath) return t('setting.cliNoBinary')
    if (!status.supported) {
        return status.message === 'appimage' ? t('setting.cliAppImage') : t('setting.cliTempLocation')
    }
    if (status.installed) return t('setting.cliInstalled')
    if (status.conflict) return t('setting.cliConflict', { path: collapseHome(status.linkPath || '') })
    if (status.broken) return t('setting.cliBroken')
    return t('setting.cliNotInstalled')
})

const cliPathDisplay = computed(() => {
    const status = cliStatus.value
    if (!status) return ''
    if (status.linkPath) return collapseHome(status.linkPath)
    if (status.supported && status.binaryPath && status.installDir) {
        return collapseHome(`${status.installDir}${isWindows ? '\\focusany.exe' : '/focusany'}`)
    }
    return ''
})

const cliShowLinkHint = computed(() => {
    const status = cliStatus.value
    return !!status && !status.installed && !status.conflict && !!status.binaryPath && status.supported
})

const cliInstallPrimary = computed(() => {
    const status = cliStatus.value
    return !status?.installed || status?.broken || status?.conflict
})

const cliPathLine = computed(() => {
    const dir = cliStatus.value?.installDir
    return dir ? `export PATH="${dir}:$PATH"` : ''
})

const doLoadCli = async () => {
    try {
        cliStatus.value = await window.$mapi.app.cliStatus()
    } catch (error) {
        cliStatus.value = null
    }
}

const doCliInstall = async () => {
    if (cliBusy.value || !cliStatus.value?.supported || !cliStatus.value?.binaryPath) {
        return
    }
    if (cliStatus.value?.conflict) {
        await Dialog.confirm(t('setting.cliOverwriteConfirm', { path: collapseHome(cliStatus.value.linkPath || '') }))
    }
    cliAction.value = 'install'
    try {
        const res = await window.$mapi.app.cliInstall({ overwrite: true })
        cliStatus.value = res
        if (res.installed && res.linkPath) {
            Dialog.tipSuccess(t('setting.cliInstallSuccess', { path: collapseHome(res.linkPath) }))
        } else {
            Dialog.tipError(
                res.conflict
                    ? t('setting.cliConflict', { path: collapseHome(res.linkPath || '') })
                    : cliStatusText.value,
            )
        }
    } catch (error) {
        Dialog.tipError((error as Error).message || String(error))
    }
    cliAction.value = null
}

const doCliUninstall = async () => {
    if (cliBusy.value) {
        return
    }
    cliAction.value = 'uninstall'
    try {
        const res = await window.$mapi.app.cliUninstall()
        cliStatus.value = res
        Dialog.tipSuccess(t('setting.cliUninstallSuccess'))
    } catch (error) {
        Dialog.tipError((error as Error).message || String(error))
    }
    cliAction.value = null
}

const doCopyCliPath = async () => {
    await doCopy(cliPathLine.value)
}

// 实际生效的数据根目录与默认目录不一致时，提示用户自定义存储位置
const dataRootCustom = computed(() => {
    return !!dataRoot.value && !!dataRootDefault.value && dataRoot.value !== dataRootDefault.value
})

const doOpenDataRoot = () => {
    if (dataRoot.value) {
        window.$mapi.app.openPath(dataRoot.value)
    }
}

onMounted(async () => {
    fastPanelTriggerType.value = manager.configGet('fastPanelTrigger', null).value?.type || 'Ctrl'
    autoLaunchEnable.value = setting.configGet('autoLaunchEnable', false).value
    const appEnv = await window.$mapi.app.appEnv()
    dataRoot.value = appEnv.dataRoot || ''
    dataRootDefault.value = appEnv.dataRootDefault || ''
    testActionSet('systemSetting.loaded', () => true)
    testActionSet('systemSetting.dataRoot', () => ({
        dataRoot: dataRoot.value,
        dataRootDefault: dataRootDefault.value,
        custom: dataRootCustom.value,
    }))
    testActionSet('systemSetting.cliStatus', async (option?: { dir?: string }) => {
        cliStatus.value = await window.$mapi.app.cliStatus(option)
        return toRaw(cliStatus.value)
    })
    testActionSet('systemSetting.cliInstall', async (option?: { dir?: string; overwrite?: boolean }) => {
        cliStatus.value = await window.$mapi.app.cliInstall(option)
        return toRaw(cliStatus.value)
    })
    testActionSet('systemSetting.cliUninstall', async (option?: { dir?: string }) => {
        cliStatus.value = await window.$mapi.app.cliUninstall(option)
        return toRaw(cliStatus.value)
    })
    // 状态查询会探测登录 shell 的 PATH，放到最后异步执行，不阻塞页面挂载
    doLoadCli()
})
onUnmounted(() => {
    testActionUnset([
        'systemSetting.loaded',
        'systemSetting.dataRoot',
        'systemSetting.cliStatus',
        'systemSetting.cliInstall',
        'systemSetting.cliUninstall',
    ])
})

const onManagerConfigChange = async (key: string, value: any) => {
    // console.log('onManagerConfigChange', key, value)
    switch (key) {
        case 'fastPanelTriggerType':
            let valueArr = value.split(':')
            let valueObj = {
                type: valueArr[0],
                times: valueArr.length > 1 ? parseInt(valueArr[1]) : 1,
            }
            await manager.onConfigChange('fastPanelTrigger', valueObj)
            fastPanelTriggerType.value = value
            break
        case 'autoLaunchEnable':
            await setting.onConfigChange('autoLaunchEnable', value)
            autoLaunchEnable.value = value
            await window.$mapi.app.setAutoLaunch(autoLaunchEnable.value)
            autoLaunchEnable.value = await window.$mapi.app.getAutoLaunch()
            break
    }
}
</script>

<template>
    <div class="p-4">
        <div class="mb-8">
            <div class="text-base font-bold mb-4">{{ $t('setting.functionSettings') }}</div>
            <div class="pl-4">
                <a-alert v-if="dataRootCustom" type="warning" class="mb-6">
                    <template #title>{{ $t('setting.dataRootCustom') }}</template>
                    <div class="flex items-center mt-1">
                        <div class="flex-grow break-all font-mono text-xs">{{ dataRoot }}</div>
                        <a-button type="text" @click="doOpenDataRoot">{{ $t('common.openPath') }}</a-button>
                    </div>
                </a-alert>
                <div class="flex items-center mb-6">
                    <div class="flex-grow">{{ $t('setting.language') }}</div>
                    <div>
                        <a-select :model-value="i18n.global.locale.value" @change="changeLocale($event as string)">
                            <a-option v-for="item in listLocales()" :key="item.name" :value="item.name">{{
                                item.label
                            }}</a-option>
                        </a-select>
                    </div>
                </div>
                <div class="flex items-center mb-6">
                    <div class="flex-grow">{{ $t('setting.invokeHotkey') }}</div>
                    <div>
                        <HotkeyInput
                            :value="manager.configGet('mainTrigger', null)"
                            @change="manager.onConfigChange('mainTrigger', $event)"
                        />
                    </div>
                </div>
                <div class="flex items-center mb-6">
                    <div class="flex-grow">{{ $t('setting.themeStyle') }}</div>
                    <div>
                        <a-radio-group
                            :model-value="setting.configGet('darkMode', 'auto').value"
                            @change="setting.onConfigChange('darkMode', $event)"
                        >
                            <a-radio value="light">{{ $t('setting.lightTheme') }}</a-radio>
                            <a-radio value="dark">{{ $t('setting.darkTheme') }}</a-radio>
                            <a-radio value="auto">{{ $t('setting.followSystem') }}</a-radio>
                        </a-radio-group>
                    </div>
                </div>
                <div class="flex items-center mb-6">
                    <div class="flex-grow">{{ $t('setting.fastPanel') }}</div>
                    <div>
                        <a-switch
                            :model-value="setting.configGet('fastPanelEnable', true).value"
                            @change="setting.onConfigChange('fastPanelEnable', $event)"
                        />
                    </div>
                </div>
                <div class="flex items-center mb-6" v-if="setting.configGet('fastPanelEnable', true).value">
                    <div class="flex-grow">{{ $t('setting.fastPanelHotkey') }}</div>
                    <div>
                        <a-select
                            :model-value="fastPanelTriggerType"
                            @change="onManagerConfigChange('fastPanelTriggerType', $event)"
                        >
                            <a-option value="Ctrl" v-if="isWindows || isLinux">{{
                                $t('setting.ctrlSingleClick')
                            }}</a-option>
                            <a-option value="Ctrl" v-else-if="isMacOs">{{ $t('setting.controlSingleClick') }}</a-option>
                            <a-option value="Ctrl:2" v-if="isWindows || isLinux">{{
                                $t('setting.ctrlDoubleClick')
                            }}</a-option>
                            <a-option value="Ctrl:2" v-else-if="isMacOs">{{
                                $t('setting.controlDoubleClick')
                            }}</a-option>
                            <a-option value="Alt" v-if="isWindows || isLinux">{{
                                $t('setting.altSingleClick')
                            }}</a-option>
                            <a-option value="Alt" v-else-if="isMacOs">{{ $t('setting.optionSingleClick') }}</a-option>
                            <a-option value="Alt:2" v-if="isWindows || isLinux">{{
                                $t('setting.altDoubleClick')
                            }}</a-option>
                            <a-option value="Alt:2" v-else-if="isMacOs">{{ $t('setting.optionDoubleClick') }}</a-option>
                            <a-option value="Meta" v-if="isMacOs">{{ $t('setting.commandSingleClick') }}</a-option>
                            <a-option value="Meta:2" v-if="isMacOs">{{ $t('setting.commandDoubleClick') }}</a-option>
                        </a-select>
                    </div>
                </div>
                <div class="flex items-center mb-6">
                    <div class="flex-grow">{{ $t('setting.autoLaunch') }}</div>
                    <div>
                        <a-switch
                            :model-value="autoLaunchEnable"
                            @change="onManagerConfigChange('autoLaunchEnable', $event)"
                        />
                    </div>
                </div>
                <div class="flex items-center mb-6">
                    <div class="flex-grow">{{ $t('setting.detachWindowHotkey') }}</div>
                    <div>
                        <HotkeyInput
                            :value="manager.configGet('detachWindowTrigger', null)"
                            @change="manager.onConfigChange('detachWindowTrigger', $event)"
                        />
                    </div>
                </div>
                <div class="flex flex-wrap items-start mb-6 gap-y-3">
                    <div class="flex-grow min-w-48 pr-4">
                        <div>{{ $t('setting.commandLine') }}</div>
                        <div class="text-sm text-gray-700 dark:text-gray-200 mt-1">{{ cliStatusText }}</div>
                        <div
                            v-if="cliPathDisplay"
                            class="text-xs text-gray-500 dark:text-gray-400 mt-0.5 break-all font-mono"
                            :title="cliPathDisplay"
                        >
                            <span v-if="cliShowLinkHint">{{ $t('setting.cliWillLinkTo') }} </span>{{ cliPathDisplay }}
                        </div>
                        <div v-if="cliStatus?.installDir && !cliStatus?.dirInPath" class="mt-2">
                            <a-alert type="warning">
                                <template #title>{{ $t('setting.cliNotInPath') }}</template>
                                <div class="flex items-center mt-1">
                                    <div class="flex-grow break-all font-mono text-xs">{{ cliPathLine }}</div>
                                    <a-button type="text" @click="doCopyCliPath">{{ $t('common.copy') }}</a-button>
                                </div>
                            </a-alert>
                        </div>
                        <div v-if="cliStatus?.pathUpdated" class="text-xs text-gray-500 mt-1">
                            {{ $t('setting.cliPathUpdated') }}
                        </div>
                    </div>
                    <div class="flex items-center flex-shrink-0 ml-auto">
                        <a-button
                            v-if="cliStatus?.installed"
                            :loading="cliAction === 'uninstall'"
                            :disabled="cliAction === 'install'"
                            @click="doCliUninstall"
                        >
                            {{ $t('setting.cliUninstall') }}
                        </a-button>
                        <a-button
                            :type="cliInstallPrimary ? 'primary' : 'secondary'"
                            class="ml-2"
                            :loading="cliAction === 'install'"
                            :disabled="!cliStatus?.supported || !cliStatus?.binaryPath || cliAction === 'uninstall'"
                            @click="doCliInstall"
                        >
                            {{ cliStatus?.installed ? $t('setting.cliReinstall') : $t('setting.cliInstall') }}
                        </a-button>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
