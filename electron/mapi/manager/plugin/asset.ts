import path from 'path'
import { t } from '../../../config/lang'
import fs from 'fs'
import { Files } from '../../file/main'
import { PluginContext } from '../type'
import { downloadFile, DownloadSourceInput, clearPartFiles } from '../download'

type AssetProgress = {
    total: number
    completed: number
    percent: number
    speed: number
    status: 'downloading' | 'completed' | 'failed'
    error?: string
}

const downloadProgressMap = new Map<string, AssetProgress>()

/**
 * 缺少 File 权限时的稳定错误码。
 * message 形如 `AssetPermissionDenied: 插件「X」的 asset.download 需要 File 权限…`，
 * 插件可用 error.code 或 message.startsWith('AssetPermissionDenied') 判断。
 */
export class AssetPermissionDeniedError extends Error {
    code = 'AssetPermissionDenied'

    constructor(pluginName: string, api: string) {
        super(
            t('pluginError.missingPermission', {
                plugin: pluginName,
                api: `asset.${api}`,
                permission: 'File',
            }),
        )
        // name 即错误码：页面侧看到的 message 形如 `AssetPermissionDenied: 插件「X」…`
        this.name = 'AssetPermissionDenied'
    }
}

const getKey = (pluginName: string, pluginFilePath: string) => `${pluginName}::${pluginFilePath}`

const getPluginRoot = (context: PluginContext): string | null => {
    if (context._plugin.runtime && context._plugin.runtime.root) {
        return context._plugin.runtime.root
    }
    return null
}

/** 未指定超时时的连接空闲超时（秒） */
const DEFAULT_IDLE_TIMEOUT = 60

export const assetDownload = async (context: PluginContext, data: any): Promise<void> => {
    const { url, pluginFilePath, options } = data

    const pluginRoot = getPluginRoot(context)
    if (!pluginRoot) {
        throw new Error('Plugin root not found')
    }

    const key = getKey(context._plugin.name, pluginFilePath)
    const targetPath = path.join(pluginRoot, pluginFilePath)
    const targetDir = path.dirname(targetPath)

    // Ensure target directory exists
    if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true })
    }

    const progress: AssetProgress = {
        total: 0,
        completed: 0,
        percent: 0,
        speed: 0,
        status: 'downloading',
    }
    downloadProgressMap.set(key, progress)

    // 多镜像：url 允许字符串或字符串数组（老插件传字符串照旧）
    const sources: DownloadSourceInput[] = Array.isArray(url) ? url : [url]

    try {
        const result = await downloadFile({
            sources,
            dest: targetPath,
            sha256: options?.sha256,
            size: options?.size,
            concurrency: options?.concurrency,
            timeoutMs: (options?.timeout ?? DEFAULT_IDLE_TIMEOUT) * 1000,
            onProgress: (p) => {
                progress.total = p.total
                progress.completed = p.completed
                progress.percent = p.percent
                progress.speed = p.speed
            },
        })

        progress.status = 'completed'
        progress.percent = 100
        progress.total = result.bytes
        progress.completed = result.bytes
        progress.speed = 0
    } catch (e: any) {
        progress.status = 'failed'
        progress.speed = 0
        progress.error = e?.message || String(e)
        throw e instanceof Error ? e : new Error(String(e))
    }
}

export const assetExists = async (context: PluginContext, data: any): Promise<boolean> => {
    const { pluginFilePath } = data
    const pluginRoot = getPluginRoot(context)
    if (!pluginRoot) return false

    const targetPath = path.join(pluginRoot, pluginFilePath)
    return await Files.exists(targetPath, { isDataPath: false })
}

export const assetDelete = async (context: PluginContext, data: any): Promise<void> => {
    const { pluginFilePath } = data
    const pluginRoot = getPluginRoot(context)
    if (!pluginRoot) return

    const targetPath = path.join(pluginRoot, pluginFilePath)
    await Files.deletes(targetPath, { isDataPath: false })
    // 顺带清掉断点续传留下的临时文件
    await clearPartFiles(targetPath)

    // Clear progress tracking
    const key = getKey(context._plugin.name, pluginFilePath)
    downloadProgressMap.delete(key)
}

export const assetProgress = async (context: PluginContext, data: any): Promise<AssetProgress | null> => {
    const { pluginFilePath } = data
    const key = getKey(context._plugin.name, pluginFilePath)
    const progress = downloadProgressMap.get(key)
    if (!progress) return null

    return {
        total: progress.total,
        completed: progress.completed,
        percent: progress.percent,
        speed: progress.speed,
        status: progress.status,
        error: progress.error,
    }
}
