/**
 * 运行时依赖的稳定错误码。message 形如 `RuntimeNotInstalled: 需要先安装 FFmpeg`，
 * 插件可用 message.startsWith(code) 判断。
 */
export type RuntimeErrorCode =
    | 'RuntimeNotDeclared'
    | 'RuntimeNotInstalled'
    | 'RuntimeDenied'
    | 'RuntimeInstallFailed'
    | 'RuntimeDiskFull'
    | 'RuntimeVersionUnavailable'
    | 'RuntimePlatformUnsupported'
    | 'RuntimeUnknown'
    | 'RuntimeLocked'
    | 'RuntimeBadArchive'
    | 'RuntimeRegistryUnavailable'

export class RuntimeError extends Error {
    code: RuntimeErrorCode
    /** 失败明细，例如 hash-mismatch */
    reason?: string

    constructor(code: RuntimeErrorCode, message: string, reason?: string) {
        super(`${code}: ${message}`)
        this.name = 'RuntimeError'
        this.code = code
        this.reason = reason
    }
}

export const isRuntimeError = (e: any): e is RuntimeError => e instanceof RuntimeError

/** 把任意异常转成带稳定错误码的 RuntimeError */
export const toRuntimeError = (e: any, fallback: RuntimeErrorCode = 'RuntimeInstallFailed'): RuntimeError => {
    if (isRuntimeError(e)) {
        return e
    }
    const raw = e?.message || String(e)
    return new RuntimeError(fallback, raw)
}

/** 中文提示：下载引擎错误码 → 运行时错误 */
export const mapDownloadError = (e: any): RuntimeError => {
    const code = e?.code || ''
    const raw = e?.message || String(e)
    switch (code) {
        case 'DiskFull':
            return new RuntimeError('RuntimeDiskFull', `磁盘空间不足（${raw}）`, 'disk-full')
        case 'BadContent':
            return new RuntimeError('RuntimeInstallFailed', `下载内容不可信，已放弃本次安装（${raw}）`, 'bad-content')
        case 'HashMismatch':
            return new RuntimeError(
                'RuntimeInstallFailed',
                `下载文件校验失败，已放弃本次安装（${raw}）`,
                'hash-mismatch',
            )
        case 'NoSource':
            return new RuntimeError('RuntimeInstallFailed', `所有下载源都不可用（${raw}）`, 'network')
        case 'Timeout':
            return new RuntimeError('RuntimeInstallFailed', `下载超时，请检查网络后重试（${raw}）`, 'network')
        case 'Aborted':
            return new RuntimeError('RuntimeDenied', '安装已取消', 'cancelled')
        default:
            return new RuntimeError('RuntimeInstallFailed', `下载失败（${raw}）`, 'download')
    }
}
