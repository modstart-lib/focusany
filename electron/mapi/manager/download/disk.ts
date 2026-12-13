import fs from 'fs'
import { t } from '../../../config/lang'
import path from 'path'
import { DownloadError } from './types'
import { formatBytes } from './utils'

/** 预留余量：分片临时文件、校验过程与系统本身都需要空间 */
const DISK_MARGIN = 32 * 1024 * 1024

export type StatfsProvider = (dir: string) => Promise<{ bavail: number; bsize: number }>

const defaultStatfs: StatfsProvider = async (dir: string) => {
    const stats = await fs.promises.statfs(dir)
    return { bavail: stats.bavail, bsize: stats.bsize }
}

/**
 * 下载前的磁盘空间预检。探测失败（部分网络盘不支持 statfs）时不阻塞下载。
 */
export const assertDiskSpace = async (destDir: string, needBytes: number, provider?: StatfsProvider): Promise<void> => {
    if (needBytes <= 0) return
    const statfs = provider || defaultStatfs
    let available = -1
    try {
        const dir = fs.existsSync(destDir) ? destDir : path.dirname(destDir)
        const { bavail, bsize } = await statfs(dir)
        available = bavail * bsize
    } catch (_) {
        return
    }
    if (available < 0) return
    const need = needBytes + DISK_MARGIN
    if (available < need) {
        throw new DownloadError(
            'DiskFull',
            t('downloadError.diskSpace', { need: formatBytes(need), available: formatBytes(available) }),
        )
    }
}
