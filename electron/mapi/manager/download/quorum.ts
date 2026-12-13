/**
 * 无 pin（既没有 sha256 也没有精确 size）时的「多通道一致」校验（quorum）。
 *
 * 代理通道可能替换内容，所以**没有校验依据的资产默认不允许走代理**（见 github-mirror.ts 的
 * verified 开关）。如果确实要支持这类资产，只能用 quorum：至少 2 条不同运营方的通道各自
 * 下完整文件、算出同一个 sha256 才接受（流量 ×2），否则拒绝并说明原因。
 * 当前 registry 里每个归档都带 size + sha256，所以运行时安装不会走到这里。
 */
import { t } from '../../../config/lang'
import fs from 'fs'
import path from 'path'
import { DownloadError, DownloadProgress, DownloadResult, DownloadSource, DownloadStats } from './types'
import { formatBytes, sourceLabel, toDownloadError } from './utils'
import { fileSize, sha256File } from './hash'
import { clearPartFiles, moveIntoPlace, partPaths } from './part'
import { downloadWholeStream } from './worker'

export type QuorumOption = {
    dest: string
    /** 已排序的候选源（干净源在前） */
    sources: DownloadSource[]
    /** 需要的不同通道数，至少 2 */
    quorum: number
    timeoutMs: number
    signal?: AbortSignal
    stats: DownloadStats
    onLog?: (message: string) => void
    onProgress?: (p: DownloadProgress) => void
}

/** 按通道名去重，取前 N 个不同运营方的源 */
export const pickDistinctChannels = (sources: DownloadSource[], count: number): DownloadSource[] => {
    const picked: DownloadSource[] = []
    const seen = new Set<string>()
    for (const source of sources) {
        const label = sourceLabel(source)
        if (seen.has(label)) continue
        seen.add(label)
        picked.push(source)
        if (picked.length >= count) break
    }
    return picked
}

/**
 * 逐通道整文件下载并比对 sha256：
 * - 所有通道给出同一个 sha256 → 接受（写入 dest）
 * - 任一通道给出不同 sha256 / 下载失败 → 拒绝，并点名各自算出的哈希
 */
export const runQuorumDownload = async (opts: QuorumOption): Promise<DownloadResult> => {
    const startedAt = Date.now()
    const need = Math.max(2, Math.floor(opts.quorum))
    const picked = pickDistinctChannels(opts.sources, need)
    if (picked.length < need) {
        throw new DownloadError(
            'NoSource',
            t('downloadError.quorumNeedSources', {
                need,
                count: picked.length,
                labels: picked.map((item) => sourceLabel(item)).join(t('common.listSeparator')) || t('common.none'),
            }),
        )
    }
    opts.onLog?.(t('downloadError.quorumFallback', { labels: picked.map((item) => sourceLabel(item)).join(' vs ') }))

    const results: { label: string; url: string; path: string; bytes: number; sha256: string }[] = []
    const dir = path.dirname(opts.dest)
    const base = path.basename(opts.dest)
    for (let index = 0; index < picked.length; index++) {
        const source = picked[index]
        const label = sourceLabel(source)
        const tempDest = path.join(dir, `.${base}.quorum-${index}`)
        const { partPath } = partPaths(tempDest)
        await clearPartFiles(tempDest)
        await fs.promises.rm(tempDest, { force: true })
        try {
            await downloadWholeStream({
                partPath,
                source,
                total: 0,
                timeoutMs: opts.timeoutMs,
                signal: opts.signal,
                onBytes: () =>
                    opts.onProgress?.({
                        total: 0,
                        completed: 0,
                        percent: 0,
                        speed: 0,
                        sources: picked.length,
                    }),
                onRequest: (entry) => opts.stats.requests.push(entry),
            })
            const bytes = await fileSize(partPath)
            const sha256 = await sha256File(partPath)
            results.push({ label, url: source.url, path: partPath, bytes, sha256 })
            opts.onLog?.(`quorum ${label}：${formatBytes(bytes)} sha256=${sha256}`)
        } catch (e) {
            const error = toDownloadError(e)
            await clearPartFiles(tempDest)
            await fs.promises.rm(tempDest, { force: true })
            if (error.code === 'Aborted' || error.code === 'DiskFull') throw error
            throw new DownloadError('NoSource', t('downloadError.quorumChannelFailed', { label, error: error.message }))
        }
    }

    const first = results[0]
    const mismatch = results.find((item) => item.sha256 !== first.sha256 || item.bytes !== first.bytes)
    if (mismatch) {
        for (const item of results) {
            await clearPartFiles(path.join(dir, `.${base}.quorum-${results.indexOf(item)}`))
            await fs.promises.rm(path.join(dir, `.${base}.quorum-${results.indexOf(item)}`), { force: true })
        }
        const detail = results.map((item) => `${item.label}=${item.sha256}(${item.bytes}B)`).join('；')
        throw new DownloadError('HashMismatch', t('downloadError.quorumMismatch', { detail }))
    }

    for (let index = 1; index < results.length; index++) {
        const tempDest = path.join(dir, `.${base}.quorum-${index}`)
        await clearPartFiles(tempDest)
        await fs.promises.rm(tempDest, { force: true })
    }
    await fs.promises.rm(opts.dest, { force: true })
    await moveIntoPlace(results[0].path, opts.dest)
    return {
        path: opts.dest,
        bytes: first.bytes,
        sha256: first.sha256,
        elapsedMs: Date.now() - startedAt,
        usedSources: results.length,
        channels: results.map((item) => item.label),
        usedUrls: results.map((item) => item.url),
        stats: opts.stats,
    }
}
