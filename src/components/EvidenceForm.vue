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

const target = ref('')
const didWhat = ref('')
const foundWhat = ref('')
const stillUnsure = ref('')
const attachmentName = ref<string | null>(null)
const attachmentInput = ref<HTMLInputElement | null>(null)
const submissionId = ref(newSubmissionId())

const milestoneOptions = computed(() => props.milestones.filter((milestone) => milestone.s !== 'done'))
const taskOptions = computed(() => props.tasks.filter((task) => task.status !== 'done'))
const selectedTask = computed(() => taskOptions.value.find((task) => `task:${task.id}` === target.value))
const selectedMilestone = computed(() => milestoneOptions.value.find((milestone) => `stage:${milestone.t}` === target.value))
const canComplete = computed(() => selectedMilestone.value !== undefined || selectedTask.value?.status === 'doing')
const unfinishedMilestoneTasks = computed(() => taskOptions.value.filter((task) =>
  task.milestone === selectedMilestone.value?.t,
).length)
const stageCompletingWithTask = computed(() => {
  const task = selectedTask.value
  if (task?.status !== 'doing' || task.milestone === null) return undefined
  const hasOtherUnfinishedTask = taskOptions.value.some((other) => other.id !== task.id && other.milestone === task.milestone)
  return hasOtherUnfinishedTask ? undefined : milestoneOptions.value.find((milestone) => milestone.t === task.milestone)
})

function newSubmissionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `submission-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function reset() {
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

function submit(event: SubmitEvent) {
  const complete = event.submitter instanceof HTMLButtonElement && event.submitter.value === 'complete'
  if (props.submitting || (complete && !canComplete.value)) return
  emit('submit', {
    submissionId: submissionId.value,
    taskId: selectedTask.value?.id ?? null,
    milestoneName: selectedMilestone.value?.t ?? null,
    didWhat: didWhat.value,
    foundWhat: foundWhat.value.trim() || null,
    stillUnsure: stillUnsure.value || null,
    attachmentName: attachmentName.value,
    complete,
  })
}

watch(
  () => props.projectKey,
  () => reset(),
)
watch([selectedTask, selectedMilestone], ([task, milestone]) => {
  if (task === undefined && milestone === undefined) target.value = ''
})

defineExpose({ reset })
</script>

<template>
  <form class="evidence-form" @submit.prevent="submit">
    <label for="evidence-target">对应阶段或任务</label>
    <select id="evidence-target" v-model="target" class="proj-select">
      <option value="">其他进展（不关联阶段或任务）</option>
      <optgroup v-if="milestoneOptions.length" label="阶段">
        <option v-for="milestone in milestoneOptions" :key="milestone.t" :value="`stage:${milestone.t}`">
          {{ milestone.t }} · {{ milestoneStatusText(milestone.s) }}
        </option>
      </optgroup>
      <optgroup v-if="taskOptions.length" label="任务">
        <option v-for="task in taskOptions" :key="task.id" :value="`task:${task.id}`">
          {{ task.title }} · {{ task.status === 'doing' ? '进行中' : '待认领' }}
        </option>
      </optgroup>
    </select>

    <template v-if="selectedMilestone">
      <p v-if="selectedMilestone.doneCriteria" class="evidence-hint">阶段完成标准：{{ selectedMilestone.doneCriteria }}</p>
      <p v-if="canComplete && unfinishedMilestoneTasks" class="evidence-hint">该阶段还有 {{ unfinishedMilestoneTasks }} 个任务待单独处理。</p>
    </template>
    <template v-else-if="selectedTask">
      <p v-if="selectedTask.doneCriteria" class="evidence-hint">任务完成标准：{{ selectedTask.doneCriteria }}</p>
      <p v-if="selectedTask.status === 'todo'" class="evidence-hint">认领这项任务后即可确认完成。</p>
    </template>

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

    <p v-if="stageCompletingWithTask" id="evidence-stage-completion" class="evidence-hint">
      完成这项任务后，「{{ stageCompletingWithTask.t }}」也会自动完成。
    </p>
    <div class="form-actions evidence-actions">
      <button class="btn" :class="{ primary: !canComplete }" type="submit" :disabled="props.submitting">
        {{ props.submitting ? '保存中…' : '只保存进展' }}
      </button>
      <button
        v-if="selectedTask || selectedMilestone"
        class="btn primary"
        type="submit"
        value="complete"
        :disabled="props.submitting || !canComplete"
        :aria-describedby="stageCompletingWithTask ? 'evidence-stage-completion' : undefined"
      >
        {{ selectedMilestone ? '完成阶段并保存记录' : '完成任务并保存记录' }}
      </button>
    </div>
    <p class="evidence-hint">保存工作记录后，系统会再请求下一步建议。</p>
  </form>
</template>

<style scoped>
.evidence-form { display: block; }
.evidence-form label { display: block; font-size: 13.5px; font-weight: 500; color: var(--ink-2); margin: 16px 0 6px; }
.evidence-form label small { font-weight: 400; color: var(--ink-4); }
.evidence-form textarea { min-height: 62px; }
.evidence-form select { min-height: 40px; }

.evidence-hint { color: var(--ink-3); font-size: var(--fs-hint); line-height: 1.6; margin-top: 6px; }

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

.evidence-actions .btn { flex: 1 1 auto; min-height: 44px; }
</style>
