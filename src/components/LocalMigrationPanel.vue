<script setup lang="ts">
import { computed } from 'vue'
import type { LocalMigrationCandidate } from '@/types/platform'

const props = defineProps<{
  candidates: LocalMigrationCandidate[]
  status: string
  error?: string
  busy?: boolean
}>()

const emit = defineEmits<{
  confirm: [projectId: string]
  retry: [projectId: string]
  dismiss: []
}>()

const remainingCandidates = computed(() =>
  props.candidates.filter((candidate) => candidate.status !== 'succeeded'),
)

function candidateLabel(candidate: LocalMigrationCandidate): string {
  return `${candidate.name} · ${candidate.taskCount} 个任务 · ${candidate.evidenceCount} 条工作记录`
}
</script>

<template>
  <section v-if="remainingCandidates.length" class="migration-panel card" aria-labelledby="migration-title">
    <div class="card-h">
      <span id="migration-title">发现本地项目</span>
      <span class="tag" style="background:var(--warn-soft);color:var(--warn);border:1px solid var(--warn-line);">
        需要确认
      </span>
    </div>
    <div class="card-b">
      <p class="migration-copy">
        登录后发现以下浏览器本地项目。只有你明确确认后，平台才会迁移到当前账号；迁移失败时本地数据仍会保留。
      </p>
      <p v-if="props.error" class="migration-error" role="alert">{{ props.error }}</p>
      <div v-for="candidate in remainingCandidates" :key="candidate.localProjectId" class="migration-row">
        <div>
          <strong>{{ candidate.name }}</strong>
          <p>{{ candidateLabel(candidate) }}</p>
          <p v-if="candidate.blockReason" class="migration-error">这个项目暂时不能迁移，请先修复本地数据。</p>
          <p v-if="candidate.errorMessage" class="migration-error">{{ candidate.errorMessage }}</p>
        </div>
        <div class="migration-actions">
          <button
            v-if="candidate.status === 'pending-confirmation'"
            class="btn primary"
            type="button"
            :disabled="props.busy || candidate.blockReason !== null"
            @click="emit('confirm', candidate.localProjectId)"
          >
            {{ props.busy && props.status === 'migrating' ? '迁移中…' : '确认迁移' }}
          </button>
          <button
            v-else-if="candidate.status === 'failed'"
            class="btn"
            type="button"
            :disabled="props.busy"
            @click="emit('retry', candidate.localProjectId)"
          >重试</button>
        </div>
      </div>
      <button class="btn" type="button" @click="emit('dismiss')">稍后处理</button>
    </div>
  </section>
</template>

<style scoped>
.migration-panel { max-width: 760px; margin: 0 auto; }
.migration-copy { color:var(--ink-3); line-height:1.7; margin-bottom:12px; }
.migration-row { display:flex; align-items:center; justify-content:space-between; gap:16px; border-top:1px dashed var(--line-soft); padding:12px 0; }
.migration-row p { margin-top:4px; font-size:12px; color:var(--ink-4); }
.migration-actions { flex-shrink:0; }
.migration-error { color:var(--warn) !important; }
@media (max-width:560px) { .migration-row { align-items:flex-start; flex-direction:column; } }
</style>
