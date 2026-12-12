/**
 * kill-dev-electron.mjs — 在启动 dev 前清理「本工具自己上次启动的」开发版 Electron。
 *
 * 为什么需要它：
 *   上一次 dev 未正常退出时，残留实例会一直占用单实例锁（requestSingleInstanceLock），
 *   导致再次 `make dev` 时新窗口不显示。
 *
 * 判定依据（重要，误杀代价远高于漏杀）：
 *   ❌ 旧行为：命令行里含 `<ROOT>/node_modules/electron/dist` 就 SIGKILL。
 *      同一 checkout 常被多个会话共用，于是 A 跑一次 dev 就把 B 正在用的实例无日志杀掉。
 *   ✅ 现在的行为：只杀能证明属于自己的实例。凭证由实例启动时自己写下
 *      （<tmpdir>/focusany-dev-instances/instance-<pid>.json，见 electron/lib/devClaim.ts），
 *      清理时必须同时满足：
 *        1. 凭证 pid == 进程 pid；
 *        2. 凭证 owner == 本工具解析出的 owner
 *           （FOCUSANY_DEV_OWNER → OPENCODE_SESSION_ID → 'default'，不同会话天然不同）；
 *        3. /proc/<pid>/stat 的启动时间与凭证一致（pid 被复用则放弃）；
 *        4. 进程命令行确实指向本工程的 electron dist。
 *      没有凭证的工程内实例（旧版本残留、手工启动、别的会话）只告警、不杀。
 *
 * 逃生开关（默认安全）：
 *   node scripts/kill-dev-electron.mjs --all        无差别清理本工程全部 Electron 实例
 *   FOCUSANY_DEV_KILL_ALL=1 ...                     同上（给 make / npm script 透传用）
 *   node scripts/kill-dev-electron.mjs --dry-run    只打印判定结果，不动任何进程
 *
 * 用法: node scripts/kill-dev-electron.mjs
 *       （由 Makefile 的 dev / dev-seed 目标，以及 dev:mac / dev:mac:pre 在启动前调用）
 */

import path from 'node:path'
import { killOwnedInstances, resolveOwner, stopOwnedVite } from './lib/dev-instance.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const argv = process.argv.slice(2)
const ALL = argv.includes('--all') || process.env.FOCUSANY_DEV_KILL_ALL === '1'
const DRY_RUN = argv.includes('--dry-run')
const VITE = argv.includes('--vite')

function main() {
    const { owner, key } = resolveOwner()
    const who = key ? `${owner}（来自 ${key}）` : `${owner}（未设置 FOCUSANY_DEV_OWNER / OPENCODE_SESSION_ID）`
    console.log(`[kill-dev] owner=${who}${ALL ? ' --all 无差别清理' : ''}${DRY_RUN ? ' --dry-run' : ''}`)
    if (ALL && !DRY_RUN) {
        console.warn('[kill-dev] ⚠️ --all：本工程所有 Electron 实例都会被结束（含其它会话正在使用的实例）')
    }
    killOwnedInstances({ root: ROOT, all: ALL, dryRun: DRY_RUN })
    if (VITE) stopOwnedVite({ root: ROOT, dryRun: DRY_RUN })
}

main()
