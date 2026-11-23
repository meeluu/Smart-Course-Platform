<script setup lang="ts">
type AiStatusTone = 'neutral' | 'loading' | 'model' | 'fallback' | 'local-rule' | 'error'

const props = defineProps<{
  tone: AiStatusTone
  tag: string
  message: string
  actionLabel: string
  busy?: boolean
}>()

const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="ai-status" :class="`is-${props.tone}`" role="status" aria-live="polite">
    <div class="ai-status-head">
      <span class="ai-status-tag">{{ props.tag }}</span>
      <span v-if="props.tone === 'loading'" class="ai-status-spinner" aria-hidden="true"></span>
    </div>
    <p class="ai-status-message">{{ props.message }}</p>
    <button class="btn primary ai-status-action" :disabled="props.busy" @click="emit('retry')">
      {{ props.actionLabel }}
    </button>
  </div>
</template>

<style scoped>
.ai-status {
  display: grid; gap: 10px;
  padding: 14px 16px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  margin-bottom: 16px;
}
.ai-status-head { display: flex; align-items: center; gap: 8px; flex: none; }
.ai-status-tag {
  font-size: 12px; line-height: 1; padding: 5px 10px;
  border-radius: var(--r-pill);
  background: var(--surface); color: var(--ink-3);
  white-space: nowrap;
}
.ai-status-message { margin: 0; font-size: 14px; line-height: 1.75; color: var(--ink-2); }
.ai-status-action { justify-self: start; }

.ai-status.is-loading { background: var(--accent-soft); }
.ai-status.is-loading .ai-status-tag { background: var(--surface); color: var(--accent-deep); }
.ai-status.is-loading .ai-status-message { color: var(--accent-deep); }

.ai-status.is-fallback { background: var(--warn-soft); }
.ai-status.is-fallback .ai-status-tag { background: var(--surface); color: var(--warn); }
.ai-status.is-fallback .ai-status-message { color: var(--warn); }

.ai-status.is-error { background: var(--danger-soft); }
.ai-status.is-error .ai-status-tag { background: var(--surface); color: var(--danger); }
.ai-status.is-error .ai-status-message { color: var(--danger); }

.ai-status.is-local-rule { background: var(--surface-3); }

.ai-status-spinner {
  width: 12px; height: 12px;
  border: 2px solid var(--accent);
  border-right-color: transparent;
  border-radius: 50%;
  animation: ai-spin .8s linear infinite;
}
@keyframes ai-spin { to { transform: rotate(360deg); } }
</style>
