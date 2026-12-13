import { DownloadError, DownloadSource, DownloadSourceInput } from './types'
import { t } from '../../../config/lang'
import { channelNameOf } from './github-mirror'

export const KB = 1024
export const MB = 1024 * 1024

export const formatBytes = (n: number): string => {
    if (n >= MB) return `${(n / MB).toFixed(1)}MB`
    if (n >= KB) return `${(n / KB).toFixed(0)}KB`
    return `${n}B`
}

/** 源的通道展示名：显式 label 优先，否则按域名/代理前缀推断 */
export const sourceLabel = (source: DownloadSource): string => source.label || channelNameOf(source.url)

export const normalizeSources = (input: DownloadSourceInput[]): DownloadSource[] => {
    const result: DownloadSource[] = []
    for (const item of input || []) {
        const source: DownloadSource =
            typeof item === 'string'
                ? { url: item }
                : { url: item?.url || '', headers: item?.headers, label: item?.label }
        if (!source.url || !/^https?:\/\//i.test(source.url)) {
            throw new DownloadError(
                'NoSource',
                t('downloadError.invalidUrl', { url: source.url || t('downloadError.emptyUrl') }),
            )
        }
        // 允许同一个 URL 重复出现（多源压测/同一镜像走多次）
        result.push(source)
    }
    if (!result.length) {
        throw new DownloadError('NoSource', t('downloadError.noUrl'))
    }
    return result
}

export const requestHeaders = (source: DownloadSource, extra?: Record<string, string>): Record<string, string> => {
    return {
        'User-Agent': 'FocusAny',
        // 让服务器别压缩，否则 Range 与长度都会失真
        'Accept-Encoding': 'identity',
        ...(source.headers || {}),
        ...(extra || {}),
    }
}

/** 解析 Content-Range: bytes 0-65535/12345 */
export const parseContentRange = (value: string | null): { start: number; end: number; total: number } | null => {
    if (!value) return null
    const matched = /bytes\s+(\d+)-(\d+)\/(\d+|\*)/i.exec(value.trim())
    if (!matched) return null
    return {
        start: parseInt(matched[1], 10),
        end: parseInt(matched[2], 10),
        total: matched[3] === '*' ? -1 : parseInt(matched[3], 10),
    }
}

/** 是否像网页错误页（镜像挂了、被跳转到登录页等） */
export const looksLikeHtmlPage = (contentType: string, head: string): boolean => {
    if (!contentType.includes('text/html')) return false
    const text = head.trim().toLowerCase()
    return (
        text.startsWith('<!doctype') || text.startsWith('<html') || text.startsWith('<head') || text.startsWith('<body')
    )
}

export const toDownloadError = (e: unknown, fallback: DownloadError['code'] = 'HttpError'): DownloadError => {
    if (e instanceof DownloadError) return e
    const message = e instanceof Error ? e.message : String(e)
    return new DownloadError(fallback, message)
}

/**
 * 一次 HTTP 请求的取消/超时守卫。
 * touch() 会用最新的空闲超时重置计时器（每收到数据就重置）。
 */
export class RequestGuard {
    abortedByUser = false
    timedOut = false
    private controller = new AbortController()
    private timer: ReturnType<typeof setTimeout> | null = null
    private outer?: AbortSignal
    private readonly onOuterAbort = () => {
        this.abortedByUser = true
        this.abortNow()
    }

    constructor(
        private timeoutMs: number,
        outer?: AbortSignal,
    ) {
        this.outer = outer
        if (outer) {
            if (outer.aborted) {
                this.abortedByUser = true
                this.controller.abort()
            } else {
                outer.addEventListener('abort', this.onOuterAbort, { once: true })
            }
        }
        this.touch()
    }

    get signal(): AbortSignal {
        return this.controller.signal
    }

    touch(): void {
        if (this.timer) clearTimeout(this.timer)
        if (this.abortedByUser) return
        this.timer = setTimeout(() => {
            this.timedOut = true
            try {
                this.controller.abort()
            } catch (_) {
                // ignore
            }
        }, this.timeoutMs)
    }

    dispose(): void {
        if (this.timer) {
            clearTimeout(this.timer)
            this.timer = null
        }
        if (this.outer) this.outer.removeEventListener('abort', this.onOuterAbort)
    }

    /** 把任意异常转成带错误码的 DownloadError */
    error(e: unknown, url: string): DownloadError {
        if (this.abortedByUser) return new DownloadError('Aborted', t('downloadError.cancelled'))
        if (this.timedOut)
            return new DownloadError('Timeout', t('downloadError.timeoutNoData', { ms: this.timeoutMs, url }))
        const raw = e instanceof Error ? e.message || e.name : String(e)
        const network = /terminated|socket|ECONNRESET|EPIPE|other side closed|fetch failed|UND_ERR/i.test(raw)
        return new DownloadError(
            'HttpError',
            network ? t('downloadError.connectionLost', { raw, url }) : t('downloadError.requestFailed', { raw, url }),
        )
    }

    private abortNow(): void {
        if (this.timer) {
            clearTimeout(this.timer)
            this.timer = null
        }
        try {
            this.controller.abort()
        } catch (_) {
            // ignore
        }
    }
}
