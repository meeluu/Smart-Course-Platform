<script setup lang="ts">
import { computed, ref } from 'vue'
import AuthPanel from '@/components/AuthPanel.vue'
import CloudProjectWorkbench from '@/components/CloudProjectWorkbench.vue'
import { useAppMode } from '@/composables/useAppMode'
import { useActiveProject } from '@/composables/useActiveProject'
import { buildLocalProjectExport, serializeProjectExport } from '@/domain/projectExport'
import { usePlatformStore } from '@/stores/platform'
import { useWorkbenchStore } from '@/stores/workbench'

/**
 * 账号与数据
 * ----------------------------------------------------------------------------
 * 登录、注册、退出、云端与本地来源切换、带走项目 JSON、重置首次引导。
 * 这些原本分散在顶栏和两套工作台里，现在集中到一处，入口只有这一个。
 */
const platform = usePlatformStore()
const workbench = useWorkbenchStore()
const { localMode, continueLocally, requireLogin } = useAppMode()
const { isCloud, hasProject } = useActiveProject()

const authError = ref('')
const authBusy = computed(() => platform.authStatus === 'loading')
const accountName = computed(() => platform.displayName)

async function login(input: { account: string; password: string }): Promise<void> {
  authError.value = ''
  const result = await platform.login(input.account, input.password)
  if (!result.ok) authError.value = result.message || '登录没有完成，请稍后再试'
  else requireLogin()
}

async function register(input: {
  account: string
  displayName: string
  password: string
  inviteCode: string
}): Promise<void> {
  authError.value = ''
  const result = await platform.register(input)
  if (!result.ok) authError.value = result.message || '注册没有完成，请稍后再试'
  else requireLogin()
}

async function logout(): Promise<void> {
  authError.value = ''
  const result = await platform.logout()
  if (!result.ok) authError.value = result.message
}

async function useCloud(): Promise<void> {
  platform.useCloudSource()
  if (platform.cloudProject === null && platform.cloudProjects.length > 0) {
    await platform.selectCloudProject(platform.cloudProjects[0].projectId)
  }
}

function useLocal(): void {
  platform.useLocalSource()
  continueLocally()
}

/* ---------------------------------------------------------- 本地项目导出 */

const exportError = ref('')

function downloadLocalJson(): void {
  const current = workbench.current
  if (current === undefined) return
  exportError.value = ''
  try {
    const text = serializeProjectExport(
      buildLocalProjectExport({ project: current, exportedAt: new Date().toISOString() }),
    )
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${(current.short || current.name).replace(/[\\/:*?"<>|]+/g, '-')}-项目导出.json`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    workbench.toast('项目已导出为 JSON，可以在浏览器的下载列表里找到')
  } catch {
    exportError.value = '导出没有完成，请稍后再试；当前页面内容不受影响。'
  }
}

/* -------------------------------------------------------------- 引导重置 */

const onboardingReset = ref(false)

function resetOnboarding(): void {
  try {
    window.localStorage.removeItem('scp.onboarding.v5.dismissed')
  } catch {
    // 隐私模式下删不掉：不影响其它操作
  }
  onboardingReset.value = true
}
</script>

<template>
  <header class="page-head">
    <div class="page-head-main">
      <h1>账号与数据</h1>
      <p>账号决定项目存在哪里：云端换设备能接上，本地只在这台电脑的浏览器里。</p>
    </div>
  </header>

  <!-- 1. 账号：全宽主卡，状态与动作在同一层 -->
  <section class="card">
    <div class="card-h">
      账号
      <span class="spacer"></span>
      <span class="tag" :class="platform.isAuthenticated ? 'accent' : ''">
        {{ platform.isAuthenticated ? '已登录' : '未登录' }}
      </span>
    </div>
    <div class="card-b account-body">
      <div class="account-main">
        <template v-if="platform.isAuthenticated">
          <p class="who-line">当前账号：<b>{{ accountName }}</b></p>
          <p class="hint">退出只清会话与云端状态，本地项目仍然保留在这台电脑上。</p>
          <div class="form-actions">
            <button class="btn danger" type="button" @click="logout">退出登录</button>
          </div>
        </template>
        <template v-else>
          <p v-if="platform.authStatus === 'error'" class="notice notice-warn">
            <span class="notice-text">暂时连不上账号服务，可以继续用本地项目；服务恢复后再登录。</span>
          </p>
          <AuthPanel compact :busy="authBusy" :error="authError" @login="login" @register="register" />
        </template>
      </div>

      <aside class="account-side">
        <h3>登录之后</h3>
        <ul>
          <li>项目存到账号里，换电脑、换教室都能接着做。</li>
          <li>可以用真实论文检索和 AI 建议；本地项目这两项不可用。</li>
          <li>阶段、任务、工作记录跟着账号走，不会因为清理浏览器丢失。</li>
        </ul>
        <p class="hint">不登录也能用：本地项目只存在这台电脑的浏览器里。</p>
      </aside>
    </div>
  </section>

  <!-- 2. 数据来源与引导：两张同量级的卡并排 -->
  <div class="grid-2 account-grid">
    <section class="card">
      <div class="card-h">项目存在哪里</div>
      <div class="card-b">
        <div class="source-list">
          <button
            class="source-option"
            type="button"
            :aria-pressed="isCloud"
            :disabled="!platform.isAuthenticated"
            @click="useCloud"
          >
            <b>云端项目</b>
            <span v-if="platform.isAuthenticated">存到账号里，换设备登录能接着做；支持真实论文检索与 AI 建议。</span>
            <span v-else>需要先登录。</span>
            <em v-if="isCloud">当前使用</em>
          </button>
          <button
            class="source-option"
            type="button"
            :aria-pressed="!isCloud"
            @click="useLocal"
          >
            <b>本地项目</b>
            <span>只保存在这台电脑的浏览器里，不需要账号，换设备无法带走。</span>
            <em v-if="!isCloud">当前使用</em>
          </button>
        </div>
        <p v-if="localMode && !platform.isAuthenticated" class="hint">
          现在处于本地模式。想改用云端项目，在上面的「账号」里登录即可。
        </p>
      </div>
    </section>

    <section class="card">
      <div class="card-h">首次引导</div>
      <div class="card-b">
        <p class="hint">三步引导只在第一次进入总览时出现，关闭后不再打扰。</p>
        <ul class="onboarding-facts">
          <li>先建项目，再拆阶段与任务。</li>
          <li>每做完一步记一条工作记录。</li>
          <li>材料要点逐条确认后才作为依据。</li>
        </ul>
        <div class="form-actions">
          <button class="btn" type="button" @click="resetOnboarding">重置引导提示</button>
          <span v-if="onboardingReset" class="hint" role="status">已重置，回到总览即可看到。</span>
        </div>
      </div>
    </section>
  </div>

  <!-- 3. 带走我的项目：本地与云端各只渲染一个 -->
  <section v-if="!isCloud" class="card export-block">
    <div class="card-h">
      带走我的项目
      <span class="spacer"></span>
      <span class="tag">导出 JSON</span>
    </div>
    <div class="card-b">
      <p class="hint">
        导出一份只读快照，包含项目基本信息、阶段、任务、进展和工作记录；不含聊天记录与材料原文。
      </p>
      <div class="form-actions">
        <button class="btn primary" type="button" :disabled="!hasProject" @click="downloadLocalJson">
          下载本地项目 JSON
        </button>
      </div>
      <p v-if="exportError" class="field-error" role="alert">{{ exportError }}</p>
      <p v-if="!hasProject" class="hint">当前没有本地项目，先到总览创建。</p>
    </div>
  </section>

  <!-- 云端导出沿用组件内既有实现（提示、未加载列表、下载） -->
  <CloudProjectWorkbench v-if="isCloud && hasProject" section="account" />
</template>

<style scoped>
.account-body { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 0.85fr); gap: 40px; align-items: start; }
.account-main { min-width: 0; }
.account-main :deep(.auth-panel) { max-width: 100%; }
.account-side { align-self: stretch; display: flex; flex-direction: column; justify-content: center; gap: 2px; background: var(--surface-2); border-radius: var(--r-md); padding: 22px 24px; }
.account-side h3 { font-size: 14px; font-weight: 600; color: var(--ink); margin-bottom: 10px; }
.account-side ul { display: grid; gap: 9px; padding-left: 0; list-style: none; }
.account-side li { position: relative; padding-left: 16px; font-size: 13.5px; line-height: 1.7; color: var(--ink-2); }
.account-side li::before { content: ""; position: absolute; left: 0; top: 9px; width: 5px; height: 5px; border-radius: 50%; background: var(--accent-line); }
.account-side .hint { margin-top: 14px; }
.onboarding-facts { display: grid; gap: 8px; margin: 12px 0 4px; padding-left: 0; list-style: none; }
.onboarding-facts li { font-size: 13.5px; color: var(--ink-3); line-height: 1.7; padding-left: 14px; position: relative; }
.onboarding-facts li::before { content: ""; position: absolute; left: 0; top: 9px; width: 4px; height: 4px; border-radius: 50%; background: var(--ink-4); }
.who-line { font-size: 15px; color: var(--ink-2); }
/* 同一行的两张卡等高：卡片是 flex column，按钮用 margin-top:auto 贴底，
   高度由内容决定，不写固定高度。 */
.account-grid { align-items: stretch; }
.account-grid > .card { display: flex; flex-direction: column; }
.account-grid > .card > .card-b { flex: 1; display: flex; flex-direction: column; }
.account-grid > .card > .card-b > .form-actions { margin-top: auto; padding-top: var(--s4); }
/* 「项目存在哪里」的两张选项跟着卡片长高，底部不留下空洞 */
.account-grid > .card > .card-b > .source-list { flex: 1; }
.source-option { align-content: start; }
.source-option > span { flex: 1; }
.who-line b { color: var(--ink); }
.hint { margin-top: 8px; }
.source-list { display: grid; gap: 10px; }
.source-option {
  text-align: left;
  display: grid; gap: 4px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  padding: 14px 16px;
  transition: border-color var(--dur-1) var(--ease), background var(--dur-1) var(--ease);
}
.source-option:hover { border-color: var(--accent-line); background: var(--surface-2); }
.source-option[aria-pressed='true'] { border-color: var(--accent); background: var(--accent-soft); }
.source-option:disabled { opacity: .6; cursor: not-allowed; }
.source-option b { font-size: 14.5px; font-weight: 600; }
.source-option span { font-size: 13px; color: var(--ink-3); line-height: 1.6; }
.source-option em { font-style: normal; font-size: 12px; color: var(--accent); margin-top: 2px; }

@media (max-width: 900px) {
  .account-body { grid-template-columns: 1fr; gap: 24px; }
}
</style>
