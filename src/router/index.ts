import { shallowRef } from 'vue'
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

export const failedPage = shallowRef<string | null>(null)

class PageLoadError extends Error {}

function loadPage<T>(load: () => Promise<T>): () => Promise<T> {
  return () => load().catch((cause: unknown) => {
    throw new PageLoadError('页面资源加载失败', { cause })
  })
}

/**
 * 路由：一页一件事
 * ----------------------------------------------------------------------------
 *   /            总览（项目在哪、下一步做什么）
 *   /plan        计划（阶段、任务、AI 候选）
 *   /records     记录（进展、工作记录、更正历史）
 *   /materials   资料（项目基本信息、材料、要点确认）
 *   /advisor     顾问（AI 建议、提问、依据）
 *   /account     账号与数据（登录、来源切换、导出）
 *   /map         项目地图（沿用旧地址）
 *   /papers      论文推荐（沿用旧地址）
 *
 * 旧地址（#/map、#/papers、#/）全部保留；未知路径仍然回到总览。
 */
export const routes: RouteRecordRaw[] = [
  { path: '/', name: 'workbench', component: loadPage(() => import('@/views/OverviewView.vue')) },
  { path: '/plan', name: 'plan', component: loadPage(() => import('@/views/PlanView.vue')) },
  { path: '/records', name: 'records', component: loadPage(() => import('@/views/RecordsView.vue')) },
  { path: '/materials', name: 'materials', component: loadPage(() => import('@/views/MaterialsView.vue')) },
  { path: '/advisor', name: 'advisor', component: loadPage(() => import('@/views/AdvisorView.vue')) },
  { path: '/account', name: 'account', component: loadPage(() => import('@/views/AccountView.vue')) },
  { path: '/map', name: 'map', component: loadPage(() => import('@/views/ProjectMapView.vue')) },
  { path: '/papers', name: 'papers', component: loadPage(() => import('@/views/PapersView.vue')) },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior(to) {
    if (to.name === 'plan' && to.query.start === 'stage') return false
    return { top: 0 }
  },
})

let requestedPage = ''
router.beforeEach((to) => {
  requestedPage = to.fullPath
  failedPage.value = null
})
router.onError((error, to) => {
  if (to.fullPath === requestedPage && error instanceof PageLoadError) {
    failedPage.value = router.resolve(to.fullPath).href
  }
})

export function reloadFailedPage(): void {
  if (failedPage.value !== null) window.history.replaceState(window.history.state, '', failedPage.value)
  window.location.reload()
}
