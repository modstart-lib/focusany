import { PluginRecord, PluginType } from '../../types/Manager'
import { t } from '../../lang'

/**
 * 「已安装插件」页的展示规则：来源、权限说明、版本比较、错误文案。
 * 只做纯函数，页面与弹窗共用，避免文案散落在各处。
 */
export type PluginSourceKey = 'system' | 'store' | 'zip' | 'dir'

export const pluginSourceOf = (plugin: PluginRecord): { key: PluginSourceKey; label: string; color: string } => {
    switch (plugin.type) {
        case PluginType.SYSTEM:
            return { key: 'system', label: t('plugin.sourceSystem'), color: 'gray' }
        case PluginType.STORE:
            return { key: 'store', label: t('plugin.sourceStore'), color: 'arcoblue' }
        case PluginType.ZIP:
            return { key: 'zip', label: t('plugin.sourceZip'), color: 'green' }
        case PluginType.DIR:
            return { key: 'dir', label: t('plugin.sourceDir'), color: 'orange' }
        default:
            return { key: 'dir', label: t('plugin.sourceUnknown'), color: 'gray' }
    }
}

/** Built at call time so the labels follow the current language. */
export const pluginSourceFilters = (): { key: PluginSourceKey | 'all'; label: string }[] => [
    { key: 'all', label: t('plugin.filterAllSources') },
    { key: 'store', label: t('plugin.sourceStore') },
    { key: 'zip', label: t('plugin.sourceZip') },
    { key: 'dir', label: t('plugin.sourceDir') },
    { key: 'system', label: t('plugin.sourceSystem') },
]

export const pluginSortOptions = (): { key: 'default' | 'recent' | 'name'; label: string }[] => [
    { key: 'default', label: t('plugin.sortDefault') },
    { key: 'recent', label: t('plugin.sortRecent') },
    { key: 'name', label: t('plugin.sortName') },
]

/** Permission copy: title says what it can do, reason says why the plugin needs it. */
const PLUGIN_PERMISSION_KEYS: Record<string, { title: string; reason: string }> = {
    File: { title: 'permission.fileTitle', reason: 'permission.fileReason' },
    ClipboardManage: { title: 'permission.clipboardTitle', reason: 'permission.clipboardReason' },
    Api: { title: 'permission.apiTitle', reason: 'permission.apiReason' },
}

export const pluginPermissionTitle = (permission: string) => {
    const key = PLUGIN_PERMISSION_KEYS[permission]?.title
    return key ? t(key) : permission
}

export const pluginPermissionReason = (permission: string) => {
    const key = PLUGIN_PERMISSION_KEYS[permission]?.reason
    return key ? t(key) : t('permission.fallbackReason')
}

/** 版本号比较：a > b 返回 1，相等 0，小于 -1（只按数字段比较，够用且不引依赖） */
export const compareVersion = (a: string, b: string): number => {
    const pa = `${a}`.split(/[.\-+]/).map((v) => parseInt(v, 10) || 0)
    const pb = `${b}`.split(/[.\-+]/).map((v) => parseInt(v, 10) || 0)
    const len = Math.max(pa.length, pb.length)
    for (let i = 0; i < len; i++) {
        const va = pa[i] || 0
        const vb = pb[i] || 0
        if (va > vb) return 1
        if (va < vb) return -1
    }
    return 0
}

export const formatInstalledAt = (timestamp?: number) => {
    if (!timestamp) return t('common.unknownTime')
    const date = new Date(timestamp)
    const pad = (n: number) => `${n}`.padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
        date.getMinutes(),
    )}`
}

export const formatSizeText = (bytes?: number) => {
    const size = bytes || 0
    if (size < 1024) return `${size} B`
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
    if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
    return `${(size / 1024 / 1024 / 1024).toFixed(2)} GB`
}

/**
 * 把后端返回的错误码翻成人话。
 * 例：`PluginFormatError:-4` → 「这个压缩包里没有 config.json，不是 FocusAny 插件包」。
 */
export const describePluginError = (error: any): string => {
    const message = typeof error === 'string' ? error : error?.message || `${error}`
    const rules: { match: RegExp; text: (m: RegExpMatchArray) => string }[] = [
        {
            match: /PluginFormatError:-3/,
            text: () => t('pluginError.zipOnly'),
        },
        {
            match: /PluginFormatError:-4/,
            text: () => t('pluginError.unreadableArchive'),
        },
        {
            match: /PluginFormatError:-5/,
            text: () => t('pluginError.noConfig'),
        },
        {
            match: /PluginFormatError:-6/,
            text: () => t('pluginError.invalidConfig'),
        },
        {
            match: /PluginFormatError:-8/,
            text: () => t('pluginError.missingFields'),
        },
        {
            match: /PluginFormatError:-9/,
            text: () => t('pluginError.configMismatch'),
        },
        {
            match: /PluginFormatError/,
            text: () => t('pluginError.badFormat'),
        },
        {
            match: /PluginInstallError/,
            text: () => t('pluginError.extractFailed'),
        },
        {
            match: /PluginAlreadyExists/,
            text: () => t('pluginError.alreadyExists'),
        },
        {
            match: /PluginUpgradeDirConflict:([^\s]+)/,
            text: (m) => t('pluginError.upgradeDirConflict', { name: m[1] }),
        },
        {
            match: /PluginUpgradeFailed:([^:]+):(.*)/,
            text: (m) =>
                t('pluginError.upgradeFailed', {
                    name: m[1],
                    reason: describePluginError(m[2] || t('common.unknownError')),
                }),
        },
        {
            match: /PluginNotSupportPlatform/,
            text: () => t('pluginError.platformUnsupported'),
        },
        {
            match: /PluginVersionNotMatch/,
            text: () => t('pluginError.versionTooLow'),
        },
        {
            match: /PluginEditionNotMatch/,
            text: () => t('pluginError.proRequired'),
        },
        {
            match: /PluginNotValid/,
            text: () => t('pluginError.notValid'),
        },
        {
            match: /PluginSystemProtected:([^\s]+)/,
            text: (m) => t('pluginError.systemProtected', { name: m[1] }),
        },
        {
            match: /PluginDisabled:([^\s]+)/,
            text: (m) => t('pluginError.disabled', { name: m[1] }),
        },
        {
            match: /PluginNotExists/,
            text: () => t('pluginError.notExists'),
        },
    ]
    for (const rule of rules) {
        const matched = message.match(rule.match)
        if (matched) {
            return rule.text(matched)
        }
    }
    return message
}
