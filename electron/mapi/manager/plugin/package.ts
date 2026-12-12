import fs from 'node:fs'
import path from 'node:path'
import { Files } from '../../file/main'
import { MiscMain } from '../../misc/main'
import { Log } from '../../log/main'

/**
 * 插件包的落盘动作：解压到暂存目录 → 校验 → （覆盖升级时）备份旧目录 → 原子替换。
 *
 * 升级的顺序必须是「旧目录先完整备份 → 新目录就位 → 记录写成功 → 才删备份」，
 * 任何一步失败都把旧目录原样放回去，保证「升级失败旧版本仍可用」。
 * 插件的数据（plugin-data/<名>、插件自己的数据库）始终不在替换范围内。
 */
export type StagedPluginPackage = {
    file: string
    name: string
    version: string
    /** 插件包里的 config.json 原文 */
    config: any
    /** 解压后的暂存目录 */
    staging: string
    /** 最终安装目录（数据目录下 plugin/<名>） */
    target: string
}

const tempRoot = async () => {
    const dir = await Files.fullPath('temp/plugin-install')
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    return dir
}

const stamp = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const readConfigOf = (dir: string) => {
    const file = path.join(dir, 'config.json')
    if (!fs.existsSync(file)) return null
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
        return null
    }
}

export const ManagerPluginPackage = {
    async targetOf(name: string) {
        return (await Files.fullPath(`plugin/${name}`)).replace(/[\\/]+$/, '')
    },
    /** 解压插件包到暂存目录，并读出包里的 config.json（不写任何正式目录） */
    async stage(file: string): Promise<StagedPluginPackage> {
        if (!file.toLowerCase().endsWith('.zip')) {
            throw `PluginFormatError:-3`
        }
        let content = null
        try {
            content = await MiscMain.getZipFileContent(file, 'config.json')
        } catch {
            throw `PluginFormatError:-4`
        }
        if (!content) {
            throw `PluginFormatError:-5`
        }
        let config = null
        try {
            config = JSON.parse(content as string)
        } catch {
            throw `PluginFormatError:-6`
        }
        if (!config) {
            throw `PluginFormatError:-7`
        }
        if (!config.name || !config.version) {
            throw `PluginFormatError:-8`
        }
        const root = await tempRoot()
        const staging = path.join(root, `${config.name}-${stamp()}`)
        fs.rmSync(staging, { recursive: true, force: true })
        try {
            await MiscMain.unzip(file, staging)
        } catch {
            fs.rmSync(staging, { recursive: true, force: true })
            throw `PluginInstallError`
        }
        const stagedConfig = readConfigOf(staging)
        if (!stagedConfig || stagedConfig.name !== config.name) {
            fs.rmSync(staging, { recursive: true, force: true })
            throw `PluginFormatError:-9`
        }
        return {
            file,
            name: config.name,
            version: `${config.version}`,
            config: stagedConfig,
            staging,
            target: (await Files.fullPath(`plugin/${config.name}`)).replace(/[\\/]+$/, ''),
        }
    },
    /** 把暂存目录换成正式目录；旧目录先搬到备份目录，返回备份路径（没有旧目录时为空） */
    async replace(staged: StagedPluginPackage, existingRoot?: string | null): Promise<string | null> {
        let backup: string | null = null
        const oldRoot = (existingRoot || '').replace(/[\\/]+$/, '')
        if (oldRoot && fs.existsSync(oldRoot)) {
            backup = path.join(await tempRoot(), `backup-${staged.name}-${stamp()}`)
            fs.renameSync(oldRoot, backup)
        }
        try {
            fs.rmSync(staged.target, { recursive: true, force: true })
            fs.mkdirSync(path.dirname(staged.target), { recursive: true })
            fs.renameSync(staged.staging, staged.target)
        } catch (e) {
            // 新目录没就位：把旧目录放回去，暂存目录留着排查
            if (backup && fs.existsSync(backup)) {
                fs.rmSync(staged.target, { recursive: true, force: true })
                fs.renameSync(backup, oldRoot)
            }
            Log.error('ManagerPluginPackage.replace', e + '')
            throw `PluginUpgradeFailed:${staged.name}:${e}`
        }
        return backup
    },
    /** 升级失败时把新目录撤掉、旧目录还原（replace 已还原过的场景不会重复动） */
    async rollback(staged: StagedPluginPackage, existingRoot: string | null, backup: string | null) {
        try {
            if (backup && fs.existsSync(backup)) {
                fs.rmSync(staged.target, { recursive: true, force: true })
                fs.mkdirSync(path.dirname(existingRoot || staged.target), { recursive: true })
                fs.renameSync(backup, existingRoot || staged.target)
            } else if (!existingRoot) {
                fs.rmSync(staged.target, { recursive: true, force: true })
            }
            fs.rmSync(staged.staging, { recursive: true, force: true })
        } catch (e) {
            Log.error('ManagerPluginPackage.rollback', e + '')
        }
    },
    /** 升级成功后删掉备份（失败也不影响新版本可用） */
    async dropBackup(backup: string | null) {
        if (!backup) return
        try {
            fs.rmSync(backup, { recursive: true, force: true })
        } catch (e) {
            Log.error('ManagerPluginPackage.dropBackup', e + '')
        }
    },
    async discard(staged: StagedPluginPackage) {
        try {
            fs.rmSync(staged.staging, { recursive: true, force: true })
        } catch {
            // 暂存目录清不掉不影响结果
        }
    },
}
