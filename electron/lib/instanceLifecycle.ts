/**
 * instance-lifecycle —「实例生命周期记录」
 *
 * 目的：这台机器上的 FocusAny 实例被外部静默杀掉已多次发生（无 OOM、无崩溃日志、
 * 无退出记录），事后只能靠猜。本模块把「启动 / 退出 / 收到信号 / 心跳」写成结构化
 * 记录（jsonl），并在下次启动时判定「上次实例是不是被 SIGKILL 了」。
 *
 * 信号处理（重要）：只做观测、不改退出行为。收到 SIGHUP/SIGINT/SIGTERM 后
 *   1. 先写 signal 记录；
 *   2. 走 Electron 原有的优雅退出（app.quit() → before-quit → will-quit：devClaim 移除、
 *      窗口状态落盘、kvdb 刷盘照旧），exit 记录里标 graceful:true；
 *   3. 只有 SIGNAL_EXIT_GRACE_MS 内仍未退出（清理卡住 / 被别的钩子拦住）才按 128+sn
 *      强制退出，exit 记录里标 graceful:false + forced:true。
 *   因此 SIGTERM 的退出码可能是 0（优雅退出），不再强行改写成 143。
 *
 * 落盘位置（不进主日志，避免污染 log_YYYYMMDD.log）：
 *   <dataRoot>/logs/instance-lifecycle-YYYYMMDD.jsonl   逐条事件（按天 + 按大小滚动）
 *   <dataRoot>/logs/instance-state.json                 单实例状态 / 心跳（每次覆盖，mtime 即心跳）
 *
 * 开机成本：一次小文件读取 + 一次 append（同步写，保证 SIGKILL 前已落盘）。
 * 运行成本：每 30s 一次 append + 一次小文件覆盖（心跳），总量按天/按大小上限滚动并清理。
 *
 * 隐私：只记录进程/环境元信息（pid、argv、父进程命令行、版本、平台），不写任何用户数据内容。
 */
import { execSync } from 'node:child_process'
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import date from 'date-and-time'

export type LifecycleEvent = 'start' | 'exit' | 'signal' | 'heartbeat' | 'suspected-kill'

/** 心跳间隔：30s（任务要求，且足以把 SIGKILL 时间定位到半分钟内） */
const HEARTBEAT_MS = 30_000
/** 单个 jsonl 文件上限，超过即滚动（心跳约 200B/条，2MB ≈ 上万条，够一天用的量级冗余） */
const FILE_MAX_BYTES = 2 * 1024 * 1024
/** 保留天数与文件数上限，双重兜底日志总量 */
const KEEP_DAYS = 14
const KEEP_FILES = 20
/** 记录 SIGTERM/SIGINT/SIGHUP 后最多等这么久，仍未退出则按信号语义强制退出 */
const SIGNAL_EXIT_GRACE_MS = 3_000

const SIGNAL_NUM: Record<string, number> = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 }

type PrevState = {
    pid: number
    startedAt: string
    lastHeartbeatAt: string
    exited: boolean
}

type LifecycleState = {
    pid: number
    startedAt: string
    lastHeartbeatAt: string
    /** 正常退出后置 true；进程被 SIGKILL / 崩溃时永远是 false —— 下次启动据此判定 */
    exited: boolean
    exitReason?: string
    signal?: string
}

let cachedVersion: string | null = null

const appVersion = (): string => {
    if (cachedVersion !== null) return cachedVersion
    try {
        // 优先读工程/安装包的 package.json：dev 下 electron 启动的 app.getVersion() 可能返回 Electron 版本号
        const appRoot = process.env['APP_ROOT'] || app.getAppPath()
        const pkg = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'))
        cachedVersion = String(pkg.version || '')
    } catch {
        cachedVersion = ''
    }
    if (!cachedVersion) {
        try {
            cachedVersion = app.getVersion()
        } catch {
            cachedVersion = ''
        }
    }
    return cachedVersion
}

const nowIso = () => new Date().toISOString()
const dayKey = () => date.format(new Date(), 'YYYYMMDD')
const timeKey = () => date.format(new Date(), 'HHmmss')

/** 父进程命令行：用来判断「是谁起的、谁发的信号」（截断，避免超长命令行把日志撑大） */
const parentCommandLine = (ppid: number): string => {
    const cmd = parentCommandLineRaw(ppid)
    return cmd.length > 600 ? cmd.slice(0, 600) + '…' : cmd
}

const parentCommandLineRaw = (ppid: number): string => {
    try {
        if (process.platform === 'linux') {
            const raw = fs.readFileSync(`/proc/${ppid}/cmdline`)
            const cmd = raw.toString('utf8').split('\0').filter(Boolean).join(' ')
            if (cmd) return cmd
            return fs.readFileSync(`/proc/${ppid}/comm`, 'utf8').trim()
        }
        if (process.platform === 'win32') {
            return String(execSync(`wmic process where processid=${ppid} get commandline /value`, { timeout: 2000 }))
                .replace(/\s+/g, ' ')
                .replace(/^.*CommandLine=/, '')
                .trim()
        }
        return String(execSync(`ps -o command= -p ${ppid}`, { timeout: 2000 })).trim()
    } catch {
        return ''
    }
}

const isAlive = (pid: number): boolean => {
    try {
        process.kill(pid, 0)
        return true
    } catch (e: any) {
        return e?.code === 'EPERM'
    }
}

class LifecycleRecorder {
    private dir = ''
    private file = ''
    private inited = false
    private exited = false
    private quitReason = ''
    private lastSignal = ''
    private heartbeatTimer: NodeJS.Timeout | null = null
    /** 信号触发的优雅退出兜底定时器（超时才强制退出） */
    private graceTimer: NodeJS.Timeout | null = null
    /** 由哪个信号触发了退出（用于把 exit 记录的 trigger 写清楚） */
    private quittingBySignal = ''
    private signalHandlers: Partial<Record<NodeJS.Signals, () => void>> = {}
    /** 只有拿到单实例锁的实例才拥有 instance-state.json（心跳/退出状态） */
    private ownsState = false
    private startedAt = nowIso()
    private prev: PrevState | null = null

    private logDir(dataRoot: string) {
        return path.join(dataRoot, 'logs')
    }

    private stateFile() {
        return path.join(this.dir, 'instance-state.json')
    }

    /** 当天文件；超过上限滚动成 instance-lifecycle-YYYYMMDD-HHmmss.jsonl 后重开 */
    private currentFile() {
        const base = path.join(this.dir, `instance-lifecycle-${dayKey()}.jsonl`)
        try {
            const st = fs.statSync(base)
            if (st.size > FILE_MAX_BYTES) {
                fs.renameSync(base, path.join(this.dir, `instance-lifecycle-${dayKey()}-${timeKey()}.jsonl`))
            }
        } catch {
            // 不存在即首次写入
        }
        this.file = base
        return base
    }

    private append(records: Record<string, unknown>[]) {
        if (!this.dir || !records.length) return
        try {
            fs.mkdirSync(this.dir, { recursive: true })
            const lines = records.map((r) => JSON.stringify(r)).join('\n') + '\n'
            fs.appendFileSync(this.currentFile(), lines, 'utf8')
        } catch {
            // 记录失败绝不影响应用启动/退出
        }
    }

    private record(event: LifecycleEvent, extra: Record<string, unknown> = {}) {
        this.append([
            {
                event,
                ts: nowIso(),
                pid: process.pid,
                ppid: process.ppid,
                startedAt: this.startedAt,
                ...extra,
            },
        ])
    }

    private writeState(state: LifecycleState) {
        try {
            const file = this.stateFile()
            const tmp = `${file}.tmp`
            fs.writeFileSync(tmp, JSON.stringify(state), 'utf8')
            fs.renameSync(tmp, file)
        } catch {
            // ignore
        }
    }

    private readPrev(): PrevState | null {
        try {
            const raw = fs.readFileSync(this.stateFile(), 'utf8')
            const data = JSON.parse(raw) as Partial<LifecycleState>
            if (!data || typeof data.pid !== 'number') return null
            return {
                pid: data.pid,
                startedAt: data.startedAt || '',
                lastHeartbeatAt: data.lastHeartbeatAt || '',
                exited: data.exited === true,
            }
        } catch {
            return null
        }
    }

    /** 清理过旧 / 过多的历史文件，保证日志总量有上限 */
    private cleanOldFiles() {
        try {
            const files = fs
                .readdirSync(this.dir)
                .filter((f) => /^instance-lifecycle-.*\.jsonl$/.test(f))
                .map((f) => {
                    const p = path.join(this.dir, f)
                    let mtime = 0
                    try {
                        mtime = fs.statSync(p).mtimeMs
                    } catch {}
                    return { p, mtime }
                })
                .sort((a, b) => b.mtime - a.mtime)
            const expired = Date.now() - KEEP_DAYS * 24 * 3600 * 1000
            files.forEach((f, index) => {
                if (index >= KEEP_FILES || f.mtime < expired) {
                    try {
                        fs.unlinkSync(f.p)
                    } catch {}
                }
            })
        } catch {
            // ignore
        }
    }

    /**
     * 初始化：必须尽早调用（拿到 dataRoot 立刻调用，早于单实例锁）。
     * 只做「读上次状态 + 挂信号钩子」，真正落 start 记录在 recordStart()。
     */
    init(dataRoot: string) {
        if (this.inited) return
        this.inited = true
        this.dir = this.logDir(dataRoot)
        this.prev = this.readPrev()
        this.armSignals()
        this.scheduleSignalRearm()
        process.on('exit', (code) => {
            if (this.exited) return
            // 走到这里说明没经过 will-quit（崩溃 / 直接 process.exit），不算优雅退出
            this.finish(this.lastSignal ? `signal:${this.lastSignal}` : 'process-exit', { code }, false)
        })
        this.cleanOldFiles()
    }

    /**
     * 重新挂一次信号钩子。
     *
     * 为什么需要「重挂」：Chromium 在启动过程中会用 sigaction 接管 SIGHUP/SIGINT/SIGTERM
     * （交给它的 ShutdownDetector 做优雅退出），时机晚于主进程 JS 求值，因此只在模块顶层
     * 注册一次 `process.on(sig)` 是收不到信号的（实测 Electron 45：信号直接走优雅退出）。
     * 先 remove 再 on 会让 libuv 重新 sigaction，从而重新拿到这三个信号。
     */
    private armSignals() {
        for (const sig of Object.keys(SIGNAL_NUM)) {
            const name = sig as NodeJS.Signals
            if (this.signalHandlers[name]) {
                process.removeListener(name, this.signalHandlers[name]!)
            }
            const handler = () => {
                this.recordSignal(sig)
            }
            this.signalHandlers[name] = handler
            process.on(name, handler)
        }
    }

    private scheduleSignalRearm() {
        const arms = [0, 1000, 3000, 10000]
        for (const delay of arms) {
            const timer = setTimeout(() => this.armSignals(), delay)
            timer.unref?.()
        }
    }

    private recordSignal(sig: string) {
        if (this.exited) return
        const repeat = !!this.lastSignal
        this.lastSignal = sig
        this.record('signal', {
            signal: sig,
            signalNumber: SIGNAL_NUM[sig],
            ppid: process.ppid,
            parentCommandLine: parentCommandLine(process.ppid),
            argv: process.argv.slice(1),
            repeat: repeat || undefined,
        })
        // 已经在按信号退出了：只补一条记录，不重复触发退出流程
        if (repeat) return

        this.quittingBySignal = sig
        this.markQuit(`signal:${sig}`)
        if (this.ownsState) {
            // 退出进行中：正常退出由 finish() 落 exited:true；若被卡住由 forceExit() 兜底
            this.writeState({
                pid: process.pid,
                startedAt: this.startedAt,
                lastHeartbeatAt: nowIso(),
                exited: false,
                signal: sig,
            })
        }

        // 保持 Electron 原有的信号语义：走优雅退出，让 before-quit / will-quit 照常执行
        // （devClaim 移除、窗口状态落盘、kvdb 刷盘都在那条路径上）。
        if (!app.isReady()) {
            // 还没 ready 时没有可清理的窗口/数据库，直接按信号语义退出
            this.forceExit(sig, 'app-not-ready')
            return
        }
        try {
            // 打包模式下 before-quit 会被 preventDefault 拦住（等待托盘/菜单主动退出），
            // 信号触发的退出必须真正退出，等价于托盘「退出」那条路径。
            ;(app as any).forceQuit = true
            app.quit()
        } catch {
            this.forceExit(sig, 'app-quit-error')
            return
        }
        // 兜底：优雅退出没在 GRACE 内完成（清理卡住 / 被别的钩子拦住），按信号语义强制退出
        this.graceTimer = setTimeout(() => {
            this.forceExit(sig, 'grace-timeout')
        }, SIGNAL_EXIT_GRACE_MS)
    }

    /** 兜底强制退出：记录 forced:true 后按 128+sn 退出（不改信号语义） */
    private forceExit(sig: string, why: string) {
        if (this.exited) return
        this.exited = true
        if (this.graceTimer) {
            clearTimeout(this.graceTimer)
            this.graceTimer = null
        }
        this.record('exit', {
            reason: `signal:${sig}`,
            trigger: `signal:${sig}`,
            signal: sig,
            graceful: false,
            forced: true,
            forcedBy: why,
            uptimeSeconds: Math.round(process.uptime()),
        })
        if (this.ownsState) {
            this.writeState({
                pid: process.pid,
                startedAt: this.startedAt,
                lastHeartbeatAt: nowIso(),
                exited: true,
                exitReason: `signal:${sig}`,
                signal: sig,
            } as LifecycleState)
        }
        process.exit(128 + SIGNAL_NUM[sig])
    }

    /**
     * 单实例锁有了结果后调用：写 start 记录（含「上次实例疑似被 SIGKILL」判定）。
     */
    recordStart(opt: { singleInstanceLock: boolean; dataRoot: string; argv?: string[] }) {
        const prev = this.prev
        const previous: Record<string, unknown> | null = prev
            ? {
                  pid: prev.pid,
                  startedAt: prev.startedAt,
                  lastHeartbeatAt: prev.lastHeartbeatAt,
                  normalExit: prev.exited,
              }
            : null

        // 上次心跳之后没有正常退出记录，且该进程已不在 —— 判定为疑似被 SIGKILL
        let verdict = ''
        if (prev && !prev.exited) {
            if (prev.pid === process.pid) {
                verdict = 'pid-reused'
            } else if (isAlive(prev.pid)) {
                verdict = 'still-running'
            } else {
                verdict = 'suspected-sigkill'
            }
        }

        const base = {
            version: this.version(),
            electron: process.versions.electron,
            platform: process.platform,
            arch: process.arch,
            nodeVersion: process.versions.node,
            singleInstanceLock: opt.singleInstanceLock,
            argv: opt.argv || process.argv.slice(1),
            cwd: process.cwd(),
            dataRoot: opt.dataRoot,
            parentCommandLine: parentCommandLine(process.ppid),
            previous,
            previousVerdict: verdict || (prev ? 'normal-exit' : 'no-record'),
        }

        const records: Record<string, unknown>[] = [
            { event: 'start', ts: nowIso(), pid: process.pid, ppid: process.ppid, startedAt: this.startedAt, ...base },
        ]
        if (verdict === 'suspected-sigkill') {
            records.push({
                event: 'suspected-kill',
                ts: nowIso(),
                pid: process.pid,
                ppid: process.ppid,
                startedAt: this.startedAt,
                // 「上次实例疑似被 SIGKILL（最后心跳 …，无退出记录）」
                verdict: 'suspected-sigkill',
                previousPid: prev!.pid,
                previousStartedAt: prev!.startedAt,
                lastHeartbeatAt: prev!.lastHeartbeatAt,
                gapSeconds: Math.max(
                    0,
                    Math.round((Date.now() - Date.parse(prev!.lastHeartbeatAt || this.startedAt)) / 1000),
                ),
                version: base.version,
                platform: base.platform,
            })
        }
        this.append(records)

        // 只有拿到单实例锁的实例才拥有「当前实例状态」：第二个实例若覆盖状态文件，
        // 会破坏正在运行实例的心跳判定。
        if (opt.singleInstanceLock) {
            this.ownsState = true
            this.writeState({
                pid: process.pid,
                startedAt: this.startedAt,
                lastHeartbeatAt: nowIso(),
                exited: false,
            })
            this.startHeartbeat()
        }
        return { verdict, previous }
    }

    private version() {
        return appVersion()
    }

    private startHeartbeat() {
        if (this.heartbeatTimer) return
        this.heartbeatTimer = setInterval(() => {
            const at = nowIso()
            this.writeState({
                pid: process.pid,
                startedAt: this.startedAt,
                lastHeartbeatAt: at,
                exited: false,
            })
            this.record('heartbeat', { at, uptimeSeconds: Math.round(process.uptime()) })
        }, HEARTBEAT_MS)
        this.heartbeatTimer.unref?.()
    }

    /** 标记退出原因（由 tray / IPC / window-all-closed 等入口调用，越早越准） */
    markQuit(reason: string) {
        if (!this.quitReason) this.quitReason = reason
    }

    /**
     * 正常退出记录（will-quit 时调用；process.on('exit') 兜底）。
     *
     * `graceful:true` 表示退出确实走了 Electron 的优雅路径（before-quit → will-quit，
     * devClaim 移除、窗口状态落盘、kvdb 刷盘都跑过）；进程崩溃 / 超时强制退出时为 false。
     */
    finish(reason?: string, extra: Record<string, unknown> = {}, graceful = true) {
        if (!this.dir) return
        if (this.exited) return
        this.exited = true
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer)
            this.heartbeatTimer = null
        }
        // 已经进入优雅退出，兜底定时器不再需要（否则可能在清理收尾时把进程掐掉）
        if (this.graceTimer) {
            clearTimeout(this.graceTimer)
            this.graceTimer = null
        }
        const finalReason = reason || this.quitReason || 'unknown'
        this.record('exit', {
            reason: finalReason,
            trigger: this.quittingBySignal ? `signal:${this.quittingBySignal}` : finalReason,
            signal: this.lastSignal || undefined,
            graceful,
            uptimeSeconds: Math.round(process.uptime()),
            ...extra,
        })
        if (this.ownsState) {
            this.writeState({
                pid: process.pid,
                startedAt: this.startedAt,
                lastHeartbeatAt: nowIso(),
                exited: true,
                exitReason: finalReason,
                signal: this.lastSignal || undefined,
            } as LifecycleState)
        }
    }

    /** 供测试 / 诊断读取本次进程的记录文件路径 */
    filePath() {
        return this.file
    }

    /** 本次退出原因（主日志里记一行，便于按日志排查） */
    exitReason() {
        return this.quitReason || (this.lastSignal ? `signal:${this.lastSignal}` : 'unknown')
    }

    dirPath() {
        return this.dir
    }
}

export const InstanceLifecycle = new LifecycleRecorder()
