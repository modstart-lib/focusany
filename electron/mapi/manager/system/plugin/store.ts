import { ActionTypeEnum, PluginRecord } from '../../../../../src/types/Manager'
import { t } from '../../../../config/lang'
import { SystemIcons } from '../asset/icon'

export const StorePlugin: PluginRecord = {
    name: 'store',
    get title() {
        return t('plugin.market')
    },
    version: '1.0.0',
    logo: SystemIcons.pluginStore,
    get description() {
        return t('system.storeDesc')
    },
    main: '<root>/page/store.html',
    preload: '<system>',
    actions: [
        {
            name: 'default',
            get title() {
                return t('plugin.market')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.pluginStore,
            get matches() {
                return [t('plugin.market'), 'store'] as any
            },
        },
    ],
}
