/**
 * 「设置 → 运行环境」页使用的本地客户端。
 *
 * 后端与 CLI 完全同一套：`/api/runtime/*`（`focusany runtime list|install|remove|info` 调的就是它），
 * 这里不新增宿主接口，只做两件事：
 *   1. 从数据目录的 cli-auth.json 取本地接口的端口与令牌，再走 HTTP 调接口；
 *   2. 读取 `<runtimes>/<name>/<version>/<os>-<arch>/runtime.json` 与安装暂存目录，
 *      用于「安装进度 / 卸载后核对目录」这类只有本机文件才能回答的问题。
 *
 * 内置「系统设置」插件以 nodeIntegration 运行（见 ManagerPlugin.getInfo），
 * 所以页面里可以直接用 require 访问文件系统；普通插件拿不到这里的东西。
 */
import { t } from '../lang'
export type RuntimeInstalled = {
    name: string
    version: string
    platform: string
    arch: string
    root: string
    binDir: string
    bins: Record<string, string>
    env: Record<string, string>
    binsVersion?: Record<string, string>
    size?: number
    installedAt?: number
    channels?: string[]
    downloaded?: string[]
}

export type RuntimeRegistryInfo = {
    name: string
    title: string
    description: string
    license: string
    homepage: string
    kind: 'binary' | 'bundle'
    platform: string
    registryVersions: string[]
    mirrors: string[]
    sources: { version: string; urls: string[] }[]
    installed: RuntimeInstalled[]
}

/** 某个插件对某个运行环境的依赖声明（来自插件 config.json 的 runtimes） */
export type RuntimeDependency = {
    pluginName: string
    pluginTitle: string
    runtimeName: string
    title: string
    /** 插件声明的版本范围，默认 * */
    range?: string
    optional?: boolean
    reason?: string
}

export type RuntimeInstallPhase = 'waiting' | 'downloading' | 'extracting' | 'verifying' | 'done'

export type RuntimeInstallSnapshot = {
    phase: RuntimeInstallPhase
    /** 已下载字节 */
    completed: number
    /** 待下载字节（未知为 0） */
    total: number
    percent: number
}

type NodeModule = {
    existsSync: (p: string) => boolean
    readFileSync: (p: string, encoding?: string) => any
    readdirSync: (p: string) => string[]
    lstatSync: (p: string) => { isDirectory: () => boolean; isFile: () => boolean; size: number }
}

const nodeRequire = (): ((id: string) => any) | null => {
    const req = (window as any).require
    return typeof req === 'function' ? req : null
}

const fsModule = (): NodeModule => {
    const req = nodeRequire()
    if (!req) {
        throw new Error(t('runtimeError.noFsPermission'))
    }
    return req('fs')
}

const pathModule = (): any => {
    const req = nodeRequire()
    if (!req) {
        throw new Error(t('runtimeError.noFsPermission'))
    }
    return req('path')
}

const platformKeyOf = async (): Promise<string> => {
    const name = (await window.$mapi.app.platformName()) || 'linux'
    const arch = (await window.$mapi.app.platformArch()) || 'x64'
    const os = name === 'win' ? 'win32' : name === 'osx' ? 'darwin' : 'linux'
    return `${os}-${arch === 'arm64' ? 'arm64' : 'x64'}`
}

/** 页面环境（数据目录等）；宿主未下发时给出明确错误，避免一直悬住 */
const appEnv = async (): Promise<any> => {
    return await Promise.race([
        window.$mapi.app.appEnv(),
        new Promise((_resolve, reject) => setTimeout(() => reject(new Error(t('runtimeError.envNotReady'))), 5000)),
    ])
}

/** 运行环境根目录（与主进程 store.ts 的 runtimesRoot 一致） */
export const runtimeRoot = async (): Promise<string> => {
    const override = (window as any).process?.env?.FOCUSANY_RUNTIME_ROOT
    if (override) return pathModule().resolve(override)
    const env = await appEnv()
    return pathModule().join(env.dataRoot, 'runtimes')
}

export const pathExists = async (target: string): Promise<boolean> => {
    try {
        return fsModule().existsSync(target)
    } catch {
        return false
    }
}

/**
 * 目录真实占用（仓里记录的 size 是下载归档大小，解压后实际占用更大）。
 * 运行环境目录只有几百个文件，递归统计 10~20ms，随列表一起算即可。
 */
export const dirSizeOf = async (dir: string): Promise<number> => {
    const fs = fsModule()
    let total = 0
    const walk = (target: string) => {
        let entries: any[] = []
        try {
            entries = fs.readdirSync(target)
        } catch {
            return
        }
        for (const name of entries) {
            const full = pathModule().join(target, String(name))
            try {
                // lstat：符号链接按链接本身计，不跟进去（否则 python 里的链接会把体积翻倍）
                const stat = fs.lstatSync(full)
                if (stat.isDirectory()) walk(full)
                else if (stat.isFile()) total += stat.size || 0
            } catch {
                // 删除中 / 无权限的文件跳过
            }
        }
    }
    walk(dir)
    return total
}

type LocalAuth = { port: number; token: string }

let authCache: LocalAuth | null = null

/** 本地接口的端口与令牌（主进程写出的 cli-auth.json） */
const localAuth = async (): Promise<LocalAuth> => {
    if (authCache) return authCache
    const env = await appEnv()
    const file = pathModule().join(env.dataRoot, 'cli-auth.json')
    const text = fsModule().readFileSync(file, 'utf-8')
    const auth = JSON.parse(text)
    if (!auth?.port || !auth?.token) {
        throw new Error(t('runtimeError.localApiNotReady'))
    }
    authCache = { port: auth.port, token: auth.token }
    return authCache
}

const request = async (method: 'GET' | 'POST', pathname: string, body?: any): Promise<any> => {
    const auth = await localAuth()
    const res = await fetch(`http://127.0.0.1:${auth.port}${pathname}`, {
        method,
        headers: {
            Authorization: `Bearer ${auth.token}`,
            'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    })
    let payload: any = null
    try {
        payload = await res.json()
    } catch {
        throw new Error(t('runtimeError.localApiNoResponse', { status: res.status }))
    }
    if (!payload || payload.code !== 0) {
        throw new Error(payload?.msg || t('runtimeError.localApiFailed', { status: res.status }))
    }
    return payload.data
}

/** 已安装运行环境 */
export const listInstalled = async (): Promise<RuntimeInstalled[]> => {
    const data = await request('GET', '/api/runtime/list')
    return data?.list || []
}

/** 单个运行环境的清单信息（可用版本 / 下载通道 / 已装版本） */
export const getRuntimeInfo = async (name: string): Promise<RuntimeRegistryInfo> => {
    return await request('GET', `/api/runtime/info?name=${encodeURIComponent(name)}`)
}

/** 清单里登记的全部运行环境（本机没装过的也会返回，供管理页枚举） */
export const listRegistryRuntimes = async (): Promise<RuntimeRegistryInfo[]> => {
    const data = await request('GET', '/api/runtime/registry')
    return data?.list || []
}

export const installRuntime = async (name: string, version: string): Promise<RuntimeInstalled> => {
    return await request('POST', '/api/runtime/install', { spec: `${name}@${version}` })
}

export const removeRuntime = async (name: string, version: string): Promise<{ removed: string[] }> => {
    return await request('POST', '/api/runtime/remove', { spec: `${name}@${version}` })
}

/**
 * 安装进度。
 * 主进程把下载分片状态写在 `<runtimes>/.staging/<name>-<version>-<平台>/archives/*.part.json`
 * （含整包大小与各分片已下载字节，约 500ms 落盘一次），这里读它得到真实百分比，
 * 下载结束后进入解压 / 校验阶段（这两步没有细粒度进度，显示为阶段文案）。
 */
export const readInstallProgress = async (name: string, version: string): Promise<RuntimeInstallSnapshot> => {
    const fs = fsModule()
    const path = pathModule()
    const empty: RuntimeInstallSnapshot = { phase: 'waiting', completed: 0, total: 0, percent: 0 }
    const workDir = path.join(await runtimeRoot(), '.staging', `${name}-${version}-${await platformKeyOf()}`)
    if (!fs.existsSync(workDir)) return empty
    const archiveDir = path.join(workDir, 'archives')
    let completed = 0
    let total = 0
    if (fs.existsSync(archiveDir)) {
        for (const file of fs.readdirSync(archiveDir)) {
            if (!file.endsWith('.part.json')) continue
            try {
                const state = JSON.parse(fs.readFileSync(path.join(archiveDir, file), 'utf-8'))
                if (!state?.total) continue
                total += state.total
                for (const part of state.parts || []) {
                    completed += part.done ? part.end - part.start + 1 : part.got || 0
                }
            } catch {
                // 状态文件正在被写入，忽略这一轮
            }
        }
    }
    if (total > 0) {
        return {
            phase: 'downloading',
            completed,
            total,
            percent: Math.min(99, Math.round((completed / total) * 100)),
        }
    }
    // 归档已落盘（未清理的 0.gz / 0.zip / 0.tar.gz）说明进入解压 / 校验阶段；
    // 只有 root 目录（下载前就建好）时仍算「准备中」，避免把连源阶段误报成解压
    if (fs.existsSync(archiveDir)) {
        const hasArchive = fs.readdirSync(archiveDir).some((file) => /\.(gz|zip|tar\.gz)$/.test(file))
        if (hasArchive) {
            return { phase: 'extracting', completed: 0, total: 0, percent: 0 }
        }
    }
    return empty
}

/** 已装版本目录（<runtimes>/<name>/<version>/<平台>） */
export const installedDirOf = async (item: RuntimeInstalled): Promise<string> => item.root

/** 卸载后核对：目录与 runtime.json 是否真的清干净 */
export const checkRemoved = async (dirs: string[]): Promise<string[]> => {
    const leftovers: string[] = []
    for (const dir of dirs) {
        if (await pathExists(dir)) leftovers.push(dir)
        if (await pathExists(pathModule().join(dir, 'runtime.json')))
            leftovers.push(pathModule().join(dir, 'runtime.json'))
    }
    return leftovers
}

/** 版本自检：跑安装记录里的可执行文件，返回「逻辑名 → 版本首行」 */
export const checkBinVersions = async (
    item: RuntimeInstalled,
): Promise<{ versions: Record<string, string>; errors: Record<string, string> }> => {
    const versions: Record<string, string> = {}
    const errors: Record<string, string> = {}
    for (const [binName, binPath] of Object.entries(item.bins || {})) {
        const attempts = binName.startsWith('python') ? ['--version', '-V'] : ['-version', '--version']
        let done = false
        for (const arg of attempts) {
            try {
                const result = await window.$mapi.app.shell(`"${binPath}" ${arg}`)
                const output = `${result?.stdout || ''}\n${result?.stderr || ''}`
                    .split('\n')
                    .map((line) => line.trim())
                    .filter(Boolean)[0]
                if (output) {
                    versions[binName] = output
                    done = true
                    break
                }
            } catch (e: any) {
                errors[binName] = e?.message || String(e)
            }
        }
        if (!done) {
            errors[binName] = errors[binName] || t('runtimeError.noOutput')
        }
    }
    return { versions, errors }
}

export const formatSize = (bytes?: number): string => {
    if (!bytes) return '-'
    const mb = bytes / 1024 / 1024
    if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`
    if (mb >= 1) return `${mb.toFixed(1)} MB`
    return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export const formatTime = (timestamp?: number): string => {
    if (!timestamp) return '-'
    const date = new Date(timestamp)
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
        date.getMinutes(),
    )}`
}
