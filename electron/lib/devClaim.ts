/**
 * devClaim.ts — 开发实例写下的「归属凭证」，供 scripts/lib/dev-instance.mjs 判断该杀谁。
 *
 * 为什么要有它：
 *   `make dev` 启动前会清理上次的残留实例，但同一 checkout 可能被多个会话共用，
 *   按命令行匹配一把梭会误杀别人的实例（真实事故：桌面端被无日志杀掉）。
 *   因此由实例自己在启动时写下「我是谁」，清理方只相信这份凭证。
 *
 * 凭证契约（与 scripts/lib/dev-instance.mjs 必须一致，test/scripts/dev-instance.test.ts 有校验）：
 *   dir:   <os.tmpdir()>/focusany-dev-instances
 *   file:  instance-<pid>.json
 *   body:  {version, owner, pid, startTime, cdpPort, root, startedAt}
 *   owner: env.FOCUSANY_DEV_OWNER || env.OPENCODE_SESSION_ID || 'default'
 *   startTime: Linux /proc/<pid>/stat 第 22 字段（jiffies），用于识别 pid 复用；非 Linux 为 null
 *
 * 只在未打包（开发）模式下写，且任何失败都不影响应用启动。
 */
import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 凭证目录名（与 scripts/lib/dev-instance.mjs 的 CLAIM_DIR_NAME 一致） */
export const CLAIM_DIR_NAME = 'focusany-dev-instances'
/** 显式归属环境变量 */
export const OWNER_ENV = 'FOCUSANY_DEV_OWNER'
/** 兜底归属环境变量（OpenCode 会话 id） */
export const OWNER_FALLBACK_ENV = 'OPENCODE_SESSION_ID'

export function resolveDevOwner(env: NodeJS.ProcessEnv = process.env): string {
    const explicit = String(env[OWNER_ENV] ?? '').trim()
    if (explicit) return explicit
    const session = String(env[OWNER_FALLBACK_ENV] ?? '').trim()
    if (session) return session
    return 'default'
}

/** 进程启动时间（/proc/<pid>/stat 第 22 字段）；非 Linux 返回 null */
export function readProcessStartTime(pid: number = process.pid): string | null {
    try {
        const raw = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
        const tail = raw.slice(raw.lastIndexOf(')') + 2).split(' ')
        // tail: [state, ppid, pgrp, session, tty_nr, tpgid, flags, minflt, cminflt, majflt,
        //        cmajflt, utime, stime, cutime, cstime, priority, nice, num_threads,
        //        itrealvalue, starttime, ...] → starttime 下标 19
        return tail[19] ? String(tail[19]) : null
    } catch {
        return null
    }
}

/** 从命令行取 CDP 端口（--remote-debugging-port=53041） */
export function resolveCdpPort(argv: string[] = process.argv): number | null {
    for (const arg of argv) {
        const matched = /^--remote-debugging-port=(\d+)$/.exec(arg)
        if (matched) return Number(matched[1])
    }
    return null
}

export function devClaimFile(pid: number = process.pid): string {
    return path.join(os.tmpdir(), CLAIM_DIR_NAME, `instance-${pid}.json`)
}

/**
 * 写下当前实例的归属凭证，返回文件路径（失败返回 null）。
 * 调用点：拿到单实例锁之后（没抢到锁的实例会立即退出，不该留凭证）。
 */
export function writeDevClaim(options: { cdpPort?: number | null; root?: string } = {}): string | null {
    if (app?.isPackaged) return null
    const file = devClaimFile()
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        const payload = {
            version: 1,
            owner: resolveDevOwner(),
            pid: process.pid,
            startTime: readProcessStartTime(),
            cdpPort: options.cdpPort ?? resolveCdpPort(),
            root: options.root ?? process.env.APP_ROOT ?? process.cwd(),
            startedAt: new Date().toISOString(),
        }
        fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8')
        return file
    } catch {
        return null
    }
}

/** 正常退出时清掉自己的凭证 */
export function removeDevClaim(): void {
    try {
        fs.rmSync(devClaimFile(), { force: true })
    } catch {
        // ignore
    }
}
