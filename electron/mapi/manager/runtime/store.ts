import fs from 'fs'
import path from 'path'
import { loadClientConfig } from '../../../lib/clientConfig'
import { RuntimeArch, RuntimeInfo, RuntimeInstallRecord, RuntimeOs, RuntimeState } from './types'

/** 数据根目录（FOCUSANY_DATA_ROOT / ~/.focusany/client.json 均生效） */
export const dataRootDir = (): string => loadClientConfig().dataRoot

/** 运行时根目录，测试可用 FOCUSANY_RUNTIME_ROOT 覆盖 */
export const runtimesRoot = (): string =>
    process.env.FOCUSANY_RUNTIME_ROOT
        ? path.resolve(process.env.FOCUSANY_RUNTIME_ROOT)
        : path.join(dataRootDir(), 'runtimes')

export const installDir = (name: string, version: string, platformKey: string): string =>
    path.join(runtimesRoot(), name, version, platformKey)

export const stagingRoot = (): string => path.join(runtimesRoot(), '.staging')

export const trashRoot = (): string => path.join(runtimesRoot(), '.trash')

export const statePath = (): string => path.join(runtimesRoot(), 'state.json')

const recordPath = (dir: string) => path.join(dir, 'runtime.json')

export const exists = (p: string): boolean => {
    try {
        return fs.statSync(p).isFile() || fs.statSync(p).isDirectory()
    } catch {
        return false
    }
}

export const mkdirp = (dir: string) => {
    fs.mkdirSync(dir, { recursive: true })
}

export const rmrf = (target: string) => {
    try {
        fs.rmSync(target, { recursive: true, force: true, maxRetries: 3 })
    } catch {
        // 清理失败不影响主流程
    }
}

export const writeJsonAtomic = (file: string, value: any) => {
    mkdirp(path.dirname(file))
    const tmp = `${file}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf-8')
    fs.renameSync(tmp, file)
}

const readJson = <T>(file: string): T | null => {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf-8')) as T
    } catch {
        return null
    }
}

export const readRecord = (dir: string): RuntimeInstallRecord | null => {
    const record = readJson<RuntimeInstallRecord>(recordPath(dir))
    if (!record || !record.name || !record.version) return null
    return record
}

export const writeRecord = (dir: string, record: RuntimeInstallRecord) => {
    writeJsonAtomic(recordPath(dir), record)
}

export const isInstalled = (dir: string): boolean => !!readRecord(dir)

/** 解析 `<os>-<arch>` 目录名 */
export const parsePlatformKey = (key: string): { os: RuntimeOs; arch: RuntimeArch } | null => {
    const idx = key.lastIndexOf('-')
    if (idx <= 0) return null
    const os = key.slice(0, idx) as RuntimeOs
    const arch = key.slice(idx + 1) as RuntimeArch
    if (!['linux', 'darwin', 'win32'].includes(os)) return null
    if (!['x64', 'arm64'].includes(arch)) return null
    return { os, arch }
}

const inside = (root: string, target: string): boolean => {
    const rel = path.relative(root, target)
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel)
}

export const recordToInfo = (record: RuntimeInstallRecord, root: string): RuntimeInfo => {
    const bins: Record<string, string> = {}
    for (const [binName, rel] of Object.entries(record.bins || {})) {
        const abs = path.resolve(root, rel)
        if (inside(root, abs)) bins[binName] = abs
    }
    return {
        name: record.name,
        version: record.version,
        platform: record.platform,
        arch: record.arch,
        root,
        binDir: path.resolve(root, 'bin'),
        bins,
        env: {},
        binsVersion: record.binsVersion || {},
        size: record.size,
        installedAt: record.installedAt,
        channels: record.channels || [],
        downloaded: record.downloaded || [],
    }
}

export type InstalledRuntime = {
    dir: string
    record: RuntimeInstallRecord
}

/** 扫描已安装运行时（只认有 runtime.json 的目录） */
export const listInstalled = (name?: string): InstalledRuntime[] => {
    const root = runtimesRoot()
    const out: InstalledRuntime[] = []
    const names = name
        ? [name]
        : fs.existsSync(root)
          ? fs
                .readdirSync(root, { withFileTypes: true })
                .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
                .map((d) => d.name)
          : []
    for (const runtimeName of names) {
        const nameDir = path.join(root, runtimeName)
        if (!fs.existsSync(nameDir)) continue
        for (const versionDir of fs.readdirSync(nameDir, { withFileTypes: true })) {
            if (!versionDir.isDirectory()) continue
            const versionPath = path.join(nameDir, versionDir.name)
            for (const platformDir of fs.readdirSync(versionPath, { withFileTypes: true })) {
                if (!platformDir.isDirectory()) continue
                const dir = path.join(versionPath, platformDir.name)
                const record = readRecord(dir)
                if (record) out.push({ dir, record })
            }
        }
    }
    return out.sort((a, b) => (b.record.installedAt || 0) - (a.record.installedAt || 0))
}

const emptyState = (): RuntimeState => ({
    schemaVersion: 1,
    consents: {},
    keep: [],
    lastUsed: {},
})

export const readState = (): RuntimeState => {
    const state = readJson<RuntimeState>(statePath())
    if (!state) return emptyState()
    return {
        schemaVersion: state.schemaVersion || 1,
        consents: state.consents || {},
        keep: state.keep || [],
        lastUsed: state.lastUsed || {},
    }
}

export const updateState = (patch: (state: RuntimeState) => void) => {
    const state = readState()
    patch(state)
    writeJsonAtomic(statePath(), state)
    return state
}

export const consentKey = (owner: string, name: string) => `${owner}::${name}`

export const hasConsent = (owner: string, name: string): boolean => {
    const record = readState().consents[consentKey(owner, name)]
    return !!record?.remember
}

export const writeConsent = (owner: string, name: string, version: string, remember: boolean) => {
    updateState((state) => {
        state.consents[consentKey(owner, name)] = { version, at: Date.now(), remember }
    })
}

export const touchUsed = (name: string, version: string) => {
    updateState((state) => {
        state.lastUsed[`${name}@${version}`] = Date.now()
    })
}

/** 删除已安装版本；version 省略时删除该运行时的全部版本 */
export const removeInstalled = (name: string, version?: string): string[] => {
    const removed: string[] = []
    for (const item of listInstalled(name)) {
        if (version && item.record.version !== version) continue
        rmrf(item.dir)
        removed.push(item.dir)
    }
    // 清掉空的版本/名称目录
    const nameDir = path.join(runtimesRoot(), name)
    if (fs.existsSync(nameDir)) {
        for (const dir of fs.readdirSync(nameDir, { withFileTypes: true })) {
            const versionPath = path.join(nameDir, dir.name)
            if (dir.isDirectory() && fs.readdirSync(versionPath).length === 0) {
                rmrf(versionPath)
            }
        }
        if (fs.readdirSync(nameDir).length === 0) rmrf(nameDir)
    }
    updateState((state) => {
        for (const key of Object.keys(state.lastUsed)) {
            if (version ? key === `${name}@${version}` : key.startsWith(`${name}@`)) {
                delete state.lastUsed[key]
            }
        }
    })
    return removed
}

/** 启动时清理：trash 全清；staging 只清 7 天前的（留下近期中断的下载以便续传） */
export const cleanupTemp = () => {
    rmrf(trashRoot())
    const staging = stagingRoot()
    if (!fs.existsSync(staging)) return
    const expire = Date.now() - 7 * 24 * 60 * 60 * 1000
    for (const entry of fs.readdirSync(staging, { withFileTypes: true })) {
        const full = path.join(staging, entry.name)
        try {
            if (fs.statSync(full).mtimeMs < expire) rmrf(full)
        } catch {}
    }
}
