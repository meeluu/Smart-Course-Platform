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
const { localMode } = useAppMode()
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
const showStartup = computed(() => !platform.initialized)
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
    ? platform.cloudProject?.projectId ?? ''
    : store.current?.projectId ?? '',
)
const hasProject = computed(() => currentProjectValue.value !== '')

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

async function inspectMigration(): Promise<void> {
  const candidates = platform.detectLocalMigration()
  migrationVisible.value = candidates.length > 0
  if (platform.cloudProject === null && platform.cloudProjects.length > 0) {
    await platform.selectCloudProject(platform.cloudProjects[0].projectId)
  }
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
  () => platform.isAuthenticated,
  (authenticated) => {
    if (authenticated) void inspectMigration()
  },
)

/**
 * 刷新页面后恢复项目：
 * 会话恢复时 `isAuthenticated` 先于项目列表返回，只靠上面的 watcher 会读到空列表，
 * 结果登录着却显示「创建云端项目」。这里等列表就绪再补选第一个项目。
 */
watch(
  () => [
    platform.isAuthenticated,
    platform.isCloudSource,
    platform.cloudProjects.length,
    platform.cloudProject?.projectId ?? null,
  ] as const,
  ([authenticated, isCloud, count, currentProjectId]) => {
    if (!authenticated || !isCloud || count === 0 || currentProjectId !== null) return
    const first = platform.cloudProjects[0]
    if (first === undefined) return
    void platform.selectCloudProject(first.projectId)
  },
  { immediate: true },
)
</script>

<template>
  <a class="skip-link" href="#main">跳到主要内容</a>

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
          <div v-if="hasProject" class="project-switch">
            <span class="ps-dot" :class="{ local: !platform.isCloudSource }" aria-hidden="true"></span>
            <span class="sr-only">当前项目</span>
            <select :value="currentProjectValue" aria-label="切换当前项目" @change="selectProject">
              <option v-for="item in projectOptions" :key="item.value" :value="item.value">
                {{ item.label }}
              </option>
            </select>
          </div>
          <RouterLink v-else-if="platform.isAuthenticated" to="/" class="project-switch empty">
            还没有项目，去创建一个
          </RouterLink>
        </div>

        <div class="header-right">
          <RouterLink to="/account" class="account-btn">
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
      <div v-if="showStartup" class="startup" role="status">
        <span class="startup-dot" aria-hidden="true"></span>
        正在检查登录状态…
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
      <OnboardingGuide v-if="platform.isAuthenticated && route.path === '/'" />
      <RouterView />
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
  display: flex; align-items: center; gap: 10px;
  padding: 80px 0; justify-content: center;
  font-size: 14px; color: var(--ink-3);
}
.startup-dot {
  width: 8px; height: 8px; border-radius: 50%; background: var(--accent);
  animation: pulse 1.1s var(--ease) infinite;
}
@keyframes pulse { 0%,100% { opacity: .3; } 50% { opacity: 1; } }

main:focus { outline: none; }

@media (max-width: 900px) {
  .account-name { display: none; }
  .account-btn { padding-right: 8px; }
  .account-btn .tag { display: none; }
}
</style>
