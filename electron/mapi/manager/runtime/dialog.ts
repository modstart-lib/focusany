import { dialog } from 'electron'
import { t } from '../../../config/lang'
import { Log } from '../../log/main'
import { setConsentHandler } from './consent'
import { setRuntimeLog } from './log'
import { cleanupTemp } from './store'

const formatSize = (bytes: number): string => {
    if (!bytes) return t('runtime.sizeUnknown')
    const mb = bytes / 1024 / 1024
    return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`
}

/** 运行时层的宿主侧初始化：安装确认框 + 启动清理 .staging/.trash */
export const RuntimeHost = {
    init() {
        setConsentHandler(async (request) => {
            const owner = request.owner === 'focusany' ? 'FocusAny' : request.owner
            const lines = [
                t('runtime.consentMessage', {
                    owner,
                    title: request.title,
                    version: request.version,
                    size: formatSize(request.size),
                }),
            ]
            if (request.reason) {
                lines.push(t('runtime.consentReason', { reason: request.reason }))
            }
            lines.push(t('runtime.consentDetail'))
            try {
                const result = await dialog.showMessageBox({
                    type: 'question',
                    buttons: [t('runtime.install'), t('common.cancel')],
                    defaultId: 0,
                    cancelId: 1,
                    noLink: true,
                    message: lines[0],
                    detail: lines.slice(1).join('\n'),
                    checkboxLabel: t('common.rememberChoice'),
                    checkboxChecked: true,
                })
                return { approved: result.response === 0, remember: !!result.checkboxChecked }
            } catch (e) {
                Log.error('RuntimeHost.consent.error', e)
                return { approved: false, remember: false }
            }
        })
        // 下载过程日志（换源 / 拉黑坏通道 / 最终通道）进应用日志
        setRuntimeLog((label, data) => Log.info(`Runtime.${label}`, data))
        cleanupTemp()
    },
}
