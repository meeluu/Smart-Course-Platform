<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{
  busy?: boolean
  error?: string
  /** 登录页首屏：标题更大，不加卡片外壳 */
  plain?: boolean
  /** 嵌在已有标题的卡片里时隐藏自身标题，避免同一件事出现两个标题 */
  compact?: boolean
}>()

const emit = defineEmits<{
  login: [input: { account: string; password: string }]
  register: [input: { account: string; displayName: string; password: string; inviteCode: string }]
  modeChanged: []
}>()

const mode = ref<'login' | 'register'>('login')
const account = ref('')
const displayName = ref('')
const password = ref('')
const confirmPassword = ref('')
const inviteCode = ref('')
const localError = ref('')

const title = computed(() => (mode.value === 'login' ? '登录账号' : '创建账号'))
const submitLabel = computed(() => {
  if (props.busy) return '处理中…'
  return mode.value === 'login' ? '登录' : '注册并登录'
})

function switchMode(): void {
  mode.value = mode.value === 'login' ? 'register' : 'login'
  localError.value = ''
  password.value = ''
  confirmPassword.value = ''
  inviteCode.value = ''
  emit('modeChanged')
}

function submit(): void {
  localError.value = ''
  if (account.value.trim() === '' || password.value === '') {
    localError.value = '请输入用户名和密码'
    return
  }
  if (mode.value === 'login') {
    emit('login', { account: account.value.trim(), password: password.value })
    return
  }
  if (displayName.value.trim() === '') {
    localError.value = '请输入昵称'
    return
  }
  if (password.value.length < 8) {
    localError.value = '密码至少需要 8 位'
    return
  }
  if (password.value !== confirmPassword.value) {
    localError.value = '两次输入的密码不一致'
    return
  }
  if (inviteCode.value.trim() === '') {
    localError.value = '请输入邀请码'
    return
  }
  emit('register', {
    account: account.value.trim(),
    displayName: displayName.value.trim(),
    password: password.value,
    inviteCode: inviteCode.value.trim(),
  })
}
</script>

<template>
  <section class="auth-panel" :class="{ plain: props.plain }"
    :aria-labelledby="props.compact ? undefined : 'auth-title'" :aria-label="props.compact ? title : undefined">
    <header v-if="!props.compact" class="auth-head">
      <h2 id="auth-title">{{ title }}</h2>
      <p>{{ mode === 'login' ? '登录后项目会存到账号里，换设备也能接着做。' : '课程项目平台需要邀请码才能注册。' }}</p>
    </header>

    <form class="auth-form" :class="{ compact: props.compact }" @submit.prevent="submit">
      <label for="auth-account">用户名或学号</label>
      <input id="auth-account" v-model="account" autocomplete="username" required />

      <template v-if="mode === 'register'">
        <label for="auth-display-name">昵称</label>
        <input id="auth-display-name" v-model="displayName" autocomplete="nickname" required />
      </template>

      <label for="auth-password">密码</label>
      <input
        id="auth-password"
        v-model="password"
        type="password"
        :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
        :aria-describedby="localError || props.error ? 'auth-error' : undefined"
        required
      />

      <template v-if="mode === 'register'">
        <label for="auth-confirm-password">确认密码</label>
        <input id="auth-confirm-password" v-model="confirmPassword" type="password" autocomplete="new-password" required />
        <label for="auth-invite-code">邀请码</label>
        <input id="auth-invite-code" v-model="inviteCode" autocomplete="off" required />
      </template>

      <p v-if="localError || props.error" id="auth-error" class="field-error" role="alert">
        {{ localError || props.error }}
      </p>

      <button class="btn primary lg wide auth-submit" type="submit" :disabled="props.busy">
        {{ submitLabel }}
      </button>
    </form>

    <p class="auth-switch">
      {{ mode === 'login' ? '还没有账号？' : '已经有账号？' }}
      <button class="btn quiet" type="button" :disabled="props.busy" @click="switchMode">
        {{ mode === 'login' ? '用邀请码注册' : '返回登录' }}
      </button>
    </p>
  </section>
</template>

<style scoped>
.auth-panel { width: 100%; max-width: 420px; }
.auth-head h2 { font-size: 26px; margin-bottom: 6px; }
.auth-head p { font-size: 14px; color: var(--ink-3); line-height: 1.65; margin-bottom: 22px; }
.auth-form { display: grid; }
.auth-form.compact > label:first-child { margin-top: 0; }
.auth-submit { margin-top: 20px; }
.auth-switch { margin-top: 14px; font-size: 13.5px; color: var(--ink-3); }
.auth-switch .btn { font-size: 13.5px; padding: 2px 4px; }
</style>
