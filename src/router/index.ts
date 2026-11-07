import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'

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
  { path: '/', name: 'workbench', component: () => import('@/views/OverviewView.vue') },
  { path: '/plan', name: 'plan', component: () => import('@/views/PlanView.vue') },
  { path: '/records', name: 'records', component: () => import('@/views/RecordsView.vue') },
  { path: '/materials', name: 'materials', component: () => import('@/views/MaterialsView.vue') },
  { path: '/advisor', name: 'advisor', component: () => import('@/views/AdvisorView.vue') },
  { path: '/account', name: 'account', component: () => import('@/views/AccountView.vue') },
  { path: '/map', name: 'map', component: () => import('@/views/ProjectMapView.vue') },
  { path: '/papers', name: 'papers', component: () => import('@/views/PapersView.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior() {
    return { top: 0 }
  },
})
