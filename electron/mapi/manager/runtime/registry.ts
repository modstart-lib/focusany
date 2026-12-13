import fs from 'fs'
import { t } from '../../../config/lang'
import { RuntimeDefinition, RuntimeRegistry } from './types'
import { FFMPEG_RUNTIME } from './registry-ffmpeg'
import { PYTHON_RUNTIME } from './registry-python'

/**
 * 内置运行时清单（不联网、不验签）。
 * 后续若改为远端清单，只需替换 `loadRegistry()` 的返回值并补齐签名校验，
 * 其余层（解析/安装/落盘）都按 RuntimeRegistry 结构工作。
 */
export const BUILTIN_REGISTRY: RuntimeRegistry = {
    schemaVersion: 1,
    generatedAt: '2026-12-11T00:00:00Z',
    get note() {
        return t('runtime.registryNote')
    },
    runtimes: {
        ffmpeg: FFMPEG_RUNTIME,
        python: PYTHON_RUNTIME,
    },
}

/**
 * 读取运行时清单。
 * 默认用内置清单；`FOCUSANY_RUNTIME_REGISTRY_FILE` 可指向一份同结构的 JSON（测试 / 自建镜像用）。
 * 这也是后续切换到远端签名清单的扩展点。
 */
export const loadRegistry = (): RuntimeRegistry => {
    const file = process.env.FOCUSANY_RUNTIME_REGISTRY_FILE
    if (file) {
        try {
            const external = JSON.parse(fs.readFileSync(file, 'utf-8')) as RuntimeRegistry
            if (external && external.runtimes) {
                // 外部清单按需与内置清单合并，内置条目始终可用
                return {
                    ...BUILTIN_REGISTRY,
                    ...external,
                    runtimes: { ...BUILTIN_REGISTRY.runtimes, ...external.runtimes },
                }
            }
        } catch {
            // 外部清单不可用时退回内置清单
        }
    }
    return BUILTIN_REGISTRY
}

export const getRuntimeDefinition = (name: string): RuntimeDefinition | null => {
    const registry = loadRegistry()
    return registry.runtimes[name] || null
}

/** registry 里某运行时在指定平台可用的版本列表（降序） */
export const registryVersions = (name: string, platformKey: string): string[] => {
    const def = getRuntimeDefinition(name)
    if (!def) return []
    return Object.keys(def.versions)
        .filter((version) => !!def.versions[version].platforms[platformKey])
        .sort((a, b) => {
            const pa = a.split('.').map(Number)
            const pb = b.split('.').map(Number)
            for (let i = 0; i < 3; i++) {
                if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0)
            }
            return 0
        })
}

export const runtimeTitles = (): Record<string, string> =>
    Object.fromEntries(Object.entries(loadRegistry().runtimes).map(([name, def]) => [name, def.title]))

/** 清单里登记的全部运行环境名（管理页按它枚举，本机没装过的也能显示） */
export const runtimeNames = (): string[] => Object.keys(loadRegistry().runtimes)
