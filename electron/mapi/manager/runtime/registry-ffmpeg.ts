import { t } from '../../../config/lang'
import { githubDownloadSources } from '../download/github-mirror'
import { RuntimeArchive, RuntimeDefinition, RuntimePlatformArtifact } from './types'

/**
 * FFmpeg 内置清单。
 * 来源：eugeneware/ffmpeg-static 发布包 b6.1.1 —— 每个平台的可执行文件各自打成一个 .gz
 * （原始二进制，无 tar 包装），ffmpeg 与 ffprobe 两个文件解压到同一个 bin/ 目录。
 * 镜像：GitHub Releases（官方直连）+ 国内 GitHub 加速通道（github-mirror.ts 实测清单）
 * + npmmirror 二进制镜像（国内）。
 *
 * 哈希来源（可追溯）：上游发布包内没有 SHA256SUMS，故 2026-12-11 本机对 GitHub Releases
 * 与 registry.npmmirror.com 两个镜像各下载一份、逐文件比对 sha256 与字节数一致后登记；
 * 快照随仓库保存在 test/runtime/fixtures/ffmpeg-static-b6.1.1.sha256（离线单测校验常量未被改写）。
 * 哈希只做「裁决」：下载结果对不上就丢弃该源换下一个，任何情况下都不会用下载结果反写这里。
 *
 * 版本号取「实际二进制自报版本」，逐平台不同（同一个 npm 发布包里各平台构建来自不同上游）：
 *   - linux-x64   ：7.0.2-static（johnvansickle 静态构建，实际运行 -version 输出 7.0.2）
 *   - win32-x64   ：6.1.1-essentials_build（gyan.dev 构建）
 *   - darwin-x64  ：6.1.1-tessus（evermeet.cx 构建）
 *   - darwin-arm64：6.0（上游发布包 b6.1.1 里的这个文件实际是 6.0 构建，ffmpeg 与 ffprobe 的
 *                   -version 都自报 6.0；2026-12-13 下载原始产物解压核对后按 6.0 单独登记，
 *                   不能挂在 6.1.1 下，否则安装后校验必然以 version-mismatch 失败）
 */
const RELEASE = 'b6.1.1'
const RELEASE_URL = `https://github.com/eugeneware/ffmpeg-static/releases/download/${RELEASE}`
const NPMMIRROR_URL = `https://registry.npmmirror.com/-/binary/ffmpeg-static/${RELEASE}`

type AssetMeta = [file: string, size: number, sha256: string]

/** 直链展开为「直连 + 加速通道」，最后再补国内 npmmirror 直链；代理仅在已知 sha256/size 时启用 */
const sourcesOf = (file: string, size: number, sha256: string): string[] => [
    ...githubDownloadSources(`${RELEASE_URL}/${file}`, { verified: !!sha256 && size > 0 }).map((source) => source.url),
    `${NPMMIRROR_URL}/${file}`,
]

const archive = (meta: AssetMeta, target: string): RuntimeArchive => {
    const [file, size, sha256] = meta
    return {
        type: 'gz',
        size,
        sha256,
        sources: sourcesOf(file, size, sha256),
        target,
    }
}

const FFMPEG_LINUX_X64: AssetMeta = [
    'ffmpeg-linux-x64.gz',
    29354986,
    'bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa',
]
const FFPROBE_LINUX_X64: AssetMeta = [
    'ffprobe-linux-x64.gz',
    29276839,
    '25d9b6ccb05e3d9de9e04e31e2506d8dd7f9f0418981965ac6df12e8d3afd067',
]
const FFMPEG_WIN32_X64: AssetMeta = [
    'ffmpeg-win32-x64.gz',
    29581307,
    '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77',
]
const FFPROBE_WIN32_X64: AssetMeta = [
    'ffprobe-win32-x64.gz',
    29521644,
    'f309e6223ad89d2fe54bccd420a7709b66fd27540674e92309578ed491a43c8d',
]
const FFMPEG_DARWIN_X64: AssetMeta = [
    'ffmpeg-darwin-x64.gz',
    25296431,
    '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106',
]
const FFPROBE_DARWIN_X64: AssetMeta = [
    'ffprobe-darwin-x64.gz',
    25239438,
    'd4da574d6e2e197bd259b47d69cf262df9e312af24ad960444f6d806d3d4c186',
]
const FFMPEG_DARWIN_ARM64: AssetMeta = [
    'ffmpeg-darwin-arm64.gz',
    19246198,
    '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa',
]
const FFPROBE_DARWIN_ARM64: AssetMeta = [
    'ffprobe-darwin-arm64.gz',
    19207077,
    'd986a8ec7b030899fe66a8a288ed809a3543338705a3ce178cfb85869c5d80be',
]

const build = (ffmpeg: AssetMeta, ffprobe: AssetMeta, exeSuffix = ''): RuntimePlatformArtifact => ({
    archives: [archive(ffmpeg, `bin/ffmpeg${exeSuffix}`), archive(ffprobe, `bin/ffprobe${exeSuffix}`)],
    bins: {
        ffmpeg: `bin/ffmpeg${exeSuffix}`,
        ffprobe: `bin/ffprobe${exeSuffix}`,
    },
})

export const FFMPEG_RUNTIME: RuntimeDefinition = {
    kind: 'binary',
    get title() {
        return t('runtime.ffmpegTitle')
    },
    get description() {
        return t('runtime.ffmpegDesc')
    },
    license: 'GPL-3.0-or-later',
    homepage: 'https://ffmpeg.org',
    verify: { bin: 'ffmpeg', args: ['-version'] },
    versions: {
        '7.0.2': {
            platforms: {
                'linux-x64': build(FFMPEG_LINUX_X64, FFPROBE_LINUX_X64),
            },
        },
        '6.1.1': {
            platforms: {
                'win32-x64': build(FFMPEG_WIN32_X64, FFPROBE_WIN32_X64, '.exe'),
                'darwin-x64': build(FFMPEG_DARWIN_X64, FFPROBE_DARWIN_X64),
            },
        },
        // 上游 b6.1.1 的 darwin-arm64 产物实际自报 6.0（见文件头说明），按实际版本登记
        '6.0': {
            platforms: {
                'darwin-arm64': build(FFMPEG_DARWIN_ARM64, FFPROBE_DARWIN_ARM64),
            },
        },
    },
}
