/**
 * 安装确认（首次安装某运行时前询问用户）。
 * 这里刻意不依赖 electron：UI 由宿主启动时通过 setConsentHandler 注入，
 * 纯 Node 环境（测试 / CLI 内部调用）默认拒绝，保证不会静默安装。
 */
export type ConsentRequest = {
    /** 发起方：插件名，或 focusany（CLI / 管理页） */
    owner: string
    name: string
    title: string
    version: string
    /** 下载体积（字节） */
    size: number
    reason?: string
    versionRange?: string
}

export type ConsentResult = {
    approved: boolean
    remember: boolean
}

export type ConsentHandler = (request: ConsentRequest) => Promise<ConsentResult>

let handler: ConsentHandler | null = null

export const setConsentHandler = (next: ConsentHandler | null) => {
    handler = next
}

export const askConsent = async (request: ConsentRequest): Promise<ConsentResult> => {
    if (!handler) {
        return { approved: false, remember: false }
    }
    return await handler(request)
}
