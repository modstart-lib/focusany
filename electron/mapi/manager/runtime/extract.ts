import fs from 'fs'
import { t } from '../../../config/lang'
import path from 'path'
import zlib from 'zlib'
import { spawnSync, execFileSync } from 'child_process'
import { RuntimeError } from './errors'
import { RuntimeArchive } from './types'
import { mkdirp } from './store'

/** 归档内相对路径 → 安装目录内的绝对路径，拒绝逃逸写法 */
const safeJoin = (root: string, name: string): string => {
    if (!name) {
        throw new RuntimeError('RuntimeBadArchive', t('runtimeError.emptyPath'), 'unsafe-archive')
    }
    if (name.includes('\0') || name.includes('\\')) {
        throw new RuntimeError('RuntimeBadArchive', t('runtimeError.illegalPath', { name }), 'unsafe-archive')
    }
    if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) {
        throw new RuntimeError('RuntimeBadArchive', t('runtimeError.absolutePath', { name }), 'unsafe-archive')
    }
    const parts = name.split('/').filter((item) => item !== '' && item !== '.')
    if (parts.includes('..')) {
        throw new RuntimeError('RuntimeBadArchive', t('runtimeError.pathEscape', { name }), 'unsafe-archive')
    }
    const full = path.join(root, ...parts)
    const rel = path.relative(root, full)
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new RuntimeError('RuntimeBadArchive', t('runtimeError.pathEscape', { name }), 'unsafe-archive')
    }
    return full
}

/** 去掉前导 N 层目录，返回 null 表示该条目被丢弃 */
const stripName = (name: string, strip = 0): string | null => {
    const parts = name.split('/').filter((item) => item !== '' && item !== '.')
    if (strip > 0) {
        if (parts.length <= strip) return null
        return parts.slice(strip).join('/')
    }
    return parts.join('/')
}

const parseOctal = (buf: Buffer, start: number, length: number): number => {
    const raw = buf
        .subarray(start, start + length)
        .toString('ascii')
        .replace(/\0.*$/, '')
        .trim()
    if (!raw) return 0
    const value = parseInt(raw, 8)
    return Number.isFinite(value) ? value : 0
}

const isZeroBlock = (buf: Buffer): boolean => {
    for (let i = 0; i < buf.length; i++) {
        if (buf[i] !== 0) return false
    }
    return true
}

/** 解析 pax 记录（`<len> <key>=<value>\n` 重复），只取 path / linkpath */
const parsePax = (data: Buffer): Record<string, string> => {
    const out: Record<string, string> = {}
    const text = data.toString('utf8')
    let offset = 0
    while (offset < text.length) {
        const space = text.indexOf(' ', offset)
        if (space < 0) break
        const len = parseInt(text.slice(offset, space), 10)
        if (!Number.isFinite(len) || len <= 0) break
        const record = text.slice(space + 1, offset + len - 1)
        const eq = record.indexOf('=')
        if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1)
        offset += len
    }
    return out
}

/** 自写 tar 解析：只接受普通文件、目录、符号链接，拒绝其它类型 */
const extractTarGz = async (archiveFile: string, destDir: string, strip: number): Promise<void> => {
    const pendingCopies: { link: string; target: string }[] = []
    let longName: string | null = null
    let paxPath: string | null = null
    let paxLink: string | null = null

    const writeEntry = (header: Buffer, data: Buffer) => {
        const type = String.fromCharCode(header[156])
        const rawName = (() => {
            const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '')
            const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '')
            return prefix ? `${prefix}/${name}` : name
        })()
        const mode = parseOctal(header, 100, 8) & 0o777

        if (type === 'L' || type === 'K' || type === 'x' || type === 'g') {
            const text = data.toString('utf8').replace(/\0.*$/, '')
            if (type === 'L') longName = text
            if (type === 'K') paxLink = text
            if (type === 'x') {
                const records = parsePax(data)
                if (records.path) paxPath = records.path
                if (records.linkpath) paxLink = records.linkpath
            }
            return
        }

        const name = longName || paxPath || rawName
        const link = paxLink || header.subarray(157, 257).toString('utf8').replace(/\0.*$/, '')
        longName = null
        paxPath = null
        paxLink = null

        const stripped = stripName(name, strip)
        if (!stripped) return
        const full = safeJoin(destDir, stripped)

        if (type === '5') {
            mkdirp(full)
            return
        }
        if (type === '0' || type === '\0') {
            mkdirp(path.dirname(full))
            fs.writeFileSync(full, data)
            fs.chmodSync(full, mode || 0o644)
            return
        }
        if (type === '2') {
            // 只接受相对链接，且解析后必须仍在安装目录内
            if (!link || link.startsWith('/') || /^[a-zA-Z]:/.test(link) || link.includes('\0')) {
                throw new RuntimeError(
                    'RuntimeBadArchive',
                    t('runtimeError.illegalSymlink', { name }),
                    'unsafe-archive',
                )
            }
            mkdirp(path.dirname(full))
            const resolved = path.resolve(path.dirname(full), link)
            const rel = path.relative(destDir, resolved)
            if (rel.startsWith('..') || path.isAbsolute(rel)) {
                throw new RuntimeError(
                    'RuntimeBadArchive',
                    t('runtimeError.symlinkEscape', { link: name, target: link }),
                    'unsafe-archive',
                )
            }
            try {
                fs.symlinkSync(link, full)
            } catch {
                pendingCopies.push({ link, target: full })
            }
            return
        }
        // 其它类型（硬链接、设备文件、FIFO）一律忽略
    }

    // 整包解压到内存再顺序解析：避免逐块拼接大文件导致的重复拷贝（Python 这类 150MB 包会慢到几分钟）
    const compressed = await fs.promises.readFile(archiveFile)
    let data: Buffer
    try {
        data = zlib.gunzipSync(compressed)
    } catch (e: any) {
        throw new RuntimeError(
            'RuntimeBadArchive',
            t('runtimeError.extractFailed', { error: e?.message || e }),
            'extract',
        )
    }

    let offset = 0
    while (offset + 512 <= data.length) {
        const header = data.subarray(offset, offset + 512)
        if (isZeroBlock(header)) {
            offset += 512
            continue
        }
        const size = parseOctal(header, 124, 12)
        const padded = Math.ceil(size / 512) * 512
        if (offset + 512 + padded > data.length) break
        writeEntry(header, data.subarray(offset + 512, offset + 512 + size))
        offset += 512 + padded
    }

    for (const copy of pendingCopies) {
        if (fs.existsSync(copy.target)) continue
        const resolved = path.resolve(path.dirname(copy.target), copy.link)
        if (fs.existsSync(resolved)) {
            fs.copyFileSync(resolved, copy.target)
        }
    }
}

const unzipTool = (): { tool: string; args: (zip: string, dir: string) => string[] } | null => {
    const candidates = [
        { tool: 'unzip', probe: ['-v'], args: (zip: string, dir: string) => ['-q', '-o', zip, '-d', dir] },
        { tool: 'bsdtar', probe: ['--version'], args: (zip: string, dir: string) => ['-xf', zip, '-C', dir] },
    ]
    for (const candidate of candidates) {
        try {
            const result = spawnSync(candidate.tool, candidate.probe, { stdio: 'ignore', timeout: 10_000 })
            if (result.error) continue
            return { tool: candidate.tool, args: candidate.args }
        } catch {}
    }
    return null
}

const extractZip = async (archiveFile: string, destDir: string, strip: number): Promise<void> => {
    const found = unzipTool()
    if (!found) {
        throw new RuntimeError('RuntimeInstallFailed', t('runtimeError.noUnzipTool'), 'no-unzip')
    }
    mkdirp(destDir)
    const tmp = path.join(path.dirname(archiveFile), `_zip_${Date.now()}`)
    mkdirp(tmp)
    try {
        execFileSync(found.tool, found.args(archiveFile, tmp), { timeout: 10 * 60 * 1000 })
        if (strip > 0) {
            // 去掉前导目录：按「相对路径第 strip 段之后」重新落到 destDir
            const moveTree = (dir: string, rel: string) => {
                for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                    const full = path.join(dir, entry.name)
                    const childRel = rel ? `${rel}/${entry.name}` : entry.name
                    if (entry.isDirectory()) {
                        moveTree(full, childRel)
                        continue
                    }
                    const stripped = stripName(childRel, strip)
                    if (!stripped) continue
                    const target = path.join(destDir, stripped)
                    mkdirp(path.dirname(target))
                    fs.renameSync(full, target)
                }
            }
            moveTree(tmp, '')
        } else {
            for (const entry of fs.readdirSync(tmp, { withFileTypes: true })) {
                fs.renameSync(path.join(tmp, entry.name), path.join(destDir, entry.name))
            }
        }
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true })
    }
}

const extractGz = async (archiveFile: string, destDir: string, target: string, strip: number): Promise<void> => {
    const rel = stripName(target, strip)
    if (!rel) {
        throw new RuntimeError('RuntimeBadArchive', t('runtimeError.gzMissingTarget'), 'unsafe-archive')
    }
    const full = safeJoin(destDir, rel)
    mkdirp(path.dirname(full))
    await new Promise<void>((resolve, reject) => {
        const source = fs.createReadStream(archiveFile)
        const gunzip = zlib.createGunzip()
        const sink = fs.createWriteStream(full, { mode: 0o755 })
        source.on('error', reject)
        gunzip.on('error', (e) =>
            reject(
                new RuntimeError('RuntimeBadArchive', t('runtimeError.extractFailed', { error: e.message }), 'extract'),
            ),
        )
        sink.on('error', reject)
        sink.on('finish', () => resolve())
        source.pipe(gunzip).pipe(sink)
    })
    fs.chmodSync(full, 0o755)
}

/** 解压一个归档到 destDir；gz 直接产出单个可执行文件 */
export const extractArchive = async (archiveFile: string, spec: RuntimeArchive, destDir: string): Promise<void> => {
    mkdirp(destDir)
    const strip = spec.strip || 0
    if (!fs.existsSync(archiveFile)) {
        throw new RuntimeError(
            'RuntimeInstallFailed',
            t('runtimeError.archiveMissing', { file: archiveFile }),
            'missing-archive',
        )
    }
    switch (spec.type) {
        case 'gz':
            if (!spec.target) {
                throw new RuntimeError('RuntimeBadArchive', t('runtimeError.gzNoTargetField'), 'bad-registry')
            }
            return extractGz(archiveFile, destDir, spec.target, strip)
        case 'tar.gz':
            return extractTarGz(archiveFile, destDir, strip)
        case 'zip':
            return extractZip(archiveFile, destDir, strip)
        default:
            throw new RuntimeError(
                'RuntimeBadArchive',
                t('runtimeError.unsupportedArchive', { type: (spec as any).type }),
                'bad-registry',
            )
    }
}
