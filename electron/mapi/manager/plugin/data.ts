import fs from 'node:fs'
import path from 'node:path'
import { Files } from '../../file/main'
import { KVDBMain } from '../../kvdb/main'
import { CommonConfig } from '../../../config/common'
import { Log } from '../../log/main'

/**
 * 插件自己的数据（与安装目录分开存放，卸载时默认保留）：
 *   1. `<数据目录>/plugin-data/<插件名>` —— 插件用 file 接口写下的索引、缓存等文件；
 *   2. 插件自己的 KVDB 库（`$mapi.db` / `$mapi.dbStorage` 的键，id 前缀 storage/）。
 * 卸载默认保留这些，勾选「删除数据」或从「清理插件数据」入口才真正删掉。
 */
const DATA_DIR = 'plugin-data'
const STORAGE_PREFIX = `${CommonConfig.dbPluginStorageIdPrefix}/`

export type PluginDataInfo = {
    name: string
    /** 数据目录绝对路径（可能不存在） */
    dir: string
    dirExists: boolean
    /** 数据目录占用字节 */
    dirSize: number
    /** 插件 KVDB 里的文档数（含 storage/ 之外的键） */
    docCount: number
    /** 其中 storage/ 前缀的键数量 */
    storageKeys: number
}

export type PluginDataRemoveResult = {
    removed: string[]
    /** 删掉的数据库文档数 */
    docsRemoved: number
    /** 删完仍然存在（被占用等）的路径 */
    leftovers: string[]
}

const dirSizeOf = (dir: string): number => {
    if (!fs.existsSync(dir)) return 0
    const walk = (target: string): number => {
        let total = 0
        for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
            const full = path.join(target, entry.name)
            if (entry.isDirectory()) {
                total += walk(full)
            } else if (entry.isFile()) {
                try {
                    total += fs.statSync(full).size
                } catch {
                    // 文件刚被删掉，忽略
                }
            }
        }
        return total
    }
    try {
        return walk(dir)
    } catch {
        return 0
    }
}

const dirOf = async (name: string) => (await Files.fullPath(`${DATA_DIR}/${name}`)).replace(/[\\/]+$/, '')

const docsOf = async (name: string) => {
    const docs = await KVDBMain.allDocs(name, '')
    return Array.isArray(docs) ? (docs as any[]) : []
}

/** 只要键名（不做 include_docs，统计 60 多个插件也很快） */
const keysOf = async (name: string) => {
    try {
        const keys = await KVDBMain.allKeys(name, '')
        return Array.isArray(keys) ? (keys as string[]) : []
    } catch (e) {
        Log.error('ManagerPluginData.keys', `${name}: ${e}`)
        return []
    }
}

const infoOf = async (name: string): Promise<PluginDataInfo> => {
    const dir = await dirOf(name)
    const dirExists = fs.existsSync(dir)
    const keys = await keysOf(name)
    return {
        name,
        dir,
        dirExists,
        dirSize: dirExists ? dirSizeOf(dir) : 0,
        docCount: keys.length,
        storageKeys: keys.filter((key) => key.startsWith(STORAGE_PREFIX)).length,
    }
}

export const ManagerPluginData = {
    dirOf,
    info: infoOf,
    /** 有数据的插件名（目录 + 数据库里还有文档的） */
    async names(): Promise<string[]> {
        const names = new Set<string>()
        try {
            const root = await Files.fullPath(DATA_DIR)
            if (fs.existsSync(root)) {
                for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
                    if (entry.isDirectory()) names.add(entry.name)
                }
            }
        } catch (e) {
            Log.error('ManagerPluginData.names', e + '')
        }
        return [...names]
    },
    async list(): Promise<PluginDataInfo[]> {
        const names = await this.names()
        const list: PluginDataInfo[] = []
        for (const name of names) {
            list.push(await infoOf(name))
        }
        list.sort((a, b) => b.dirSize - a.dirSize || a.name.localeCompare(b.name))
        return list
    },
    async remove(name: string): Promise<PluginDataRemoveResult> {
        const info = await infoOf(name)
        const removed: string[] = []
        let docsRemoved = 0
        if (info.dirExists) {
            await Files.deletes(info.dir, { isDataPath: false })
            if (!fs.existsSync(info.dir)) {
                removed.push(info.dir)
            }
        }
        try {
            for (const doc of await docsOf(name)) {
                await KVDBMain.remove(name, doc)
                docsRemoved++
            }
        } catch (e) {
            Log.error('ManagerPluginData.remove', `${name}: ${e}`)
        }
        const leftovers: string[] = []
        if (info.dirExists && fs.existsSync(info.dir)) leftovers.push(info.dir)
        return { removed, docsRemoved, leftovers }
    },
}
