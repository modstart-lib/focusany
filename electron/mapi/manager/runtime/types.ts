/**
 * 运行时依赖（runtime）公共类型。
 * 这里不依赖 electron，便于在纯 Node 测试脚本中直接使用。
 */

export type RuntimeOs = 'linux' | 'darwin' | 'win32'

export type RuntimeArch = 'x64' | 'arm64'

/** 平台键，例如 linux-x64 / darwin-arm64 / win32-x64 */
export type RuntimePlatformKey = string

export type RuntimeArchiveType = 'gz' | 'zip' | 'tar.gz'

/** 一个可下载产物（同一个归档可以有多个镜像） */
export type RuntimeArchive = {
    type: RuntimeArchiveType
    /** 字节数，下载后必须一致 */
    size: number
    /** 整包 sha256（小写十六进制） */
    sha256: string
    /** 多个镜像地址，第一个为官方源 */
    sources: string[]
    /** tar.gz/zip：解压时丢弃的前导路径层数 */
    strip?: number
    /** gz：解压后单文件的相对路径（相对安装根目录） */
    target?: string
}

export type RuntimePlatformArtifact = {
    archives: RuntimeArchive[]
    /** 逻辑名 → 安装目录内相对路径 */
    bins: Record<string, string>
    /** 额外环境变量；relative 为 true 时按安装根目录解析 */
    env?: Record<string, { value: string; relative?: boolean }>
}

export type RuntimeVersionEntry = {
    /** 平台键 → 产物 */
    platforms: Record<RuntimePlatformKey, RuntimePlatformArtifact>
}

export type RuntimeDefinition = {
    kind: 'binary' | 'bundle'
    title: string
    description: string
    license: string
    homepage: string
    /** 安装后执行的校验命令，例如 {bin:'ffmpeg', args:['-version']} */
    verify?: { bin: string; args: string[] }
    /** 版本号 → 各平台产物 */
    versions: Record<string, RuntimeVersionEntry>
}

export type RuntimeRegistry = {
    schemaVersion: number
    generatedAt: string
    /** 清单说明（展示在 CLI / 管理页） */
    note?: string
    runtimes: Record<string, RuntimeDefinition>
}

/** 安装记录（写在 <name>/<version>/<os>-<arch>/runtime.json，存在即视为已安装） */
export type RuntimeInstallRecord = {
    schemaVersion: number
    name: string
    version: string
    platform: RuntimeOs
    arch: RuntimeArch
    installedAt: number
    /** 清单里登记的全部候选下载地址 */
    sources: string[]
    /** 实际成功供数据的地址（去重） */
    downloaded?: string[]
    /** 实际成功供数据的通道名，例如 ghfast.top / github / npmmirror */
    channels?: string[]
    /** 归档 sha256（多个归档时按顺序） */
    sha256: string[]
    size: number
    bins: Record<string, string>
    /** 额外环境变量（按安装根目录解析） */
    env?: Record<string, { value: string; relative?: boolean }>
    /** 安装后跑 --version 得到的原始首行 */
    binsVersion?: Record<string, string>
}

/** 返回给插件 / CLI 的运行时信息 */
export type RuntimeInfo = {
    name: string
    version: string
    platform: RuntimeOs
    arch: RuntimeArch
    /** 安装目录绝对路径 */
    root: string
    binDir: string
    /** 逻辑名 → 绝对路径 */
    bins: Record<string, string>
    /** 已解析为绝对路径的额外环境变量 */
    env: Record<string, string>
    /** 已安装记录中的版本输出 */
    binsVersion?: Record<string, string>
    size?: number
    installedAt?: number
    /** 安装时实际用到的下载通道（ghfast.top / github / npmmirror …） */
    channels?: string[]
    /** 安装时实际成功供数据的地址 */
    downloaded?: string[]
}

export type RuntimeProgressStatus = 'downloading' | 'verifying' | 'extracting' | 'completed' | 'failed' | 'cancelled'

export type RuntimeProgress = {
    name: string
    version: string
    status: RuntimeProgressStatus
    total: number
    completed: number
    percent: number
    speed: number
    source?: string
    error?: string
}

/** 全局状态文件 <dataRoot>/runtimes/state.json */
export type RuntimeState = {
    schemaVersion: number
    /** 插件名::运行时名 → 同意记录 */
    consents: Record<string, { version: string; at: number; remember: boolean }>
    /** 显式保留，不参与回收 */
    keep: string[]
    /** 最近使用时间，键为 name@version */
    lastUsed: Record<string, number>
}

export type RuntimeListEntry = RuntimeInfo & {
    /** 被哪些已声明该运行时的插件使用（尽力而为，可能为空） */
    usedBy: string[]
}
