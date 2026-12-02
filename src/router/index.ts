import { shallowRef } from 'vue'
import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import OverviewView from '@/views/OverviewView.vue'
import PlanView from '@/views/PlanView.vue'
import RecordsView from '@/views/RecordsView.vue'
import MaterialsView from '@/views/MaterialsView.vue'
import AdvisorView from '@/views/AdvisorView.vue'
import ProjectMapView from '@/views/ProjectMapView.vue'
import PapersView from '@/views/PapersView.vue'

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
  // 工作台导航随入口一起加载，首次切页无需下载新的脚本。
  { path: '/', name: 'workbench', component: OverviewView },
  { path: '/plan', name: 'plan', component: PlanView },
  { path: '/records', name: 'records', component: RecordsView },
  { path: '/materials', name: 'materials', component: MaterialsView },
  { path: '/advisor', name: 'advisor', component: AdvisorView },
  { path: '/map', name: 'map', component: ProjectMapView },
  { path: '/papers', name: 'papers', component: PapersView },
  { path: '/account', name: 'account', component: loadPage(() => import('@/views/AccountView.vue')) },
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
