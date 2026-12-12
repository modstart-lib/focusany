/// <reference path="electron-browser-window.d.ts"/>
/// <reference path="electron.d.ts"/>

declare interface Window {
    focusany: FocusAnyApi;
}

type DbDoc<T extends {} = Record<string, any>> = {
    _id: string;
    _rev?: string;
} & T;

interface DbReturn {
    id: string;
    rev?: string;
    ok?: boolean;
    error?: boolean;
    name?: string;
    message?: string;
}

declare type BaseResult<T = any> = {
    code: number;
    msg: string;
    data?: T;
};

/** 多模态消息内容片段：纯文本或图片（OpenAI 兼容格式，需模型支持视觉） */
declare type LlmMessageContentPart =
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } };

/** 聊天消息：content 支持纯文本或含图片的多模态片段数组 */
declare type LlmChatMessage = {
    role: string;
    content: string | LlmMessageContentPart[];
};

/** 工具定义（Function Calling，OpenAI 兼容格式，需模型支持工具调用） */
declare type LlmTool = {
    type: "function";
    function: {
        name: string;
        description?: string;
        parameters?: Record<string, any>;
    };
};

/** 工具选择策略：auto/none/required 或指定具体函数 */
declare type LlmToolChoice =
    | "auto"
    | "none"
    | "required"
    | { type: "function"; function: { name: string } };

/** llmChat / llmChatJson 的入参 */
declare type LlmChatCallInfo = {
    providerId: string;
    modelId: string;
    /** 可选系统提示词 */
    systemPrompt?: string;
    /** 用户消息。与 messages 至少提供其一 */
    prompt?: string;
    /** 完整消息列表（多轮/自定义 role）。与 prompt 至少提供其一；同时提供 systemPrompt 时会插到最前。content 支持含图片（image_url）的多模态数组 */
    messages?: LlmChatMessage[];
    /**
     * 推理（思考链）控制，通用布尔或对象（底层按模型自动适配格式）：
     *  - false：关闭（DeepSeek 系 thinking.disabled；OpenAI o 系 reasoning_effort=low）
     *  - true / 缺省：开启
     *  - { enabled, effort }：enabled=false 关闭；effort 设置思考强度（o 系）
     */
    reasoning?: boolean | { enabled?: boolean; effort?: "low" | "medium" | "high" };
    /** 最大返回 token 数（请求体 max_tokens） */
    maxTokens?: number;
    /** 采样温度 0~2（请求体 temperature） */
    temperature?: number;
    /** 核采样 0~1（请求体 top_p） */
    topP?: number;
    /** 停止序列（请求体 stop） */
    stop?: string | string[];
    /** 存在惩罚 -2~2（请求体 presence_penalty） */
    presencePenalty?: number;
    /** 频率惩罚 -2~2（请求体 frequency_penalty） */
    frequencyPenalty?: number;
    /** 随机种子（请求体 seed） */
    seed?: number;
    /** 工具定义列表（Function Calling，仅支持工具调用的模型可用，请求体 tools） */
    tools?: LlmTool[];
    /** 工具选择策略（请求体 tool_choice）：auto/none/required 或指定具体函数 */
    toolChoice?: LlmToolChoice;
};

declare type PlatformType = "win" | "osx" | "linux";

/** 插件文件资源下载进度 */
declare type AssetProgressResult = {
    /** 下载总字节数 */
    total: number;
    /** 已下载字节数 */
    completed: number;
    /** 下载进度 0~100 */
    percent: number;
    /** 下载速度 bytes/s */
    speed: number;
    /** 下载状态：downloading / completed / failed */
    status: "downloading" | "completed" | "failed";
    /** 错误信息（status=failed 时存在） */
    error?: string;
};

/** 插件文件资源下载选项 */
declare type AssetDownloadOptions = {
    /** 连接/分段空闲超时时间（秒），默认 60 */
    timeout?: number;
    /** 期望的 sha256，传入则必须校验通过 */
    sha256?: string;
    /** 期望的文件字节数 */
    size?: number;
    /** 并行分片数，默认 4，上限 8 */
    concurrency?: number;
};

/** 运行时依赖的平台架构 */
declare type RuntimeArch = "x64" | "arm64";

/** 运行时依赖的安装状态 */
declare type RuntimeState = "not-installed" | "installing" | "installed" | "failed";

/** 已安装的运行时依赖 */
declare type FocusAnyRuntimeInfo = {
    /** 运行时名字，如 ffmpeg / python */
    name: string;
    /** 已安装版本，如 6.1.1 / 3.12.16 */
    version: string;
    /** 平台：windows 为 win32 */
    platform: "linux" | "darwin" | "win32";
    arch: RuntimeArch;
    /** 安装目录绝对路径（跨重启稳定） */
    root: string;
    /** 可执行文件目录绝对路径 */
    binDir: string;
    /** 逻辑名 → 可执行文件绝对路径，如 { ffmpeg: "/…/bin/ffmpeg" } */
    bins: Record<string, string>;
    /** 需要追加的环境变量（已解析为绝对路径），如 PYTHONHOME / PYTHONPATH */
    env: Record<string, string>;
    /** 安装后执行 --version 得到的第一行 */
    binsVersion?: Record<string, string>;
    /** 下载体积（字节） */
    size?: number;
    /** 安装时间戳（毫秒） */
    installedAt?: number;
};

/** 插件声明的一条运行时依赖及其当前状态 */
declare type FocusAnyRuntimeDeclared = {
    name: string;
    /** 展示名（中文） */
    title: string;
    /** 是否必需依赖 */
    required: boolean;
    /** 插件声明的版本范围 */
    versionRange: string;
    state: RuntimeState;
    /** 已安装信息，未安装为 null */
    installed: FocusAnyRuntimeInfo | null;
    /** 下载体积（字节），未知为 0 */
    size: number;
    /** 当前平台清单里可安装的版本 */
    availableVersions: string[];
};

/** 运行时依赖安装进度 */
declare type FocusAnyRuntimeProgress = {
    name: string;
    version: string;
    status: "downloading" | "verifying" | "extracting" | "completed" | "failed" | "cancelled";
    total: number;
    completed: number;
    percent: number;
    speed: number;
    error?: string;
};

/** 运行时依赖选项 */
declare type RuntimeOption = { version?: string };

declare type EditionType = "open" | "pro";

declare type PluginEvent = "ClipboardChange" | "UserChange";

declare type HotkeyModifierType = "Control" | "Option" | "Command" | "Ctrl" | "Alt" | "Win" | "Meta" | "Shift";

declare type HotkeyType = { key: string; modifiers: HotkeyModifierType[] };

declare type HotkeyQuickType = "save";

declare type ActionMatch =
    | ActionMatchText
    | ActionMatchKey
    | ActionMatchRegex
    | ActionMatchFile
    | ActionMatchImage
    | ActionMatchWindow
    | ActionMatchEditor;

declare enum ActionMatchTypeEnum {
    TEXT = "text",
    KEY = "key",
    REGEX = "regex",
    IMAGE = "image",
    FILE = "file",
    WINDOW = "window",
    EDITOR = "editor",
}

type SearchQuery = {
    keywords: string;
    currentFiles?: FileItem[];
    currentImage?: string;
    currentText?: string;
};

type FileItem = {
    name: string;
    isDirectory: boolean;
    isFile: boolean;
    path: string;
    fileExt: string;
};

type ActionCodeSetting = {
    type: "list",
    placeholder: string;
}

type ActionCodeExecuteResultItem = {
    id: string;
    icon: string;
    title: string;
    description: string;
    loading?: boolean;
    // additional data
    [key: string]: any;
}

type ActionCodeExecuteResult = {
    command: "data" | "none" | "error" | "close" | "clear";
    // set placeholder when placeholder is set
    placeholder?: string;
    // command === data
    items?: ActionCodeExecuteResultItem[],
    // command === error
    error?: string;
    // additional data
    [key: string]: any;
}

declare type ActionMatchBase = {
    type: ActionMatchTypeEnum;
    name?: string;
};

declare type ActionMatchText = ActionMatchBase & {
    text: string;
    minLength: number;
    maxLength: number;
};

declare type ActionMatchKey = ActionMatchBase & {
    key: string;
};

declare type ActionMatchRegex = ActionMatchBase & {
    regex: string;
    title: string;
    minLength: number;
    maxLength: number;
};

declare type ActionMatchFile = ActionMatchBase & {
    title: string;
    minCount: number;
    maxCount: number;
    filterFileType: "file" | "directory";
    filterExtensions: string[];
};

declare type ActionMatchImage = ActionMatchBase & {
    title: string;
};

declare type ActionMatchWindow = ActionMatchBase & {
    nameRegex: string;
    titleRegex: string;
    attrRegex: Record<string, string>;
};

declare type ActionMatchEditor = ActionMatchBase & {
    extensions: string[];
    fadTypes: string[];
};

interface PluginAction {
    fullName?: string;
    name: string;
    title: string;
    matches: ActionMatch[];
    platform?: PlatformType[];
    icon?: string;
    type?: "command" | "web" | "code" | "backend";
}

declare type CallPageOption = {
    // default 10000 ms
    waitReadyTimeout?: number,
    // default 60000 ms
    timeout?: number;
    // default true, if false the render function will not work
    showWindow?: boolean;
    // default true
    autoClose?: boolean;
}

interface FocusAnyApi {

    /**
     * set log listener
     * @param callback
     */
    onLog(callback: (label: string, data?: any) => void): void;

    /**
     * Plugin application initialization complete callback
     * @param callback
     */
    onPluginReady(
        callback: (data: {
            actionName: string;
            actionMatch: ActionMatch | null;
            actionMatchFiles: FileItem[];
            requestId: string;
            reenter: boolean;
            isView: boolean;
            type: "action" | "callPage"
        }) => void
    ): void;

    /**
     * Plugin application exit callback
     * @param callback
     */
    onPluginExit(callback: Function): void;

    /**
     * Plugin event listener
     * @param event
     * @param callback
     */
    onPluginEvent(event: PluginEvent, callback: (data: any) => void): void;

    /**
     * Plugin event unbind
     * @param event
     * @param callback
     */
    offPluginEvent(event: PluginEvent, callback: (data: any) => void): void;

    /**
     * Plugin event unbind all
     * @param event
     */
    offPluginEventAll(event: PluginEvent): void;

    /**
     * plugin more menu click
     * @param callback
     */
    onMoreMenuClick(callback: (data: { name: string }) => void): void;

    /**
     * register hotkey
     * @param key
     * @param callback
     */
    registerHotkey(key: string | string[] | HotkeyQuickType | HotkeyType | HotkeyType[], callback: () => void): void;

    /**
     * unregister all hotkey
     */
    unregisterHotkeyAll(): void;

    /**
     * Check if plugin main window is shown
     */
    isMainWindowShown(): boolean;

    /**
     * Hide plugin main window
     */
    hideMainWindow(): void;

    /**
     * Show plugin main window
     */
    showMainWindow(): void;

    /**
     * Check if fast panel window is shown
     */
    isFastPanelWindowShown(): boolean;

    /**
     * Show fast panel window
     */
    showFastPanelWindow(): void;

    /**
     * Hide fast panel window
     */
    hideFastPanelWindow(): void;

    /**
     * Set plugin height
     * @param height
     */
    setExpendHeight(height: number): void;

    /**
     * Set input box listener
     * @param onChange
     * @param placeholder
     * @param isFocus
     * @param isVisible
     */
    setSubInput(
        onChange: (keywords: string) => void,
        placeholder?: string,
        isFocus?: boolean,
        isVisible?: boolean
    ): void;

    /**
     * Remove input box listener
     */
    removeSubInput(): void;

    /**
     * Set sub input box value
     * @param value
     */
    setSubInputValue(value: string): void;

    /**
     * Sub input box lose focus
     */
    subInputBlur(): void;

    /**
     * Get plugin root directory
     */
    getPluginRoot(): string;

    /**
     * Get plugin configuration
     */
    getPluginConfig(): {
        name: string;
        title: string;
        version: string;
        logo: string;
    } | null;

    /**
     * Get plugin information
     */
    getPluginInfo(): {
        nodeIntegration: boolean;
        preloadBase: string;
        preload: string;
        main: string;
        mainView: string;
        width: number;
        height: number;
        autoDetach: boolean;
        singleton: boolean;
        zoom: number;
    };

    /**
     * Get plugin environment
     */
    getPluginEnv(): "dev" | "prod";

    /**
     * Get plugin query information
     * @param requestId
     */
    getQuery(requestId: string): SearchQuery;

    /**
     * Create browser window
     * @param url
     * @param options
     * @param callback
     */
    createBrowserWindow(
        url: string,
        options: BrowserWindow.InitOptions,
        callback?: () => void
    ): BrowserWindow.WindowInstance;

    /**
     * Close plugin
     */
    outPlugin(): void;

    /**
     * Check if dark theme
     */
    isDarkColors(): boolean;

    /**
     * Show user login dialog
     */
    showUserLogin(): void;

    /**
     * Get user information
     */
    getUser(): {
        isLogin: boolean;
        avatar: string;
        nickname: string;
        vipFlag: string;
        deviceCode: string;
        openId: string;
    };

    /**
     * Get user server-side temporary token
     */
    getUserAccessToken(): Promise<{
        token: string;
        expireAt: number;
    }>;

    /**
     * List plugin goods
     * @param query
     */
    listGoods(query?: { ids?: string[] }): Promise<
        {
            id: string;
            title: string;
            cover: string;
            priceType: "fixed" | "dynamic";
            fixedPrice: string;
            description: string;
        }[]
    >;

    /**
     * Create order and display payment
     * @param options Order parameters
     */
    openGoodsPayment(options: {
        /**
         * Plugin goods ID
         */
        goodsId: string;
        /**
         * Plugin goods price, no need to pass for fixed price goods, dynamic price goods need to pass price, e.g. 0.01
         */
        price?: string;
        /**
         * Third-party order ID, string, max length 64 characters
         */
        outOrderId?: string;
        /**
         * Parameter data, length not exceeding 200 characters
         */
        outParam?: string;
    }): Promise<{
        /**
         * Whether payment is successful
         */
        paySuccess: boolean;
    }>;

    /**
     * Query plugin goods orders
     * @param options
     */
    queryGoodsOrders(options: {
        /**
         * Plugin goods ID, optional
         */
        goodsId?: string;
        /**
         * Page number, starting from 1, optional
         */
        page?: number;
        /**
         * Page size, optional, default is 10
         */
        pageSize?: number;
    }): Promise<{
        /**
         * Current page number
         */
        page: number;
        /**
         * Total number of orders
         */
        total: number;
        /**
         * Order list
         */
        records: {
            /**
             * Order ID
             */
            id: string;
            /**
             * Goods ID
             */
            goodsId: string;
            /**
             * Status: Paid: Paid, Unpaid: Unpaid
             */
            status: "Paid" | "Unpaid";
        }[];
    }>;

    /**
     * Request official API
     *
     * Requires the "Api" permission; without it the call rejects with
     * `error.code === 'ApiPermissionDenied'`.
     */
    apiPost(url: string, body: any, option: {}): Promise<BaseResult>;

    /**
     * Dynamically set plugin action
     * @param action
     */
    setAction(action: PluginAction | PluginAction[]): void;

    /**
     * Remove plugin action
     * @param name
     */
    removeAction(name: string): void;

    /**
     * Get plugin actions
     * @param names
     */
    getActions(names?: string[]): PluginAction[];

    /**
     * Open plugin action
     * @param keywordsOrAction
     * @param query
     */
    redirect(keywordsOrAction: string | string[], query?: SearchQuery): void;

    /**
     * Show toast notification
     * @param body
     * @param options
     */
    showToast(
        body: string,
        options?: {
            duration?: number;
            status?: "info" | "success" | "error";
        }
    ): void;

    /**
     * Show notification
     * @param body
     * @param clickActionName
     */
    showNotification(body: string, clickActionName?: string): void;

    /**
     * Show message box
     * @param message
     * @param options
     * @return true if "yes" is clicked, false if "no" is clicked
     */
    showMessageBox(
        message: string,
        options: {
            title?: string;
            yes?: string;
            no?: string;
        }
    ): boolean;

    /**
     * Show open file dialog
     * @param options
     */
    showOpenDialog(options: {
        title?: string;
        defaultPath?: string;
        buttonLabel?: string;
        filters?: { name: string; extensions: string[] }[];
        properties?: Array<
            | "openFile"
            | "openDirectory"
            | "multiSelections"
            | "showHiddenFiles"
            | "createDirectory"
            | "promptToCreate"
            | "noResolveAliases"
            | "treatPackageAsDirectory"
            | "dontAddToRecent"
        >;
        message?: string;
        securityScopedBookmarks?: boolean;
    }): string[] | undefined;

    /**
     * Show save file dialog
     * @param options
     */
    showSaveDialog(options: {
        title?: string;
        defaultPath?: string;
        buttonLabel?: string;
        filters?: { name: string; extensions: string[] }[];
        message?: string;
        nameFieldLabel?: string;
        showsTagField?: string;
        properties?: Array<
            | "showHiddenFiles"
            | "createDirectory"
            | "treatPackageAsDirectory"
            | "showOverwriteConfirmation"
            | "dontAddToRecent"
        >;
        securityScopedBookmarks?: boolean;
    }): string | undefined;

    /**
     * Take screenshot
     * @param callback
     */
    screenCapture(callback: (imgBase64: string) => void): void;

    /**
     * Get device ID
     */
    getNativeId(): string;

    /**
     * Get software version
     */
    getAppVersion(): string;

    /**
     * Get system path
     * @param name
     */
    getPath(
        name:
            | "home"
            | "appData"
            | "userData"
            | "temp"
            | "exe"
            | "desktop"
            | "documents"
            | "downloads"
            | "music"
            | "pictures"
            | "videos"
            | "logs"
    ): string;

    /**
     * Get file icon as Base64
     * @param path
     */
    getFileIcon(path: string): string;

    /**
     * Copy file to clipboard
     * @param file
     */
    copyFile(file: string | string[]): boolean;

    /**
     * Copy image to clipboard
     * @param image
     */
    copyImage(image: string): boolean;

    /**
     * Copy text to clipboard
     * @param text
     */
    copyText(text: string): boolean;

    /**
     * Get clipboard text
     */
    getClipboardText(): string;

    /**
     * Get clipboard image
     */
    getClipboardImage(): string;

    /**
     * Get clipboard files
     */
    getClipboardFiles(): FileItem[];

    /**
     * List clipboard history
     *
     * Requires the "ClipboardManage" permission; without it the clipboard
     * methods below reject with `error.code === 'ClipboardPermissionDenied'`.
     */
    listClipboardItems(option?: { limit?: number }): Promise<{
        type: "file" | "image" | "text";
        timestamp: number;
        files?: FileItem[];
        image?: string;
        text?: string;
    }[]>;

    /**
     * Delete clipboard item by timestamp
     * @param timestamp
     */
    deleteClipboardItem(timestamp: number): Promise<void>;

    /**
     * Clear clipboard history
     */
    clearClipboardItems(): Promise<void>;

    /**
     * Open file with default application
     * @param fullPath
     */
    shellOpenPath(fullPath: string): void;

    /**
     * Show file in file manager
     * @param fullPath
     */
    shellShowItemInFolder(fullPath: string): void;

    /**
     * Open URL with external browser
     * @param url
     */
    shellOpenExternal(url: string): void;

    /**
     * Play system beep sound
     */
    shellBeep(): void;

    /**
     * simulate user input
     */
    simulate: {
        /**
         * simulate keyboard tap
         * @param key
         * @param modifiers
         */
        keyboardTap(key: string, modifiers: ("ctrl" | "shift" | "command" | "option" | "alt")[]): Promise<void>;
        /**
         * simulate type string
         * @param text
         */
        typeString(text: string): Promise<void>;
        /**
         * simulate mouse toggle
         * @param type
         * @param button
         */
        mouseToggle(type: "down" | "up", button: "left" | "right" | "middle"): Promise<void>;
        /**
         * simulate mouse move
         * @param x
         * @param y
         */
        mouseMove(x: number, y: number): Promise<void>;
        /**
         * simulate mouse click
         * @param button
         * @param double
         */
        mouseClick(button: "left" | "right" | "middle", double?: boolean): Promise<void>;
    };

    /**
     * Get cursor screen position
     */
    getCursorScreenPoint(): { x: number; y: number };

    /**
     * Get display nearest to point
     * @param point
     */
    getDisplayNearestPoint(point: { x: number; y: number }): any;

    /**
     * Check if running on macOS
     */
    isMacOs(): boolean;

    /**
     * Check if running on Windows
     */
    isWindows(): boolean;

    /**
     * Check if running on Linux
     */
    isLinux(): boolean;

    /**
     * Get platform architecture
     */
    getPlatformArch(): "x86" | "arm64" | null;

    /**
     * Send backend event
     *
     * Resolves with the value the backend event returns, however long it takes
     * (previously it silently resolved `null` after 1 second).
     * Rejects with a TimeoutError-like error (`error.code === 'BackendTimeout'`)
     * when the call exceeds `option.timeout`, and with the backend error
     * (message starts with its code) when the backend throws.
     * @param event backend event name (backend.cjs `event.<name>`)
     * @param data payload passed to the backend event
     * @param option timeout in milliseconds, default 30000
     */
    sendBackendEvent(
        event: string,
        data?: any,
        option?: {
            timeout?: number;
        }
    ): Promise<any>;

    /**
     * Register backend caller in web
     * @param type
     * @param callback
     * @param option
     */
    registerCallPage<DataInput extends any, DataOutput extends any>(
        type: string,
        callback: (
            resolve: (data: DataOutput) => void,
            reject: (error: string) => void,
            data: DataInput
        ) => void,
        option?: {
            timeout?: number;
        }
    ): void;

    /**
     * call backend from backend.cjs script
     * @param type
     * @param data
     * @param option
     */
    callPage<DataInput extends any, DataOutput extends any>(
        type: string,
        data?: DataInput,
        option?: CallPageOption
    ): Promise<DataOutput>;

    /**
     * set remote web runtime
     * @param info
     */
    setRemoteWebRuntime(info: {
        userAgent: string;
        urlMap: Record<string, string>;
        types: string[];
        domains: string[];
        blocks: string[];
    }): Promise<undefined>;

    /**
     * list large language model
     * 返回的模型带 modelCaps（vision 视觉识别 / tools 工具调用）能力标识
     */
    llmListModels(): Promise<
        {
            providerId: string;
            providerLogo: string;
            providerTitle: string;
            modelId: string;
            modelName: string;
            modelCaps?: {
                vision?: boolean;
                tools?: boolean;
            };
        }[]
    >;

    /**
     * call large language model chat
     * 支持视觉（messages content 带 image_url）与工具调用（tools / toolChoice）
     * @param callInfo
     */
    llmChat(callInfo: LlmChatCallInfo): Promise<
        BaseResult<{
            message: string;
            toolCalls?: Array<{ id?: string; type?: string; name?: string; arguments?: string }>;
        }>
    >;

    /**
     * call large language model chat and parse the reply as JSON.
     * Handles common issues: ```json fenced blocks, surrounding prose,
     * and truncated/incomplete JSON (returns a readable error).
     */
    llmChatJson(callInfo: LlmChatCallInfo): Promise<
        BaseResult<{ json: any; message: string }>
    >;

    /**
     * write info log
     * @param label
     * @param data
     */
    logInfo(label: string, data?: any): void;

    /**
     * write error log
     * @param label
     * @param data
     */
    logError(label: string, data?: any): void;

    /**
     * get log file path
     */
    logPath(): Promise<string>;

    /**
     * show log file
     */
    logShow(): void;

    /**
     * add launch
     * @param keyword
     * @param name
     * @param hotkey
     */
    addLaunch(
        keyword: string,
        name: string,
        hotkey: HotkeyType
    ): Promise<void>;

    /**
     * remove launch
     * @param keyword
     */
    removeLaunch(keyword: string): void;

    /**
     * activate latest window
     */
    activateLatestWindow(): Promise<void>;

    /**
     * File operations
     *
     * Requires the "File" permission in config.json. When it is missing, every
     * call below rejects instead of silently doing nothing, with a stable code
     * in `error.code` / the message prefix: `FilePermissionDenied`.
     * `file.ext` needs no permission (pure path operation).
     */
    file: {
        /**
         * Check if file or directory exists
         * @param path
         */
        exists(path: string): Promise<boolean>;
        /**
         * Read file content
         * @param path File path
         * @param format File content format, default is 'string'
         */
        read(
            path: string,
            format?: 'string' | 'buffer' | 'base64'
        ): Promise<string | Uint8Array>;
        /**
         * Write file content
         * @param path File path
         * @param data File content
         * @param option Write options
         */
        write(
            path: string,
            data: string | Uint8Array,
            option?: {
                isBase64?: boolean;
            }
        ): Promise<void>;
        /**
         * Delete file or directory
         * @param path File or directory path
         */
        remove(path: string): Promise<void>;
        /**
         * Get file extension
         */
        ext(path: string): Promise<string>;
        /**
         * save file to temp path
         */
        writeTemp(
            ext: string,
            data: string | Uint8Array,
            option?: {
                isBase64?: boolean;
            }
        ): Promise<string>;
        /**
         * Get the real path of a File object (drag & drop input, file picker).
         *
         * Electron 45 removed `File.path`; use this instead:
         * `const path = focusany.file.getPathForFile(file)`
         * Returns an empty string when the path is not available
         * (e.g. a File built in memory rather than picked by the user).
         */
        getPathForFile(file: File): string;
        /**
         * Get the real paths of all files dropped on the window.
         * `input.addEventListener('drop', (e) => focusany.file.getDroppedPaths(e))`
         * Returns an empty array when nothing usable was dropped.
         */
        getDroppedPaths(
            dataTransfer: DataTransfer | { files?: FileList } | null
        ): string[];
    };

    /**
     * Plugin asset resource management
     *
     * Download, check, delete and track progress of large asset files
     * that are downloaded on-demand rather than bundled with the plugin.
     */
    asset: {
        /**
         * Download a remote asset file to the plugin directory.
         * Supports multiple mirrors, parallel range segments, resume and sha256 check.
         * @param url Remote asset URL, or an array of mirror URLs of the same file
         * @param pluginFilePath Relative path within the plugin directory
         * @param options Download options
         */
        download(
            url: string | string[],
            pluginFilePath: string,
            options?: AssetDownloadOptions
        ): Promise<void>;
        /**
         * Check if an asset file exists in the plugin directory
         * @param pluginFilePath Relative path within the plugin directory
         */
        exists(pluginFilePath: string): Promise<boolean>;
        /**
         * Delete an asset file from the plugin directory
         * @param pluginFilePath Relative path within the plugin directory
         */
        delete(pluginFilePath: string): Promise<void>;
        /**
         * Get download progress of an asset file
         * @param pluginFilePath Relative path within the plugin directory
         */
        progress(pluginFilePath: string): Promise<AssetProgressResult | null>;
    };

    /**
     * Runtime dependencies (ffmpeg / python ...).
     * Declared in config.json `runtimes`; the host owns URLs, hashes and install.
     * Errors carry stable codes in `message`: RuntimeNotDeclared / RuntimeNotInstalled /
     * RuntimeDenied / RuntimeInstallFailed / RuntimeDiskFull / RuntimeVersionUnavailable /
     * RuntimePlatformUnsupported / RuntimeUnknown.
     */
    runtime: {
        /** Declared runtimes of this plugin with current state */
        list(): Promise<FocusAnyRuntimeDeclared[]>;
        /** State of one declared runtime */
        status(name: string): Promise<FocusAnyRuntimeDeclared | null>;
        /** Never installs; returns null when not installed */
        get(name: string, option?: RuntimeOption): Promise<FocusAnyRuntimeInfo | null>;
        /** Installs when missing (asks the user once), returns the installed runtime */
        ensure(name: string, option?: RuntimeOption & { force?: boolean; silent?: boolean }): Promise<FocusAnyRuntimeInfo>;
        /** Always (re)installs, used for repair */
        install(name: string, option?: RuntimeOption): Promise<FocusAnyRuntimeInfo>;
        /** Absolute path of one executable */
        bin(name: string, binName: string, option?: RuntimeOption): Promise<string>;
        /** Remove installed version(s) */
        remove(name: string, version?: string): Promise<{ removed: string[] }>;
        /** Poll install progress (backend has no progress broadcast) */
        progress(name: string, version?: string): Promise<FocusAnyRuntimeProgress | null>;
    };

    /**
     * Database operations
     */
    db: {
        /**
         * Add document
         * @param doc
         */
        put(doc: DbDoc): DbReturn;
        /**
         * Get document
         * @param id
         */
        get<T extends {} = Record<string, any>>(id: string): DbDoc<T> | null;
        /**
         * Delete document
         * @param doc
         */
        remove(doc: string | DbDoc): DbReturn;
        /**
         * Bulk add documents
         * @param docs
         */
        bulkDocs(docs: DbDoc[]): DbReturn[];
        /**
         * Bulk get documents
         * @param key
         */
        allDocs<T extends {} = Record<string, any>>(key?: string): DbDoc<T>[];
        /**
         * Save attachment
         * @param docId
         * @param attachment
         * @param type
         */
        postAttachment(docId: string, attachment: Uint8Array, type: string): DbReturn;
        /**
         * Get attachment
         * @param docId
         */
        getAttachment(docId: string): Uint8Array | null;
        /**
         * Get attachment type
         * @param docId
         */
        getAttachmentType(docId: string): string | null;
    };

    /**
     * Local storage
     */
    dbStorage: {
        /**
         * Set storage
         * @param key
         * @param value
         */
        setItem(key: string, value: any): void;
        /**
         * Get storage
         * @param key
         */
        getItem<T = any>(key: string): T;
        /**
         * Remove storage
         * @param key
         */
        removeItem(key: string): void;
    };

    /**
     * Fast access documents
     */
    fad: {
        /**
         * Read fast access document content
         * @param type
         * @param path
         */
        read(type: string, path: string): Promise<any>;
        /**
         * Write fast access document content
         * @param type
         * @param path
         * @param data
         */
        write(type: string, path: string, data: any): Promise<void>;
    };

    /**
     * Quick panel view
     */
    view: {
        /**
         * Set height of current plugin render area in quick panel
         * @param height
         */
        setHeight(height: number): void;
        /**
         * Get height of current plugin render area in quick panel
         */
        getHeight(): Promise<number>;
    };

    /**
     * Detached window
     */
    detach: {
        /**
         * Set detached window title
         * @param title
         */
        setTitle(title: string): void;
        /**
         * set the detach window actions
         * @param operates
         */
        setOperates(
            operates: {
                name: string;
                title: string;
                click: () => void;
            }[]
        ): void;
        /**
         * Set detached window position
         * @param position
         */
        setPosition(position: "center" | "right-bottom" | "left-top" | "right-top" | "left-bottom"): void;
        /**
         * Set detached window always on top
         * @param alwaysOnTop
         */
        setAlwaysOnTop(alwaysOnTop: boolean): void;
        /**
         * Set detached window size
         */
        setSize(width: number, height: number): void;
    };

    /**
     * Utilities
     */
    util: {
        /**
         * Generate random string
         * @param length
         */
        randomString(length: number): string;
        /**
         * Convert Buffer to Base64
         * @param buffer
         */
        bufferToBase64(buffer: Uint8Array): string;
        /**
         * Convert Base64 to Buffer
         */
        base64ToBuffer(base64: string): Uint8Array;
        /**
         * Get current timestamp string
         */
        datetimeString(): string;
        /**
         * Convert data to Base64
         * @param data
         */
        base64Encode(data: any): string;
        /**
         * Convert Base64 to data
         * @param data
         */
        base64Decode(data: string): any;
        /**
         * MD5 hash
         * @param data
         */
        md5(data: string): string;
        /**
         * Save file
         * @param filename
         * @param data
         * @param option
         */
        save(
            filename: string,
            data: string | Uint8Array,
            option?: {
                isBase64?: boolean;
            }
        ): boolean;
    };
}

declare var focusany: FocusAnyApi;
