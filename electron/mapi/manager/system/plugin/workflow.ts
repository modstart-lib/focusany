import { ActionTypeEnum, PluginRecord } from '../../../../../src/types/Manager'
import { t } from '../../../../config/lang'
import { SystemIcons } from '../asset/icon'

export const WorkflowPlugin: PluginRecord = {
    name: 'workflow',
    get title() {
        return t('workflow.workflow')
    },
    version: '1.0.0',
    logo: SystemIcons.pluginWorkflow,
    get description() {
        return t('system.workflowDesc')
    },
    main: '<root>/page/workflow.html',
    preload: '<system>',
    actions: [
        {
            name: 'default',
            get title() {
                return t('workflow.workflow')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.pluginWorkflow,
            get matches() {
                return [t('workflow.workflow'), 'workflow'] as any
            },
        },
    ],
}
