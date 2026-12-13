import fs from 'node:fs'
import { t } from '../../../config/lang'
import os from 'node:os'
import path from 'node:path'
import yauzl from 'yauzl'
import { AppEnv } from '../../env'
import { MiscMain } from '../../misc/main'
import { ManagerPlugin } from './index'
import { Log } from '../../log/main'

const DEFAULT_VERSION = '1.0.0'
const IGNORE_NAMES = new Set(['.git', 'node_modules', '.DS_Store', '.faignore'])
const DEFAULT_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="28" fill="#111111"/>
  <path d="M72 24 40 72h20l-4 32 32-48H68z" fill="#ffffff"/>
</svg>
`

export type PluginImportOption = {
    title?: string
    install?: boolean
    open?: boolean
}

export type PluginImportResult = {
    name: string
    title: string
    dir: string
    version: string
}

const pluginRoot = () => path.join(AppEnv.dataRoot, 'plugin')

const randomSuffix = () => Math.random().toString(36).slice(2, 8)

const sanitizeSlug = (value: string): string => {
    let slug = (value || '')
        .toLowerCase()
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
    return slug || `plugin-${randomSuffix()}`
}

const toPascal = (slug: string): string => {
    const name = slug
        .split(/[^a-zA-Z0-9]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join('')
    return !name || !/^[A-Za-z]/.test(name) ? `Plugin${name}` : name
}

const uniquePluginName = async (base: string): Promise<string> => {
    let name = base
    let index = 2
    while (await ManagerPlugin.get(name)) {
        name = `${base}${index}`
        index += 1
    }
    return name
}

const copyTree = (src: string, dest: string) => {
    fs.cpSync(src, dest, {
        recursive: true,
        dereference: true,
        filter: (source) => !IGNORE_NAMES.has(path.basename(source)),
    })
}

const detectEntry = (input: string): { type: 'html' | 'dir'; dir: string; entry: string } => {
    const stat = fs.statSync(input)
    if (stat.isFile()) {
        if (!/\.html?$/i.test(input)) {
            throw 'PluginImportNotHtml'
        }
        return { type: 'html', dir: path.dirname(input), entry: path.basename(input) }
    }
    for (const candidate of ['dist/index.html', 'build/index.html', 'out/index.html', 'index.html']) {
        if (fs.existsSync(path.join(input, candidate))) {
            return { type: 'dir', dir: input, entry: candidate }
        }
    }
    if (fs.existsSync(path.join(input, 'package.json'))) {
        throw 'PluginImportNeedBuild'
    }
    throw 'PluginImportEntryNotFound'
}

const isUrl = (input: string) => /^https?:\/\//i.test(input)

const escapeHtml = (value: string) =>
    value.replace(/[&<>"']/g, (char) => {
        const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
        return map[char]
    })

const writeUrlShell = (dir: string, url: string) => {
    const html = `<!doctype html>
<html lang="${ConfigLang.getLocale()}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${t('pluginImport.appTitle')}</title>
<style>html,body{height:100%;margin:0}iframe{display:block;width:100%;height:100%;border:0}</style>
</head>
<body>
<iframe sandbox="allow-scripts allow-forms allow-popups" src="${escapeHtml(url)}"></iframe>
</body>
</html>
`
    fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8')
}

const assertSafeZip = (zipPath: string): Promise<void> =>
    new Promise((resolve, reject) => {
        yauzl.open(zipPath, { lazyEntries: true }, (err: any, zipfile: any) => {
            if (err || !zipfile) {
                reject(err || 'PluginImportZipOpenError')
                return
            }
            let settled = false
            const finish = (error?: any) => {
                if (settled) {
                    return
                }
                settled = true
                try {
                    zipfile.close()
                } catch (e) {}
                error ? reject(error) : resolve()
            }
            zipfile.on('entry', (entry: any) => {
                const name = String(entry.fileName || '')
                const unsafe =
                    name.startsWith('/') ||
                    name.includes('\\') ||
                    /^[a-zA-Z]:/.test(name) ||
                    name.split('/').some((part: string) => part === '..')
                if (unsafe) {
                    finish('PluginImportZipUnsafe')
                    return
                }
                zipfile.readEntry()
            })
            zipfile.on('end', () => finish())
            zipfile.on('error', (error: any) => finish(error))
            zipfile.readEntry()
        })
    })

const findFavicon = (dir: string, entry: string): string | null => {
    const htmlPath = path.join(dir, entry)
    if (fs.existsSync(htmlPath)) {
        const html = fs.readFileSync(htmlPath, 'utf8')
        const matched = html.match(/<link[^>]+rel=["']?(?:shortcut\s+)?icon["']?[^>]+href=["']([^"']+)["']/i)
        if (matched) {
            const href = matched[1]
            if (!/^https?:|^data:/i.test(href)) {
                const iconPath = path.join(path.dirname(htmlPath), href.replace(/^\.?\//, ''))
                if (fs.existsSync(iconPath)) {
                    return iconPath
                }
            }
        }
    }
    for (const name of ['favicon.png', 'favicon.svg', 'logo.png', 'logo.svg']) {
        const candidate = path.join(dir, name)
        if (fs.existsSync(candidate)) {
            return candidate
        }
    }
    return null
}

const writeSkeleton = (
    dir: string,
    meta: { name: string; title: string; entry: string; sourceType: string; origin: string },
) => {
    const description = t('pluginImport.importedFrom', { title: meta.title })
    const config = {
        name: meta.name,
        version: DEFAULT_VERSION,
        title: meta.title,
        description,
        logo: 'logo.svg',
        main: meta.entry,
        actions: [{ name: 'default', title: meta.title, type: 'web', matches: [meta.title] }],
        setting: { httpEntry: true },
        development: { env: 'prod' },
        pluginImport: {
            schemaVersion: 1,
            sourceType: meta.sourceType,
            origin: meta.origin,
            generatedBy: 'focusany-plugin-import',
        },
    }
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config, null, 4), 'utf8')
    fs.writeFileSync(
        path.join(dir, 'content.md'),
        t('pluginImport.contentMd', { title: meta.title, description }),
        'utf8',
    )
    fs.writeFileSync(path.join(dir, 'release.md'), t('pluginImport.releaseMd', { version: DEFAULT_VERSION }), 'utf8')
    fs.writeFileSync(path.join(dir, '.faignore'), ['node_modules/', '.git/', '.DS_Store'].join('\n') + '\n', 'utf8')
    const favicon = findFavicon(dir, meta.entry)
    if (favicon && path.extname(favicon).toLowerCase() !== '.ico') {
        const ext = path.extname(favicon)
        fs.copyFileSync(favicon, path.join(dir, `logo${ext}`))
        config.logo = `logo${ext}`
        fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config, null, 4), 'utf8')
    } else {
        fs.writeFileSync(path.join(dir, 'logo.svg'), DEFAULT_LOGO_SVG, 'utf8')
    }
}

export const PluginImport = {
    async context(input: string) {
        const abs = path.resolve(input)
        const stat = fs.statSync(abs)
        const dir = stat.isFile() ? path.dirname(abs) : abs
        let detected: { type: string; entry: string } | null = null
        let error = ''
        try {
            const result = detectEntry(abs)
            detected = { type: result.type, entry: result.entry }
        } catch (e: any) {
            error = String(e?.message || e)
        }
        const files: string[] = []
        const walk = (current: string) => {
            if (files.length >= 80) return
            for (const item of fs.readdirSync(current, { withFileTypes: true })) {
                if (IGNORE_NAMES.has(item.name)) continue
                const full = path.join(current, item.name)
                const rel = path.relative(dir, full)
                if (item.isDirectory()) {
                    files.push(rel + '/')
                    walk(full)
                } else {
                    files.push(rel)
                }
                if (files.length >= 80) return
            }
        }
        walk(dir)
        return {
            path: abs,
            dir,
            type: detected?.type || '',
            entry: detected?.entry || '',
            error,
            hasPackageJson: fs.existsSync(path.join(dir, 'package.json')),
            hasDist: fs.existsSync(path.join(dir, 'dist/index.html')),
            files,
        }
    },

    async import(rawInput: string, option: PluginImportOption = {}): Promise<PluginImportResult> {
        const { detected, origin, cleanup } = await prepareImport(rawInput)
        try {
            const baseTitle =
                option.title ||
                (detected.sourceType === 'url'
                    ? (() => {
                          try {
                              return new URL(origin).hostname
                          } catch (e) {
                              return t('pluginImport.appTitle')
                          }
                      })()
                    : path.basename(detected.dir)) ||
                t('pluginImport.appTitle')
            const name = await uniquePluginName(toPascal(sanitizeSlug(baseTitle)))
            const dir = path.join(pluginRoot(), name)
            fs.mkdirSync(path.dirname(dir), { recursive: true })
            try {
                fs.mkdirSync(dir, { recursive: true })
                copyTree(detected.dir, dir)
            } finally {
                cleanup?.()
            }
            writeSkeleton(dir, {
                name,
                title: baseTitle,
                entry: detected.entry,
                sourceType: detected.sourceType,
                origin,
            })
            if (option.install !== false) {
                const installed = await ManagerPlugin.get(name)
                if (installed) {
                    await ManagerPlugin.uninstall(name)
                }
                await ManagerPlugin.installFromFileOrDir(dir)
            }
            Log.info('PluginImport.import', { name, sourceType: detected.sourceType })
            if (option.install !== false && option.open !== false) {
                try {
                    const { Manager } = await import('../manager')
                    await Manager.openPlugin(name)
                } catch (e: any) {
                    Log.error('PluginImport.openAfterImport', { name, error: String(e?.message || e) })
                }
            }
            return { name, title: baseTitle, dir, version: DEFAULT_VERSION }
        } catch (e: any) {
            cleanup?.()
            throw e
        }
    },
}

async function prepareImport(rawInput: string): Promise<{
    detected: { sourceType: string; dir: string; entry: string }
    origin: string
    cleanup?: () => void
}> {
    if (isUrl(rawInput)) {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'focusany-plugin-import-'))
        writeUrlShell(tmp, rawInput)
        return {
            detected: { sourceType: 'url', dir: tmp, entry: 'index.html' },
            origin: rawInput,
            cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }),
        }
    }
    const input = path.resolve(rawInput)
    if (/\.zip$/i.test(input)) {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'focusany-plugin-import-'))
        await assertSafeZip(input)
        await MiscMain.unzip(input, tmp)
        const result = detectEntry(tmp)
        return {
            detected: { sourceType: 'zip', dir: tmp, entry: result.entry },
            origin: input,
            cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }),
        }
    }
    const result = detectEntry(input)
    return {
        detected: { sourceType: result.type, dir: result.dir, entry: result.entry },
        origin: input,
    }
}

export default PluginImport
