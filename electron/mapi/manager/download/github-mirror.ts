/**
 * GitHub 下载加速通道（纯函数，无 IO，可在纯 Node 测试里直接调用）。
 *
 * 背景：国内网络下 GitHub Releases / raw.githubusercontent.com 直连基本没法用，
 * registry.npmmirror.com 只收录部分包。这里把任意 GitHub 下载直链展开成
 * 「直连 + 若干代理通道」，交给多源下载引擎竞速与回退。
 *
 * 通道清单只收录**本机实测可用**的（2026-12-11，Range: bytes=0-1023 + 中段 Range
 * 对真实 release 资源逐个验证，见 changelog 与测试）：
 *   - gh-proxy.com       206，首字节 0.2-0.6s，支持 raw
 *   - gh.qninq.cn        206，首字节 0.1-0.6s，支持 raw
 *   - gh.monlor.com      206，首字节 0.2-0.5s，支持 raw
 *   - ghproxy.imciel.com 206，首字节 0.2-0.8s，支持 raw
 *   - ghfast.top         206，首字节 0.2-1.1s，**不支持 raw / codeload**
 *   - gh-proxy.eu.org    206，首字节 0.3-1.1s，支持 raw
 *   - ghproxy.net        206 但首字节 6-19s、间歇超时，排在最后兜底
 *
 * 实测不可用、故未收录（原因见括号）：
 *   gh.llkk.cc（连续 3 次 12-15s 超时）、hub.gitmirror.com（ECONNRESET）、
 *   ghproxy.cc / ghproxy.link / gh-proxy.net / gh.ddlc.top（返回 HTML 落地页而非文件）、
 *   gitproxy.click（401 Forbidden）、cors.isteed.cc（429）、ghproxy.1888866.xyz（525）、
 *   github.moeyy.xyz / ghp.ci / gh.xxooo.cf / gh.7kmi.com / gh.api.99988866.xyz /
 *   ghf.xyz / ghpr.cc / gh.jasonzeng.dev / gh.2005812.xyz / gh.072103.xyz（连接或被拒）。
 * 一律走「前缀式」转发：https://<通道>/https://github.com/...
 * 只转发 github.com 与 raw.githubusercontent.com（实测这两种可用）；codeload / objects 只走直连。
 */
import { DownloadSource } from './types'

/** 支持的原始主机 */
export const GITHUB_HOSTS = [
    'github.com',
    'raw.githubusercontent.com',
    'objects.githubusercontent.com',
    'codeload.github.com',
] as const

export type GithubHost = (typeof GITHUB_HOSTS)[number]

/** 一条加速通道 */
export type GithubMirror = {
    /** 展示名（日志 / CLI / 安装记录），例如 ghfast.top */
    name: string
    /** 前缀，不含结尾斜杠，例如 https://ghfast.top */
    prefix: string
    /** 能转发的主机（实测结果；未列出的主机不会用该通道） */
    hosts: readonly GithubHost[]
}

const ALL_HOSTS = GITHUB_HOSTS

/**
 * 可被代理转发的主机：只放**实测通过**的两种。
 * codeload.github.com（仓库归档）与 objects.githubusercontent.com（带签名参数的资产直链）
 * 没有实测到可用的转发通道，一律只走直连，避免把请求发给不认识的地址反而多等一轮超时。
 */
const PROXIED_HOSTS: readonly GithubHost[] = ['github.com', 'raw.githubusercontent.com']

/** 默认通道，按实测速度排序 */
export const GITHUB_MIRRORS: readonly GithubMirror[] = [
    { name: 'gh-proxy.com', prefix: 'https://gh-proxy.com', hosts: PROXIED_HOSTS },
    { name: 'gh.qninq.cn', prefix: 'https://gh.qninq.cn', hosts: PROXIED_HOSTS },
    { name: 'gh.monlor.com', prefix: 'https://gh.monlor.com', hosts: PROXIED_HOSTS },
    { name: 'ghproxy.imciel.com', prefix: 'https://ghproxy.imciel.com', hosts: PROXIED_HOSTS },
    { name: 'ghfast.top', prefix: 'https://ghfast.top', hosts: ['github.com'] },
    { name: 'gh-proxy.eu.org', prefix: 'https://gh-proxy.eu.org', hosts: PROXIED_HOSTS },
    { name: 'ghproxy.net', prefix: 'https://ghproxy.net', hosts: PROXIED_HOSTS },
]

/** 环境变量：逗号分隔的通道前缀（域名或完整 URL）；空串 = 只用直连 */
export const GH_MIRRORS_ENV = 'FOCUSANY_GH_MIRRORS'

/** 去掉结尾斜杠 */
const trimSlash = (text: string): string => text.replace(/\/+$/, '')

const hostOf = (url: string): string => {
    try {
        return new URL(url).hostname.toLowerCase()
    } catch {
        return ''
    }
}

/** 解析 URL；非法返回 null */
const parse = (url: string): URL | null => {
    try {
        const parsed = new URL(String(url || '').trim())
        return /^https?:$/.test(parsed.protocol) ? parsed : null
    } catch {
        return null
    }
}

/** 是否是 GitHub 下载直链（release / raw / codeload / objects） */
export const isGithubDownloadUrl = (url: string): boolean => {
    const parsed = parse(url)
    if (!parsed) return false
    const host = parsed.hostname.toLowerCase() as GithubHost
    if (!GITHUB_HOSTS.includes(host)) return false
    if (host !== 'github.com') return true
    const path = parsed.pathname.toLowerCase()
    return (
        path.includes('/releases/download/') ||
        path.includes('/releases/latest/download/') ||
        path.includes('/releases/') ||
        path.includes('/archive/') ||
        path.includes('/raw/')
    )
}

/**
 * 从环境变量解析通道清单（纯函数，raw 可注入便于测试）。
 * - undefined → null（沿用默认清单）
 * - ''（或全是空白 / 无效项）→ []（只用直连）
 * - 其它 → 按逗号切分，域名或完整 URL 均可
 */
export const mirrorsFromEnv = (raw: string | undefined): GithubMirror[] | null => {
    if (raw === undefined) return null
    const result: GithubMirror[] = []
    const seen = new Set<string>()
    for (const item of raw.split(',')) {
        const text = item.trim()
        if (!text || text === 'direct' || text === 'none') continue
        const prefix = trimSlash(/^https?:\/\//i.test(text) ? text : `https://${text}`)
        const parsed = parse(prefix)
        if (!parsed) continue
        const name = parsed.hostname.toLowerCase()
        if (seen.has(prefix)) continue
        seen.add(prefix)
        result.push({ name, prefix, hosts: ALL_HOSTS })
    }
    return result
}

/** 生效的通道清单（默认清单可被 FOCUSANY_GH_MIRRORS 覆盖） */
export const activeGithubMirrors = (env: NodeJS.ProcessEnv = process.env): readonly GithubMirror[] =>
    mirrorsFromEnv(env[GH_MIRRORS_ENV]) ?? GITHUB_MIRRORS

/** 通道展示名：已知代理 → 通道名；GitHub 直连与 npmmirror 用固定名；其它用域名 */
export const channelNameOf = (url: string, mirrors: readonly GithubMirror[] = activeGithubMirrors()): string => {
    const text = String(url || '')
    for (const mirror of mirrors) {
        if (text.startsWith(`${mirror.prefix}/`)) return mirror.name
    }
    const host = hostOf(text)
    if (!host) return 'unknown'
    if (host === 'github.com' || host.endsWith('.githubusercontent.com') || host === 'codeload.github.com')
        return 'github'
    if (host === 'registry.npmmirror.com') return 'npmmirror'
    return host
}

/** 该地址是否为代理通道地址（用于「无校验依据时禁用代理」的兜底拦截） */
export const isMirrorUrl = (url: string, mirrors: readonly GithubMirror[] = activeGithubMirrors()): boolean =>
    mirrors.some((mirror) => String(url || '').startsWith(`${mirror.prefix}/`))

/**
 * 按「是否有校验依据」筛选可用地址：
 * 代理可能替换内容，所以只在已知 sha256（或至少精确 size）时才允许走代理。
 * 这里取更严格的一档：**要求 sha256**（只有 size 时同长度的内容替换查不出来），
 * 当前 registry 里每个归档都同时带 size + sha256，因此正常路径全部启用。
 * 没有 pin 的资产要么只走直连，要么由调用方改用 quorum（见 quorum.ts）。
 */
export const filterVerifiedSources = (urls: string[], verified: boolean): string[] =>
    verified ? urls : urls.filter((url) => !isMirrorUrl(url))

export type GithubExpandOption = {
    /** 覆盖通道清单；默认取 activeGithubMirrors() */
    mirrors?: readonly GithubMirror[]
    /** 是否启用代理通道（只有已知 sha256 或精确 size 时才允许，防止代理换内容） */
    verified?: boolean
}

export type GithubCandidate = {
    url: string
    /** 该地址所属通道名，例如 ghfast.top / github */
    channel: string
    /** 是否为代理通道 */
    mirror: boolean
}

/**
 * 展开任意 GitHub 下载 URL → 候选地址列表：[直连, ...代理通道]。
 * 非 GitHub 地址原样返回一条；已经是代理地址的不再二次拼接。
 */
export const expandGithubMirrors = (url: string, option: GithubExpandOption = {}): GithubCandidate[] => {
    const target = String(url || '').trim()
    const mirrors = option.mirrors ?? activeGithubMirrors()
    const parsed = parse(target)
    if (!parsed) return [{ url: target, channel: 'unknown', mirror: false }]
    // 已经是某个通道的地址：不重复套娃
    for (const mirror of mirrors) {
        if (target.startsWith(`${mirror.prefix}/`)) return [{ url: target, channel: mirror.name, mirror: true }]
    }
    const direct: GithubCandidate = { url: target, channel: channelNameOf(target, mirrors), mirror: false }
    if (option.verified === false || !isGithubDownloadUrl(target)) return [direct]
    const host = parsed.hostname.toLowerCase() as GithubHost
    const list: GithubCandidate[] = [direct]
    for (const mirror of mirrors) {
        if (!mirror.hosts.includes(host)) continue
        list.push({ url: `${mirror.prefix}/${target}`, channel: mirror.name, mirror: true })
    }
    return list
}

/** 给下载引擎用：GitHub 直链 → 直连 + 通道（带 label），非 GitHub 地址只返回原始地址 */
export const githubDownloadSources = (url: string, option: GithubExpandOption = {}): DownloadSource[] =>
    expandGithubMirrors(url, option).map((item) => ({ url: item.url, label: item.channel }))
