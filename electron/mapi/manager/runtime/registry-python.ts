import { t } from '../../../config/lang'
import { githubDownloadSources } from '../download/github-mirror'
import { RuntimeArchive, RuntimeDefinition, RuntimePlatformArtifact } from './types'

/**
 * Python 内置清单。
 * 来源：astral-sh/python-build-standalone 的 install_only 归档（PSF 许可，可整体搬运的独立运行时），
 * 每个平台一个 .tar.gz，包内顶层目录为 `python/`，解压时去掉这一层。
 * 镜像：GitHub Releases（官方直连）+ 国内 GitHub 加速通道（github-mirror.ts 实测清单）
 * + npmmirror 二进制镜像（国内）。
 *
 * 哈希来源（可追溯）：上游发布的官方 SHA256SUMS（同 tag 下的资产）
 *   https://github.com/astral-sh/python-build-standalone/releases/download/20261210/SHA256SUMS
 * 采集日期 2026-12-11；本清单 pin 的 8 个 install_only 归档摘录随仓库保存在
 * test/runtime/fixtures/python-build-standalone-20261210.SHA256SUMS（离线单测校验常量与它一致）。
 * 体积不在上游清单里，由安装时实际下载与 size 比对。
 * 哈希只做「裁决」：下载结果对不上就丢弃该源换下一个，任何情况下都不会用下载结果反写这里。
 */
const TAG = '20261210'
const RELEASE_URL = `https://github.com/astral-sh/python-build-standalone/releases/download/${TAG}`
const NPMMIRROR_URL = `https://registry.npmmirror.com/-/binary/python-build-standalone/${TAG}`

type Pipelines = 'x86_64-unknown-linux-gnu' | 'x86_64-pc-windows-msvc' | 'aarch64-apple-darwin' | 'x86_64-apple-darwin'

/** 直链展开为「直连 + 加速通道」，最后再补国内 npmmirror 直链；代理仅在已知 sha256/size 时启用 */
const sourcesOf = (file: string, size: number, sha256: string): string[] => [
    ...githubDownloadSources(`${RELEASE_URL}/${file}`, { verified: !!sha256 && size > 0 }).map((source) => source.url),
    `${NPMMIRROR_URL}/${file}`,
]

const toArchive = (file: string, size: number, sha256: string): RuntimeArchive => ({
    type: 'tar.gz',
    size,
    sha256,
    sources: sourcesOf(file, size, sha256),
    strip: 1,
})

const file = (version: string, triple: Pipelines) => `cpython-${version}+${TAG}-${triple}-install_only.tar.gz`

/** posix 用 bin/python3（官方归档里的符号链接），Windows 用根目录 python.exe */
const posix = (version: string, triple: Pipelines, size: number, sha256: string): RuntimePlatformArtifact => ({
    archives: [toArchive(file(version, triple), size, sha256)],
    bins: { python: 'bin/python3', python3: 'bin/python3' },
    env: {
        PYTHONHOME: { value: '.', relative: true },
        PYTHONPATH: { value: `lib/python${version.slice(0, 4)}/site-packages`, relative: true },
    },
})

const windows = (version: string, size: number, sha256: string): RuntimePlatformArtifact => ({
    archives: [toArchive(file(version, 'x86_64-pc-windows-msvc'), size, sha256)],
    bins: { python: 'python.exe', python3: 'python.exe' },
    env: {
        PYTHONHOME: { value: '.', relative: true },
        PYTHONPATH: { value: 'Lib/site-packages', relative: true },
    },
})

export const PYTHON_RUNTIME: RuntimeDefinition = {
    kind: 'bundle',
    get title() {
        return t('runtime.pythonTitle')
    },
    get description() {
        return t('runtime.pythonDesc')
    },
    license: 'PSF-2.0',
    homepage: 'https://www.python.org',
    verify: { bin: 'python', args: ['-V'] },
    versions: {
        '3.11.18': {
            platforms: {
                'linux-x64': posix(
                    '3.11.18',
                    'x86_64-unknown-linux-gnu',
                    44992654,
                    'f76d258b799e98d938bb0d518c220bc18d65c5e824299d4473dc5221ea84fe09',
                ),
                'win32-x64': windows(
                    '3.11.18',
                    49311628,
                    '479ca3d00b6f33508df252c7fc499e3b4bbec711f0b2e7b7f3fe662c5e9f7eb8',
                ),
                'darwin-arm64': posix(
                    '3.11.18',
                    'aarch64-apple-darwin',
                    24634940,
                    'ccb6d255277714eee60c6eeb3596f68a204ce0d5c994762dd316a6bcc49ff37f',
                ),
                'darwin-x64': posix(
                    '3.11.18',
                    'x86_64-apple-darwin',
                    24346991,
                    'c403d5891f4faf9b23a67a8c21d49939da670732adb1b42217e7fe00c5cf4b6a',
                ),
            },
        },
        '3.12.16': {
            platforms: {
                'linux-x64': posix(
                    '3.12.16',
                    'x86_64-unknown-linux-gnu',
                    59853981,
                    'd9f2542139c783f5a26c42fec82b6a3cb0b1a3bef3b3863e3db9e7d67b650122',
                ),
                'win32-x64': windows(
                    '3.12.16',
                    47669915,
                    '837f8ea8a504336c523140a13ddb065572d31f7ed59098595b5dde1b549bc05d',
                ),
                'darwin-arm64': posix(
                    '3.12.16',
                    'aarch64-apple-darwin',
                    22862819,
                    '09bc5cc10372eb947395743c722b3521c6e9d951cacda831522029e2d9b1ace7',
                ),
                'darwin-x64': posix(
                    '3.12.16',
                    'x86_64-apple-darwin',
                    22387571,
                    '0a8aa09ecadf0326222b04b9231f8817cbd83f6f0969633d0d438be22e60b4a1',
                ),
            },
        },
    },
}
