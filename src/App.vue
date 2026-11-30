<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import LocalMigrationPanel from '@/components/LocalMigrationPanel.vue'
import OnboardingGuide from '@/components/OnboardingGuide.vue'
import LoginView from '@/views/LoginView.vue'
import { useAppMode } from '@/composables/useAppMode'
import { useScrollReveal } from '@/composables/useScrollReveal'
import { usePlatformStore } from '@/stores/platform'
import { useWorkbenchStore } from '@/stores/workbench'
import { failedPage, reloadFailedPage } from '@/router'

/**
 * 应用外壳
 * ----------------------------------------------------------------------------
 * 两行页头（品牌与账号 / 主导航），正文一页一件事。
 * 未登录时只渲染登录页：登录不再叠在工作台上面。
 * 本地模式仍然可用（不登录也能做本地项目），入口在登录页与账号页。
 */
const store = useWorkbenchStore()
const platform = usePlatformStore()
const route = useRoute()
const { localMode, continueLocally } = useAppMode()
useScrollReveal(route)

/**
 * 指针跟随光点
 * ----------------------------------------------------------------------------
 * 只在支持 hover 的精细指针上启用，坐标写进 CSS 变量，不触发 Vue 重渲染；
 * 每帧最多计算一次，元素不匹配就什么也不做。
 * 卡片不做倾斜：这一页以表单和密集操作为主，倾斜会干扰阅读（DESIGN.md）。
 */
let glowFrame = 0
let glowEvent: PointerEvent | null = null

function applyGlow(): void {
  glowFrame = 0
  const event = glowEvent
  if (event === null) return
  const target = event.target as Element | null

  const host = target?.closest?.('[data-glow]')
  if (!(host instanceof HTMLElement)) return
  const rect = host.getBoundingClientRect()
  host.style.setProperty('--mx', `${Math.round(event.clientX - rect.left)}px`)
  host.style.setProperty('--my', `${Math.round(event.clientY - rect.top)}px`)
}

function onPointerMove(event: PointerEvent): void {
  glowEvent = event
  if (glowFrame === 0) glowFrame = window.requestAnimationFrame(applyGlow)
}

onMounted(() => {
  // 老浏览器与测试环境可能没有 matchMedia：没有就当作「不支持」，直接不启用
  if (typeof window.matchMedia !== 'function') return
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)')
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  if (!fine.matches || reduce.matches) return
  document.addEventListener('pointermove', onPointerMove, { passive: true })
})

onBeforeUnmount(() => {
  document.removeEventListener('pointermove', onPointerMove)
  window.cancelAnimationFrame(glowFrame)
})

const migrationVisible = ref(false)
const migrationBusy = ref(false)
const migrationErrorText = computed(() => platform.migrationError?.message ?? '')

const PRIMARY_NAV = [
  { path: '/', label: '总览' },
  { path: '/plan', label: '计划' },
  { path: '/records', label: '记录' },
  { path: '/materials', label: '资料' },
  { path: '/advisor', label: '顾问' },
]
const SECONDARY_NAV = [
  { path: '/map', label: '项目地图' },
  { path: '/papers', label: '论文推荐' },
]

const showLogin = computed(
  () => platform.initialized && !platform.isAuthenticated && !localMode.value,
)
const showStartup = computed(() => !platform.initialized && !localMode.value)
const retryingProject = ref(false)
const showProjectStatus = computed(() =>
  route.path !== '/account' && platform.isCloudSource && platform.cloudProject === null &&
  (platform.projectsStatus === 'loading' || platform.projectsStatus === 'error' ||
    platform.cloudProjects.length > 0),
)
const projectReadError = computed(() => platform.projectsStatus === 'error'
  ? platform.projectsError?.message ?? '项目列表暂时无法读取。'
  : platform.cloudError?.message ?? '',
)

async function retryProject(): Promise<void> {
  if (retryingProject.value) return
  retryingProject.value = true
  try {
    if (platform.projectsStatus === 'error') {
      const loaded = await platform.refreshCloudProjects()
      if (!loaded.ok) return
    }
    if (!platform.isCloudSource) return
    const projects = platform.cloudProjects
    const selectedId = platform.cloudSync?.projectId
    const target = projects.find((item) => item.projectId === selectedId) ?? projects[0]
    if (target !== undefined) await platform.selectCloudProject(target.projectId)
  } finally {
    retryingProject.value = false
  }
}

function focusMain(): void {
  document.getElementById('main')?.focus()
}
const accountName = computed(() => (platform.isAuthenticated ? platform.displayName : '本地模式'))
const accountInitial = computed(() => accountName.value.slice(0, 1))

/** 项目切换器只在当前来源下工作；换来源在账号页 */
const projectOptions = computed(() =>
  platform.isCloudSource
    ? platform.cloudProjects.map((item) => ({ value: item.projectId, label: item.name }))
    : platform.localProjects.map((item) => ({ value: item.projectId, label: item.name })),
)
const currentProjectValue = computed(() =>
  platform.isCloudSource
    ? platform.cloudProject?.projectId ?? platform.cloudSync?.projectId ?? projectOptions.value[0]?.value ?? ''
    : store.current?.projectId ?? '',
)
const hasProjectOptions = computed(() => projectOptions.value.length > 0)
const currentProjectLabel = computed(() =>
  projectOptions.value.find((item) => item.value === currentProjectValue.value)?.label
  ?? platform.cloudProject?.name ?? '选择项目',
)

function isActive(path: string): boolean {
  return route.path === path
}

async function selectProject(event: Event): Promise<void> {
  const value = (event.target as HTMLSelectElement).value
  if (value === '') return
  if (platform.isCloudSource) {
    await platform.selectCloudProject(value)
    return
  }
  store.selectProject(value)
}

function inspectMigration(): void {
  const candidates = platform.detectLocalMigration()
  migrationVisible.value = candidates.length > 0
}

async function migrate(projectId: string, retry = false): Promise<void> {
  migrationBusy.value = true
  const result = retry
    ? await platform.retryLocalMigration(projectId)
    : await platform.confirmLocalMigration(projectId)
  migrationBusy.value = false
  if (!result.ok) return
  migrationVisible.value = platform.migrationCandidates.some(
    (item) => item.status === 'pending-confirmation' || item.status === 'failed',
  )
  if (result.data.projectId !== '') await platform.selectCloudProject(result.data.projectId)
}

function useLocalProjects(): void {
  migrationVisible.value = false
  platform.useLocalSource()
}

onMounted(() => {
  void platform.initialize()
})

watch(
  () => [platform.isAuthenticated, platform.isCloudSource] as const,
  ([authenticated, isCloud]) => {
    if (authenticated && isCloud) inspectMigration()
    else migrationVisible.value = false
  },
)

watch(
  () => [platform.isCloudSource, platform.cloudProjects[0]?.projectId] as const,
  ([isCloud, first]) => {
    if (isCloud && first !== undefined && platform.cloudProject === null &&
      !platform.cloudLoading && !retryingProject.value) {
      void platform.selectCloudProject(first)
    }
  },
  { immediate: true },
)
</script>

<template>
  <a class="skip-link" href="#main" @click.prevent="focusMain">跳到主要内容</a>

  <LoginView v-if="showLogin" />

  <template v-else>
    <header class="app-header">
      <div class="app-header-in">
        <RouterLink to="/" class="brand" aria-label="回到总览">
          <span class="brand-mark" aria-hidden="true">数</span>
          <span class="brand-text">
            <b>智慧课程平台</b>
            <small>大数据分析实践</small>
          </span>
        </RouterLink>

        <div class="header-mid">
          <div v-if="hasProjectOptions" class="project-switch" :title="currentProjectLabel">
            <span class="ps-dot" :class="{ local: !platform.isCloudSource }" aria-hidden="true"></span>
            <span class="project-switch-label" aria-hidden="true">{{ currentProjectLabel }}</span>
            <select :value="currentProjectValue" aria-label="切换当前项目" @change="selectProject">
              <option v-for="item in projectOptions" :key="item.value" :value="item.value">
                {{ item.label }}
              </option>
            </select>
          </div>
          <RouterLink v-else-if="platform.isAuthenticated && platform.projectsStatus === 'ready' && platform.isCloudSource" to="/" class="project-switch empty">
            还没有项目，去创建一个
          </RouterLink>
        </div>

        <div class="header-right">
          <RouterLink to="/account" class="account-btn" :aria-label="'账号与数据，' + accountName">
            <span class="account-avatar" aria-hidden="true">{{ accountInitial }}</span>
            <span class="account-name">{{ accountName }}</span>
            <span v-if="platform.isAuthenticated" class="tag" :class="platform.isCloudSource ? 'accent' : ''">
              {{ platform.isCloudSource ? '云端' : '本地' }}
            </span>
          </RouterLink>
        </div>
      </div>
    </header>

    <nav class="app-nav" aria-label="主导航">
      <div class="app-nav-in">
        <RouterLink
          v-for="item in PRIMARY_NAV"
          :key="item.path"
          :to="item.path"
          :class="{ 'is-active': isActive(item.path) }"
        >
          {{ item.label }}
        </RouterLink>
        <span class="nav-spacer"></span>
        <div class="nav-secondary">
          <RouterLink
            v-for="item in SECONDARY_NAV"
            :key="item.path"
            :to="item.path"
            :class="{ 'is-active': isActive(item.path) }"
          >
            {{ item.label }}
          </RouterLink>
        </div>
      </div>
    </nav>

    <main id="main" class="page" tabindex="-1">
      <div v-if="showStartup" class="startup">
        <span role="status">正在检查登录状态…</span>
        <button class="btn" type="button" @click="continueLocally">不登录，用本地项目</button>
      </div>

      <LocalMigrationPanel
        v-if="platform.isAuthenticated && migrationVisible"
        :candidates="platform.migrationCandidates"
        :status="platform.migrationStatus"
        :error="migrationErrorText"
        :busy="migrationBusy"
        @confirm="migrate"
        @retry="(projectId) => migrate(projectId, true)"
        @dismiss="useLocalProjects"
      />
      <!-- 引导只挂在总览：进到其它页说明已经会用，不再重复打扰 -->
      <section v-if="!showStartup && failedPage" class="card" aria-label="页面读取失败">
        <div class="card-b">
          <p role="alert">页面资源暂时无法读取。已保存的项目内容可以重新打开。</p>
          <button class="btn" type="button" @click="reloadFailedPage">重新加载目标页面</button>
          <button v-if="route.matched.length" class="btn" type="button" @click="failedPage = null">留在当前页面</button>
        </div>
      </section>
      <div v-if="!showStartup && showProjectStatus" class="card">
        <div class="card-b">
          <p v-if="retryingProject || platform.cloudLoading || platform.projectsStatus === 'loading' || !projectReadError" role="status">
            正在读取云端项目…
          </p>
          <template v-else>
            <p role="alert">云端项目暂时无法读取。{{ projectReadError }}</p>
            <button class="btn" type="button" @click="retryProject">重试读取项目</button>
          </template>
        </div>
      </div>
      <RouterView v-else-if="!showStartup" />
      <OnboardingGuide v-if="!showStartup && !showProjectStatus && !failedPage && route.path === '/'" />
    </main>
  </template>

  <div class="toast" :class="{ show: store.toastVisible }" role="status" aria-live="polite">
    {{ store.toastText }}
  </div>
</template>

<style scoped>
.brand { color: inherit; }
.brand:hover .brand-text b { color: var(--accent); }
.project-switch.empty {
  font-size: 13px; color: var(--ink-3);
  padding: 6px 14px;
}
.account-name { max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.startup {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
  padding: 80px 0; justify-content: center;
  font-size: 14px; color: var(--ink-3);
}

main:focus { outline: none; }

@media (max-width: 900px) {
  .account-name { display: none; }
  .account-btn { padding-right: 8px; }
  .account-btn .tag { display: none; }
}
</style>
