import { HotkeyKeyItem, HotkeyKeySimpleItem } from '../../electron/mapi/keys/type'

export type ConfigRecord = {
    mainTrigger: HotkeyKeyItem
    detachWindowTrigger: HotkeyKeyItem
    fastPanelTrigger: HotkeyKeySimpleItem
    /** 是否已引导过 macOS 无障碍/录屏权限，避免每次开机重复弹出引导窗口 */
    permissionSetupGuided: boolean
}

export type PluginConfig = {
    autoDetach: boolean
    zoom: number
}

export enum PluginType {
    SYSTEM = 'system',
    STORE = 'store',
    ZIP = 'zip',
    DIR = 'dir',
}

export enum PluginEnv {
    DEV = 'dev',
    PROD = 'prod',
}

export type PluginPermissionType = 'ClipboardManage' | 'Api' | 'File' | never

export type PluginRecord = {
    // 以下配置信息和原始的 config.json 一致，未经过处理
    name: string
    title: string
    version: string
    logo: string
    main: string
    mainView?: string
    actions: ActionRecord[]
    mcp?: {
        tools?: MCPToolsRecord[]
    }
    description?: string
    preload?: string
    platform?: PlatformType[]
    versionRequire?: string
    editionRequire?: EditionType[]
    author?: string
    homepage?: string
    setting?: {
        autoDetach?: boolean
        detachPosition?: 'center' | 'left-top' | 'right-top' | 'left-bottom' | 'right-bottom'
        detachAlwaysOnTop?: boolean
        width?: string
        height?: string
        singleton?: boolean
        zoom?: number
        darkModeSupport?: boolean
        httpEntry?: boolean
        remoteWebCacheEnable?: boolean
        moreMenu?: {
            name: string
            title: string
        }[]
        preloadBase?: string
        nodeIntegration?: boolean
    }
    permissions?: PluginPermissionType[]
    development?: {
        env?: 'dev' | 'prod'
        main?: string
        mainView?: string
        showDevTools?: boolean
        showCodeDevTools?: boolean
        keepCodeDevTools?: boolean
        showViewDevTools?: boolean
    }

    type?: PluginType
    env?: PluginEnv
    runtime?: {
        // 插件运行的根目录
        root?: string | null
        // 配置信息
        config?: PluginConfig
        // 远程Web信息
        remoteWeb?: {
            userAgent?: string
            urlMap?: Record<string, string>
            types?: string[]
            domains?: string[]
            blocks?: string[]
        }
    }
}

export type PluginState = {
    value: string
    placeholder: string
    isVisible: boolean
}

export type ActionMatch =
    | ActionMatchText
    | ActionMatchKey
    | ActionMatchRegex
    | ActionMatchFile
    | ActionMatchImage
    | ActionMatchWindow
    | ActionMatchEditor

export enum ActionMatchTypeEnum {
    TEXT = 'text',
    KEY = 'key',
    REGEX = 'regex',
    IMAGE = 'image',
    FILE = 'file',
    WINDOW = 'window',
    EDITOR = 'editor',
}

export type ActionMatchBase = {
    type: ActionMatchTypeEnum
    name?: string
}

export type ActionMatchText = ActionMatchBase & {
    text: string
    minLength: number
    maxLength: number
}

export type ActionMatchKey = ActionMatchBase & {
    key: string
}

export type ActionMatchRegex = ActionMatchBase & {
    regex: string
    title: string
    minLength: number
    maxLength: number
}

export type ActionMatchFile = ActionMatchBase & {
    title: string
    minCount: number
    maxCount: number
    filterFileType: 'file' | 'directory'
    filterExtensions: string[]
}

export type ActionMatchImage = ActionMatchBase & {
    title: string
}

export type ActionMatchWindow = ActionMatchBase & {
    nameRegex: string
    titleRegex: string
    attrRegex: Record<string, string>
}

export type ActionMatchEditor = ActionMatchBase & {
    extensions: string[]
    fadTypes: string[]
}

export type SelectedContent = {
    type: 'file' | 'image' | 'text'
    files?: FileItem[]
    image?: string
    text?: string
}

export type ActiveWindow = {
    name: string
    title: string
    attr: Record<string, string>
    raw?: any
}

export type ClipboardDataType = {
    type: 'file' | 'image' | 'text'
    files?: FileItem[]
    image?: string
    text?: string
}

export type ClipboardHistoryRecord = {
    type: 'file' | 'image' | 'text'
    timestamp: number
    files?: FileItem[]
    image?: string
    text?: string
}

export type ActionRecord = {
    fullName?: string
    pluginName?: string
    name: string
    title: string
    matches: ActionMatch[]
    pluginType?: PluginType
    platform?: PlatformType[]
    icon?: string
    trackHistory?: boolean
    data?: {
        // type = command
        command?: string
        // type = view
        showFastPanel?: boolean
        showMainPanel?: boolean
        // type = code (list): open the native list as soon as the match rule hits
        autoOpen?: boolean
        // type = code (list): keep the current input when the list opens
        keepSearch?: boolean
    }

    type?: ActionTypeEnum
    runtime?: {
        searchScore?: number
        searchTitleMatched?: string
        match?: ActionMatch | null
        requestId?: string | null
        view?: {
            nodeIntegration?: boolean
            preloadBase?: string
            mainView?: string
            showViewDevTools?: boolean
            heightView?: number
        }
        matchFiles?: FileItem[]
        isPined?: boolean
        windowId?: number
        windowIndex?: number
        windowCount?: number
    }
}

export type MCPToolsRecord = {
    name: string
    description: string
    inputSchema: {
        type: 'object'
        properties: Record<string, { type: string; description?: string; default?: any }>
        required?: keyof MCPToolsRecord['inputSchema']['properties'][]
    }
}

export type PluginActionRecord = {
    pluginName: string
    actionName: string
}

export type ActionTypeCodeData = {
    actionName: string
}

export enum ActionTypeEnum {
    COMMAND = 'command',
    WEB = 'web',
    CODE = 'code',
    BACKEND = 'backend',
    VIEW = 'view',
}

export type FilePluginRecord = {
    icon: string
    title: string
    path: string
}

export type LaunchRecord = {
    type: 'plugin' | 'custom'
    pluginName: string
    name: string
    hotkey: HotkeyKeyItem
    keyword: string
}
