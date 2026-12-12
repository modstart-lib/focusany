import { PluginRecord, PluginType } from '../../types/Manager'

/**
 * 「已安装插件」页的展示规则：来源、权限说明、版本比较、错误文案。
 * 只做纯函数，页面与弹窗共用，避免文案散落在各处。
 */
export type PluginSourceKey = 'system' | 'store' | 'zip' | 'dir'

export const pluginSourceOf = (plugin: PluginRecord): { key: PluginSourceKey; label: string; color: string } => {
    switch (plugin.type) {
        case PluginType.SYSTEM:
            return { key: 'system', label: '内置', color: 'gray' }
        case PluginType.STORE:
            return { key: 'store', label: '市场包', color: 'arcoblue' }
        case PluginType.ZIP:
            return { key: 'zip', label: '本地 ZIP', color: 'green' }
        case PluginType.DIR:
            return { key: 'dir', label: '开发目录', color: 'orange' }
        default:
            return { key: 'dir', label: '未知来源', color: 'gray' }
    }
}

export const PLUGIN_SOURCE_FILTERS: { key: PluginSourceKey | 'all'; label: string }[] = [
    { key: 'all', label: '全部来源' },
    { key: 'store', label: '市场包' },
    { key: 'zip', label: '本地 ZIP' },
    { key: 'dir', label: '开发目录' },
    { key: 'system', label: '内置' },
]

export const PLUGIN_SORT_OPTIONS: { key: 'default' | 'recent' | 'name'; label: string }[] = [
    { key: 'default', label: '默认排序' },
    { key: 'recent', label: '最近安装' },
    { key: 'name', label: '按名称' },
]

/** 权限中文说明：title 是「它能做什么」，reason 是「为什么插件要它」 */
export const PLUGIN_PERMISSION_INFO: Record<string, { title: string; reason: string }> = {
    File: {
        title: '读写本机文件',
        reason: '插件要读写你选择的文件（例如批量重命名、压缩、导出）；没有这个权限时相关按钮会直接提示缺少权限',
    },
    ClipboardManage: {
        title: '读取与写入剪贴板',
        reason: '插件要监听或改写剪贴板内容（例如剪贴板历史、一键翻译选中的文字）',
    },
    Api: {
        title: '访问 FocusAny 官方接口',
        reason: '插件要用你的账号调用官方服务（例如同步收藏、发布插件），请求会带上你的登录状态',
    },
}

export const pluginPermissionTitle = (permission: string) => PLUGIN_PERMISSION_INFO[permission]?.title || permission

export const pluginPermissionReason = (permission: string) =>
    PLUGIN_PERMISSION_INFO[permission]?.reason || '插件申请了这个权限，但当前版本没有为它写中文说明'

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
    if (!timestamp) return '未知时间'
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
            text: () => '只支持 .zip 格式的插件包，请重新打包后再试',
        },
        {
            match: /PluginFormatError:-4/,
            text: () => '这个压缩包打不开：可能下载不完整或已损坏，请重新获取插件包',
        },
        {
            match: /PluginFormatError:-5/,
            text: () => '压缩包里没有 config.json，这不是一个 FocusAny 插件包',
        },
        {
            match: /PluginFormatError:-6/,
            text: () => '插件包的 config.json 不是合法 JSON（常见原因：多了逗号、用了单引号）',
        },
        {
            match: /PluginFormatError:-8/,
            text: () => '插件包的 config.json 缺少 name（插件标识）或 version（版本号）',
        },
        {
            match: /PluginFormatError:-9/,
            text: () => '压缩包解压后的 config.json 与包内声明不一致，插件包可能不完整',
        },
        {
            match: /PluginFormatError/,
            text: () => '插件包格式不正确，请确认它是按 FocusAny 规范打包的 .zip',
        },
        {
            match: /PluginInstallError/,
            text: () => '解压插件包失败：可能是压缩包损坏，或磁盘没有足够空间',
        },
        {
            match: /PluginAlreadyExists/,
            text: () => '已有同名插件。要覆盖升级请确认「用新包覆盖升级」，否则请先卸载旧版本',
        },
        {
            match: /PluginUpgradeDirConflict:([^\s]+)/,
            text: (m) => `插件「${m[1]}」来自开发目录，不能直接用 ZIP 覆盖。请到插件开发目录里更新源码后点「刷新」`,
        },
        {
            match: /PluginUpgradeFailed:([^:]+):(.*)/,
            text: (m) => `插件「${m[1]}」升级失败，旧版本已恢复可用。原因：${describePluginError(m[2] || '未知错误')}`,
        },
        {
            match: /PluginNotSupportPlatform/,
            text: () => '这个插件不支持当前系统',
        },
        {
            match: /PluginVersionNotMatch/,
            text: () => '这个插件要求更高版本的 FocusAny，请先升级应用',
        },
        {
            match: /PluginEditionNotMatch/,
            text: () => '这个插件需要 Pro 版 FocusAny',
        },
        {
            match: /PluginNotValid/,
            text: () => '插件目录里没有可用的 config.json，安装没有完成',
        },
        {
            match: /PluginSystemProtected:([^\s]+)/,
            text: (m) => `「${m[1]}」是内置插件，不能卸载或停用`,
        },
        {
            match: /PluginDisabled:([^\s]+)/,
            text: (m) => `插件「${m[1]}」已停用`,
        },
        {
            match: /PluginNotExists/,
            text: () => '插件不存在，可能已经被卸载',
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
