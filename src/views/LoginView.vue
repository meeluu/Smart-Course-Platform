<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AuthPanel from '@/components/AuthPanel.vue'
import { useAppMode } from '@/composables/useAppMode'
import { usePlatformStore } from '@/stores/platform'

/**
 * 登录页
 * ----------------------------------------------------------------------------
 * 未登录时它是唯一的页面：不再把登录卡叠在工作台上面。
 * 仍然保留「不登录，用本地项目」这条既有能力（本地项目只在这台机器上）。
 *
 * 粒子只在这块深色面板里，26 个点、低透明度、慢速漂移：
 * 它只负责让首屏不至于是一块死色，不承载任何信息，也不进入主内容区。
 */
const platform = usePlatformStore()
const { continueLocally } = useAppMode()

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

/* ------------------------------------------------------------------ 粒子 */

const canvas = ref<HTMLCanvasElement | null>(null)
let frame = 0
let stop = false

interface Dot { x: number; y: number; vx: number; vy: number; r: number; a: number }

const DOTS = 26

function startParticles(): void {
  const element = canvas.value
  if (element === null) return
  const context = element.getContext('2d')
  if (context === null) return

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const dpr = Math.min(window.devicePixelRatio || 1, 2)

  const resize = (): void => {
    const rect = element.getBoundingClientRect()
    element.width = Math.max(1, Math.round(rect.width * dpr))
    element.height = Math.max(1, Math.round(rect.height * dpr))
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  resize()

  const width = (): number => element.width / dpr
  const height = (): number => element.height / dpr

  const dots: Dot[] = Array.from({ length: DOTS }, () => ({
    x: Math.random() * width(),
    y: Math.random() * height(),
    vx: (Math.random() - 0.5) * 0.14,
    vy: (Math.random() - 0.5) * 0.14,
    r: 0.8 + Math.random() * 1.6,
    a: 0.05 + Math.random() * 0.07,
  }))

  const paint = (): void => {
    context.clearRect(0, 0, width(), height())
    for (const dot of dots) {
      context.beginPath()
      context.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2)
      context.fillStyle = `rgba(255,255,255,${dot.a})`
      context.fill()
    }
  }

  const tick = (): void => {
    if (stop) return
    const w = width()
    const h = height()
    for (const dot of dots) {
      dot.x += dot.vx
      dot.y += dot.vy
      if (dot.x < -4) dot.x = w + 4
      if (dot.x > w + 4) dot.x = -4
      if (dot.y < -4) dot.y = h + 4
      if (dot.y > h + 4) dot.y = -4
    }
    paint()
    frame = window.requestAnimationFrame(tick)
  }

  paint()
  if (!reduce) frame = window.requestAnimationFrame(tick)

  const onVisibility = (): void => {
    if (document.hidden) {
      window.cancelAnimationFrame(frame)
      frame = 0
    } else if (!reduce && frame === 0) {
      frame = window.requestAnimationFrame(tick)
    }
  }
  const onResize = (): void => {
    resize()
    paint()
  }

  /* 视差：指针移动时粒子层慢半拍，制造深度；只改 transform，且只在桌面指针上启用 */
  let parallaxFrame = 0
  const onPointer = (event: PointerEvent): void => {
    if (reduce || event.pointerType !== 'mouse') return
    if (parallaxFrame !== 0) return
    parallaxFrame = window.requestAnimationFrame(() => {
      parallaxFrame = 0
      const dx = (event.clientX / window.innerWidth - 0.5) * 12
      const dy = (event.clientY / window.innerHeight - 0.5) * 12
      element.style.transform = `translate3d(${dx}px, ${dy}px, 0)`
    })
  }

  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('resize', onResize)
  window.addEventListener('pointermove', onPointer, { passive: true })
  cleanup = () => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('resize', onResize)
    window.removeEventListener('pointermove', onPointer)
    window.cancelAnimationFrame(frame)
    window.cancelAnimationFrame(parallaxFrame)
    frame = 0
    parallaxFrame = 0
  }
}

let cleanup: (() => void) | null = null

onMounted(() => {
  startParticles()
})

onBeforeUnmount(() => {
  stop = true
  cleanup?.()
})

watch(connectionError, (value) => {
  if (value !== '' && authError.value === '') authError.value = value
})
</script>

<template>
  <div class="login">
    <aside class="login-aside">
      <canvas ref="canvas" class="login-canvas" aria-hidden="true"></canvas>
      <div class="login-aside-in">
        <div class="login-brand">
          <span class="brand-mark">数</span>
          <div>
            <b>智慧课程平台</b>
            <small>《大数据分析实践》</small>
          </div>
        </div>
        <div class="login-pitch">
          <h1>把课程项目<br />推到下一个阶段</h1>
          <p class="login-sub">
            《大数据分析实践》课程项目工作台。阶段、任务、材料与建议放在一处，每次打开先看下一步。
          </p>
          <ul>
            <li>阶段拆成任务，每步都能做完、能留下记录</li>
            <li>材料要点逐条确认后才作为依据</li>
            <li>每次打开先看下一步，不用重新想起来</li>
          </ul>
        </div>
        <p class="login-foot">山东大学 · 大数据分析实践课程组</p>
      </div>
    </aside>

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
          <span>还没有账号，或只是想先试用？</span>
          <button class="btn" type="button" @click="continueLocally">不登录，用本地项目</button>
          <p>本地项目只保存在这台电脑的浏览器里，不需要账号。</p>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.login { display: grid; grid-template-columns: minmax(0, 46%) minmax(0, 1fr); min-height: 100dvh; background: var(--surface); }

.login-aside {
  position: relative; overflow: hidden;
  background: var(--accent-deep);
  color: var(--on-accent);
  display: flex; align-items: stretch;
}
.login-canvas {
  position: absolute; inset: -14px; width: calc(100% + 28px); height: calc(100% + 28px);
  transition: transform .6s var(--ease);
  will-change: transform;
  z-index: 0;
}
/* 极淡网格 + 顶部环境光：只做背景质感，不参与内容层 */
.login-aside::before {
  content: "";
  position: absolute; inset: 0; z-index: 0; pointer-events: none;
  background-image:
    linear-gradient(rgba(255,255,255,.045) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255,255,255,.045) 1px, transparent 1px);
  background-size: 56px 56px;
  -webkit-mask-image: radial-gradient(120% 90% at 28% 0%, #000 20%, transparent 78%);
  mask-image: radial-gradient(120% 90% at 28% 0%, #000 20%, transparent 78%);
}
.login-aside::after {
  content: "";
  position: absolute; left: -10%; right: -10%; top: -30%; height: 80%; z-index: 0; pointer-events: none;
  background: radial-gradient(50% 55% at 50% 40%, rgba(96,176,255,.20), transparent 70%);
}
.login-aside-in {
  position: relative; z-index: 2;
  display: flex; flex-direction: column;
  padding: 44px clamp(28px, 4vw, 64px);
  width: 100%;
}
.login-brand { display: flex; align-items: center; gap: 10px; }
.login-brand .brand-mark { background: rgba(255,255,255,.14); color: var(--on-accent); }
.login-brand b { display: block; font-size: 15px; font-weight: 600; line-height: 1.3; }
.login-brand small { font-size: 13px; color: rgba(255,255,255,.66); }

.login-pitch { margin-top: auto; margin-bottom: auto; padding: 40px 0; }
.login-pitch h1 {
  font-size: clamp(30px, 3.4vw, 44px);
  line-height: 1.28;
  letter-spacing: -0.02em;
  font-weight: 600;
}
.login-sub {
  margin-top: 16px; max-width: 470px;
  font-size: 18px; line-height: 1.7;
  color: rgba(255,255,255,.72);
}
.login-pitch ul { margin-top: 24px; display: grid; gap: 12px; padding-left: 0; list-style: none; }
.login-pitch li {
  font-size: 14.5px; line-height: 1.7;
  color: rgba(255,255,255,.78);
  padding-left: 16px; position: relative;
}
.login-pitch li::before {
  content: ""; position: absolute; left: 0; top: 10px;
  width: 5px; height: 5px; border-radius: 50%; background: rgba(255,255,255,.45);
}
.login-foot { font-size: 13px; color: rgba(255,255,255,.5); }

.login-main { display: flex; align-items: center; justify-content: center; padding: 48px 24px; }
.login-form-wrap { width: 100%; max-width: 420px; animation: rise .5s var(--ease) both; }
.login-pitch h1 { animation: rise .55s var(--ease) both; }
.login-brand { animation: rise .45s var(--ease) both; }
@keyframes rise {
  from { opacity: 0; transform: translate3d(0, 12px, 0); }
  to { opacity: 1; transform: none; }
}
.login-notice { margin-bottom: 22px; }
.login-local { margin-top: 30px; }
.login-local span { display: block; font-size: 13.5px; color: var(--ink-3); margin-bottom: 10px; }
.login-local p { margin-top: 10px; font-size: 13px; color: var(--ink-3); line-height: 1.65; }

@media (max-width: 900px) {
  .login { grid-template-columns: 1fr; }
  .login-canvas { display: none; }
  .login-aside {
    background: var(--surface);
    color: var(--ink);
    padding: 22px 20px 0;
  }
  .login-aside-in { padding: 0; }
  .login-brand .brand-mark { background: var(--accent); color: var(--on-accent); }
  .login-brand b { color: var(--ink); }
  .login-brand small, .login-brand b { display: none; }
  .login-pitch { margin: 20px 0 0; padding: 0; }
  .login-pitch h1 { font-size: 30px; line-height: 1.3; color: var(--ink); }
  .login-sub { font-size: 15.5px; color: var(--ink-2); max-width: none; }
  .login-pitch ul, .login-foot { display: none; }
  .login-main { align-items: flex-start; padding: 22px 20px 56px; }
}
@media (max-width: 480px) {
  .login-main { padding: 28px 18px 48px; }
}
</style>
