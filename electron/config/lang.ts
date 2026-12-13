import enUS from './../../src/lang/en-US.json'
import zhCN from './../../src/lang/zh-CN.json'
import { isDev } from '../lib/env'
import { ConfigMain } from '../mapi/config/main'

export const defaultLocale = 'zh-CN'

export const langMessageList = [
    {
        name: 'en-US',
        label: 'English',
        messages: enUS,
    },
    {
        name: 'zh-CN',
        label: '简体中文',
        messages: zhCN,
    },
]

const buildMessages = (): any => {
    let messages = {}
    for (let m of langMessageList) {
        messages[m.name] = m.messages
    }
    return messages
}

let messages = buildMessages()

/** Resolve the locale at call time so a language switch takes effect without restart. */
const currentLocale = (): string => {
    const lang = ConfigMain.getSync('lang', defaultLocale)
    return messages[lang] ? lang : defaultLocale
}

export const t = (text: string, param: object | null = null) => {
    const locale = currentLocale()
    if (messages[locale]) {
        if (messages[locale][text]) {
            if (param) {
                return messages[locale][text].replace(/\{(\w+)\}/g, function (match, key) {
                    return key in param ? param[key] : match
                })
            }
            return messages[locale][text]
        }
    }
    if (isDev) {
        console.warn(`[intlify] key "${text}" not found in ${locale}`)
    }
    if (param) {
        return text.replace(/\{(\w+)\}/g, function (match, key) {
            return key in param ? param[key] : match
        })
    }
    return text
}

const readyAsync = async () => {
    return currentLocale()
}

const getLocale = () => {
    return currentLocale()
}

export const ConfigLang = {
    readyAsync,
    getLocale,
}
