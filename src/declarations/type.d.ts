type DefsPage = {
    onShow: (cb: Function) => void
    onHide: (cb: Function) => void
    onMaximize: (cb: Function) => void
    onUnmaximize: (cb: Function) => void
    onEnterFullScreen: (cb: Function) => void
    onLeaveFullScreen: (cb: Function) => void
    onBroadcast: (type: string, cb: (data: any) => void) => void
    offBroadcast: (type: string, cb: (data: any) => void) => void
    registerCallPage: (
        name: string,
        cb: (resolve: (data: any) => void, reject: (error: string) => void, data: any) => void,
    ) => void
    createChannel: (cb: (data: any) => void) => string
    destroyChannel: (channel: string) => void
    ipcSendToHost: (channel: string, type: string, data?: any) => void
    ipcSend: (channel: string, type: string, data?: any) => void

    onPluginInit: (cb: Function) => void
    onPluginInitReady: (cb: Function) => void
    onPluginAlreadyOpened: (cb: Function) => void
    onPluginExit: (cb: Function) => void
    onPluginDetached: (cb: Function) => void
    onPluginState: (cb: Function) => void
    onPluginCodeInit: (cb: Function) => void
    onPluginCodeSetting: (cb: Function) => void
    onPluginCodeData: (cb: Function) => void
    onPluginCodeExit: (cb: Function) => void
    onSetSubInput: (cb: Function) => void
    onRemoveSubInput: (cb: Function) => void
    onSetSubInputValue: (cb: Function) => void
    onDetachSet: (cb: Function) => void
    onDetachWindowClosed: (cb: Function) => void
}
type DefsPluginInstallOption = {
    /** 允许同 id 覆盖升级 */
    upgrade?: boolean
    /** 来源展示（ZIP 包路径） */
    sourceFile?: string
}
type DefsPluginInstallResult = {
    name: string
    version: string
    previousVersion?: string | null
    upgraded?: boolean
    root?: string
    type?: string
}
type DefsPluginUninstallOption = {
    /** 一并删除插件数据（默认保留） */
    deleteData?: boolean
}
type DefsPluginUninstallResult = {
    name: string
    removed: string[]
    kept: string[]
    docsRemoved: number
    data: {
        dir: string
        dirExists: boolean
        dirSize: number
        storageKeys: number
        docCount: number
    }
}
type DefsMapi = {
    app: {
        getPreload: () => Promise<string>
        resourcePathResolve: (filePath: string) => Promise<string>
        extraPathResolve: (filePath: string) => Promise<string>
        platformName: () => 'win' | 'osx' | 'linux' | null
        platformArch: () => 'x86' | 'arm64' | null
        isPlatform: (platform: 'win' | 'osx' | 'linux') => boolean
        quit: () => Promise<void>
        restart: () => Promise<void>
        windowMin: (name?: string) => Promise<void>
        windowMax: (name?: string) => Promise<void>
        windowSetSize: (
            name: string | null,
            width: number,
            height: number,
            option?: {
                includeMinimumSize?: boolean
                center?: boolean
            },
        ) => Promise<void>
        windowOpen: (name: string, option?: any) => Promise<void>
        windowHide: (name?: string) => Promise<void>
        windowClose: (name?: string) => Promise<void>
        windowMove: (
            name: string | null,
            data: {
                mouseX: number
                mouseY: number
                width: number
                height: number
            },
        ) => Promise<void>
        openExternal: (url: string) => Promise<void>
        openPath: (url: string) => Promise<void>
        showItemInFolder: (url: string) => Promise<void>
        appEnv: () => Promise<any>
        setRenderAppEnv: (env: any) => Promise<void>
        isDarkMode: () => Promise<boolean>
        shell: (
            command: string,
            option?: {
                cwd?: string
                outputEncoding?: string
                shell?: boolean
            },
        ) => Promise<void>
        spawnShell: (
            command: string | string[],
            option: {
                stdout?: (data: string, process: any) => void
                stderr?: (data: string, process: any) => void
                success?: (process: any) => void
                error?: (msg: string, exitCode: number, process: any) => void
                cwd?: string
                outputEncoding?: string
                env?: Record<string, any>
                shell?: boolean
            } | null,
        ) => Promise<{
            stop: () => void
            send: (data: any) => void
            result: () => Promise<string>
        }>
        spawnBinary: (
            binary: string,
            args: string[],
            option?: {
                stdout?: (data: string, process: any) => void
                stderr?: (data: string, process: any) => void
                success?: (process: any) => void
                error?: (msg: string, exitCode: number, process: any) => void
                cwd?: string
                outputEncoding?: string
                env?: Record<string, any>
                shell?: boolean
            } | null,
        ) => Promise<string>
        availablePort: (start: number, lockKey?: string, lockTime?: number) => Promise<number>
        fixExecutable: (executable: string) => Promise<void>
        getClipboardText: () => Promise<string>
        setClipboardText: (text: string) => Promise<void>
        getClipboardImage: () => Promise<string>
        setClipboardImage: (image: string) => Promise<void>
        getUserAgent: () => string
        toast: (
            msg: string,
            option?: {
                duration?: number
                status?: 'success' | 'error'
            },
        ) => Promise<void>
        setupList: () => Promise<
            {
                name: string
                title: string
                status: 'success' | 'fail'
                desc: string
                steps: {
                    title: string
                    image: string
                }[]
            }[]
        >
        setupOpen: (name: string) => Promise<void>
        setupIsOk: () => Promise<boolean>
        getBuildInfo: () => Promise<{
            buildTime: string
        }>
        collect: (options?: {}) => Promise<any>
        setAutoLaunch: (enable: boolean, options?: {}) => Promise<boolean>
        getAutoLaunch: (options?: {}) => Promise<boolean>
        cliStatus: (option?: { dir?: string }) => Promise<{
            supported: boolean
            installed: boolean
            broken: boolean
            conflict: boolean
            linkPath: string | null
            targetPath: string | null
            binaryPath: string | null
            installDir: string | null
            dirInPath: boolean
            resolvedPath: string | null
            pathUpdated: boolean
            message: string | null
        }>
        cliInstall: (option?: { dir?: string; overwrite?: boolean }) => Promise<{
            supported: boolean
            installed: boolean
            broken: boolean
            conflict: boolean
            linkPath: string | null
            targetPath: string | null
            binaryPath: string | null
            installDir: string | null
            dirInPath: boolean
            resolvedPath: string | null
            pathUpdated: boolean
            message: string | null
        }>
        cliUninstall: (option?: { dir?: string }) => Promise<{
            supported: boolean
            installed: boolean
            broken: boolean
            conflict: boolean
            linkPath: string | null
            targetPath: string | null
            binaryPath: string | null
            installDir: string | null
            dirInPath: boolean
            resolvedPath: string | null
            pathUpdated: boolean
            message: string | null
        }>
    }
    workflow: {
        list: () => Promise<any[]>
        get: (id: string) => Promise<any>
        insert: (payload: any) => Promise<any>
        update: (payload: any) => Promise<any>
        delete: (id: string) => Promise<void>
        run: (id: string, option?: any) => Promise<any>
        emit: (eventName: string) => Promise<any[]>
        listLog: () => Promise<any[]>
        listModels: () => Promise<
            {
                providerId: string
                providerLogo: string
                providerTitle: string
                modelId: string
                modelName: string
            }[]
        >
    }
    config: {
        get: (key: string, defaultValue: any = null) => Promise<any>
        set: (key: string, value: any) => Promise<void>
        all: () => Promise<any>
        getEnv: (key: string, defaultValue: any = null) => Promise<any>
        setEnv: (key: string, value: any) => Promise<void>
        allEnv: () => Promise<any>
    }
    log: {
        root: () => string
        info: (msg: string, data: any = null) => Promise<void>
        error: (msg: string, data: any = null) => Promise<void>
        collect: (option?: { startTime?: string; endTime?: string; limit?: number }) => Promise<string>
    }
    storage: {
        all: () => Promise<any>
        get: (group: string, key: string, defaultValue: any) => Promise<any>
        set: (group: string, key: string, value: any) => Promise<void>
        write: (group: string, value: any) => Promise<void>
        read: (group: string, defaultValue: any = null) => Promise<any>
    }
    db: {
        execute: (sql: string, params: any = []) => Promise<any>
        insert: (sql: string, params: any = []) => Promise<any>
        first: (sql: string, params: any = []) => Promise<any>
        select: (sql: string, params: any = []) => Promise<any>
        update: (sql: string, params: any = []) => Promise<any>
        delete: (sql: string, params: any = []) => Promise<any>
    }
    kvdb: {
        put: (name: string, data: Doc<any>) => Promise<any>
        putForce: (name: string, data: Doc<any>) => Promise<any>
        get: (name: string, id: string) => Promise<any>
        remove: (name: string, doc: Doc<any> | string) => Promise<any>
        bulkDocs: (name: string, docs: any[]) => Promise<any>
        allDocs: (name: string, key: string) => Promise<any>
        allKeys: (name: string, key: string) => Promise<string[]>
        count: (name: string, key: string) => Promise<any>
        postAttachment: (name: string, docId: string, attachment: any, type: string) => Promise<any>
        getAttachment: (name: string, docId: string) => Promise<any>
        getAttachmentType: (name: string, docId: string) => Promise<any>
        dumpToFile: (file: string) => Promise<void>
        importFromFile: (file: string) => Promise<void>
        testWebdav: (option: { url: string; username: string; password: string }) => Promise<void>
        dumpToWebDav: (
            file: string,
            option: {
                url: string
                username: string
                password: string
            },
        ) => Promise<void>
        importFromWebDav: (
            file: string,
            option: {
                url: string
                username: string
                password: string
            },
        ) => Promise<void>
        listWebDav: (
            dir: string,
            option: {
                url: string
                username: string
                password: string
            },
        ) => Promise<any[]>
    }
    file: {
        getPathForFile: (file: File) => string
        fullPath: (path: string) => Promise<string>
        exists: (path: string, option?: { isDataPath?: boolean }) => Promise<boolean>
        isDirectory: (path: string, option?: { isDataPath?: boolean }) => Promise<boolean>
        mkdir: (path: string, option?: { isDataPath?: boolean }) => Promise<void>
        list: (
            path: string,
            option?: { isDataPath?: boolean },
        ) => Promise<
            {
                name: string
                pathname: string
                isDirectory: boolean
                size: number
                lastModified: number
            }[]
        >
        listAll: (path: string, option?: { isDataPath?: boolean }) => Promise<any[]>
        write: (path: string, data: any, option?: { isDataPath?: boolean }) => Promise<void>
        writeBuffer: (path: string, data: any, option?: { isDataPath?: boolean }) => Promise<void>
        writeStream: (path: string, stream: any, option?: { isDataPath?: boolean }) => Promise<void>
        read: (path: string, option?: { isDataPath?: boolean }) => Promise<any>
        readBuffer: (path: string, option?: { isDataPath?: boolean }) => Promise<any>
        readStream: (path: string, option?: { isDataPath?: boolean }) => Promise<ReadableStream | null>
        deletes: (path: string, option?: { isDataPath?: boolean }) => Promise<void>
        clean: (paths: string[], option?: { isDataPath?: boolean }) => Promise<void>
        rename: (
            pathOld: string,
            pathNew: string,
            option?: {
                isDataPath?: boolean
                overwrite?: boolean
            },
        ) => Promise<void>
        copy: (
            pathOld: string,
            pathNew: string,
            option?: {
                isDataPath?: boolean
                overwrite?: boolean
            },
        ) => Promise<void>
        temp: (ext: string = 'tmp', prefix: string = 'file', suffix: string = '') => Promise<string>
        tempDir: (prefix: string = 'dir') => Promise<string>
        watchText: (
            path: string,
            callback: (data: {}) => void,
            option?: {
                isDataPath?: boolean
                limit?: number
            },
        ) => Promise<{
            stop: Function
        }>
        appendText: (path: string, data: any, option?: { isDataPath?: boolean }) => Promise<void>
        download: (
            url: string,
            path?: string | null,
            option?: {
                isDataPath?: boolean
                userAgent?: string
                progress?: (percent: number, total: number) => void
            },
        ) => Promise<string>
        openFile: (
            options: {
                filters?: {
                    name: string
                    extensions: string[]
                }[]
                properties?: 'multiSelections'[]
            } = {},
        ) => Promise<string | null>
        openDirectory: (options: {} = {}) => Promise<string | null>
        openSave: (options: {} = {}) => Promise<string | null>
        ext: (path: string) => Promise<string>
        stat: (
            path: string,
            option?: { isDataPath?: boolean },
        ) => Promise<{
            size: number
            isDirectory: boolean
            lastModified: number
        }>
        textToName: (text: string, ext: string = '', maxLimit: number = 100) => string
        pathToName: (path: string, includeExt: boolean = true, maxLimit: number = 100) => string
        hubRootDefault: () => Promise<string>
        hubRoot: () => Promise<string>
        hubSave: (
            file: string,
            option?: {
                ext?: string
                returnFullPath?: boolean
                ignoreWhenInHub?: boolean
                cleanOld?: boolean
                saveGroup?: string
                savePath?: string
                savePathParam?: {
                    [key: string]: any
                }
            },
        ) => Promise<string>
        hubSaveContent: (
            content: string,
            option: {
                ext: string
                returnFullPath?: boolean
                saveGroup?: string
                savePath?: string
                savePathParam?: {
                    [key: string]: any
                }
            },
        ) => Promise<string>
        hubDelete: (
            file: string,
            option?: {
                isDataPath?: boolean
                ignoreWhenNotInHub?: boolean
                tryLaterWhenFailed?: boolean
            },
        ) => Promise<void>
        hubFullPath: (file: string) => Promise<string>
        hubFile: (
            ext: string,
            option?: {
                returnFullPath?: boolean
                saveGroup?: string
                savePath?: string
                savePathParam?: {
                    [key: string]: any
                }
            },
        ) => Promise<string>
        isHubFile: (file: string) => Promise<boolean>
        cacheForget: (key: any) => Promise<void>
        cacheSet: (key: any, data: any) => Promise<void>
        cacheGet: <T>(key: any) => Promise<T | null>
        cacheGetPath: (key: any) => Promise<string | null>
    }
    updater: {
        checkForUpdate: () => Promise<ApiResult<any>>
        getCheckAtLaunch: () => Promise<'yes' | 'no'>
        setCheckAtLaunch: (value: 'yes' | 'no') => Promise<void>
    }
    statistics: {
        tick: (name: string, data: any = null) => Promise<void>
    }
    event: {
        send: (name: string, type: string, data: any) => void
        callPage: (
            name: string,
            type: string,
            data?: any,
            option?: {
                waitReadyTimeout?: number
                timeout?: number
            },
        ) => Promise<ApiResult<any>>
        channelSend: (channel: string, data: any) => Promise<void>
    }
    user: {
        open: (option?: {
            readyParam: {
                page?: string
                [key: string]: any
            }
        }) => Promise<void>
        get: () => Promise<{
            apiToken: string
            user: {
                id: string
                name: string
                avatar: string
            }
            data: {}
            basic: {}
        }>
        refresh: () => Promise<void>
        getApiToken: () => Promise<string>
        getWebEnterUrl: (url: string) => Promise<string>
        openWebUrl: (url: string) => Promise<void>
        apiPost: (
            url: string,
            data: Record<string, any>,
            option?: {
                throwException?: boolean
            },
        ) => Promise<any>
    }
    misc: {
        getZipFileContent: (path: string, pathInZip: string) => Promise<string>
        unzip: (zipPath: string, dest: string, option?: { process: Function }) => Promise<void>
        zip: (zipPath: string, sourceDir: string, option?: { end?: (archive: any) => void }) => Promise<void>
        request: (option: {
            url: string
            method?: 'GET' | 'POST'
            responseType?: 'json' | 'text' | 'arraybuffer'
            headers?: any
            data?: any
        }) => Promise<any>
    }
    manager: {
        getConfig: () => Promise<ConfigRecord>
        setConfig: (config: ConfigRecord) => Promise<void>

        getMcpServer: () => Promise<string>
        getMcpInfo: () => Promise<{
            tools: {
                name: string
                description: string
                inputSchema?: {
                    type?: string
                    properties?: Record<
                        string,
                        {
                            type?: string
                            title?: string
                            description?: string
                            default?: any
                            enum?: any[]
                        }
                    >
                    required?: string[]
                }
            }[]
        }>

        isShown: () => Promise<boolean>
        show: () => Promise<void>
        hide: () => Promise<void>

        getClipboardContent: () => Promise<ClipboardDataType | null>
        getClipboardChangeTime: () => Promise<number>
        getSelectedContent: () => Promise<SelectedContent>

        searchFastPanelAction: (
            query: {
                currentFiles: any[]
                currentImage: string
            },
            option?: {},
        ) => Promise<{
            matchActions: ActionRecord[]
            viewActions: ActionRecord[]
        }>
        listDetachWindowActions: (option?: {}) => Promise<ActionRecord[]>
        searchAction: (
            query: {
                keywords: string
                currentFiles: any[]
                currentImage: string
            },
            option?: {},
        ) => Promise<{
            detachWindowActions: ActionRecord[]
            searchActions: ActionRecord[]
            matchActions: ActionRecord[]
            viewActions: ActionRecord[]
            historyActions: ActionRecord[]
            pinActions: ActionRecord[]
        }>
        subInputChange: (keywords: string, option?: {}) => void

        openPlugin: (pluginName: string, option?: {}) => Promise<void>
        openAction: (action: ActionRecord) => Promise<void>
        openActionCode: (id: string | null) => Promise<void>
        searchActionCode: (keywords: string | null) => Promise<void>
        openActionWindow: (type: 'open', action: ActionRecord) => Promise<void>

        closeMainPlugin: (option?: {}) => Promise<void>
        openMainPluginDevTools: (option?: {}) => Promise<void>
        openMainPluginLog: (option?: {}) => Promise<void>

        detachPlugin: (option?: {}) => Promise<void>
        listPlugin: (option?: {}) => Promise<PluginRecord[]>
        installPlugin: (fileOrPath: string, option?: DefsPluginInstallOption) => Promise<DefsPluginInstallResult>
        refreshInstallPlugin: (pluginName: string, option?: {}) => Promise<void>
        uninstallPlugin: (pluginName: string, option?: DefsPluginUninstallOption) => Promise<DefsPluginUninstallResult>
        setPluginEnabled: (pluginName: string, enabled: boolean) => Promise<boolean>
        cleanPluginData: (pluginName: string) => Promise<any>
        listPluginData: () => Promise<any[]>
        pluginDataInfo: (pluginName: string) => Promise<any>
        inspectPluginPackage: (file: string) => Promise<any>
        getPluginInstalledVersion: (pluginName: string, option?: {}) => Promise<boolean>
        importPluginApp: (input: string, option?: {}) => Promise<any>
        pluginImportContext: (input: string, option?: {}) => Promise<any>
        listDisabledActionMatch: (option?: {}) => Promise<any>
        toggleDisabledActionMatch: (
            pluginName: string,
            actionName: string,
            matchName: string,
            option?: {},
        ) => Promise<boolean>
        listPinAction: (option?: {}) => Promise<any>
        togglePinAction: (pluginName: string, actionName: string, option?: {}) => Promise<boolean>
        showLog: (pluginName: string, option?: {}) => Promise<void>
        clearCache: (option?: {}) => Promise<void>
        hotKeyWatch: (option?: {}) => Promise<void>
        hotKeyUnwatch: (option?: {}) => Promise<void>

        toggleDetachPluginAlwaysOnTop: (alwaysOnTop: boolean, option?: {}) => Promise<boolean>
        setDetachPluginZoom: (zoom: number, option?: {}) => Promise<void>
        firePluginMoreMenuClick: (name: string, option?: {}) => Promise<void>
        fireDetachOperateClick: (name: string, option?: {}) => Promise<void>
        closeDetachPlugin: (option?: {}) => Promise<void>
        openDetachPluginDevTools: (option?: {}) => Promise<void>
        openDetachPluginLog: (option?: {}) => Promise<void>
        setPluginAutoDetach: (autoDetach: boolean, option?: {}) => Promise<void>
        getPluginConfig: (pluginName: string, option?: {}) => Promise<PluginConfig>

        listFilePluginRecords: (option?: {}) => Promise<FilePluginRecord[]>
        updateFilePluginRecords: (records: FilePluginRecord[], option?: {}) => Promise<void>

        listLaunchRecords: (option?: {}) => Promise<LaunchRecord[]>
        updateLaunchRecords: (records: LaunchRecord[], option?: {}) => Promise<void>

        storeInstall: (
            pluginName: string,
            option?: {
                version?: string
            },
        ) => Promise<void>
        storePublish: (
            pluginName: string,
            option?: {
                version?: string
            },
        ) => Promise<BaseResult>
        storePublishInfo: (
            pluginName: string,
            option?: {
                version?: string
            },
        ) => Promise<void>
        storeInstallingInfo: (pluginName: string) => Promise<{
            isInstalling: boolean
            percent: number
        }>

        historyClear: (option?: {}) => Promise<void>
        historyDelete: (pluginName: string, actionName: string, option?: {}) => Promise<void>
    }
}

declare global {
    interface Window {
        __page: DefsPage
        $mapi: DefsMapi
        focusany: FocusAnyApi
    }

    const __page: DefsPage
    const $mapi: DefsMapi
    const focusany: FocusAnyApi
}

export {}
