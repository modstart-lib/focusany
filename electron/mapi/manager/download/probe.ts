import { DownloadError, DownloadSource, SourceProbeStat } from './types'
import { t } from '../../../config/lang'
import { looksLikeHtmlPage, parseContentRange, RequestGuard, requestHeaders, sourceLabel } from './utils'

/** 探测时只取前 64KB */
const PROBE_BYTES = 64 * 1024
/** 探测超时上限，避免死源拖住整个流程 */
const PROBE_TIMEOUT_MAX = 8000

export type ProbeContext = {
    timeoutMs: number
    signal?: AbortSignal
    /** 期望字节数，不一致的镜像直接剔除 */
    expectedSize?: number
}

const readHead = async (body: ReadableStream<Uint8Array>, guard: RequestGuard, supportsRange: boolean) => {
    const reader = body.getReader()
    let received = 0
    let firstByteMs = -1
    const startedAt = Date.now()
    let head = ''
    try {
        while (received < PROBE_BYTES) {
            const { done, value } = await reader.read()
            if (done) break
            if (!value || !value.length) continue
            if (firstByteMs < 0) firstByteMs = Date.now() - startedAt
            received += value.length
            if (head.length < 256) {
                head += Buffer.from(value.subarray(0, Math.min(value.length, 256))).toString('utf8')
            }
            guard.touch()
            // 不支持 Range 的源：拿到第一块就够判断了，别把整个文件拉下来
            if (!supportsRange) break
        }
    } finally {
        try {
            await reader.cancel()
        } catch (_) {
            // ignore
        }
    }
    return { received, firstByteMs: firstByteMs < 0 ? Date.now() - startedAt : firstByteMs, head }
}

/**
 * 探测单个源：一次小段 Range GET，测 RTT 与吞吐，判断是否支持 Range。
 * 失败/403/返回 HTML 错误页的源直接标记为不可用。
 */
export const probeSource = async (source: DownloadSource, ctx: ProbeContext): Promise<SourceProbeStat> => {
    const timeoutMs = Math.max(1000, Math.min(ctx.timeoutMs, PROBE_TIMEOUT_MAX))
    const guard = new RequestGuard(timeoutMs, ctx.signal)
    const startedAt = Date.now()
    const fail = (error: string): SourceProbeStat => ({
        url: source.url,
        label: sourceLabel(source),
        ok: false,
        supportsRange: false,
        total: -1,
        rttMs: Date.now() - startedAt,
        bps: 0,
        error,
    })

    try {
        const res = await fetch(source.url, {
            method: 'GET',
            headers: requestHeaders(source, { Range: `bytes=0-${PROBE_BYTES - 1}` }),
            signal: guard.signal,
        })
        if (res.status !== 200 && res.status !== 206) {
            try {
                await res.body?.cancel()
            } catch (_) {
                // ignore
            }
            return fail(t('downloadError.sourceHttp', { status: res.status }))
        }
        const supportsRange = res.status === 206
        let total = -1
        if (supportsRange) {
            const range = parseContentRange(res.headers.get('content-range'))
            total = range ? range.total : -1
        } else {
            const length = res.headers.get('content-length')
            total = length ? parseInt(length, 10) : -1
        }
        if (!res.body) return fail(t('downloadError.emptyBody'))
        const contentType = (res.headers.get('content-type') || '').toLowerCase()
        const { received, firstByteMs, head } = await readHead(res.body, guard, supportsRange)
        if (looksLikeHtmlPage(contentType, head)) return fail(t('downloadError.probeHtml'))
        if (received <= 0 && total !== 0) return fail(t('downloadError.probeNoContent'))
        if (ctx.expectedSize && total > 0 && total !== ctx.expectedSize) {
            return fail(t('downloadError.probeSizeMismatch', { expected: ctx.expectedSize, actual: total }))
        }
        const elapsed = Math.max(Date.now() - startedAt, 1)
        return {
            url: source.url,
            label: sourceLabel(source),
            ok: true,
            supportsRange,
            total,
            rttMs: firstByteMs,
            bps: Math.round((received / elapsed) * 1000),
            error: undefined,
        }
    } catch (e) {
        const err = e instanceof DownloadError ? e : guard.error(e, source.url)
        return fail(err.message)
    } finally {
        guard.dispose()
    }
}
