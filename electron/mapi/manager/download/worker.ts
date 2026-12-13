import fs from 'fs'
import { t } from '../../../config/lang'
import { DownloadError, DownloadSource, PartStat, RequestLog } from './types'
import { parseContentRange, RequestGuard, requestHeaders, sourceLabel } from './utils'
import { Part, partLength } from './plan'

/** 同一片在同一源上最多尝试 3 轮 */
const MAX_ROUNDS = 3
/** 同一片最多发起的请求数，防止死循环 */
const MAX_REQUESTS = 12

const writeAt = async (fh: fs.promises.FileHandle, data: Uint8Array, position: number): Promise<void> => {
    let offset = 0
    while (offset < data.length) {
        const { bytesWritten } = await fh.write(data, offset, data.length - offset, position + offset)
        if (bytesWritten <= 0) throw new DownloadError('HttpError', t('downloadError.writeFailed'))
        offset += bytesWritten
    }
}

export type PartContext = {
    /** 所有片共用的 .part 文件路径，各片自己开 fd 按偏移写 */
    partPath: string
    /** 只支持 Range 的源，按吞吐从快到慢排序 */
    sources: DownloadSource[]
    total: number
    timeoutMs: number
    signal?: AbortSignal
    /** 续传：该片已写入的字节数（从片内偏移继续） */
    initialGot?: number
    onBytes: (partIndex: number, delta: number) => void
    onRequest: (entry: RequestLog) => void
    onSourceSwitch: () => void
    onRetry: () => void
}

/**
 * 下载一个分片。内部处理：
 * - 403/404/超时 → 换源重试同一区间（每个源最多 3 轮）
 * - 连接中途断开 → 按已收字节续传（Range: bytes=start+got-…）
 * - 区间/长度不符 → 丢弃该片已下字节并换源
 */
export const downloadPart = async (part: Part, ctx: PartContext): Promise<PartStat> => {
    const length = partLength(part)
    const failures = new Map<number, number>()
    let got = Math.max(0, Math.min(ctx.initialGot || 0, length))
    let requests = 0
    let sourceIndex = part.index % ctx.sources.length
    let resumedFrom = part.start
    let lastError: DownloadError = new DownloadError('NoSource', t('downloadError.noPartSource'))

    const pickNextSource = (): number => {
        const count = ctx.sources.length
        for (let k = 1; k <= count; k++) {
            const index = (sourceIndex + k) % count
            if ((failures.get(index) || 0) < MAX_ROUNDS) return index
        }
        return -1
    }

    const fh = await fs.promises.open(ctx.partPath, fs.constants.O_RDWR | fs.constants.O_CREAT)
    try {
        while (got < length) {
            if (ctx.signal?.aborted) throw new DownloadError('Aborted', t('downloadError.cancelled'))
            if (requests >= MAX_REQUESTS) {
                throw new DownloadError(
                    'HttpError',
                    t('downloadError.partRetryExceeded', { index: part.index, error: lastError.message }),
                )
            }
            const source = ctx.sources[sourceIndex]
            if (!source) throw lastError

            const requestStart = part.start + got
            if (requests === 0) resumedFrom = requestStart
            requests++
            let bytesThisRequest = 0
            let status = 0
            let error: DownloadError | null = null
            const guard = new RequestGuard(ctx.timeoutMs, ctx.signal)

            try {
                const res = await fetch(source.url, {
                    method: 'GET',
                    headers: requestHeaders(source, { Range: `bytes=${requestStart}-${part.end}` }),
                    signal: guard.signal,
                })
                status = res.status
                if (status === 200) {
                    try {
                        await res.body?.cancel()
                    } catch (_) {
                        // ignore
                    }
                    throw new DownloadError('RangeUnsupported', t('downloadError.rangeUnsupported'))
                }
                if (status === 416) {
                    try {
                        await res.body?.cancel()
                    } catch (_) {
                        // ignore
                    }
                    throw new DownloadError(
                        'LengthMismatch',
                        t('downloadError.rangeNotSatisfiable', { start: requestStart, end: part.end }),
                    )
                }
                if (status !== 206) throw new DownloadError('HttpError', t('downloadError.sourceHttp', { status }))

                const range = parseContentRange(res.headers.get('content-range'))
                const expected = part.end - requestStart + 1
                if (!range || range.start !== requestStart || range.end !== part.end) {
                    throw new DownloadError(
                        'LengthMismatch',
                        t('downloadError.rangeMismatch', {
                            expected: `${requestStart}-${part.end}`,
                            actual: res.headers.get('content-range') || '',
                        }),
                    )
                }
                if (ctx.total > 0 && range.total > 0 && range.total !== ctx.total) {
                    throw new DownloadError(
                        'LengthMismatch',
                        t('downloadError.sizeMismatch', { expected: ctx.total, actual: range.total }),
                    )
                }
                const declared = res.headers.get('content-length')
                if (declared && parseInt(declared, 10) !== expected) {
                    throw new DownloadError(
                        'LengthMismatch',
                        t('downloadError.declaredLengthMismatch', { expected, actual: declared }),
                    )
                }
                if (!res.body) throw new DownloadError('HttpError', t('downloadError.emptyBody'))

                const reader = res.body.getReader()
                try {
                    while (got < length) {
                        const { done, value } = await reader.read()
                        if (done) break
                        if (!value || !value.length) continue
                        if (got + value.length > length) {
                            const allow = length - got
                            if (allow > 0) {
                                await writeAt(fh, value.subarray(0, allow), part.start + got)
                                got += allow
                                bytesThisRequest += allow
                                ctx.onBytes(part.index, allow)
                            }
                            throw new DownloadError('LengthMismatch', t('downloadError.rangeOverflow'))
                        }
                        await writeAt(fh, value, part.start + got)
                        got += value.length
                        bytesThisRequest += value.length
                        ctx.onBytes(part.index, value.length)
                        guard.touch()
                    }
                } finally {
                    try {
                        await reader.cancel()
                    } catch (_) {
                        // ignore
                    }
                }
            } catch (e) {
                error = e instanceof DownloadError ? e : guard.error(e, source.url)
            } finally {
                guard.dispose()
            }

            ctx.onRequest({
                partIndex: part.index,
                url: source.url,
                label: sourceLabel(source),
                start: requestStart,
                end: part.end,
                status,
                bytes: bytesThisRequest,
                resumed: requestStart !== part.start,
                ok: !error,
                note: error?.message,
            })

            if (!error) {
                if (got >= length) break
                // 服务器正常提前结束：同源续传剩余区间
                ctx.onRetry()
                continue
            }
            if (error.code === 'Aborted') throw error
            lastError = error

            if (error.code === 'LengthMismatch') {
                // 内容不可信：丢弃该片已下字节，换源重下整个区间
                if (got > 0) ctx.onBytes(part.index, -got)
                got = 0
            } else if (bytesThisRequest > 0) {
                // 有进展的失败（连接中途断开/超时）：保留进度，同源续传
                ctx.onRetry()
                continue
            }

            failures.set(sourceIndex, (failures.get(sourceIndex) || 0) + 1)
            ctx.onRetry()
            const next = pickNextSource()
            if (next < 0) throw lastError
            if (next !== sourceIndex) ctx.onSourceSwitch()
            sourceIndex = next
        }
    } finally {
        await fh.close()
    }

    return {
        index: part.index,
        start: part.start,
        end: part.end,
        source: ctx.sources[sourceIndex]?.url || '',
        label: ctx.sources[sourceIndex] ? sourceLabel(ctx.sources[sourceIndex]) : '',
        requests,
        resumedFrom,
    }
}

export type WholeContext = {
    partPath: string
    source: DownloadSource
    total: number
    timeoutMs: number
    signal?: AbortSignal
    onBytes: (delta: number) => void
    onRequest: (entry: RequestLog) => void
}

/**
 * 单流兜底：源不支持 Range 时整文件顺序下载。
 * 写入 <dest>.part（截断重写），最终由调用方校验并 rename。
 */
export const downloadWholeStream = async (ctx: WholeContext): Promise<{ bytes: number; requests: number }> => {
    const guard = new RequestGuard(ctx.timeoutMs, ctx.signal)
    const fh = await fs.promises.open(ctx.partPath, 'w')
    let written = 0
    let status = 0
    let error: DownloadError | null = null
    try {
        const res = await fetch(ctx.source.url, {
            method: 'GET',
            headers: requestHeaders(ctx.source),
            signal: guard.signal,
        })
        status = res.status
        if (status < 200 || status >= 300)
            throw new DownloadError('HttpError', t('downloadError.sourceHttp', { status }))
        const length = res.headers.get('content-length')
        const declared = length ? parseInt(length, 10) : -1
        if (ctx.total > 0 && declared > 0 && declared !== ctx.total) {
            throw new DownloadError(
                'LengthMismatch',
                t('downloadError.sizeMismatch', { expected: ctx.total, actual: declared }),
            )
        }
        if (!res.body) throw new DownloadError('HttpError', t('downloadError.emptyBody'))
        const reader = res.body.getReader()
        try {
            while (true) {
                const { done, value } = await reader.read()
                if (done) break
                if (!value || !value.length) continue
                await writeAt(fh, value, written)
                written += value.length
                ctx.onBytes(value.length)
                guard.touch()
            }
        } finally {
            try {
                await reader.cancel()
            } catch (_) {
                // ignore
            }
        }
        if (ctx.total > 0 && written !== ctx.total) {
            throw new DownloadError(
                'LengthMismatch',
                t('downloadError.contentLengthMismatch', { expected: ctx.total, actual: written }),
            )
        }
    } catch (e) {
        error = e instanceof DownloadError ? e : guard.error(e, ctx.source.url)
    } finally {
        guard.dispose()
        await fh.close()
    }

    ctx.onRequest({
        partIndex: 0,
        url: ctx.source.url,
        label: sourceLabel(ctx.source),
        start: -1,
        end: -1,
        status,
        bytes: written,
        resumed: false,
        ok: !error,
        note: error?.message,
    })

    if (error) {
        if (error.code === 'Aborted' && written > 0) ctx.onBytes(-written)
        throw error
    }
    return { bytes: written, requests: 1 }
}
