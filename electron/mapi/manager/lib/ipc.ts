import { WebContents } from 'electron'

/** webContents 是否还活着（窗口在请求途中被关闭是常态，不能因此抛错） */
export const isWebContentsAlive = (wc?: WebContents | null): boolean => {
    try {
        return !!wc && !wc.isDestroyed()
    } catch {
        return false
    }
}

/** 向可能已销毁的 webContents 发消息：永不抛错，返回是否成功送出 */
export const safeSend = (wc: WebContents | null | undefined, channel: string, ...args: any[]): boolean => {
    try {
        if (!isWebContentsAlive(wc)) {
            return false
        }
        wc.send(channel, ...args)
        return true
    } catch {
        return false
    }
}
