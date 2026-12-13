/**
 * 下载完成后的内容嗅探：先看魔数/网页特征给出可读错误，再谈 sha256 不符。
 * 否则代理返回 HTML 错误页、或返回其它格式的包时，会被误判成「我们算错了哈希」。
 */
import { t } from '../../../config/lang'
export type ExpectKind = 'gz' | 'tar.gz' | 'zip' | 'bin'

const HTML_PREFIXES = ['<!doctype', '<html', '<head', '<body', '<title', '<?xml', '{']

const hex = (head: Buffer): string =>
    Array.from(head.subarray(0, 4))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join(' ')

/**
 * 返回问题描述（中文），内容正常时返回 null。
 * head 只需前 16 字节即可（gz / zip 魔数、HTML 前缀都在开头）。
 * 未声明期望类型（kind 为空）时不做任何判断：下载层也被插件用来下载任意资源，
 * 不能把以 `{` 开头的正常 JSON / 文本文件误判成错误页。
 */
export const sniffContent = (head: Buffer, kind?: ExpectKind): string | null => {
    if (!kind) return null
    if (!head.length) return t('downloadError.contentEmpty')
    const text = head.subarray(0, 16).toString('utf8').trim().toLowerCase()
    if (HTML_PREFIXES.some((prefix) => text.startsWith(prefix))) {
        return t('downloadError.contentHtml')
    }
    if (kind === 'gz' || kind === 'tar.gz') {
        if (!(head[0] === 0x1f && head[1] === 0x8b)) return t('downloadError.notGzip', { hex: hex(head) })
    }
    if (kind === 'zip') {
        if (!(head[0] === 0x50 && head[1] === 0x4b)) return t('downloadError.notZip', { hex: hex(head) })
    }
    return null
}
