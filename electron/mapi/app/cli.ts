import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { isMac, isPackaged, isWin } from '../../lib/env'
import { Log } from '../log/index'

export interface CliStatus {
    supported: boolean
    installed: boolean
    broken: boolean
    conflict: boolean
    linkPath: string | null
    targetPath: string | null
    binaryPath: string | null
    installDir: string | null
    dirInPath: boolean
    resolvedPath: string | null
    pathUpdated: boolean
    message: string | null
}

export interface CliInstallOption {
    dir?: string
    overwrite?: boolean
}

const shimMarker = 'focusany-cli shim'

const cliPlatform = () => (isWin ? 'win' : isMac ? 'darwin' : 'linux')

const cliArch = () => {
    switch (process.arch) {
        case 'arm64':
            return 'arm64'
        case 'ia32':
            return 'x86'
        default:
            return 'x64'
    }
}

/** Binary name shipped by `make build-cli`, e.g. focusany-darwin-arm64 */
const cliBinaryName = () => `focusany-${cliPlatform()}-${cliArch()}${isWin ? '.exe' : ''}`

/** The CLI binary that ships with the app (packaged resources or dist-cli in development) */
const findCliBinary = (): string | null => {
    const name = cliBinaryName()
    const candidates: string[] = []
    if (isPackaged) {
        candidates.push(path.join(process.resourcesPath, 'cli', name))
    } else {
        const appRoot = process.env.APP_ROOT || process.cwd()
        candidates.push(path.join(appRoot, 'dist-cli', name))
        candidates.push(path.join(process.cwd(), 'dist-cli', name))
    }
    for (const candidate of candidates) {
        try {
            if (fs.statSync(candidate).isFile()) {
                return candidate
            }
        } catch {}
    }
    return null
}

/** AppImage mounts resources under /tmp/.mount_* which disappears after exit */
const isAppImageRuntime = () => {
    if (process.env.APPIMAGE) {
        return true
    }
    const resources = process.resourcesPath || ''
    return resources.startsWith('/tmp/.mount_') || /\/\.mount_[^/]+\//.test(resources)
}

/** Running from a mounted dmg or macOS app translocation: links would break immediately */
const isTemporaryAppLocation = (binary: string) => {
    return binary.startsWith('/Volumes/') || binary.includes('/AppTranslocation/')
}

const homeDir = () => os.homedir()

/** Install directories in priority order: writable system dir first, then user dir */
const installDirCandidates = (): string[] => {
    if (isWin) {
        const base = process.env.LOCALAPPDATA || path.join(homeDir(), 'AppData', 'Local')
        return [path.join(base, 'FocusAny', 'bin')]
    }
    const dirs = ['/usr/local/bin', path.join(homeDir(), '.local', 'bin')]
    if (isMac) {
        dirs.push('/opt/homebrew/bin')
    }
    return dirs
}

const canWriteDir = (dir: string) => {
    try {
        fs.accessSync(dir, fs.constants.W_OK)
        return true
    } catch {
        return false
    }
}

const ensureDir = (dir: string) => {
    if (fs.existsSync(dir)) {
        return
    }
    fs.mkdirSync(dir, { recursive: true })
}

/** First candidate that is (or can be made) writable; the explicit dir wins */
const pickInstallDir = (explicitDir?: string): string => {
    if (explicitDir) {
        ensureDir(explicitDir)
        return path.resolve(explicitDir)
    }
    for (const dir of installDirCandidates()) {
        if (canWriteDir(dir)) {
            return dir
        }
        if (!fs.existsSync(dir)) {
            try {
                ensureDir(dir)
                return dir
            } catch {}
        }
    }
    const fallback = installDirCandidates().find((dir) => canWriteDir(dir))
    if (!fallback) {
        throw new Error('no writable directory for the focusany command')
    }
    return fallback
}

/** Best guess of the directory `install` would use, without failing when nothing is writable */
const preferredInstallDir = (): string | null => {
    for (const dir of installDirCandidates()) {
        if (canWriteDir(dir)) {
            return dir
        }
        if (!fs.existsSync(dir)) {
            try {
                ensureDir(dir)
                return dir
            } catch {}
        }
    }
    return null
}

const linkCandidates = (dir: string): string[] => {
    if (isWin) {
        return [path.join(dir, 'focusany.exe'), path.join(dir, 'focusany.cmd')]
    }
    return [path.join(dir, 'focusany')]
}

const isOwnLink = (linkPath: string): boolean => {
    try {
        const stat = fs.lstatSync(linkPath)
        if (stat.isSymbolicLink()) {
            const target = fs.readlinkSync(linkPath)
            // Only links to a FocusAny CLI binary count as ours: focusany-<platform>-<arch>
            if (!/^focusany-(darwin|linux|win)-/.test(path.basename(target))) {
                return false
            }
            const targetDir = path.basename(path.dirname(target))
            return target.includes('/cli/') || target.includes('/dist-cli/') || targetDir === 'bin'
        }
        if (stat.isFile() && linkPath.endsWith('.cmd')) {
            return fs.readFileSync(linkPath, 'utf8').includes(shimMarker)
        }
    } catch {}
    return false
}

const findExistingLink = (explicitDir?: string): string | null => {
    const dirs = explicitDir ? [path.resolve(explicitDir)] : installDirCandidates()
    for (const dir of dirs) {
        for (const linkPath of linkCandidates(dir)) {
            if (fs.existsSync(linkPath) || isOwnLink(linkPath)) {
                return linkPath
            }
        }
    }
    return null
}

/** Directories of the PATH a login shell would get (GUI apps on macOS only see launchd's PATH) */
const loginPathDirs = (): Promise<string[]> => {
    const fromEnv = (process.env.PATH || '').split(isWin ? ';' : ':').filter(Boolean)
    if (isWin) {
        return Promise.resolve(fromEnv)
    }
    const shell = process.env.SHELL || (isMac ? '/bin/zsh' : '/bin/bash')
    return new Promise((resolve) => {
        execFile(shell, ['-ilc', 'echo $PATH'], { timeout: 3000 }, (err, stdout) => {
            if (err || !stdout) {
                resolve(fromEnv)
                return
            }
            const lines = String(stdout).trim().split('\n').filter(Boolean)
            const raw = lines.length > 0 ? lines[lines.length - 1] : ''
            const dirs = raw.split(':').filter(Boolean)
            resolve(dirs.length > 0 ? dirs : fromEnv)
        })
    })
}

const whichFocusany = (): Promise<string | null> => {
    const cmd = isWin ? 'where' : 'which'
    return new Promise((resolve) => {
        execFile(cmd, ['focusany'], { timeout: 3000 }, (err, stdout) => {
            if (err || !stdout) {
                resolve(null)
                return
            }
            const first = String(stdout)
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter(Boolean)[0]
            resolve(first || null)
        })
    })
}

const buildStatus = async (option?: { dir?: string; pathUpdated?: boolean }): Promise<CliStatus> => {
    const status: CliStatus = {
        supported: true,
        installed: false,
        broken: false,
        conflict: false,
        linkPath: null,
        targetPath: null,
        binaryPath: null,
        installDir: null,
        dirInPath: false,
        resolvedPath: null,
        pathUpdated: !!option?.pathUpdated,
        message: null,
    }
    status.binaryPath = findCliBinary()
    if (!status.binaryPath) {
        status.message = 'no-binary'
        return status
    }
    if (isAppImageRuntime()) {
        status.supported = false
        status.message = 'appimage'
        return status
    }
    if (isTemporaryAppLocation(status.binaryPath)) {
        status.supported = false
        status.message = 'temporary-location'
        return status
    }

    const linkPath = findExistingLink(option?.dir)
    if (linkPath) {
        status.linkPath = linkPath
        status.installDir = path.dirname(linkPath)
        status.targetPath = fs.lstatSync(linkPath).isSymbolicLink() ? fs.readlinkSync(linkPath) : null
        if (isOwnLink(linkPath)) {
            status.installed = true
            if (status.targetPath && !fs.existsSync(status.targetPath)) {
                status.broken = true
            }
        } else {
            status.conflict = true
        }
    }

    if (status.installDir) {
        const pathDirs = await loginPathDirs()
        status.dirInPath = pathDirs.includes(status.installDir)
        status.resolvedPath = await whichFocusany()
    } else {
        status.installDir = option?.dir ? path.resolve(option.dir) : preferredInstallDir()
        if (status.installDir) {
            const pathDirs = await loginPathDirs()
            status.dirInPath = pathDirs.includes(status.installDir)
        }
    }
    return status
}

const isDirectory = (target: string) => {
    try {
        return fs.statSync(target).isDirectory()
    } catch {
        return false
    }
}

const writeWindowsShim = (linkPath: string, binary: string) => {
    const content = ['@echo off', `@rem ${shimMarker}`, `"${binary}" %*`, ''].join('\r\n')
    fs.writeFileSync(linkPath, content)
}

/** Append the install dir to the user PATH on Windows so new terminals find the command */
const addDirToWindowsUserPath = (dir: string): Promise<boolean> => {
    if (!isWin) {
        return Promise.resolve(false)
    }
    if ((process.env.PATH || '').split(';').includes(dir)) {
        return Promise.resolve(false)
    }
    const escaped = dir.replace(/'/g, "''")
    const script = [
        `$p = [Environment]::GetEnvironmentVariable('Path', 'User')`,
        `if (-not $p) { $p = '' }`,
        `$items = $p -split ';' | Where-Object { $_ -ne '' }`,
        `if ($items -notcontains '${escaped}') {`,
        `  $next = (@($items) + '${escaped}') -join ';'`,
        `  [Environment]::SetEnvironmentVariable('Path', $next, 'User')`,
        `}`,
    ].join('\n')
    return new Promise((resolve) => {
        execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', script],
            { timeout: 10_000 },
            (err) => {
                if (err) {
                    Log.error('App.cli.addUserPath', err.toString())
                    resolve(false)
                    return
                }
                resolve(true)
            },
        )
    })
}

export const cliStatus = async (option?: { dir?: string }): Promise<CliStatus> => {
    return buildStatus({ dir: option?.dir })
}

export const cliInstall = async (option?: CliInstallOption): Promise<CliStatus> => {
    const binary = findCliBinary()
    if (!binary) {
        return { ...(await buildStatus(option)), supported: false, message: 'no-binary' }
    }
    if (isAppImageRuntime() || isTemporaryAppLocation(binary)) {
        return buildStatus(option)
    }
    const dir = pickInstallDir(option?.dir)
    const linkPath = linkCandidates(dir)[0]
    if (fs.existsSync(linkPath) || isOwnLink(linkPath)) {
        if (isDirectory(linkPath)) {
            throw new Error(`${linkPath} is a directory`)
        }
        if (!isOwnLink(linkPath) && !option?.overwrite) {
            return { ...(await buildStatus({ dir })), conflict: true, linkPath, installDir: dir }
        }
        fs.rmSync(linkPath, { force: true })
    }
    try {
        fs.accessSync(binary, fs.constants.X_OK)
    } catch {
        try {
            fs.chmodSync(binary, 0o755)
        } catch {}
    }
    Log.info('App.cli.install', { binary, linkPath })
    let pathUpdated = false
    if (isWin) {
        try {
            fs.symlinkSync(binary, linkPath, 'file')
        } catch {
            writeWindowsShim(path.join(dir, 'focusany.cmd'), binary)
        }
        pathUpdated = await addDirToWindowsUserPath(dir)
    } else {
        fs.symlinkSync(binary, linkPath)
    }
    return buildStatus({ dir, pathUpdated })
}

export const cliUninstall = async (option?: { dir?: string }): Promise<CliStatus> => {
    const dirs = option?.dir ? [path.resolve(option.dir)] : installDirCandidates()
    for (const dir of dirs) {
        for (const linkPath of linkCandidates(dir)) {
            if (isOwnLink(linkPath)) {
                Log.info('App.cli.uninstall', { linkPath })
                fs.rmSync(linkPath, { force: true })
            }
        }
    }
    return buildStatus(option)
}
