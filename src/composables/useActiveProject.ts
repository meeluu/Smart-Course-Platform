import { computed } from 'vue'
import { usePlatformStore } from '@/stores/platform'
import { useWorkbenchStore } from '@/stores/workbench'

/**
 * 当前项目：云端与本地两种来源的同一层投影
 * ----------------------------------------------------------------------------
 * 页面只关心「有没有项目、叫什么、目标是什么」，不关心数据来自哪个 store。
 * 切换来源由 platform store 负责，这里只读。
 */
export function useActiveProject() {
  const platform = usePlatformStore()
  const workbench = useWorkbenchStore()

  const isCloud = computed(() => platform.isCloudSource)
  const loading = computed(() => isCloud.value && platform.cloudLoading)
  const hasProject = computed(() =>
    isCloud.value ? platform.cloudProject !== null : workbench.current !== undefined,
  )
  const name = computed(() =>
    isCloud.value ? platform.cloudProject?.name ?? '' : workbench.current?.name ?? '',
  )
  const short = computed(() =>
    isCloud.value ? platform.cloudProject?.short ?? '' : workbench.current?.short ?? '',
  )
  const goal = computed(() =>
    isCloud.value
      ? platform.cloudProject?.profile.goal ?? ''
      : workbench.current?.profile.goal ?? '',
  )

  return { platform, workbench, isCloud, loading, hasProject, name, short, goal }
}
