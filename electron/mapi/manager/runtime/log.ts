/**
 * 运行时下载日志出口。
 * 下载层与 runtime 层都不依赖 electron（便于纯 Node 测试），日志由宿主通过 setRuntimeLog 注入，
 * 例如 electron 侧接 Log.info；未注入时静默丢弃。
 */
export type RuntimeLogData = Record<string, unknown>

let sink: ((label: string, data?: RuntimeLogData) => void) | null = null

export const setRuntimeLog = (handler: ((label: string, data?: RuntimeLogData) => void) | null): void => {
    sink = handler
}

export const runtimeLog = (label: string, data?: RuntimeLogData): void => {
    try {
        sink?.(label, data)
    } catch (_) {
        // 日志失败不影响安装
    }
}
