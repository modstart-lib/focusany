import fs from 'fs'
import path from 'path'

export type PartRecord = {
    start: number
    end: number
    done: boolean
    /** 已完成状态时是整片长度；未完成时是已写入的字节数（片内续传） */
    got?: number
    source?: string
}

export type PartState = {
    version: 1
    dest: string
    total: number
    partSize: number
    parts: PartRecord[]
    sources: string[]
    sha256?: string
    updatedAt: number
}

export const partPaths = (dest: string) => ({
    partPath: `${dest}.part`,
    statePath: `${dest}.part.json`,
})

export const readPartState = async (dest: string): Promise<PartState | null> => {
    const { statePath } = partPaths(dest)
    try {
        const raw = await fs.promises.readFile(statePath, 'utf8')
        const state = JSON.parse(raw) as PartState
        if (!state || state.version !== 1 || !Array.isArray(state.parts)) return null
        return state
    } catch (_) {
        return null
    }
}

export const writePartState = async (dest: string, state: PartState): Promise<void> => {
    const { statePath } = partPaths(dest)
    const tempPath = `${statePath}.tmp`
    await fs.promises.writeFile(tempPath, JSON.stringify(state))
    await fs.promises.rename(tempPath, statePath)
}

export const removeFileQuiet = async (filePath: string): Promise<void> => {
    try {
        await fs.promises.unlink(filePath)
    } catch (_) {
        // ignore
    }
}

export const clearPartFiles = async (dest: string): Promise<void> => {
    const { partPath, statePath } = partPaths(dest)
    await removeFileQuiet(partPath)
    await removeFileQuiet(statePath)
    await removeFileQuiet(`${statePath}.tmp`)
}

/**
 * 把 .part 原子地放到最终位置。
 * Windows 下目标已存在时 rename 会失败，先删再改名。
 */
export const moveIntoPlace = async (from: string, to: string): Promise<void> => {
    try {
        await fs.promises.rename(from, to)
    } catch (e) {
        await removeFileQuiet(to)
        await fs.promises.rename(from, to)
    }
}

/**
 * 续传状态是否还能用：
 * - 目标文件大小/分片规划必须一致（服务器换版本、分片参数变了就重下）
 * - 已完成的片必须真的写在 .part 文件里
 */
export const resumeStateUsable = async (
    dest: string,
    state: PartState,
    expected: { total: number; partSize: number; sha256?: string },
): Promise<boolean> => {
    if (state.total !== expected.total) return false
    if (state.partSize !== expected.partSize) return false
    if (state.sha256 && expected.sha256 && state.sha256 !== expected.sha256) return false
    const { partPath } = partPaths(dest)
    let stat: fs.Stats
    try {
        stat = await fs.promises.stat(partPath)
    } catch (_) {
        return false
    }
    let minSize = 0
    let hasProgress = false
    for (const part of state.parts) {
        const length = part.end - part.start + 1
        const got = part.done ? length : Math.min(Math.max(part.got || 0, 0), length)
        // 尚未开始写的片（got=0）不要求文件里已有对应偏移，否则靠后分片的起始位置
        // 会把「文件大小不够」误判成状态不可用，让续传直接失效
        if (!part.done && got <= 0) continue
        hasProgress = true
        minSize = Math.max(minSize, part.start + got)
    }
    if (!hasProgress) return false
    if (stat.size < minSize) return false
    if (!fs.existsSync(path.dirname(dest))) return false
    return true
}
