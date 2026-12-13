import { DownloadError, DownloadStats, PartStat } from './types'
import { t } from '../../../config/lang'

export type Part = {
    index: number
    /** 起始字节（含） */
    start: number
    /** 结束字节（含） */
    end: number
}

/** 目标片大小 4MB */
export const TARGET_PART_SIZE = 4 * 1024 * 1024

export const planParts = (total: number, concurrency: number): { partSize: number; parts: Part[] } => {
    if (total <= 0) throw new DownloadError('HttpError', t('downloadError.unknownTotal'))
    const maxParts = Math.max(1, concurrency * 4)
    const count = Math.max(1, Math.min(Math.ceil(total / TARGET_PART_SIZE), maxParts))
    const partSize = Math.ceil(total / count)
    const parts: Part[] = []
    for (let start = 0, index = 0; start < total; start += partSize, index++) {
        parts.push({ index, start, end: Math.min(start + partSize, total) - 1 })
    }
    return { partSize, parts }
}

export const partLength = (part: Part): number => part.end - part.start + 1

export const createStats = (): DownloadStats => ({
    probe: [],
    parts: [],
    requests: [],
    sourceSwitches: 0,
    retries: 0,
})

export const sortPartStats = (parts: PartStat[]): PartStat[] => parts.slice().sort((a, b) => a.index - b.index)

/** 依次轮转的取源顺序，用于整体重下时换源 */
export const rotate = <T>(list: T[], offset: number): T[] => {
    if (!list.length) return list
    const shift = ((offset % list.length) + list.length) % list.length
    return [...list.slice(shift), ...list.slice(0, shift)]
}
