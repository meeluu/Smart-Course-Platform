<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { milestoneStatusText } from '@/domain/progress'
import type { SubmitEvidenceInput } from '@/domain/recommendation'
import type { Milestone, Task } from '@/types/platform'

const props = defineProps<{
  tasks: Task[]
  milestones: Milestone[]
  projectKey: string
  submitting?: boolean
}>()

const emit = defineEmits<{ submit: [input: SubmitEvidenceInput] }>()

type EvidenceMode = 'progress' | 'complete'

const mode = ref<EvidenceMode>('progress')
const target = ref('')
const didWhat = ref('')
const foundWhat = ref('')
const stillUnsure = ref('')
const attachmentName = ref<string | null>(null)
const attachmentInput = ref<HTMLInputElement | null>(null)
const submissionId = ref(newSubmissionId())

const taskOptions = computed(() => props.tasks.filter((task) => task.status !== 'done'))
const selectedTask = computed(() => taskOptions.value.find((task) => `task:${task.id}` === target.value))
const selectedMilestone = computed(() => props.milestones.find((milestone) => `stage:${milestone.t}` === target.value))
const canComplete = computed(() => selectedMilestone.value
  ? selectedMilestone.value.s !== 'done'
  : selectedTask.value?.status === 'doing')
const unfinishedMilestoneTasks = computed(() => taskOptions.value.filter((task) =>
  task.milestone === selectedMilestone.value?.t,
).length)

function newSubmissionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `submission-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function reset() {
  mode.value = 'progress'
  target.value = ''
  didWhat.value = ''
  foundWhat.value = ''
  stillUnsure.value = ''
  attachmentName.value = null
  submissionId.value = newSubmissionId()
  if (attachmentInput.value) attachmentInput.value.value = ''
}

function chooseFile(event: Event) {
  const input = event.target as HTMLInputElement
  attachmentName.value = input.files?.[0]?.name ?? null
}

function submit() {
  if (props.submitting || (mode.value === 'complete' && !canComplete.value)) return
  const foundParts = [foundWhat.value.trim()].filter((value) => value !== '')
  emit('submit', {
    submissionId: submissionId.value,
    taskId: selectedTask.value?.id ?? null,
    milestoneName: selectedMilestone.value?.t ?? null,
    didWhat: didWhat.value,
    foundWhat: foundParts.length > 0 ? foundParts.join('；') : null,
    stillUnsure: stillUnsure.value || null,
    attachmentName: attachmentName.value,
    complete: mode.value === 'complete',
  })
}

watch(
  () => props.projectKey,
  () => reset(),
)

defineExpose({ reset })
</script>

<template>
  <form class="evidence-form" @submit.prevent="submit">
    <label for="evidence-target">对应阶段或任务</label>
    <select id="evidence-target" v-model="target" class="proj-select" @change="mode = 'progress'">
      <option value="">其他进展（不关联阶段或任务）</option>
      <optgroup v-if="milestones.length" label="阶段">
        <option v-for="milestone in milestones" :key="milestone.t" :value="`stage:${milestone.t}`">
          {{ milestone.t }} · {{ milestoneStatusText(milestone.s) }}
        </option>
      </optgroup>
      <optgroup v-if="taskOptions.length" label="任务">
        <option v-for="task in taskOptions" :key="task.id" :value="`task:${task.id}`">
          {{ task.title }} · {{ task.status === 'doing' ? '进行中' : '待认领' }}
        </option>
      </optgroup>
    </select>

    <fieldset class="mode-switch">
      <legend>这次提交的目的</legend>
      <button
        type="button"
        class="mode-option"
        :class="{ active: mode === 'progress' }"
        @click="mode = 'progress'"
      >
        记录进展
      </button>
      <button
        type="button"
        class="mode-option complete"
        :class="{ active: mode === 'complete' }"
        :disabled="props.submitting || !canComplete"
        @click="mode = 'complete'"
      >
        {{ selectedMilestone ? '确认完成阶段' : '确认完成' }}
      </button>
    </fieldset>
    <template v-if="selectedMilestone">
      <p v-if="selectedMilestone.doneCriteria" class="mode-hint">阶段完成标准：{{ selectedMilestone.doneCriteria }}</p>
      <p v-if="mode === 'complete'" class="mode-hint">
        保存后会将「{{ selectedMilestone.t }}」标记为已完成。
        <template v-if="unfinishedMilestoneTasks">该阶段还有 {{ unfinishedMilestoneTasks }} 个任务待单独处理。</template>
      </p>
    </template>
    <p v-else-if="mode === 'complete' && selectedTask" class="mode-hint">
      提交后“{{ selectedTask.title }}”会从进行中变为已完成。
    </p>
    <p v-else-if="mode === 'complete'" class="mode-hint error">确认完成需要先选择一个已认领的进行中任务。</p>

    <label for="evidence-did">完成了什么 <small>（必填）</small></label>
    <textarea id="evidence-did" v-model="didWhat" required maxlength="300" placeholder="一句话说明产出"></textarea>

    <label for="evidence-found">发现了什么 <small>（异常、结论或新线索）</small></label>
    <textarea id="evidence-found" v-model="foundWhat" maxlength="300"></textarea>

    <label for="evidence-unsure">还有什么不确定</label>
    <textarea id="evidence-unsure" v-model="stillUnsure" maxlength="300" placeholder="写下来的内容会进入未解决的疑问"></textarea>

    <div
      class="upbox"
      style="margin-top:12px;"
      :class="{ has: attachmentName }"
      @click="attachmentInput?.click()"
    >
      <template v-if="attachmentName">✓ 附件：{{ attachmentName }}</template>
      <template v-else>＋ 附加 notebook、截图或结果文件</template>
    </div>
    <input ref="attachmentInput" type="file" style="display:none" @change="chooseFile" />

    <div class="form-actions">
      <button
        class="submit"
        type="submit"
        :disabled="props.submitting || (mode === 'complete' && !canComplete)"
      >
        <template v-if="props.submitting">保存中…</template>
        <template v-else-if="mode === 'complete'">
          {{ selectedMilestone ? '保存工作记录并完成阶段' : '保存工作记录并确认完成' }}
        </template>
        <template v-else>只保存这次进展</template>
      </button>
      <span class="form-note">保存工作记录后，系统会再请求下一步建议。</span>
    </div>
  </form>
</template>

<style scoped>
.evidence-form { display: block; }
.evidence-form label { display: block; font-size: 13.5px; font-weight: 500; color: var(--ink-2); margin: 16px 0 6px; }
.evidence-form label small { font-weight: 400; color: var(--ink-4); }
.evidence-form textarea { min-height: 62px; }
.evidence-form select { min-height: 40px; }

.mode-switch {
  display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
  border: 0; margin: 0;
}
.mode-switch legend { grid-column: 1 / -1; font-size: 13.5px; font-weight: 500; color: var(--ink-2); margin-bottom: 6px; }
.mode-option {
  border: 1px solid var(--control-line); border-radius: var(--r-sm); background: var(--surface);
  color: var(--ink-2); padding: 10px 8px; font-size: 13.5px;
  transition: border-color var(--dur-1) var(--ease), background var(--dur-1) var(--ease), color var(--dur-1) var(--ease);
}
.mode-option:hover:not(:disabled) { border-color: var(--accent); }
.mode-option.active { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-deep); font-weight: 600; }
.mode-option.complete.active { border-color: var(--ok); background: var(--ok-soft); color: var(--ok); }
.mode-option:disabled { cursor: not-allowed; opacity: .45; }

.mode-hint, .form-note { color: var(--ink-3); font-size: 12.5px; line-height: 1.6; margin-top: 6px; }
.mode-hint.error { color: var(--warn); }

.upbox {
  margin-top: 16px;
  border: 1.5px dashed var(--line);
  border-radius: var(--r-md);
  padding: 14px;
  text-align: center;
  font-size: 13px;
  color: var(--ink-3);
  cursor: pointer;
  transition: border-color var(--dur-1) var(--ease), color var(--dur-1) var(--ease), background var(--dur-1) var(--ease);
}
.upbox:hover { border-color: var(--accent); color: var(--accent); }
.upbox.has { border-style: solid; border-color: var(--ok); color: var(--ok); background: var(--ok-soft); }

.evidence-form .form-actions { margin-top: 18px; display: block; }
.evidence-form button.submit {
  width: 100%; min-height: 44px;
  background: var(--accent); color: var(--on-accent);
  border: 0; border-radius: var(--r-sm);
  font-size: 14.5px; font-weight: 600;
  transition: background var(--dur-1) var(--ease);
}
.evidence-form button.submit:hover:not(:disabled) { background: var(--accent-deep); }
.evidence-form button.submit:disabled { cursor: not-allowed; opacity: .55; }
.form-note { display: block; text-align: center; }
</style>
