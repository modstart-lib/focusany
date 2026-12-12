import { PluginPermissionType, PluginRecord } from '../../../../src/types/Manager'
import { t } from '../../../config/lang'
import { AppsMain } from '../../app/main'
import { hasPermission, permissionDeniedError } from './permissionError'

export const ManagerPluginPermission = {
    checkPermit(plugin: PluginRecord, permission: PluginPermissionType): boolean {
        if (hasPermission(plugin, permission)) {
            return true
        }
        AppsMain.toast(t('plugin.noPermission', { permission }), { status: 'error' })
        return false
    },
    /**
     * check if the plugin has permission for a specific type and typeData
     * @param plugin
     * @param type basic | event
     * @param typeData
     */
    check(plugin: PluginRecord, type: 'basic' | 'event', typeData: string): boolean {
        // console.log('ManagerPluginPermission.check', JSON.stringify(plugin, null, 2))
        if ('basic' === type) {
            return this.checkPermit(plugin, typeData as PluginPermissionType)
        } else if ('event' === type) {
            if (typeData === 'ClipboardChange') {
                return this.checkPermit(plugin, 'ClipboardManage')
            } else if (['UserChange'].includes(typeData)) {
                return true
            }
        }
        AppsMain.toast(t('plugin.noPermission', { permission: `${type}.${typeData}` }), { status: 'error' })
        return false
    },
    /**
     * 权限缺失时抛稳定错误码，而不是静默 return（插件拿到 ok 却什么都没做，极难排查）。
     * @param api 插件看到的接口名，如 file.read / apiPost
     * @param permission 需要的权限
     * @param code 错误码，如 FilePermissionDenied
     */
    require(
        plugin: PluginRecord,
        type: 'basic' | 'event',
        typeData: string,
        api: string,
        permission: string,
        code: string,
    ) {
        if (this.check(plugin, type, typeData)) {
            return
        }
        throw permissionDeniedError(code, plugin.name, api, permission)
    },
    /** file.* 系列接口 */
    requireFile(plugin: PluginRecord, api: string) {
        this.require(plugin, 'basic', 'File', api, 'File', 'FilePermissionDenied')
    },
    /** 剪贴板管理接口 */
    requireClipboardManage(plugin: PluginRecord, api: string) {
        this.require(plugin, 'basic', 'ClipboardManage', api, 'ClipboardManage', 'ClipboardPermissionDenied')
    },
    /** apiPost */
    requireApi(plugin: PluginRecord, api: string) {
        this.require(plugin, 'basic', 'Api', api, 'Api', 'ApiPermissionDenied')
    },
    /** 注册插件事件（目前只有 ClipboardChange 需要 ClipboardManage） */
    requireEvent(plugin: PluginRecord, event: string) {
        this.require(plugin, 'event', event, `event.${event}`, 'ClipboardManage', 'EventPermissionDenied')
    },
}
