import { ref, watch } from 'vue'

/**
 * 应用模式：登录门禁 / 本地模式
 * ----------------------------------------------------------------------------
 * 未登录时先给登录页，同时保留「不登录，直接用本地项目」这条既有能力：
 * 本地项目本来就存在浏览器里，不需要账号，硬挡在登录后面等于删掉这个能力。
 *
 * 选择结果写 localStorage，刷新后不再重复询问；登录成功后自动退出本地模式。
 * 这里只表达界面意图，不碰任何登录逻辑。
 */
const STORAGE_KEY = 'scp.mode.local'

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

const localMode = ref(readStored())

watch(localMode, (value) => {
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, '1')
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // 隐私模式下写不进去：本次会话仍然生效，不因此回弹
  }
})

export function useAppMode() {
  function continueLocally(): void {
    localMode.value = true
  }

  function requireLogin(): void {
    localMode.value = false
  }

  const cloudEnabled = import.meta.env.VITE_CLOUD_ENABLED !== 'false'
  return { cloudEnabled, localMode, continueLocally, requireLogin }
}
