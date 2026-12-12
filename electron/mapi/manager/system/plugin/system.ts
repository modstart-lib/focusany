import { ActionMatchTypeEnum, ActionTypeEnum, PluginRecord } from '../../../../../src/types/Manager'
import { t } from '../../../../config/lang'
import { SystemIcons } from '../asset/icon'

export const SystemPlugin: PluginRecord = {
    name: 'system',
    title: t('system.title'),
    version: '1.0.0',
    logo: SystemIcons.pluginSystem,
    description: t('system.desc'),
    main: '<root>/page/system.html',
    preload: '<system>',
    actions: [
        {
            name: 'page-data',
            title: t('system.dataCenter'),
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.database,
            matches: [t('system.dataCenter'), 'data'] as any,
        },
        {
            name: 'page-setting',
            title: t('system.functionSettings'),
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.pluginSystem,
            matches: [t('system.functionSettings'), 'setting'] as any,
        },
        {
            name: 'page-plugin',
            title: t('system.pluginManagement'),
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.plugin,
            matches: [t('system.pluginManagement'), 'plugin'] as any,
        },
        {
            name: 'page-runtime',
            title: t('system.runtime'),
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.runtime,
            // 对象写法（{type:'text', text}）：字符串匹配在启动器侧历史上被当成纯文本处理，
            // 这里显式登记中文名 / 英文关键词 / 旧叫法（「运行时」）三个别名，
            // 两边（主进程 normalAction / 渲染层展示）都按对象解析
            matches: [
                {type: ActionMatchTypeEnum.TEXT, text: t('system.runtime')},
                {type: ActionMatchTypeEnum.TEXT, text: 'runtime'},
                {type: ActionMatchTypeEnum.TEXT, text: '运行时'},
            ] as any,
        },
        {
            name: 'page-action',
            title: t('system.actionManagement'),
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.command,
            matches: [t('system.actionManagement'), 'action'] as any,
        },
        {
            name: 'page-file',
            title: t('system.fileLaunch'),
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.folder,
            matches: [t('system.fileLaunch'), 'file'] as any,
        },
        {
            name: 'page-launch',
            title: t('system.hotkeys'),
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.thunder,
            matches: [t('system.hotkeys'), 'launch'] as any,
        },
        {
            name: 'page-model',
            title: t('system.aiModel'),
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.model,
            matches: [t('system.aiModel'), 'model'] as any,
        },
        {
            name: 'page-mcp',
            title: 'MCP',
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.mcp,
            matches: ['MCP', 'mcp'] as any,
        },
        {
            name: 'page-user',
            title: t('system.myAccount'),
            type: ActionTypeEnum.WEB,
            icon: SystemIcons.user,
            matches: [t('system.myAccount'), 'user'] as any,
        },
        {
            name: 'about',
            title: t('system.about'),
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.about,
            matches: [t('system.about'), 'about'] as any,
        },
        {
            name: 'screenshot',
            title: t('system.screenshot'),
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.screenshot,
            matches: [t('system.screenshot'), 'screenshot', 'snapshot'] as any,
        },
        {
            name: 'colorPicker',
            title: t('system.colorPicker'),
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.colorPicker,
            matches: [t('system.colorPicker'), 'ColorPicker'] as any,
        },
        {
            name: 'screenRecord',
            title: t('system.screenRecord'),
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.screenRecord,
            matches: [t('system.screenRecord'), 'ScreenRecord'] as any,
        },
        {
            name: 'guide',
            title: t('nav.guide'),
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.guide,
            matches: [t('nav.guide'), 'guide'] as any,
        },
        {
            name: 'lock',
            title: t('system.lockScreen'),
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.lock,
            matches: [t('system.lockScreen'), 'lock'] as any,
        },
        {
            name: 'ip',
            title: t('system.lanIP'),
            type: ActionTypeEnum.CODE,
            icon: SystemIcons.ip,
            matches: [t('system.lanIP')] as any,
        },
    ],
}
