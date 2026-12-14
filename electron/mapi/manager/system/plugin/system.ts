import { ActionMatchTypeEnum, ActionTypeEnum, PluginRecord } from '../../../../../src/types/Manager'
import { t } from '../../../../config/lang'
import { SystemIcons } from '../asset/icon'

export const SystemPlugin: PluginRecord = {
    name: 'system',
    get title() {
        return t('system.title')
    },
    version: '1.0.0',
    logo: SystemIcons.pluginSystem,
    get description() {
        return t('system.desc')
    },
    main: '<root>/page/system.html',
    preload: '<system>',
    actions: [
        {
            name: 'page-data',
            get title() {
                return t('system.dataCenter')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.database,
            get matches() {
                return [t('system.dataCenter'), 'data'] as any
            },
        },
        {
            name: 'page-setting',
            get title() {
                return t('system.functionSettings')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.pluginSystem,
            get matches() {
                return [t('system.functionSettings'), 'setting'] as any
            },
        },
        {
            name: 'page-plugin',
            get title() {
                return t('system.pluginManagement')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.plugin,
            get matches() {
                return [t('system.pluginManagement'), 'plugin'] as any
            },
        },
        {
            name: 'page-runtime',
            get title() {
                return t('system.runtime')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.runtime,
            // 对象写法（{type:'text', text}）：字符串匹配在启动器侧历史上被当成纯文本处理，
            // 这里显式登记中文名 / 英文关键词 / 旧叫法（「运行时」）三个别名，
            // 两边（主进程 normalAction / 渲染层展示）都按对象解析
            get matches() {
                return [
                    { type: ActionMatchTypeEnum.TEXT, text: t('system.runtime') },
                    { type: ActionMatchTypeEnum.TEXT, text: 'runtime' },
                    { type: ActionMatchTypeEnum.TEXT, text: '运行时' },
                ] as any
            },
        },
        {
            name: 'page-action',
            get title() {
                return t('system.actionManagement')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.command,
            get matches() {
                return [t('system.actionManagement'), 'action'] as any
            },
        },
        {
            name: 'page-file',
            get title() {
                return t('system.fileLaunch')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.folder,
            get matches() {
                return [t('system.fileLaunch'), 'file'] as any
            },
        },
        {
            name: 'page-launch',
            get title() {
                return t('system.hotkeys')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.thunder,
            get matches() {
                return [t('system.hotkeys'), 'launch'] as any
            },
        },
        {
            name: 'page-model',
            get title() {
                return t('system.aiModel')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.model,
            get matches() {
                return [t('system.aiModel'), 'model'] as any
            },
        },
        {
            name: 'page-workflow',
            get title() {
                return t('workflow.workflow')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.pluginWorkflow,
            get matches() {
                // 工作流统一在「系统设置」窗口里展示：搜索/动作入口都打开系统设置并定位工作流页
                return [t('workflow.workflow'), 'workflow'] as any
            },
        },
        {
            name: 'page-mcp',
            title: 'MCP',
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.mcp,
            get matches() {
                return ['MCP', 'mcp'] as any
            },
        },
        {
            name: 'page-user',
            get title() {
                return t('system.myAccount')
            },
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.user,
            get matches() {
                return [t('system.myAccount'), 'user'] as any
            },
        },
        {
            name: 'about',
            get title() {
                return t('system.about')
            },
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.about,
            get matches() {
                return [t('system.about'), 'about'] as any
            },
        },
        {
            name: 'screenshot',
            get title() {
                return t('system.screenshot')
            },
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.screenshot,
            get matches() {
                return [t('system.screenshot'), 'screenshot', 'snapshot'] as any
            },
        },
        {
            name: 'colorPicker',
            get title() {
                return t('system.colorPicker')
            },
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.colorPicker,
            get matches() {
                return [t('system.colorPicker'), 'ColorPicker'] as any
            },
        },
        {
            name: 'screenRecord',
            get title() {
                return t('system.screenRecord')
            },
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.screenRecord,
            get matches() {
                return [t('system.screenRecord'), 'ScreenRecord'] as any
            },
        },
        {
            name: 'guide',
            get title() {
                return t('nav.guide')
            },
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.guide,
            get matches() {
                return [t('nav.guide'), 'guide'] as any
            },
        },
        {
            name: 'lock',
            get title() {
                return t('system.lockScreen')
            },
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.lock,
            get matches() {
                return [t('system.lockScreen'), 'lock'] as any
            },
        },
        {
            name: 'ip',
            get title() {
                return t('system.lanIP')
            },
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.ip,
            get matches() {
                return [t('system.lanIP')] as any
            },
        },
    ],
}
