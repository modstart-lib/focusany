import { ref } from 'vue'

/**
 * 系统设置里跨 tab 的少量共享状态。
 * 插件详情里发现缺运行环境时，要能直接切到「运行环境」页并定位到那个环境，
 * 所以当前 tab 与定位目标放在这里（页面内切换仍然直接改 systemTab）。
 */
export const systemTab = ref('setting')

/** 切到「运行环境」页后要滚动定位的环境名 */
export const runtimeFocusName = ref<string | null>(null)

export const goRuntime = (name?: string) => {
    runtimeFocusName.value = name || null
    systemTab.value = 'runtime'
}
