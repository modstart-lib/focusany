/**
 * build-preview.mjs — 构建前自动清理残留进程，防止端口/文件锁冲突。
 *
 * 用法: node scripts/build-preview.mjs
 *
 * 步骤:
 *   1. 只清理「本工具自己启动」的 electron / vite（依据归属凭证与 owner 环境变量，
 *      见 scripts/lib/dev-instance.mjs）；没有凭证的实例一律不动
 *      —— 旧版这里用 `pkill -9 -f focusany-pro/node_modules/electron`，会把同机
 *      其它会话正在使用的实例杀掉，这条路径已经收口
 *   2. 运行 prettier 格式化
 *   3. 运行 vite build
 */

import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {killOwnedInstances, stopOwnedVite} from './lib/dev-instance.mjs'

const ROOT = resolve(import.meta.dirname, '..')

function run(cmd, args, opts = {}) {
    const result = spawnSync(cmd, args, {
        cwd: ROOT,
        stdio: 'inherit',
        env: {...process.env, ...opts.env},
        timeout: opts.timeout || 300_000,
    })
    if (result.error) {
        console.error(`[buildPreview] 命令失败: ${cmd} ${args.join(' ')}`, result.error)
        process.exit(1)
    }
    if (result.status !== 0) {
        console.error(`[buildPreview] 命令退出码 ${result.status}: ${cmd} ${args.join(' ')}`)
        process.exit(result.status)
    }
}

// 1. 清理残留进程（只清自己的）
console.log('[buildPreview] 清理本工具自己的残留进程...')
killOwnedInstances({root: ROOT})
stopOwnedVite({root: ROOT})

console.log('[buildPreview] 进程清理完成')

// 2. 格式化
console.log('[buildPreview] 格式化代码...')
run('npx', ['prettier', '--write', '--log-level', 'warn', '"src/**/*.{ts,tsx,vue,js}"', '"electron/**/*.{ts,tsx,js}"'], {
    timeout: 120_000,
    shell: true,
})

console.log('[buildPreview] 执行 vite build...')
run('npx', ['vite', 'build'], {timeout: 900_000})
