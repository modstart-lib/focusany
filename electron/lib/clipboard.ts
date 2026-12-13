import electron from 'electron'
import { t } from '../config/lang'

// `ClipboardItem` only exists on the CommonJS exports of `electron`, while the ESM
// named export list of older runtimes does not include it. Importing it as a named
// export aborts module linking and kills the whole main process, so read it off the
// always available default export instead.
const ClipboardItem = (
    electron as unknown as {
        ClipboardItem?: new (items: ClipboardItemData) => Electron.ClipboardItem
    }
).ClipboardItem

export type ClipboardItemData = Record<string, string | Blob>

export const makeClipboardItem = (items: ClipboardItemData): Electron.ClipboardItem => {
    if (!ClipboardItem) {
        throw new Error(t('pluginError.clipboardUnsupported'))
    }
    return new ClipboardItem(items)
}
