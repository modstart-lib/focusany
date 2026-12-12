import { KVDBMain } from '../../kvdb/main'
import { CommonConfig } from '../../../config/common'
import { MemoryCacheUtil } from '../../../lib/util'
import { PluginType } from '../../../../src/types/Manager'

/**
 * 插件级启用 / 停用。
 *
 * 停用是「软开关」：插件仍留在列表与详情里（用户可以随时启用），
 * 但它的动作不再进入搜索 / 启动器 / MCP 工具列表，也不会被打开。
 * 状态单独存一条系统库文档，重启后保持；内置插件（system / store / …）不允许停用，
 * 否则用户会把「设置」这类入口自己也关掉。
 */
const CACHE_KEY = 'DisabledPlugins'

export const ManagerPluginState = {
    async list(): Promise<string[]> {
        return await MemoryCacheUtil.remember<string[]>(CACHE_KEY, async () => {
            const doc = await KVDBMain.getData(CommonConfig.dbSystem, CommonConfig.dbDisabledPluginId)
            const names = doc?.names
            return Array.isArray(names) ? names.filter((item) => typeof item === 'string') : []
        })
    },
    async isDisabled(name: string): Promise<boolean> {
        return (await this.list()).includes(name)
    },
    /** @return 停用后的状态：true = 已停用 */
    async setEnabled(name: string, enabled: boolean, pluginType?: PluginType): Promise<boolean> {
        if (!enabled && pluginType === PluginType.SYSTEM) {
            throw `PluginSystemProtected:${name}`
        }
        const names = new Set(await this.list())
        if (enabled) {
            names.delete(name)
        } else {
            names.add(name)
        }
        await KVDBMain.putForce(CommonConfig.dbSystem, {
            _id: CommonConfig.dbDisabledPluginId,
            names: [...names],
        })
        MemoryCacheUtil.forget(CACHE_KEY)
        return !enabled
    },
}
