import fs from 'fs'
import { t } from '../../../config/lang'
import path from 'path'
import crypto from 'crypto'
import { execFile } from 'child_process'
import { downloadFile } from '../download'
import { filterVerifiedSources } from '../download/github-mirror'
import { RuntimeError, mapDownloadError } from './errors'
import { extractArchive } from './extract'
import { getRuntimeDefinition, registryVersions } from './registry'
import { runtimeLog } from './log'
import { maxSatisfying, parseVersion } from './semver'
import { runtimeArch, runtimeOs, runtimePlatformKey } from './platform'
import {
    exists,
    installDir,
    isInstalled,
    listInstalled,
    mkdirp,
    readRecord,
    recordToInfo,
    rmrf,
    runtimesRoot,
    stagingRoot,
    touchUsed,
    trashRoot,
    writeRecord,
} from './store'
import { RuntimeInfo, RuntimeInstallRecord, RuntimeProgress } from './types'

export type InstallRequest = {
    name: string
    /** 精确版本；与 range 二选一 */
    version?: string
    /** 版本范围，默认 * */
    range?: string
    /** 同版本重装（修复） */
    force?: boolean
    onProgress?: (progress: RuntimeProgress) => void
    signal?: AbortSignal
}

const jobId = () => `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`

const progressMap = new Map<string, RuntimeProgress>()

/** 安装进度（同一 name@version 只保留最新一条），供插件轮询 */
export const getProgress = (name: string, version?: string): RuntimeProgress | null => {
    if (version) {
        return progressMap.get(`${name}@${version}`) || null
    }
    let picked: RuntimeProgress | null = null
    progressMap.forEach((value, key) => {
        if (key.startsWith(`${name}@`)) picked = value
    })
    return picked
}

/** 解析出实际要安装的版本（registry 里满足范围的最高版本） */
export const resolveVersionToInstall = (name: string, range = '*', platformKey = runtimePlatformKey()): string => {
    const def = getRuntimeDefinition(name)
    if (!def) {
        throw new RuntimeError('RuntimeUnknown', t('runtimeError.unknownRuntime', { name }))
    }
    if (rangeHintEmpty(range)) {
        const versions = registryVersions(name, platformKey)
        if (!versions.length) {
            throw new RuntimeError(
                'RuntimePlatformUnsupported',
                t('runtimeError.noPlatformVersion', { title: def.title }),
            )
        }
        return versions[0]
    }
    const picked = maxSatisfying(registryVersions(name, platformKey), range)
    if (!picked) {
        throw new RuntimeError(
            'RuntimeVersionUnavailable',
            t('runtimeError.noMatchingVersion', { title: def.title, range }),
            'no-version',
        )
    }
    return picked
}

const rangeHintEmpty = (range: string) => {
    const text = String(range ?? '').trim()
    return !text || text === '*'
}

/** 已安装记录 → 对外结构（补齐 env 绝对路径） */
export const infoFromRecord = (dir: string, record: RuntimeInstallRecord): RuntimeInfo => {
    const info = recordToInfo(record, dir)
    // 符号链接兜底：解析真实路径后必须仍在安装目录内
    for (const [binName, binPath] of Object.entries(info.bins)) {
        try {
            const real = fs.realpathSync(binPath)
            const rel = path.relative(fs.realpathSync(dir), real)
            if (rel.startsWith('..') || path.isAbsolute(rel)) delete info.bins[binName]
        } catch {
            delete info.bins[binName]
        }
    }
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(record.env || {})) {
        env[key] = value.relative ? path.resolve(dir, value.value) : value.value
    }
    info.env = env
    return info
}

export const installedInfo = (name: string, range = '*'): RuntimeInfo | null => {
    const candidates = listInstalled(name)
        .filter((item) => (rangeHintEmpty(range) ? true : maxSatisfying([item.record.version], range) !== null))
        .sort((a, b) => {
            const pa = a.record.version.split('.').map(Number)
            const pb = b.record.version.split('.').map(Number)
            for (let i = 0; i < 3; i++) {
                if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0)
            }
            return 0
        })
    const picked = candidates.find((item) => exists(item.dir) && isInstalled(item.dir))
    return picked ? infoFromRecord(picked.dir, picked.record) : null
}

/** 磁盘预检：下载体积 + 解压体积（按 2.5 倍估算）+ 64MiB 余量 */
export const checkDiskSpace = async (
    dir: string,
    totalBytes: number,
    statfs: (dir: string) => Promise<{ bavail: number; bsize: number }> = fs.promises.statfs,
) => {
    const needed = Math.ceil(totalBytes * 2.5) + 64 * 1024 * 1024
    const mb = (value: number) => Math.round(value / 1024 / 1024)
    try {
        const stats = await statfs(dir)
        const free = stats.bavail * stats.bsize
        if (free < needed) {
            throw new RuntimeError(
                'RuntimeDiskFull',
                t('runtimeError.diskNeed', { need: mb(needed), free: mb(free) }),
                'disk-full',
            )
        }
    } catch (e) {
        if (e instanceof RuntimeError) throw e
        // statfs 不可用时放行，真正的 ENOSPC 在下载/解压阶段报错
    }
}

const runVerify = (binPath: string, args: string[], timeout = 30_000): Promise<string> =>
    new Promise((resolve, reject) => {
        execFile(binPath, args, { timeout, windowsHide: true }, (error, stdout, stderr) => {
            if (error) {
                reject(
                    new RuntimeError(
                        'RuntimeInstallFailed',
                        t('runtimeError.verifyFailed', { error: error.message }),
                        'verify-failed',
                    ),
                )
                return
            }
            const text = `${stdout || ''}\n${stderr || ''}`
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)[0]
            resolve(text || 'ok')
        })
    })

/** 把 staging/root 原子搬到目标目录；目标已存在时先搬到 .trash 再替换，失败回滚 */
const commitStaging = (stagedRoot: string, targetDir: string) => {
    mkdirp(path.dirname(targetDir))
    let trash: string | null = null
    if (fs.existsSync(targetDir)) {
        trash = path.join(trashRoot(), jobId())
        mkdirp(trashRoot())
        try {
            fs.renameSync(targetDir, trash)
        } catch (e: any) {
            throw new RuntimeError(
                'RuntimeLocked',
                t('runtimeError.dirLocked', { error: e?.code || e?.message }),
                'locked',
            )
        }
    }
    try {
        fs.renameSync(stagedRoot, targetDir)
    } catch (e: any) {
        if (trash) {
            try {
                fs.renameSync(trash, targetDir)
            } catch {}
        }
        throw new RuntimeError(
            'RuntimeInstallFailed',
            t('runtimeError.commitFailed', { error: e?.message || e }),
            'commit',
        )
    }
    if (trash) rmrf(trash)
}

const archiveExt = (type: string): string => (type === 'gz' ? '.gz' : type === 'zip' ? '.zip' : '.tar.gz')

export const installRuntime = async (request: InstallRequest): Promise<RuntimeInfo> => {
    const { name, force } = request
    const def = getRuntimeDefinition(name)
    if (!def) {
        throw new RuntimeError('RuntimeUnknown', t('runtimeError.unknownRuntime', { name }))
    }
    const os = runtimeOs()
    const arch = runtimeArch()
    const platformKey = runtimePlatformKey(os, arch)
    const version = request.version || resolveVersionToInstall(name, request.range, platformKey)
    const entry = def.versions[version]
    if (!entry) {
        throw new RuntimeError(
            'RuntimeVersionUnavailable',
            t('runtimeError.noVersion', { title: def.title, version }),
            'no-version',
        )
    }
    const artifact = entry.platforms[platformKey]
    if (!artifact) {
        throw new RuntimeError(
            'RuntimePlatformUnsupported',
            t('runtimeError.platformUnsupported', { title: def.title, version, platform: platformKey }),
            'platform',
        )
    }

    const targetDir = installDir(name, version, platformKey)
    if (!force && isInstalled(targetDir)) {
        const record = readRecord(targetDir)
        if (record) {
            touchUsed(name, version)
            return infoFromRecord(targetDir, record)
        }
    }

    const progress = (patch: Partial<RuntimeProgress>) => {
        const payload: RuntimeProgress = {
            name,
            version,
            status: 'downloading',
            total: 0,
            completed: 0,
            percent: 0,
            speed: 0,
            ...patch,
        }
        progressMap.set(`${name}@${version}`, payload)
        request.onProgress?.(payload)
    }

    const totalBytes = artifact.archives.reduce((sum, item) => sum + (item.size || 0), 0)
    await checkDiskSpace(runtimesRoot(), totalBytes)
    mkdirp(stagingRoot())
    // 目录按 name@version@platform 固定，下载中断后重跑可续传（.part 留在 archives/ 下）
    const workDir = path.join(stagingRoot(), `${name}-${version}-${platformKey}`)
    const stagedRoot = path.join(workDir, 'root')
    const archiveDir = path.join(workDir, 'archives')
    mkdirp(archiveDir)
    rmrf(stagedRoot)
    mkdirp(stagedRoot)
    // 网络类失败保留 workDir 以便续传，其余失败清理干净
    let keepForResume = false

    const cleanup = () => {
        if (!keepForResume) rmrf(workDir)
    }

    try {
        // 1. 下载（多镜像并行，整包 sha256 + 大小校验由下载引擎完成）
        //    每个归档的源 = GitHub 直连 + 国内加速通道 + npmmirror 直链；
        //    代理只在已知 sha256（含 size）时启用——没有校验依据时内容可能被替换，
        //    实际用了哪个通道会记进 runtime.json 的 channels / downloaded
        const channels: string[] = []
        const downloaded: string[] = []
        let index = 0
        for (const archive of artifact.archives) {
            const dest = path.join(archiveDir, `${index}${archiveExt(archive.type)}`)
            const verified = !!archive.sha256 && archive.size > 0
            const sources = filterVerifiedSources(archive.sources, verified)
            progress({ status: 'downloading', total: archive.size, completed: 0, percent: 0 })
            runtimeLog('RuntimeDownload.start', {
                name,
                version,
                archive: path.basename(dest),
                sources: sources.length,
                verified,
            })
            let channel = ''
            try {
                const result = await downloadFile({
                    sources,
                    dest,
                    sha256: archive.sha256,
                    size: archive.size,
                    kind: archive.type === 'gz' ? 'gz' : archive.type,
                    concurrency: 4,
                    timeoutMs: 60_000,
                    signal: request.signal,
                    onChannel: (picked) => {
                        channel = picked
                        progress({
                            status: 'downloading',
                            total: archive.size,
                            completed: 0,
                            percent: 0,
                            source: picked,
                        })
                    },
                    onLog: (message) => runtimeLog('RuntimeDownload.log', { name, version, message }),
                    onProgress: (p) =>
                        progress({
                            status: 'downloading',
                            total: p.total || archive.size,
                            completed: p.completed,
                            percent: p.percent,
                            speed: p.speed,
                            source: channel || undefined,
                        }),
                })
                for (const channel of result.channels) {
                    if (!channels.includes(channel)) channels.push(channel)
                }
                for (const url of result.usedUrls) {
                    if (!downloaded.includes(url)) downloaded.push(url)
                }
                runtimeLog('RuntimeDownload.done', {
                    name,
                    version,
                    archive: path.basename(dest),
                    channels: result.channels,
                    bytes: result.bytes,
                    elapsedMs: result.elapsedMs,
                })
            } catch (e) {
                runtimeLog('RuntimeDownload.error', {
                    name,
                    version,
                    archive: path.basename(dest),
                    error: (e as any)?.message || String(e),
                })
                throw mapDownloadError(e)
            }
            index++
        }

        // 2. 解压
        progress({ status: 'extracting', total: totalBytes, completed: totalBytes, percent: 100, speed: 0 })
        index = 0
        for (const archive of artifact.archives) {
            const archiveFile = path.join(archiveDir, `${index}${archiveExt(archive.type)}`)
            await extractArchive(archiveFile, archive, stagedRoot)
            index++
        }

        // 3. 校验可执行文件
        progress({ status: 'verifying', total: totalBytes, completed: totalBytes, percent: 100, speed: 0 })
        const binsVersion: Record<string, string> = {}
        for (const [binName, rel] of Object.entries(artifact.bins)) {
            const binPath = path.join(stagedRoot, rel)
            if (!fs.existsSync(binPath)) {
                throw new RuntimeError(
                    'RuntimeInstallFailed',
                    t('runtimeError.missingBin', { bin: binName, rel }),
                    'missing-bin',
                )
            }
            fs.chmodSync(binPath, 0o755)
        }
        if (def.verify) {
            const rel = artifact.bins[def.verify.bin]
            if (!rel) {
                throw new RuntimeError(
                    'RuntimeInstallFailed',
                    t('runtimeError.missingVerifyBin', { bin: def.verify.bin }),
                    'bad-registry',
                )
            }
            binsVersion[def.verify.bin] = await runVerify(path.join(stagedRoot, rel), def.verify.args)
            // 清单登记的版本必须与二进制自报的主次版本一致，避免「装到别的版本却按此标签分发」
            const reported = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(binsVersion[def.verify.bin])
            const expected = parseVersion(version)
            if (reported && expected && (expected[0] !== Number(reported[1]) || expected[1] !== Number(reported[2]))) {
                throw new RuntimeError(
                    'RuntimeInstallFailed',
                    t('runtimeError.versionMismatch', { title: def.title, expected: version, actual: reported[0] }),
                    'version-mismatch',
                )
            }
        }

        // 4. 原子落盘
        commitStaging(stagedRoot, targetDir)

        // 5. 写安装记录（存在即视为安装完成）
        const record: RuntimeInstallRecord = {
            schemaVersion: 1,
            name,
            version,
            platform: os,
            arch,
            installedAt: Date.now(),
            sources: artifact.archives.flatMap((item) => item.sources),
            downloaded,
            channels,
            sha256: artifact.archives.map((item) => item.sha256),
            size: totalBytes,
            bins: artifact.bins,
            env: artifact.env || {},
            binsVersion,
        }
        writeRecord(targetDir, record)
        touchUsed(name, version)
        progress({
            status: 'completed',
            total: totalBytes,
            completed: totalBytes,
            percent: 100,
            speed: 0,
            source: channels[0],
        })
        runtimeLog('RuntimeInstall.done', { name, version, platform: platformKey, channels, bytes: totalBytes })
        return infoFromRecord(targetDir, record)
    } catch (e) {
        const reason = (e as any)?.reason || ''
        keepForResume = !request.signal?.aborted && (reason === 'network' || reason === 'download')
        progress({ status: 'failed', error: (e as any)?.message || String(e), speed: 0 })
        throw e
    } finally {
        cleanup()
    }
}
