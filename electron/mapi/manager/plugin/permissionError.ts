import type { PluginPermissionType, PluginRecord } from '../../../../src/types/Manager'

/**
 * 插件是否声明了某项权限（纯判断，不弹提示、无副作用）。
 */
export const hasPermission = (plugin: PluginRecord, permission: PluginPermissionType): boolean => {
    return !!(plugin.permissions && plugin.permissions.length > 0 && plugin.permissions.includes(permission))
}

/**
 * 插件缺少权限时的稳定错误码，风格与 AssetPermissionDenied 一致。
 * name 即错误码：页面侧看到的 message 形如 `FilePermissionDenied: 插件「X」…`，
 * 插件可用 error.code 或 message.startsWith('FilePermissionDenied') 判断。
 */
export class PluginPermissionDeniedError extends Error {
    code: string

    constructor(code: string, message: string) {
        super(message)
        this.name = code
        this.code = code
    }
}

/**
 * 构造「缺少权限」错误，例：
 * `FilePermissionDenied: 插件「X」调用 file.read 需要 File 权限，请在 config.json 的 permissions 里加上 "File" 后重新安装`
 */
export const permissionDeniedError = (
    code: string,
    pluginName: string,
    api: string,
    permission: string,
): PluginPermissionDeniedError => {
    return new PluginPermissionDeniedError(
        code,
        `插件「${pluginName}」调用 ${api} 需要 ${permission} 权限，` +
            `请在 config.json 的 permissions 里加上 "${permission}" 后重新安装`,
    )
}
