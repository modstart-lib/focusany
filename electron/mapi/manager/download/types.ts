import type { ExpectKind } from './content'

export type DownloadSource = {
    url: string
    headers?: Record<string, string>
    /** 来源通道展示名（日志 / CLI 用），例如 ghfast.top；缺省时按域名推断 */
    label?: string
}
export type DownloadSourceInput = string | DownloadSource

/**
 * 公开错误码。
 * LengthMismatch 仅用于内部（某片长度/内容区间对不上时丢弃该片、换源重试），不会抛给调用方。
 */
export type DownloadErrorCode =
    | 'NoSource'
    | 'RangeUnsupported'
    | 'HashMismatch'
    /** 内容不是期望的包（HTML 错误页 / 错格式 / 截断），比哈希不符更早报出 */
    | 'BadContent'
    | 'Timeout'
    | 'DiskFull'
    | 'Aborted'
    | 'HttpError'
    | 'LengthMismatch'

export class DownloadError extends Error {
    code: DownloadErrorCode

    constructor(code: DownloadErrorCode, message: string) {
        super(message)
        this.name = 'DownloadError'
        this.code = code
    }
}

export type DownloadProgress = {
    total: number
    completed: number
    percent: number
    speed: number
    sources: number
}

export type SourceProbeStat = {
    url: string
    /** 通道展示名，例如 ghfast.top / github / npmmirror */
    label: string
    ok: boolean
    supportsRange: boolean
    /** 文件总字节数，未知为 -1 */
    total: number
    /** 首字节耗时（ms） */
    rttMs: number
    /** 探测吞吐（bytes/s） */
    bps: number
    error?: string
}

export type PartStat = {
    index: number
    start: number
    end: number
    source: string
    /** 该片最终下载成功的通道名 */
    label: string
    requests: number
    /** 该片第一个请求的起始字节（用于展示是否续传） */
    resumedFrom: number
}

export type RequestLog = {
    partIndex: number
    url: string
    /** 通道展示名 */
    label: string
    /** 本次请求的 Range 起点，单流下载时为 -1 */
    start: number
    end: number
    status: number
    bytes: number
    resumed: boolean
    ok: boolean
    note?: string
}

export type DownloadStats = {
    probe: SourceProbeStat[]
    parts: PartStat[]
    requests: RequestLog[]
    /** 换源次数 */
    sourceSwitches: number
    /** 同一区间重试次数 */
    retries: number
}

export type DownloadResult = {
    path: string
    bytes: number
    sha256: string
    elapsedMs: number
    usedSources: number
    /** 实际成功提供字节的通道名（去重，按首次出现顺序） */
    channels: string[]
    /** 实际成功提供字节的地址（去重） */
    usedUrls: string[]
    stats: DownloadStats
}

export type DownloadOptions = {
    /** 多源（同一文件的不同镜像），可以是字符串或 {url, headers} */
    sources: DownloadSourceInput[]
    /** 最终文件绝对路径 */
    dest: string
    /** 可选：期望的 sha256，必须校验 */
    sha256?: string
    /** 可选：期望的字节数 */
    size?: number
    /** 可选：期望的包类型，用于嗅探 HTML 错误页/错格式（gz/zip 等），仅影响报错可读性 */
    kind?: ExpectKind
    /**
     * 无 pin（没有 sha256）时的多通道一致校验：至少 N 条不同通道各下完整文件、
     * 得出同一个 sha256 才接受。默认 0（关闭；此时请勿给无校验依据的资产配代理通道）。
     */
    quorum?: number
    /** 默认 4，上限 8 */
    concurrency?: number
    /** 连接/分段空闲超时，默认 30s */
    timeoutMs?: number
    /** 默认 true：写 <dest>.part + <dest>.part.json，重启后可续传 */
    resume?: boolean
    /** 取消 */
    signal?: AbortSignal
    onProgress?: (p: DownloadProgress) => void
    /** 探测完成后回报主用通道（吞吐最高的源），供上层展示 */
    onChannel?: (channel: string) => void
    /** 过程日志（换源、拉黑坏通道等），由宿主接到应用日志 */
    onLog?: (message: string) => void
    /** 内部测试钩子：替换磁盘空间探测 */
    __statfs?: (dir: string) => Promise<{ bavail: number; bsize: number }>
}
