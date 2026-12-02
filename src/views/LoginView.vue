<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AuthPanel from '@/components/AuthPanel.vue'
import { useAppMode } from '@/composables/useAppMode'
import { usePlatformStore } from '@/stores/platform'

const platform = usePlatformStore()
const { continueLocally } = useAppMode()

const previewSteps = [
  {
    id: 'materials',
    label: '上传资料',
    context: '项目资料 · Markdown',
    title: '项目说明（README.md）',
    description: '导入智慧课程平台的项目说明，里面有项目目标、页面分工和材料确认流程。',
  },
  {
    id: 'review',
    label: '确认要点',
    context: '材料要点 · 项目目标',
    title: '核对 README.md 的原文',
    quote: '以项目当前状态为核心的课程项目推进平台。',
    description: '确认后，顾问可引用这条要点。',
  },
  {
    id: 'plan',
    label: '推进任务',
    context: '下一步 · 功能验收',
    title: '验收材料要点的批量确认',
    description: '完成标准是核对原文、批量确认，再刷新资料页检查确认状态是否保留。',
  },
]
const preview = ref(previewSteps[0]!)

const authError = ref('')
const busy = computed(() => platform.authStatus === 'loading')
const connectionError = computed(() =>
  platform.authStatus === 'error' ? platform.migrationError?.message ?? '' : '',
)
const initFailed = computed(() => platform.authStatus === 'error')

async function login(input: { account: string; password: string }): Promise<void> {
  authError.value = ''
  const result = await platform.login(input.account, input.password)
  if (!result.ok) authError.value = result.message || '登录没有完成，请稍后再试'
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
}

async function retry(): Promise<void> {
  authError.value = ''
  await platform.retryInitialize()
}

watch(connectionError, (value) => {
  if (value !== '' && authError.value === '') authError.value = value
})
</script>

<template>
  <div class="login">
    <header class="login-intro">
      <div class="login-brand">
        <span class="brand-mark" aria-hidden="true">数</span>
        <div>
          <b>智慧课程平台</b>
          <small>《大数据分析实践》</small>
        </div>
      </div>
      <h1>把课程项目<br />推到下一个阶段</h1>
      <p class="login-sub">整理项目材料，核对原文要点，安排下一步任务。</p>
    </header>

    <main id="main" class="login-main" tabindex="-1">
      <div class="login-form-wrap">
        <div v-if="initFailed" class="notice notice-warn login-notice" role="alert">
          <div class="notice-text">
            <b>暂时连不上账号服务。</b><br />
            {{ connectionError || '可以先不登录，用本地项目继续；账号服务恢复后再登录也能接上。' }}
          </div>
          <button class="btn sm" type="button" @click="retry">重试</button>
        </div>

        <AuthPanel :busy="busy" :error="authError" plain @login="login" @register="register" @mode-changed="authError = ''" />

        <div class="login-local">
          <button class="btn" type="button" @click="continueLocally">不登录，用本地项目</button>
          <p>本地项目只保存在这台电脑的浏览器里，不需要账号。</p>
        </div>
      </div>
    </main>

    <section class="login-preview" aria-labelledby="preview-title">
      <div class="preview-card">
        <header class="preview-head">
          <h2 id="preview-title"><span>《大数据分析实践》</span><span>智慧课程平台</span></h2>
          <small>操作示例</small>
        </header>
        <ol class="preview-steps" aria-label="示例项目操作步骤">
          <li v-for="(step, index) in previewSteps" :key="step.id">
            <button type="button" :aria-pressed="step.id === preview.id" aria-controls="preview-content" @click="preview = step">
              <span class="preview-node" aria-hidden="true">{{ index + 1 }}</span>
              {{ step.label }}
            </button>
          </li>
        </ol>
        <div id="preview-content" class="preview-content" aria-live="polite">
          <div :key="preview.id" class="preview-result">
            <p>{{ preview.context }}</p>
            <h3>{{ preview.title }}</h3>
            <blockquote v-if="preview.quote">{{ preview.quote }}</blockquote>
            <p>{{ preview.description }}</p>
          </div>
        </div>
      </div>
    </section>
    <footer class="login-foot">山东大学 · 大数据分析实践课程组</footer>
  </div>
</template>

<style scoped>
.login {
  --intro-padding: clamp(var(--s6), 5vw, 84px);
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr);
  grid-template-rows: 1fr auto auto 1fr;
  min-height: 100dvh;
  background: var(--surface);
}
.login::before {
  content: "";
  grid-area: 1 / 1 / -1 / 2;
  background: var(--bg);
  border-inline-end: 1px solid var(--line);
}
.login-intro,
.login-preview,
.login-foot {
  grid-column: 1;
  z-index: 0;
  padding-inline: var(--intro-padding);
}
.login-intro {
  grid-row: 2;
  padding-block: var(--s5) var(--s6);
  color: var(--ink);
}
.login-brand {
  display: flex;
  align-items: center;
  gap: var(--s3);
  margin-bottom: clamp(var(--s6), 4vw, var(--s8));
}
.login-brand b,
.login-brand small {
  display: block;
}
.login-brand small {
  color: var(--ink-3);
  font-size: var(--fs-label);
}
.login-intro h1 {
  font-size: clamp(38px, 4.2vw, 64px);
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: -.03em;
}
.login-sub {
  margin-top: var(--s4);
  color: var(--ink-2);
  font-size: var(--fs-card);
}
.login-preview { grid-row: 3; }
.preview-card {
  max-width: 620px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-float);
}
.preview-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--s2);
  padding: var(--s4) var(--s5);
}
.preview-head h2 {
  font-size: var(--fs-card);
  line-height: var(--lh-tight);
}
.preview-head h2 span { display: inline-block; }
.preview-head small {
  flex: none;
  color: var(--ink-3);
  font-size: var(--fs-label);
}
.preview-steps {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  list-style: none;
  padding-inline: var(--s3);
  border-bottom: 1px solid var(--line);
}
.preview-steps button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--s2);
  width: 100%;
  min-height: 44px;
  padding: var(--s2) var(--s1);
  border: 0;
  border-bottom: 3px solid transparent;
  background: transparent;
  color: var(--ink-2);
  font: inherit;
  font-size: var(--fs-list);
  cursor: pointer;
}
.preview-steps button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -3px;
}
.preview-steps button:hover,
.preview-steps button[aria-pressed="true"] {
  background: var(--surface-2);
  color: var(--accent-deep);
}
.preview-steps button[aria-pressed="true"] {
  background: var(--accent-soft);
  border-bottom-color: var(--accent);
  font-weight: 600;
}
.preview-node {
  display: grid;
  place-items: center;
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: var(--r-pill);
  background: var(--surface-3);
  font-size: var(--fs-label);
  font-weight: 600;
}
.preview-steps button[aria-pressed="true"] .preview-node {
  background: var(--accent);
  color: var(--on-accent);
}
.preview-content {
  min-height: 170px;
  padding: var(--s4) var(--s5) var(--s5);
}
.preview-result { animation: preview-in var(--dur-2) var(--ease); }
@keyframes preview-in {
  from { opacity: .6; transform: translateY(4px); }
  to { opacity: 1; transform: none; }
}
.preview-result p {
  color: var(--ink-2);
  font-size: var(--fs-list);
}
.preview-result p:first-child {
  color: var(--accent);
  font-size: var(--fs-hint);
}
.preview-result h3 {
  margin: var(--s1) 0;
  font-size: var(--fs-card);
  overflow-wrap: anywhere;
}
.preview-result blockquote {
  margin: var(--s2) 0;
  padding: var(--s2) var(--s3);
  border-inline-start: 1px solid var(--accent-line);
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: var(--fs-list);
}
.login-foot {
  grid-row: 4;
  align-self: end;
  padding-block: var(--s5);
  color: var(--ink-3);
  font-size: var(--fs-hint);
}

.login-main {
  grid-area: 1 / 2 / -1;
  display: grid;
  align-items: center;
  justify-items: center;
  padding: var(--s6) var(--intro-padding);
}
.login-form-wrap { width: min(100%, 420px); }
.login-form-wrap :deep(.auth-form input:not(:focus)) { border-color: var(--control-line); }
.login-notice { margin-bottom: var(--s5); }
.login-local {
  margin-top: var(--s5);
  padding-top: var(--s5);
  border-top: 1px solid var(--line);
}
.login-local p {
  margin-top: var(--s2);
  color: var(--ink-3);
  font-size: var(--fs-hint);
}

@media (max-width: 860px) {
  .login {
    --intro-padding: var(--s5);
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto auto 1fr;
  }
  .login::before {
    grid-area: 1 / 1;
    border-inline-end: 0;
    border-block-end: 1px solid var(--line);
  }
  .login-intro { grid-row: 1; padding-block: var(--s4) var(--s5); }
  .login-brand { margin-bottom: var(--s3); }
  .login-intro h1 {
    font-size: clamp(27px, 5vw, 38px);
    text-wrap: balance;
  }
  .login-intro h1 br { display: none; }
  .login-sub { margin-top: var(--s2); font-size: var(--fs-body); }
  .login-main { grid-area: 2 / 1; padding-block: var(--s5) var(--s6); }
  .login-preview,
  .login-foot { background: var(--bg); }
  .login-preview { padding-top: var(--s5); }
  .preview-card { margin-inline: auto; }
  .login-foot { color: var(--ink-3); align-self: stretch; text-align: center; }
}
@media (max-width: 420px) {
  .login { --intro-padding: var(--s4); }
  .preview-head,
  .preview-content { padding-inline: var(--s4); }
  .preview-steps { padding-inline: var(--s1); }
  .preview-steps button { gap: var(--s1); }
}
@media (prefers-reduced-motion: reduce) {
  .preview-result { animation: none; }
}
</style>
