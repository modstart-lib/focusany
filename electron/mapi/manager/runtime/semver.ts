/**
 * 极简版本号与范围解析（不依赖 semver 包）。
 * 支持：`*` / `x` / 精确 `1.2.3` / 部分版本 `1.2` / `^1.2.3` / `~1.2.3` /
 * `>=1.2` `<2` `<=` `>` `=`，多个条件用空格分隔表示「且」。
 */

const isNumeric = (value: string) => /^\d+$/.test(value)

/** 解析 1~3 段数字版本；非法返回 null（预发布、非数字一律不接受） */
export const parseVersion = (version: string): number[] | null => {
    if (!version) return null
    const parts = String(version).trim().replace(/^v/i, '').split('.')
    if (parts.length < 1 || parts.length > 3) return null
    const nums: number[] = []
    for (const part of parts) {
        if (!isNumeric(part)) return null
        nums.push(parseInt(part, 10))
    }
    while (nums.length < 3) nums.push(0)
    return nums
}

export const compareVersion = (a: string, b: string): number => {
    const av = parseVersion(a)
    const bv = parseVersion(b)
    if (!av || !bv) return 0
    for (let i = 0; i < 3; i++) {
        if (av[i] !== bv[i]) return av[i] > bv[i] ? 1 : -1
    }
    return 0
}

type Comparator = {
    test: (version: number[]) => boolean
    /** 该条件允许的最高版本（不含），用于生成新版本候选，不需要时可忽略 */
}

const cmp = (a: number[], b: number[]) => {
    for (let i = 0; i < 3; i++) {
        if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1
    }
    return 0
}

/** 解析单段版本占位（`1.x` / `1.2.x`），返回 [{value, wild} ...] */
const parseLoose = (text: string): { value: number; wild: boolean }[] | null => {
    const parts = String(text).trim().replace(/^v/i, '').split('.')
    if (parts.length > 3) return null
    const out: { value: number; wild: boolean }[] = []
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i]
        if (part === 'x' || part === 'X' || part === '*' || part === '') {
            out.push({ value: 0, wild: true })
            continue
        }
        if (!isNumeric(part)) return null
        out.push({ value: parseInt(part, 10), wild: false })
    }
    while (out.length < 3) out.push({ value: 0, wild: true })
    return out
}

const upperOfPartial = (loose: { value: number; wild: boolean }[]): number[] => {
    // 第一个通配位置的前一位 +1，其余归零
    const upper = [loose[0].value, loose[1].value, loose[2].value]
    for (let i = 0; i < 3; i++) {
        if (loose[i].wild) {
            if (i === 0) return [Number.POSITIVE_INFINITY, 0, 0]
            upper[i - 1] = upper[i - 1] + 1
            for (let j = i; j < 3; j++) upper[j] = 0
            return upper
        }
    }
    return [upper[0] + 1, 0, 0]
}

const buildToken = (token: string): Comparator[] | null => {
    if (token === '*' || token === 'x' || token === 'X') {
        return [{ test: () => true }]
    }
    const m = /^(>=|<=|>|<|=|\^|~)?\s*(.+)$/.exec(token)
    if (!m) return null
    const op = m[1] || ''
    const loose = parseLoose(m[2])
    if (!loose) return null
    const low = [loose[0].value, loose[1].value, loose[2].value]
    const anyWild = loose.some((p) => p.wild)

    switch (op) {
        case '>=':
            return [{ test: (v) => cmp(v, low) >= 0 }]
        case '>':
            return [{ test: (v) => cmp(v, low) > 0 }]
        case '<=':
            return [{ test: (v) => cmp(v, low) <= 0 }]
        case '<':
            return [{ test: (v) => cmp(v, low) < 0 }]
        case '=':
        case '':
            if (!anyWild) {
                return [{ test: (v) => cmp(v, low) === 0 }]
            }
            {
                const upper = upperOfPartial(loose)
                return [{ test: (v) => cmp(v, low) >= 0 && cmp(v, upper) < 0 }]
            }
        case '^': {
            // ^1.2.3 → >=1.2.3 <2.0.0；^0.2.3 → >=0.2.3 <0.3.0；^0.0.3 → >=0.0.3 <0.0.4
            let upper = [low[0] + 1, 0, 0]
            if (low[0] === 0 && !loose[0].wild) {
                upper = loose[1].wild || low[1] === 0 ? [0, 0, low[2] + 1] : [0, low[1] + 1, 0]
                if (loose[1].wild) upper = [0, 0, low[2] + 1]
            }
            return [{ test: (v) => cmp(v, low) >= 0 && cmp(v, upper) < 0 }]
        }
        case '~': {
            let upper: number[]
            if (loose[0].wild) upper = [Number.POSITIVE_INFINITY, 0, 0]
            else if (loose[1].wild) upper = [low[0] + 1, 0, 0]
            else upper = [low[0], low[1] + 1, 0]
            return [{ test: (v) => cmp(v, low) >= 0 && cmp(v, upper) < 0 }]
        }
        default:
            return null
    }
}

export const parseRange = (range: string): Comparator[] => {
    const text = String(range ?? '').trim()
    if (!text) return [{ test: () => true }]
    const tokens = text.split(/\s+/).filter(Boolean)
    const out: Comparator[] = []
    for (const token of tokens) {
        // 允许 `>= 1.2` 这种被空格拆开的写法：合并运算符与版本
        if (/^(>=|<=|>|<|=|\^|~)$/.test(token)) {
            return []
        }
        const built = buildToken(token)
        if (!built) return []
        out.push(...built)
    }
    return out
}

export const isValidRange = (range: string): boolean => {
    const text = String(range ?? '').trim()
    if (!text) return true
    const tokens = text.split(/\s+/).filter(Boolean)
    if (tokens.length === 0) return true
    for (const token of tokens) {
        if (/^(>=|<=|>|<|=|\^|~)$/.test(token)) return false
        if (!buildToken(token)) return false
    }
    return true
}

export const satisfies = (version: string, range: string): boolean => {
    const parsed = parseVersion(version)
    if (!parsed) return false
    const comparators = parseRange(range)
    if (!comparators.length) {
        // 空表示条件非法；空字符串范围在上面的 parseRange 已放宽
        return String(range ?? '').trim() === '' ? true : false
    }
    return comparators.every((c) => c.test(parsed))
}

/** 从候选版本里挑满足范围的最高版本 */
export const maxSatisfying = (versions: string[], range: string): string | null => {
    let picked: string | null = null
    for (const version of versions) {
        if (!parseVersion(version)) continue
        if (!satisfies(version, range)) continue
        if (!picked || compareVersion(version, picked) > 0) picked = version
    }
    return picked
}

/** 版本范围里显式写出的最低版本（用于 registry 没有满足版本的提示） */
export const rangeHint = (range: string): string => String(range ?? '').trim() || '*'
