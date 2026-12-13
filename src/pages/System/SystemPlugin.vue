<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw } from 'vue'
import { mapError } from '../../lib/error'
import { onLocaleChange, t } from '../../lang'
import { Dialog } from '../../lib/dialog'
import { testActionSet, testActionUnset } from '../../utils/test'
import { ActionMatchBase, ActionRecord, PluginActionRecord, PluginRecord } from '../../types/Manager'
import SystemActionMatchDetailDialog from './components/SystemActionMatchDetailDialog.vue'
import SystemPluginDataDialog from './components/plugin/SystemPluginDataDialog.vue'
import SystemPluginDetail from './components/plugin/SystemPluginDetail.vue'
import SystemPluginInstallDialog from './components/plugin/SystemPluginInstallDialog.vue'
import SystemPluginSidebar from './components/plugin/SystemPluginSidebar.vue'
import SystemPluginUninstallDialog from './components/plugin/SystemPluginUninstallDialog.vue'
import { pluginSourceOf } from './pluginMeta'
import { goRuntime } from './state'

const records = ref<PluginRecord[]>([])
const currentName = ref('')
const actionTab = ref('keyword')
const filterKeywords = ref('')
const filterSource = ref('all')
const sortMode = ref<'default' | 'recent' | 'name'>('default')
const devExpanded = ref(false)
const platformName = ref<'win' | 'osx' | 'linux'>('linux')
const busy = ref(false)
const disabledPluginActionMatches = ref<Record<string, Record<string, string[]>>>({})
const pinPluginAction = ref<PluginActionRecord[]>([])
const developerPlugins = ref<string[]>([])

const installDialog = ref<InstanceType<typeof SystemPluginInstallDialog> | null>(null)
const uninstallDialog = ref<InstanceType<typeof SystemPluginUninstallDialog> | null>(null)
const dataDialog = ref<InstanceType<typeof SystemPluginDataDialog> | null>(null)
const actionMatchDetailDialog = ref<InstanceType<typeof SystemActionMatchDetailDialog> | null>(null)

const keywordMatched = (record: PluginRecord) => {
    const kw = filterKeywords.value.toLowerCase()
    return (
        record.title?.toLowerCase().includes(kw) ||
        record.name.toLowerCase().includes(kw) ||
        record.description?.toLowerCase().includes(kw)
    )
}

const sourceOrder: Record<string, number> = { system: 0, store: 1, zip: 2, dir: 3 }

/** 过滤 + 排序后的清单（开发目录默认折叠，搜索时会被一并展开） */
const recordsFilter = computed(() => {
    let list = records.value.filter((record) => {
        if (filterSource.value !== 'all' && pluginSourceOf(record).key !== filterSource.value) return false
        if (filterKeywords.value) return keywordMatched(record)
        return true
    })
    if (!filterKeywords.value && !devExpanded.value && filterSource.value !== 'dir') {
        list = list.filter((record) => pluginSourceOf(record).key !== 'dir')
    }
    list = [...list]
    if (sortMode.value === 'recent') {
        list.sort((a, b) => (b.installedAt || 0) - (a.installedAt || 0))
    } else if (sortMode.value === 'name') {
        list.sort((a, b) => (a.title || a.name).localeCompare(b.title || b.name, 'zh-Hans-CN'))
    } else {
        list.sort((a, b) => sourceOrder[pluginSourceOf(a).key] - sourceOrder[pluginSourceOf(b).key])
    }
    return list
})

const devCount = computed(() => records.value.filter((record) => pluginSourceOf(record).key === 'dir').length)

const recordCurrent = computed(() => records.value.find((record) => record.name === currentName.value) || null)

const currentPluginActionsKeywordList = computed(() => {
    const actions = recordCurrent.value?.actions || []
    return actions.filter((action) => action.matches.some((m) => ['text', 'key'].includes((m as ActionMatchBase).type)))
})

const currentPluginActionsMatchList = computed(() => {
    const actions = recordCurrent.value?.actions || []
    return actions.filter((action) =>
        action.matches.some((m) => !['text', 'key'].includes((m as ActionMatchBase).type)),
    )
})

const currentPluginMcpList = computed(() => recordCurrent.value?.mcp?.tools || [])

const loadDeveloperInfo = async () => {
    try {
        const res = await window.$mapi.user.apiPost('store/member', {})
        developerPlugins.value = res.data.developerPlugins || []
    } catch {
        developerPlugins.value = []
    }
}

const prepareActions = (plugins: PluginRecord[]) => {
    for (const p of plugins) {
        for (const a of p.actions || []) {
            for (const m of a.matches) {
                m['_disable'] = ((pName: string, aName: string, mName: string) => {
                    return computed(() => {
                        return disabledPluginActionMatches.value[pName]?.[aName]?.includes(mName)
                    })
                })(p.name, a.name, m.name)
            }
            a['_pin'] = ((pName: string, aName: string) => {
                return computed(() => {
                    return !!pinPluginAction.value.find((pa) => pa.pluginName === pName && pa.actionName === aName)
                })
            })(p.name, a.name)
        }
    }
}

const doSelect = (name: string, option?: { scroll?: boolean }) => {
    currentName.value = name
    if (option?.scroll !== false) {
        nextTick(() => {
            const el = document.querySelector(`[data-plugin-name="${name}"]`) as HTMLElement | null
            el?.scrollIntoView({ block: 'nearest' })
        })
    }
}

const doLoad = async (option?: { select?: string }) => {
    const plugins = await window.$mapi.manager.listPlugin()
    prepareActions(plugins)
    records.value = plugins
    await nextTick()
    if (option?.select) {
        doSelect(option.select)
        return
    }
    if (currentName.value && records.value.some((record) => record.name === currentName.value)) return
    const first = recordsFilter.value.find((record) => pluginSourceOf(record).key !== 'dir') || recordsFilter.value[0]
    if (first) currentName.value = first.name
}

const doOpen = async (action: ActionRecord) => {
    await window.$mapi.manager.openAction(action)
}

const doToggleDisable = async (action: ActionRecord, matchName: string) => {
    const disabled = await window.$mapi.manager.toggleDisabledActionMatch(
        recordCurrent.value?.name as string,
        action.name,
        matchName,
    )
    disabledPluginActionMatches.value = await window.$mapi.manager.listDisabledActionMatch()
    if (disabled) {
        Dialog.tipSuccess(t('plugin.disabled'))
    } else {
        Dialog.tipSuccess(t('plugin.enabled'))
    }
}

const doTogglePin = async (action: ActionRecord) => {
    await window.$mapi.manager.togglePinAction(recordCurrent.value?.name as string, action.name)
    pinPluginAction.value = await window.$mapi.manager.listPinAction()
}

const doToggleEnabled = async (enabled: boolean) => {
    if (!recordCurrent.value) return
    busy.value = true
    try {
        await window.$mapi.manager.setPluginEnabled(recordCurrent.value.name, enabled)
        Dialog.tipSuccess(
            enabled
                ? t('plugin.enabledTitle', { title: recordCurrent.value.title })
                : t('plugin.stoppedTitle', { title: recordCurrent.value.title }),
        )
        await doLoad()
    } catch (e) {
        Dialog.tipError(mapError(e))
    } finally {
        busy.value = false
    }
}

const doUninstall = () => {
    if (!recordCurrent.value) return
    uninstallDialog.value?.show(toRaw(recordCurrent.value))
}

const doCopyPath = async () => {
    const root = recordCurrent.value?.runtime?.root
    if (!root) return
    await window.$mapi.app.setClipboardText(root)
    Dialog.tipSuccess(t('runtime.pathCopied'))
}

const doOpenDir = async () => {
    const root = recordCurrent.value?.runtime?.root
    if (!root) return
    await window.$mapi.app.openPath(root)
}

const doRefreshInstall = async () => {
    try {
        await window.$mapi.manager.refreshInstallPlugin(recordCurrent.value?.name as string)
        Dialog.tipSuccess(t('plugin.refreshSuccess'))
        await doLoad()
    } catch (e) {
        Dialog.tipError(mapError(e))
    }
}

const doPublish = async () => {
    Dialog.loadingOn(t('plugin.publishing'))
    try {
        const res = await window.$mapi.manager.storePublish(recordCurrent.value?.name as string, {
            version: recordCurrent.value?.version as string,
        })
        if (res.code === 0) {
            Dialog.alertError(t('plugin.publishSuccess'))
            doLoad().then()
        } else {
            Dialog.alertError(t('plugin.publishFailed', { error: res.msg }))
        }
    } catch (e) {
        Dialog.tipError(t('plugin.publishFailed', { error: mapError(e) }))
    } finally {
        Dialog.loadingOff()
    }
}

const doPublishInfo = async () => {
    Dialog.loadingOn(t('plugin.updatingInfo'))
    try {
        await window.$mapi.manager.storePublishInfo(recordCurrent.value?.name as string, {
            version: recordCurrent.value?.version as string,
        })
        Dialog.tipSuccess(t('plugin.updateInfoSuccess'))
        doLoad().then()
    } catch (e) {
        Dialog.tipError(t('plugin.updateInfoFailed') + ':' + mapError(e))
    } finally {
        Dialog.loadingOff()
    }
}

const doLog = async () => {
    await window.$mapi.manager.showLog(recordCurrent.value?.name as string)
}

const doInstallStore = async () => {
    await window.$mapi.manager.openPlugin('store')
}

const nodeRequire = () => {
    const req = (window as any).require
    if (typeof req !== 'function') throw new Error(t('plugin.noFsPermission'))
    return req as (id: string) => any
}

/** 选一个目录后把目录里所有 .zip 收集起来（批量安装用） */
const listZipInFolder = (dir: string): string[] => {
    const req = nodeRequire()
    const fs = req('fs')
    const path = req('path')
    return (fs.readdirSync(dir) as string[])
        .filter((file) => file.toLowerCase().endsWith('.zip'))
        .sort()
        .map((file) => path.join(dir, file))
}

const doInstallZip = async () => {
    const files = await window.$mapi.file.openFile({
        filters: [{ name: 'ZIP', extensions: ['zip'] }],
        properties: ['multiSelections'],
    })
    const list = Array.isArray(files) ? files : files ? [files] : []
    if (!list.length) return
    await installDialog.value?.show(list)
}

const doInstallFolder = async () => {
    const dir = await window.$mapi.file.openDirectory()
    if (!dir || Array.isArray(dir)) return
    let list: string[] = []
    try {
        list = listZipInFolder(dir)
    } catch (e) {
        Dialog.tipError(t('plugin.readDirFailed', { error: e?.message || e }))
        return
    }
    if (!list.length) {
        Dialog.tipError(t('plugin.noZipInFolder'))
        return
    }
    await installDialog.value?.show(list)
}

const doInstallConfig = async () => {
    const file = await window.$mapi.file.openFile({
        filters: [{ name: 'config.json', extensions: ['json'] }],
    })
    if (!file || Array.isArray(file)) return
    try {
        const res = await window.$mapi.manager.installPlugin(file, { upgrade: true })
        Dialog.tipSuccess(t('plugin.installedTitle', { name: res?.name || '' }))
        await doLoad({ select: res?.name })
    } catch (e) {
        Dialog.tipError(mapError(e))
    }
}

/** 详情页「用新包覆盖升级」：选一个 zip，交给安装弹窗确认（弹窗里会标出覆盖升级） */
const doInstallUpgrade = () => doInstallZip()

const doOnInstalled = async (name: string) => {
    await doLoad({ select: name })
}

const doCleanData = () => dataDialog.value?.show()

const doOpenPluginTodo = (name: string) => goRuntime(name)

// 切换语言后插件标题 / 动作标题来自主进程，需要重新拉取一次
onLocaleChange(() => {
    doLoad().then()
    focusany.setSubInput(
        (keywords) => {
            filterKeywords.value = keywords
        },
        t('plugin.search'),
        true,
        true,
    )
})

onMounted(async () => {
    disabledPluginActionMatches.value = await window.$mapi.manager.listDisabledActionMatch()
    pinPluginAction.value = await window.$mapi.manager.listPinAction()
    platformName.value = (await window.$mapi.app.platformName()) || 'linux'
    loadDeveloperInfo().then()
    await doLoad()
    focusany.setSubInput(
        (keywords) => {
            filterKeywords.value = keywords
        },
        t('plugin.search'),
        true,
        true,
    )
    testActionSet('systemPlugin.loaded', () => records.value.length)
    testActionSet('systemPlugin.state', () => ({
        total: toRaw(records.value).length,
        dev: devCount.value,
        source: filterSource.value,
        sort: sortMode.value,
        current: currentName.value,
        disabled: toRaw(records.value)
            .filter((record) => record.enabled === false)
            .map((record) => record.name),
        visible: recordsFilter.value.map((record) => record.name),
    }))
    testActionSet('systemPlugin.list', () =>
        toRaw(records.value).map((record) => ({
            name: record.name,
            title: record.title,
            version: record.version,
            type: record.type,
            enabled: record.enabled !== false,
            source: pluginSourceOf(record).label,
            installedAt: record.installedAt || 0,
            root: record.runtime?.root || null,
            runtimes: record.runtimes || [],
            permissions: record.permissions || [],
        })),
    )
    testActionSet('systemPlugin.select', (name: string) => {
        doSelect(name)
        return true
    })
    testActionSet('systemPlugin.filters', (option: { source?: string; sort?: string; dev?: boolean }) => {
        if (option?.source) filterSource.value = option.source
        if (option?.sort) sortMode.value = option.sort as any
        if (typeof option?.dev === 'boolean') devExpanded.value = option.dev
        return true
    })
    testActionSet('systemPlugin.setEnabled', async (option: { name: string; enabled: boolean }) => {
        const result = await window.$mapi.manager.setPluginEnabled(option.name, option.enabled)
        await doLoad({ select: option.name })
        return result
    })
    testActionSet('systemPlugin.uninstall', async (option: { name: string; deleteData?: boolean }) => {
        const result = await window.$mapi.manager.uninstallPlugin(option.name, { deleteData: !!option.deleteData })
        await doLoad()
        return result
    })
    testActionSet('systemPlugin.install', async (option: { files: string[] }) => {
        await installDialog.value?.show(option.files)
        return true
    })
    testActionSet('systemPlugin.installStart', async () => {
        await (installDialog.value as any)?.doStart()
        await doLoad()
        return true
    })
    testActionSet('systemPlugin.installState', () => {
        const dialog = installDialog.value as any
        if (!dialog) return null
        return {
            visible: dialog.visible,
            stage: dialog.stage,
            items: (dialog.items || []).map((item: any) => ({
                file: item.file,
                name: item.name,
                version: item.version,
                action: item.action,
                status: item.status,
                error: item.error,
                existingVersion: item.existingVersion,
            })),
        }
    })
    testActionSet('systemPlugin.uninstallDialog', async (option: { name: string }) => {
        const record = records.value.find((item) => item.name === option.name)
        if (!record) throw new Error(`NoPlugin: ${option.name}`)
        await uninstallDialog.value?.show(record)
        return true
    })
    testActionSet('systemPlugin.closeDialogs', () => {
        ;(installDialog.value as any)?.close()
        ;(uninstallDialog.value as any)?.close()
        return true
    })
    testActionSet('systemPlugin.showDataDialog', () => {
        dataDialog.value?.show()
        return true
    })
    testActionSet('systemPlugin.dataInfo', (option: { name: string }) =>
        window.$mapi.manager.pluginDataInfo(option.name),
    )
    testActionSet('systemPlugin.cleanData', (option: { name: string }) =>
        window.$mapi.manager.cleanPluginData(option.name),
    )
    testActionSet('systemPlugin.listData', () => window.$mapi.manager.listPluginData())
    testActionSet('systemPlugin.searchAction', (option: { keywords: string }) =>
        window.$mapi.manager.searchAction({ keywords: option.keywords, currentFiles: [], currentImage: '' }),
    )
})

onBeforeUnmount(() => {
    focusany.removeSubInput()
    testActionUnset([
        'systemPlugin.loaded',
        'systemPlugin.state',
        'systemPlugin.list',
        'systemPlugin.select',
        'systemPlugin.filters',
        'systemPlugin.setEnabled',
        'systemPlugin.uninstall',
        'systemPlugin.install',
        'systemPlugin.installStart',
        'systemPlugin.installState',
        'systemPlugin.uninstallDialog',
        'systemPlugin.closeDialogs',
        'systemPlugin.showDataDialog',
        'systemPlugin.dataInfo',
        'systemPlugin.cleanData',
        'systemPlugin.listData',
        'systemPlugin.searchAction',
    ])
})
</script>

<template>
    <div class="flex h-full select-none">
        <SystemPluginSidebar
            :records="recordsFilter"
            :current-name="currentName"
            :filter-source="filterSource"
            :sort-mode="sortMode"
            :dev-count="devCount"
            :dev-expanded="devExpanded"
            :keyword="filterKeywords"
            :total-count="records.length"
            @select="doSelect"
            @update:filterSource="(value: string) => (filterSource = value)"
            @update:sortMode="(value: string) => (sortMode = value as any)"
            @toggleDev="devExpanded = !devExpanded"
            @installZip="doInstallZip"
            @installFolder="doInstallFolder"
            @installConfig="doInstallConfig"
            @market="doInstallStore"
            @cleanData="doCleanData"
        />
        <div class="flex-grow h-full overflow-y-auto p-4" v-if="recordCurrent">
            <SystemPluginDetail
                :record="recordCurrent"
                :actions-keyword="currentPluginActionsKeywordList"
                :actions-match="currentPluginActionsMatchList"
                :mcp-tools="currentPluginMcpList"
                :tab="actionTab"
                :developer-plugins="developerPlugins"
                :platform="platformName"
                :busy="busy"
                @update:tab="(value: string) => (actionTab = value)"
                @uninstall="doUninstall"
                @toggleEnabled="doToggleEnabled"
                @installUpgrade="doInstallUpgrade"
                @openDir="doOpenDir"
                @copyPath="doCopyPath"
                @refresh="doRefreshInstall"
                @publish="doPublish"
                @publishInfo="doPublishInfo"
                @showLog="doLog"
                @open="doOpen"
                @toggleDisable="doToggleDisable"
                @togglePin="doTogglePin"
                @showMatch="(action: ActionRecord, match: any) => actionMatchDetailDialog?.show(action, match)"
                @goRuntime="doOpenPluginTodo"
            />
        </div>
        <div class="flex-grow h-full overflow-y-auto p-4 flex items-center justify-center text-gray-400" v-else>
            {{ $t('plugin.selectPluginHint') }}
        </div>
    </div>
    <SystemPluginInstallDialog ref="installDialog" @installed="doOnInstalled" @finished="doLoad()" />
    <SystemPluginUninstallDialog ref="uninstallDialog" @done="doLoad()" />
    <SystemPluginDataDialog ref="dataDialog" />
    <SystemActionMatchDetailDialog ref="actionMatchDetailDialog" @disable="doToggleDisable" />
</template>
