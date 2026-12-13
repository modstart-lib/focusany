import fs from 'fs'
import { t } from '../../../config/lang'
import path from 'path'
import {
    DownloadError,
    DownloadOptions,
    DownloadProgress,
    DownloadResult,
    DownloadSource,
    DownloadStats,
    SourceProbeStat,
} from './types'
import { formatBytes, normalizeSources, sourceLabel, toDownloadError } from './utils'
import { probeSource } from './probe'
import { createStats, Part, partLength, planParts, rotate, sortPartStats } from './plan'
import {
    clearPartFiles,
    moveIntoPlace,
    partPaths,
    PartRecord,
    PartState,
    readPartState,
    removeFileQuiet,
    resumeStateUsable,
    writePartState,
} from './part'
import { assertDiskSpace } from './disk'
import type { ExpectKind } from './content'
import { sniffContent } from './content'
import { fileSize, sha256File } from './hash'
import { downloadPart, downloadWholeStream } from './worker'
import { runQuorumDownload } from './quorum'

/** 进度上报节流间隔 */
const PROGRESS_INTERVAL = 200
/** 续传状态落盘间隔 */
const STATE_INTERVAL = 500

const clampInt = (value: number | undefined, fallback: number, min: number, max: number): number => {
    const n = Math.floor(Number(value))
    if (!Number.isFinite(n)) return fallback
    return Math.max(min, Math.min(max, n))
}

/** 「试过哪些源 + 各自失败原因」的中文汇总 */
const describeFailures = (failures: { label: string; message: string }[]): string =>
    failures.map((item) => `${item.label}：${item.message}`).join('；')

const probeFailures = (probes: SourceProbeStat[]): { label: string; message: string }[] =>
    probes.map((probe) => ({ label: probe.label, message: probe.error || t('downloadError.unavailable') }))

/** 从统计里取实际成功供数据的通道与地址（去重保序） */
const deliveredChannels = (stats: DownloadStats): { channels: string[]; urls: string[] } => {
    const channels: string[] = []
    const urls: string[] = []
    for (const part of stats.parts) {
        if (part.source && !urls.includes(part.source)) urls.push(part.source)
        if (part.label && !channels.includes(part.label)) channels.push(part.label)
    }
    if (!urls.length) {
        for (const request of stats.requests) {
            if (!request.ok || request.bytes <= 0) continue
            if (request.url && !urls.includes(request.url)) urls.push(request.url)
            if (request.label && !channels.includes(request.label)) channels.push(request.label)
        }
    }
    return { channels, urls }
}

class ProgressTracker {
    completed = 0
    total: number
    sourceCount: number
    private speed = 0
    private lastEmitAt = 0
    private lastCompleted = 0
    private lastMeasureAt = Date.now()
    private timer: ReturnType<typeof setTimeout> | null = null

    constructor(
        total: number,
        sourceCount: number,
        private handler?: (p: DownloadProgress) => void,
    ) {
        this.total = total
        this.sourceCount = sourceCount
    }

    add(delta: number): void {
        this.completed = Math.max(0, this.completed + delta)
        this.emit(false)
    }

    reset(completed = 0): void {
        this.completed = completed
        this.lastCompleted = completed
        this.lastMeasureAt = Date.now()
    }

    emit(force: boolean): void {
        if (!this.handler) return
        const now = Date.now()
        if (!force && now - this.lastEmitAt < PROGRESS_INTERVAL) {
            if (!this.timer) {
                this.timer = setTimeout(() => {
                    this.timer = null
                    this.emit(true)
                }, PROGRESS_INTERVAL)
            }
            return
        }
        const elapsed = now - this.lastMeasureAt
        if (elapsed >= 300) {
            this.speed = Math.max(0, Math.round(((this.completed - this.lastCompleted) / elapsed) * 1000))
            this.lastCompleted = this.completed
            this.lastMeasureAt = now
        }
        this.lastEmitAt = now
        this.handler({
            total: this.total,
            completed: Math.min(this.completed, this.total || this.completed),
            percent: this.total > 0 ? Math.min(100, Math.round((this.completed / this.total) * 100)) : 0,
            speed: this.speed,
            sources: this.sourceCount,
        })
    }

    flush(): void {
        if (this.timer) {
            clearTimeout(this.timer)
            this.timer = null
        }
        this.emit(true)
    }
}

type ParallelRun = {
    dest: string
    total: number
    partSize: number
    parts: Part[]
    sources: DownloadSource[]
    timeoutMs: number
    concurrency: number
    resume: boolean
    sha256?: string
    signal?: AbortSignal
    stats: DownloadStats
    tracker: ProgressTracker
    state?: PartState | null
}

const persistState = async (run: ParallelRun, done: Map<number, PartRecord>, got: Map<number, number>) => {
    if (!run.resume) return
    const parts: PartRecord[] = run.parts.map((part) => {
        const record = done.get(part.index)
        return {
            start: part.start,
            end: part.end,
            done: !!record?.done,
            got: record?.done ? partLength(part) : got.get(part.index) || 0,
            source: record?.source,
        }
    })
    await writePartState(run.dest, {
        version: 1,
        dest: run.dest,
        total: run.total,
        partSize: run.partSize,
        parts,
        sources: run.sources.map((source) => source.url),
        sha256: run.sha256,
        updatedAt: Date.now(),
    })
}

/** 跑完所有尚未完成的分片 */
const runParallelParts = async (
    run: ParallelRun,
    done: Map<number, PartRecord>,
    got: Map<number, number>,
): Promise<void> => {
    const pending = run.parts.filter((part) => !done.has(part.index))
    if (!pending.length) return
    let stateSaveAt = 0
    const maybePersist = (force: boolean) => {
        const now = Date.now()
        if (!force && now - stateSaveAt < STATE_INTERVAL) return
        stateSaveAt = now
        persistState(run, done, got).catch(() => {
            // 状态落盘失败不影响下载
        })
    }

    const onBytes = (partIndex: number, delta: number) => {
        got.set(partIndex, Math.max(0, (got.get(partIndex) || 0) + delta))
        run.tracker.add(delta)
        maybePersist(false)
    }

    let cursor = 0
    const workerCount = Math.min(run.concurrency, pending.length)
    const runWorker = async () => {
        while (true) {
            const part = pending[cursor++]
            if (!part) return
            const stat = await downloadPart(part, {
                partPath: partPaths(run.dest).partPath,
                sources: run.sources,
                total: run.total,
                timeoutMs: run.timeoutMs,
                signal: run.signal,
                initialGot: got.get(part.index) || 0,
                onBytes,
                onRequest: (entry) => run.stats.requests.push(entry),
                onSourceSwitch: () => {
                    run.stats.sourceSwitches++
                },
                onRetry: () => {
                    run.stats.retries++
                },
            })
            run.stats.parts.push(stat)
            done.set(part.index, { start: part.start, end: part.end, done: true, source: stat.source })
            maybePersist(true)
        }
    }
    // 所有 worker 都跑完/失败后再收口，取消时不会有后台写入把临时文件又造回来
    const results = await Promise.allSettled(Array.from({ length: workerCount }, () => runWorker()))
    const failed = results.find((item) => item.status === 'rejected') as PromiseRejectedResult | undefined
    if (failed) throw failed.reason
}

/**
 * 本会话内「返回过与 pin 不符内容」的通道记录（拉黑/降级）。
 * 键为 URL，值带期望/实得，供报错与日志点名是哪个通道给了坏内容。
 */
const badSources = new Map<string, { label: string; url: string; reason: string; at: number }>()

/** 读取本会话被拉黑的通道（测试 / CLI 诊断用） */
export const listBadSources = (): { label: string; url: string; reason: string; at: number }[] =>
    Array.from(badSources.values())

/** 清空拉黑记录（测试用） */
export const clearBadSources = (): void => {
    badSources.clear()
}

const markBadSource = (source: DownloadSource, reason: string, onLog?: (message: string) => void): void => {
    const label = sourceLabel(source)
    badSources.set(source.url, { label, url: source.url, reason, at: Date.now() })
    onLog?.(t('downloadError.blockedByPin', { label, reason }))
}

/** 干净源优先、被拉黑的源排到最后（同组内保持原顺序） */
const orderByReputation = (sources: DownloadSource[]): DownloadSource[] => {
    const clean = sources.filter((source) => !badSources.has(source.url))
    const bad = sources.filter((source) => badSources.has(source.url))
    return clean.length ? [...clean, ...bad] : sources
}

/** 读文件头几个字节（嗅探用） */
const readHeadBytes = async (filePath: string, length = 16): Promise<Buffer> => {
    const handle = await fs.promises.open(filePath, 'r')
    try {
        const buffer = Buffer.alloc(length)
        const { bytesRead } = await handle.read(buffer, 0, length, 0)
        return buffer.subarray(0, bytesRead)
    } finally {
        await handle.close()
    }
}

type AssertOption = {
    sha256?: string
    kind?: ExpectKind
    /** 出错时点名通道 */
    sourceLabelText?: string
}

/**
 * 内容校验（哈希是唯一裁决）：
 * 1. 先嗅探魔数/网页特征 → BadContent（可读报错，避免被误判成哈希算错）
 * 2. 再比字节数 → BadContent（截断/超长）
 * 3. 最后比 sha256 → HashMismatch
 * 绝不「以新哈希登记」：期望值只来自 registry 的 pin，这里只做判断。
 */
const assertResult = async (
    filePath: string,
    total: number,
    option: AssertOption = {},
): Promise<{ bytes: number; sha256: string }> => {
    const bytes = await fileSize(filePath)
    const who = option.sourceLabelText ? t('downloadError.channelPrefix', { label: option.sourceLabelText }) : ''
    const head = await readHeadBytes(filePath)
    const problem = sniffContent(head, option.kind)
    if (problem) {
        throw new DownloadError('BadContent', `${who}${problem}`)
    }
    if (total > 0 && bytes !== total) {
        const what =
            bytes < total
                ? t('downloadError.truncatedSize', { expected: total, actual: bytes })
                : t('downloadError.largerSize', { expected: total, actual: bytes })
        throw new DownloadError('BadContent', `${who}${what}`)
    }
    const sha256 = await sha256File(filePath)
    if (option.sha256 && sha256 !== option.sha256) {
        throw new DownloadError(
            'HashMismatch',
            `${who}${t('downloadError.shaMismatchCore', { expected: option.sha256, actual: sha256 })}`,
        )
    }
    return { bytes, sha256 }
}

type VerifyOption = {
    total: number
    sha256?: string
    kind?: ExpectKind
}

/**
 * 逐个源单独整文件下载并校验（失败路径专用）：
 * 只有某个源单独下完整文件就能通过 pin 校验，才接受它的内容；同时点名并拉黑给出坏内容的通道。
 * 正常下载路径不会走这里（零额外流量）。
 */
const isolateBySource = async (
    opts: {
        dest: string
        candidates: DownloadSource[]
        timeoutMs: number
        signal?: AbortSignal
        stats: DownloadStats
        tracker: ProgressTracker
        verify: VerifyOption
        onLog?: (message: string) => void
    },
    signal?: AbortSignal,
): Promise<DownloadResult> => {
    const startedAt = Date.now()
    const { partPath, statePath } = partPaths(opts.dest)
    const failures: { label: string; message: string }[] = []
    let lastError: DownloadError = new DownloadError('NoSource', t('downloadError.noSource'))
    opts.onLog?.(t('downloadError.verifyFallback', { count: opts.candidates.length }))
    for (const source of opts.candidates) {
        await clearPartFiles(opts.dest)
        opts.tracker.reset(0)
        const label = sourceLabel(source)
        try {
            await downloadWholeStream({
                partPath,
                source,
                total: opts.verify.total,
                timeoutMs: opts.timeoutMs,
                signal: signal || opts.signal,
                onBytes: (delta) => opts.tracker.add(delta),
                onRequest: (entry) => opts.stats.requests.push(entry),
            })
            const result = await assertResult(partPath, opts.verify.total, {
                sha256: opts.verify.sha256,
                kind: opts.verify.kind,
                sourceLabelText: label,
            })
            await moveIntoPlace(partPath, opts.dest)
            await removeFileQuiet(statePath)
            await removeFileQuiet(`${statePath}.tmp`)
            opts.tracker.completed = result.bytes
            opts.tracker.flush()
            opts.onLog?.(t('downloadError.channelAccepted', { label }))
            return {
                path: opts.dest,
                bytes: result.bytes,
                sha256: result.sha256,
                elapsedMs: Date.now() - startedAt,
                usedSources: 1,
                channels: [label],
                usedUrls: [source.url],
                stats: opts.stats,
            }
        } catch (e) {
            lastError = toDownloadError(e)
            if (lastError.code === 'Aborted' || lastError.code === 'DiskFull') throw lastError
            failures.push({ label, message: lastError.message })
            // 内容类失败：该源作废（本会话拉黑），不再重试同一个坏源
            if (lastError.code === 'HashMismatch' || lastError.code === 'BadContent') {
                markBadSource(source, lastError.message, opts.onLog)
            }
        }
    }
    await clearPartFiles(opts.dest)
    const code = lastError.code === 'HashMismatch' || lastError.code === 'BadContent' ? lastError.code : 'NoSource'
    throw new DownloadError(code, t('downloadError.allSourcesVerifyFailed', { detail: describeFailures(failures) }))
}

/** 单流兜底：整文件顺序下载，优先最快的源 */
const runSingleStream = async (
    opts: {
        dest: string
        total: number
        candidates: DownloadSource[]
        timeoutMs: number
        sha256?: string
        kind?: ExpectKind
        signal?: AbortSignal
        stats: DownloadStats
        tracker: ProgressTracker
        onLog?: (message: string) => void
    },
    signal?: AbortSignal,
): Promise<DownloadResult> => {
    const startedAt = Date.now()
    const { partPath, statePath } = partPaths(opts.dest)
    const failures: { label: string; message: string }[] = []
    let lastError: DownloadError = new DownloadError('NoSource', t('downloadError.noSource'))
    for (const source of opts.candidates) {
        await clearPartFiles(opts.dest)
        opts.tracker.reset(0)
        const label = sourceLabel(source)
        try {
            await downloadWholeStream({
                partPath,
                source,
                total: opts.total,
                timeoutMs: opts.timeoutMs,
                signal: signal || opts.signal,
                onBytes: (delta) => opts.tracker.add(delta),
                onRequest: (entry) => opts.stats.requests.push(entry),
            })
            const result = await assertResult(partPath, opts.total, {
                sha256: opts.sha256,
                kind: opts.kind,
                sourceLabelText: label,
            })
            await moveIntoPlace(partPath, opts.dest)
            await removeFileQuiet(statePath)
            await removeFileQuiet(`${statePath}.tmp`)
            opts.tracker.completed = result.bytes
            opts.tracker.flush()
            return {
                path: opts.dest,
                bytes: result.bytes,
                sha256: result.sha256,
                elapsedMs: Date.now() - startedAt,
                usedSources: 1,
                channels: [label],
                usedUrls: [source.url],
                stats: opts.stats,
            }
        } catch (e) {
            lastError = toDownloadError(e)
            if (lastError.code === 'Aborted' || lastError.code === 'DiskFull') throw lastError
            failures.push({ label, message: lastError.message })
            if (lastError.code === 'HashMismatch' || lastError.code === 'BadContent') {
                markBadSource(source, lastError.message, opts.onLog)
            }
        }
    }
    await clearPartFiles(opts.dest)
    const code = lastError.code === 'HashMismatch' || lastError.code === 'BadContent' ? lastError.code : 'NoSource'
    throw new DownloadError(code, t('downloadError.allSourcesFailed', { detail: describeFailures(failures) }))
}

export const downloadFile = async (opts: DownloadOptions, signalArg?: AbortSignal): Promise<DownloadResult> => {
    const startedAt = Date.now()
    const signal = signalArg || opts.signal
    const concurrency = clampInt(opts.concurrency, 4, 1, 8)
    const timeoutMs = Math.max(1000, opts.timeoutMs ?? 30000)
    const resume = opts.resume !== false
    const expectedSha = opts.sha256 ? opts.sha256.trim().toLowerCase() : undefined
    const expectedSize = opts.size && opts.size > 0 ? Math.floor(opts.size) : undefined
    const kind = opts.kind
    const onLog = opts.onLog
    // 本会话内被拉黑的源排到最后（干净源仍优先），全部被拉黑时仍按原顺序尝试
    const sources = orderByReputation(normalizeSources(opts.sources))
    const dest = path.resolve(opts.dest)
    const { partPath, statePath } = partPaths(dest)
    const stats = createStats()
    await fs.promises.mkdir(path.dirname(dest), { recursive: true })

    // 目标文件已存在：校验通过就直接复用
    if (fs.existsSync(dest)) {
        const existsSize = await fileSize(dest)
        const sizeOk = !expectedSize || existsSize === expectedSize
        if (sizeOk && (expectedSha || expectedSize)) {
            const sha256 = await sha256File(dest)
            if (!expectedSha || sha256 === expectedSha) {
                // 已经拿到正确文件，顺手清掉上次残留的续传文件
                await clearPartFiles(dest)
                return {
                    path: dest,
                    bytes: existsSize,
                    sha256,
                    elapsedMs: Date.now() - startedAt,
                    usedSources: 0,
                    channels: [],
                    usedUrls: [],
                    stats,
                }
            }
        }
    }

    if (signal?.aborted) throw new DownloadError('Aborted', t('downloadError.cancelled'))

    // 1. 多源探测
    const probes = await Promise.all(sources.map((source) => probeSource(source, { timeoutMs, signal, expectedSize })))
    stats.probe = probes
    if (signal?.aborted) throw new DownloadError('Aborted', t('downloadError.cancelled'))
    // 本会话拉黑过的通道排到最后（仍然可用，但不优先），其余按探测吞吐排序
    const reputation = (url: string) => (badSources.has(url) ? 1 : 0)
    const healthy = probes
        .filter((probe) => probe.ok)
        .sort((a, b) => reputation(a.url) - reputation(b.url) || b.bps - a.bps)
    if (!healthy.length) {
        const detail = describeFailures(probeFailures(probes))
        throw new DownloadError('NoSource', t('downloadError.noSourceDetail', { detail }))
    }
    if (healthy[0]) opts.onChannel?.(healthy[0].label)
    const sourceByUrl = new Map(sources.map((source) => [source.url, source]))
    const asSources = (urls: string[]): DownloadSource[] =>
        urls.map((url) => sourceByUrl.get(url)).filter((source): source is DownloadSource => !!source)

    // 0. 无 pin 时只接受「多通道一致」的内容（quorum）
    if (!expectedSha && (opts.quorum || 0) >= 2) {
        return await runQuorumDownload({
            dest,
            sources: asSources(healthy.map((probe) => probe.url)),
            quorum: opts.quorum || 2,
            timeoutMs,
            signal,
            stats,
            onLog,
            onProgress: opts.onProgress,
        })
    }

    // 2. 总大小：优先期望值，其次续传状态，最后探测结果
    const state: PartState | null = resume ? await readPartState(dest) : null
    let total = expectedSize || 0
    if (!total && state && state.total > 0) total = state.total
    if (!total) {
        const known = healthy.find((probe) => probe.total > 0)
        total = known ? known.total : 0
    }
    // 与总大小不符的镜像剔除（镜像不同步）
    const consistent = total > 0 ? healthy.filter((probe) => probe.total <= 0 || probe.total === total) : healthy
    if (!consistent.length) {
        const detail = describeFailures(
            healthy.map((probe) => ({
                label: probe.label,
                message: t('downloadError.probeTotalMismatch', { actual: probe.total, expected: total }),
            })),
        )
        throw new DownloadError('NoSource', t('downloadError.allSizesMismatch', { detail }))
    }

    if (total > 0) await assertDiskSpace(path.dirname(dest), total, opts.__statfs)

    const rangeProbes = consistent.filter((probe) => probe.supportsRange && probe.total > 0)
    const tracker = new ProgressTracker(total, consistent.length, opts.onProgress)

    // 3. 没有支持 Range 的源（或大小未知）→ 单流兜底
    if (!total || !rangeProbes.length) {
        const candidates = asSources(consistent.map((probe) => probe.url))
        return await runSingleStream(
            { dest, total, candidates, timeoutMs, sha256: expectedSha, kind, signal, stats, tracker, onLog },
            signal,
        )
    }

    // 4. 分片规划 + 续传
    const { partSize, parts } = planParts(total, concurrency)
    const done = new Map<number, PartRecord>()
    const got = new Map<number, number>()
    if (state) {
        const usable = await resumeStateUsable(dest, state, { total, partSize, sha256: expectedSha })
        if (usable) {
            for (const record of state.parts) {
                const part = parts.find((item) => item.start === record.start)
                if (!part) continue
                if (record.done) {
                    done.set(part.index, { ...record, done: true })
                    got.set(part.index, partLength(part))
                } else if (record.got && record.got > 0 && record.got < partLength(part)) {
                    got.set(part.index, record.got)
                }
            }
        } else {
            await clearPartFiles(dest)
            await fs.promises.truncate(partPath, 0).catch(() => undefined)
        }
    }

    const initialCompleted = Array.from(got.values()).reduce((sum, value) => sum + value, 0)
    tracker.reset(initialCompleted)
    tracker.total = total
    tracker.emit(true)

    const run: ParallelRun = {
        dest,
        total,
        partSize,
        parts,
        sources: asSources(rangeProbes.map((probe) => probe.url)),
        timeoutMs,
        concurrency,
        resume,
        sha256: expectedSha,
        signal,
        stats,
        tracker,
        state,
    }

    // 5. 并行下载 + 校验。哈希是唯一裁决：
    //    - 内容/哈希对不上 → 不再混源重试（坏片可能来自任一通道），改为逐源整文件归因校验
    //    - 网络类失败 → 换源整包重下，最后退化单流
    let lastError: DownloadError | null = null
    const attempts = run.sources.length > 1 ? 2 : 1
    for (let attempt = 0; attempt < attempts; attempt++) {
        if (attempt > 0) {
            await clearPartFiles(dest)
            done.clear()
            got.clear()
            tracker.reset(0)
            run.sources = rotate(run.sources, attempt)
            onLog?.(t('downloadError.partRetry', { attempt: attempt + 1 }))
        }
        try {
            await runParallelParts(run, done, got)
            await fs.promises.truncate(partPath, total).catch(() => undefined)
            const delivered = deliveredChannels(stats)
            const result = await assertResult(partPath, total, {
                sha256: expectedSha,
                kind,
                sourceLabelText: delivered.channels.join('+') || 'unknown',
            })
            await moveIntoPlace(partPath, dest)
            await removeFileQuiet(statePath)
            await removeFileQuiet(`${statePath}.tmp`)
            tracker.completed = result.bytes
            tracker.flush()
            stats.parts = sortPartStats(stats.parts)
            const usedSources = new Set(stats.parts.map((part) => part.source).filter(Boolean)).size
            return {
                path: dest,
                bytes: result.bytes,
                sha256: result.sha256,
                elapsedMs: Date.now() - startedAt,
                usedSources,
                channels: delivered.channels,
                usedUrls: delivered.urls,
                stats,
            }
        } catch (e) {
            lastError = toDownloadError(e)
            if (lastError.code === 'Aborted') {
                await clearPartFiles(dest)
                throw lastError
            }
            if (lastError.code === 'DiskFull') throw lastError
            if (lastError.code === 'HashMismatch' || lastError.code === 'BadContent') {
                return await isolateBySource(
                    {
                        dest,
                        candidates: orderByReputation(asSources(consistent.map((probe) => probe.url))),
                        timeoutMs,
                        signal,
                        stats,
                        tracker,
                        verify: { total, sha256: expectedSha, kind },
                        onLog,
                    },
                    signal,
                )
            }
            if (attempt + 1 >= attempts) break
        }
    }

    // 分片路径整体失败 → 退化为整文件单流下载（含不支持 Range 的代理通道）
    if (lastError) {
        try {
            return await runSingleStream(
                {
                    dest,
                    total,
                    candidates: orderByReputation(asSources(consistent.map((probe) => probe.url))),
                    timeoutMs,
                    sha256: expectedSha,
                    kind,
                    signal,
                    stats,
                    tracker,
                    onLog,
                },
                signal,
            )
        } catch (e) {
            const fallbackError = toDownloadError(e)
            if (fallbackError.code === 'Aborted' || fallbackError.code === 'DiskFull') throw fallbackError
            throw fallbackError
        }
    }
    throw new DownloadError('HttpError', t('downloadError.incomplete', { size: formatBytes(total) }))
}

export * from './types'
export { partPaths, clearPartFiles }
