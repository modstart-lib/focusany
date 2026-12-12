import { RuntimeArch, RuntimeOs, RuntimePlatformKey } from './types'

/**
 * 运行时使用的平台标记：linux / darwin / win32，架构 x64 / arm64。
 * 注意：electron/lib/env.ts 的 platformArch() 对 x64 返回 'x86'，与 registry 键不兼容，
 * 运行时层必须走这里，不能直接复用。
 */
export const runtimeOs = (): RuntimeOs => {
    if (process.platform === 'win32') return 'win32'
    if (process.platform === 'darwin') return 'darwin'
    return 'linux'
}

export const runtimeArch = (): RuntimeArch => (process.arch === 'arm64' ? 'arm64' : 'x64')

export const runtimePlatformKey = (
    os: RuntimeOs = runtimeOs(),
    arch: RuntimeArch = runtimeArch(),
): RuntimePlatformKey => `${os}-${arch}`

/** win32-x64 → win-x64（插件 config 里用的平台名） */
export const pluginPlatformName = (os: RuntimeOs = runtimeOs()): 'win' | 'osx' | 'linux' =>
    os === 'win32' ? 'win' : os === 'darwin' ? 'osx' : 'linux'

/** 可执行文件后缀 */
export const exeSuffix = (os: RuntimeOs = runtimeOs()): string => (os === 'win32' ? '.exe' : '')
