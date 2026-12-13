/**
 * 运行时依赖的稳定错误码。message 形如 `RuntimeNotInstalled: 需要先安装 FFmpeg`，
 * 插件可用 message.startsWith(code) 判断。
 */
import { t } from '../../../config/lang'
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
            return new RuntimeError('RuntimeDiskFull', t('runtimeError.diskFull', { raw }), 'disk-full')
        case 'BadContent':
            return new RuntimeError('RuntimeInstallFailed', t('runtimeError.badContent', { raw }), 'bad-content')
        case 'HashMismatch':
            return new RuntimeError('RuntimeInstallFailed', t('runtimeError.hashMismatch', { raw }), 'hash-mismatch')
        case 'NoSource':
            return new RuntimeError('RuntimeInstallFailed', t('runtimeError.noSource', { raw }), 'network')
        case 'Timeout':
            return new RuntimeError('RuntimeInstallFailed', t('runtimeError.timeout', { raw }), 'network')
        case 'Aborted':
            return new RuntimeError('RuntimeDenied', t('runtimeError.cancelled'), 'cancelled')
        default:
            return new RuntimeError('RuntimeInstallFailed', t('runtimeError.downloadFailed', { raw }), 'download')
    }
}
