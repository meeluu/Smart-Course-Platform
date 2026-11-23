<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useCloudStore } from '@/stores/cloud'
import { usePlatformStore } from '@/stores/platform'
import CloudAdvisorPanel from '@/components/CloudAdvisorPanel.vue'
import CloudCandidatePanel from '@/components/CloudCandidatePanel.vue'
import CloudChatPanel from '@/components/CloudChatPanel.vue'
import CloudMaterialsPanel from '@/components/CloudMaterialsPanel.vue'
import { cloudDrafts } from '@/components/cloudDrafts'
import {
  CLOUD_EXPORT_NOTICE,
  buildCloudProjectExport,
  serializeProjectExport,
} from '@/domain/projectExport'
import type { CloudMilestone, CloudTask, ProgressRecord } from '@/types/platform'

const platform = usePlatformStore()
const cloud = useCloudStore()
const router = useRouter()

const project = computed(() => platform.cloudProject)
const allMilestones = computed(() => cloud.milestones)
const milestones = computed(() => allMilestones.value.filter((item) => item.archivedAt === null))
const tasks = computed(() => cloud.tasks.filter((item) => item.archivedAt === null))
const selectedMilestoneId = ref<string | null>(null)
const currentMilestone = computed(
  () => milestones.value.find((item) => item.milestoneId === selectedMilestoneId.value)
    ?? milestones.value.find((item) => item.milestoneId === cloud.currentMilestoneId)
    ?? milestones.value[0]
    ?? null,
)
const currentTasks = computed(() =>
  currentMilestone.value === null
    ? tasks.value.filter((task) => task.milestoneId === null)
    : tasks.value.filter((task) => task.milestoneId === currentMilestone.value?.milestoneId),
)
/** 没有挂阶段的任务：不主动显示就会“建完就消失” */
const unassignedTasks = computed(() => tasks.value.filter((task) => task.milestoneId === null))
const showAllRecords = ref(false)
const currentMilestoneKey = computed(() => currentMilestone.value?.milestoneId ?? null)
/** 没有阶段时（空白项目）进展/证据挂在 null 上，仍要显示，否则「记完就消失」 */
const matchesCurrentStage = (milestoneId: string | null): boolean =>
  currentMilestoneKey.value === null
    ? milestoneId === null
    : milestoneId === currentMilestoneKey.value

const currentEvidence = computed(() =>
  cloud.evidence.filter(
    (item) => item.status === 'active' && (
      showAllRecords.value || matchesCurrentStage(item.milestoneId) ||
      currentTasks.value.some((task) => task.taskId === item.taskId)
    ),
  ),
)
const currentProgress = computed(() =>
  cloud.progress
    .filter((item) => item.status === 'active' && (showAllRecords.value || matchesCurrentStage(item.milestoneId)))
    .slice()
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
)
/** 被更正的旧进展：正文保留，只在历史区展示，不再算作当前进展（契约 22.4） */
const correctedProgress = computed(() =>
  cloud.progress
    .filter((item) => item.status === 'superseded' && (showAllRecords.value || matchesCurrentStage(item.milestoneId)))
    .slice()
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
)

/* 进展更正：只改正文，成功后列表与阶段统计由 store 按响应更新 */
const supersedeTargetId = ref<string | null>(null)
const supersedeDraft = ref('')
const supersedeError = ref('')
const supersedeTarget = computed<ProgressRecord | null>(
  () => currentProgress.value.find((item) => item.progressId === supersedeTargetId.value) ?? null,
)

const actionError = ref('')
/** 已有项目时也能新建：创建表单由本地开关控制，不依赖“当前没有项目” */
const showCreate = ref(false)
const candidatePanel = ref<{ generate: () => Promise<void> } | null>(null)

/**
 * 分区渲染：同一份数据分别出现在总览、计划、记录、顾问、资料、账号数据六个页面。
 * 每个页面只取自己那一块，逻辑只有这一份实现；`all` 一次渲染全部（测试与旧调用方）。
 */
type CloudSection = 'overview' | 'plan' | 'records' | 'advisor' | 'materials' | 'account' | 'all'
const props = defineProps<{
  section?: CloudSection
  /** 总览「去确认」带过来的材料 ID：资料页直接打开这一份 */
  focusMaterial?: string
}>()
const section = computed<CloudSection>(() => props.section ?? 'all')
function show(target: CloudSection): boolean {
  return section.value === 'all' || section.value === target
}

const milestoneNameInput = ref<HTMLInputElement | null>(null)
const milestoneCriteriaInput = ref<HTMLTextAreaElement | null>(null)
const taskTitleInput = ref<HTMLInputElement | null>(null)
const progressSummaryInput = ref<HTMLTextAreaElement | null>(null)
const evidenceDidWhatInput = ref<HTMLTextAreaElement | null>(null)


async function focusField(target: 'milestone-name' | 'milestone-criteria' | 'task-title' | 'progress' | 'evidence'): Promise<void> {
  await nextTick()
  const element =
    target === 'milestone-name' ? milestoneNameInput.value
      : target === 'milestone-criteria' ? milestoneCriteriaInput.value
        : target === 'task-title' ? taskTitleInput.value
          : target === 'progress' ? progressSummaryInput.value
            : evidenceDidWhatInput.value
  if (typeof element?.scrollIntoView === 'function') element.scrollIntoView({ block: 'center' })
  element?.focus()
}

const projectForm = reactive({
  name: '',
  short: '',
  goal: '',
  expectedOutcome: '',
  members: '',
  researchPeriod: '',
  scope: '',
  outOfScope: '',
})
const milestoneForm = reactive({ name: '', goal: '', doneCriteria: '', dueAt: '' })
const editingMilestoneId = ref<string | null>(null)
const taskForm = reactive({ title: '', doneCriteria: '', milestoneId: '' })
const progressForm = reactive({ summary: '', taskId: '' })
const evidenceForm = reactive({ didWhat: '', foundWhat: '', stillUnsure: '', taskId: '', completeTask: false })

interface WorkbenchDraft {
  selectedMilestoneId: string | null
  projectForm: typeof projectForm
  milestoneForm: typeof milestoneForm
  editingMilestoneId: string | null
  taskForm: typeof taskForm
  progressForm: typeof progressForm
  evidenceForm: typeof evidenceForm
}

/**
 * 跨页面保留：切换路由会重新挂载组件，草稿不能跟着丢。
 * 真正的存储放在模块作用域（cloudDrafts），这里只是带类型的视图。
 */
const drafts = {
  get: (projectId: string): WorkbenchDraft | undefined =>
    cloudDrafts.get(projectId) as WorkbenchDraft | undefined,
  set: (projectId: string, draft: WorkbenchDraft): void => {
    cloudDrafts.set(projectId, draft)
  },
}

function saveDraft(projectId: string | null | undefined): void {
  if (!projectId) return
  drafts.set(projectId, {
    selectedMilestoneId: selectedMilestoneId.value,
    projectForm: { ...projectForm },
    milestoneForm: { ...milestoneForm },
    editingMilestoneId: editingMilestoneId.value,
    taskForm: { ...taskForm },
    progressForm: { ...progressForm },
    evidenceForm: { ...evidenceForm },
  })
}

function restoreDraft(projectId: string): void {
  const draft = drafts.get(projectId)
  if (draft === undefined) {
    selectedMilestoneId.value = null
    clearMilestoneForm()
    Object.assign(projectForm, { name: '', short: '', goal: '', expectedOutcome: '', members: '', researchPeriod: '', scope: '', outOfScope: '' })
    Object.assign(taskForm, { title: '', doneCriteria: '', milestoneId: '' })
    Object.assign(progressForm, { summary: '', taskId: '' })
    Object.assign(evidenceForm, { didWhat: '', foundWhat: '', stillUnsure: '', taskId: '', completeTask: false })
    return
  }

  selectedMilestoneId.value = draft.selectedMilestoneId
  Object.assign(projectForm, draft.projectForm)
  Object.assign(milestoneForm, draft.milestoneForm)
  editingMilestoneId.value = draft.editingMilestoneId
  Object.assign(taskForm, draft.taskForm)
  Object.assign(progressForm, draft.progressForm)
  Object.assign(evidenceForm, draft.evidenceForm)
}

watch(
  () => project.value?.projectId ?? null,
  (projectId, previousProjectId) => {
    showAllRecords.value = false
    if (previousProjectId !== null && previousProjectId !== undefined) saveDraft(previousProjectId)
    if (projectId !== null) restoreDraft(projectId)
  },
  { immediate: true },
)

/** 切到另一个页面会卸载本组件：先把没提交的表单存下来，回来时恢复 */
onBeforeUnmount(() => {
  saveDraft(project.value?.projectId)
})

function setError(result: { ok: boolean; message?: string }): boolean {
  if (result.ok) {
    actionError.value = ''
    return false
  }
  actionError.value = result.message ?? '操作没有完成，请稍后再试'
  return true
}

function isBusy(action: string): boolean {
  return typeof cloud.isActionLoading === 'function' && cloud.isActionLoading(action)
}

function requestMilestoneCandidates(): void {
  void nextTick(() => {
    void candidatePanel.value?.generate()
  })
}

type NextStepKind =
  | 'activate-milestone'
  | 'complete-milestone'
  | 'fill-done-criteria'
  | 'create-task'
  | 'start-task'
  | 'submit-evidence'
  | 'record-progress'

interface NextStepHint {
  id: string
  kind: NextStepKind
  title: string
  detail: string
  actionLabel: string
  taskId: string | null
}

/**
 * 「下一步做什么」入口。
 *
 * 这里只按**当前阶段已有数据**推导行动顺序，不调用模型、不伪造 AI 结论；
 * 真正的云端 AI 建议由当前阶段卡下方的 CloudAdvisorPanel 处理。
 */
const nextSteps = computed<NextStepHint[]>(() => {
  const milestone = currentMilestone.value
  if (milestone === null) return []
  const hints: NextStepHint[] = []
  const todoTasks = currentTasks.value.filter((task) => task.status === 'todo')
  const doingTasks = currentTasks.value.filter((task) => task.status === 'doing')

  if (milestone.status === 'planned') {
    hints.push({
      id: 'activate-milestone',
      kind: 'activate-milestone',
      title: '先把这个阶段开始',
      detail: '阶段还没有开始，开始后新进展和工作记录才会落在当前阶段上。',
      actionLabel: '开始阶段',
      taskId: null,
    })
  }
  if (milestone.doneCriteria.trim() === '') {
    hints.push({
      id: 'fill-done-criteria',
      kind: 'fill-done-criteria',
      title: '补上这个阶段的完成标准',
      detail: '没有完成标准时，阶段能不能收尾只能靠感觉判断。',
      actionLabel: '去填写',
      taskId: null,
    })
  }
  if (currentTasks.value.length === 0) {
    hints.push({
      id: 'create-task',
      kind: 'create-task',
      title: '给阶段拆一个能做完的任务',
      detail: '一个阶段至少需要一个能在几次工作内完成、能留下记录的任务。',
      actionLabel: '去新建任务',
      taskId: null,
    })
  }
  for (const task of todoTasks.slice(0, 2)) {
    hints.push({
      id: `start-${task.taskId}`,
      kind: 'start-task',
      title: `开始任务：${task.title}`,
      detail: '任务还是待开始状态，先动手，再回来补进展和工作记录。',
      actionLabel: '开始',
      taskId: task.taskId,
    })
  }
  for (const task of doingTasks.slice(0, 2)) {
    const hasEvidence = cloud.evidence.some((item) => item.taskId === task.taskId && item.status === 'active')
    if (hasEvidence) continue
    hints.push({
      id: `evidence-${task.taskId}`,
      kind: 'submit-evidence',
      title: `为「${task.title}」补一条工作记录`,
      detail: '任务在进行中但还没有记录，先写下做了什么、发现了什么。',
      actionLabel: '去记一条',
      taskId: task.taskId,
    })
  }
  if (currentProgress.value.length === 0) {
    hints.push({
      id: 'record-progress',
      kind: 'record-progress',
      title: '记录一次进展',
      detail: '当前阶段还没有进展记录，写一句也能让后面的建议有依据。',
      actionLabel: '去记录进展',
      taskId: null,
    })
  }
  if (
    currentTasks.value.length > 0 &&
    currentTasks.value.every((task) => task.status === 'done') &&
    milestone.status !== 'completed'
  ) {
    hints.push({
      id: 'complete-milestone',
      kind: 'complete-milestone',
      title: '任务都完成了，可以收尾这个阶段',
      detail: '确认完成标准都满足后再标记完成；已有记录会保留在阶段历史里。',
      actionLabel: '完成阶段',
      taskId: null,
    })
  }
  return hints.slice(0, 4)
})

async function runNextStep(hint: NextStepHint): Promise<void> {
  const milestone = currentMilestone.value
  if (hint.kind === 'activate-milestone' && milestone !== null) {
    await milestoneAction(milestone, 'activate')
    return
  }
  if (hint.kind === 'complete-milestone' && milestone !== null) {
    await milestoneAction(milestone, 'complete')
    return
  }
  if (hint.kind === 'fill-done-criteria' && milestone !== null) {
    if (section.value === 'overview') {
      await router.push('/plan')
      return
    }
    editMilestone(milestone)
    await focusField('milestone-criteria')
    return
  }
  if (hint.kind === 'create-task') {
    if (section.value === 'overview') {
      await router.push('/plan')
      return
    }
    await focusField('task-title')
    return
  }
  if (hint.kind === 'start-task') {
    const task = currentTasks.value.find((item) => item.taskId === hint.taskId)
    if (task !== undefined) await taskAction(task, 'start')
    return
  }
  if (hint.kind === 'submit-evidence') {
    // 总览页上没有表单本体：直接把人送到记录页，不在原地空聚焦
    if (section.value === 'overview') {
      await router.push('/records')
      return
    }
    evidenceForm.taskId = hint.taskId ?? ''
    await focusField('evidence')
    return
  }
  if (section.value === 'overview') {
    await router.push('/records')
    return
  }
  await focusField('progress')
}

function splitMembers(value: string): string[] {
  return value.split(/[、,，;；\s]+/).map((item) => item.trim()).filter((item) => item !== '')
}

async function createProject(): Promise<void> {
  if (projectForm.name.trim() === '') return
  const result = await platform.createCloudProject({
    name: projectForm.name,
    short: projectForm.short,
    profile: {
      goal: projectForm.goal.trim() || null,
      expectedOutcome: projectForm.expectedOutcome.trim() || null,
      memberNames: splitMembers(projectForm.members),
      researchPeriod: projectForm.researchPeriod.trim() || null,
      scope: projectForm.scope.trim() || null,
      outOfScope: projectForm.outOfScope.trim() || null,
    },
  })
  if (setError(result)) return
  projectForm.name = ''
  projectForm.short = ''
  projectForm.goal = ''
  projectForm.expectedOutcome = ''
  projectForm.members = ''
  projectForm.researchPeriod = ''
  projectForm.scope = ''
  projectForm.outOfScope = ''
  showCreate.value = false
  // 新建项目后 store 里没有任何服务端数据：补齐任务与材料，否则「下一步做什么」与 AI 聊天
  // 会把「还没读过」当成缺数据（聊天会直接报「任务列表尚未加载完整」）。
  await Promise.all([cloud.refreshTasks({ silent: true }), cloud.refreshMaterials({ silent: true })])
}

function startCreate(): void {
  showCreate.value = true
}

function selectMilestone(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  selectedMilestoneId.value = value === '' ? null : value
  saveDraft(project.value?.projectId)
}

/**
 * 新建任务默认挂到当前阶段。
 * 否则新建的任务会以「待办任务」落库，而阶段视图只按 milestoneId 过滤，用户会觉得任务凭空消失。
 */
watch(
  () => currentMilestone.value?.milestoneId ?? '',
  (milestoneId) => {
    if (milestoneId !== '' && taskForm.milestoneId === '') taskForm.milestoneId = milestoneId
  },
  { immediate: true },
)

async function linkUnassignedTask(task: CloudTask): Promise<void> {
  if (currentMilestone.value === null) return
  setError(await cloud.linkTaskToMilestone({
    taskId: task.taskId,
    milestoneId: currentMilestone.value.milestoneId,
    expectedRevision: task.revision,
  }))
}

/** ISO 字符串 → datetime-local 的值。直接截取 UTC 字符串会让编辑框里的时间偏 8 小时。 */
function toLocalDateTimeInput(value: string | null): string {
  if (value === null) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (input: number): string => String(input).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function editMilestone(milestone: CloudMilestone): void {
  editingMilestoneId.value = milestone.milestoneId
  milestoneForm.name = milestone.name
  milestoneForm.goal = milestone.goal
  milestoneForm.doneCriteria = milestone.doneCriteria
  milestoneForm.dueAt = toLocalDateTimeInput(milestone.dueAt)
}

function clearMilestoneForm(): void {
  editingMilestoneId.value = null
  milestoneForm.name = ''
  milestoneForm.goal = ''
  milestoneForm.doneCriteria = ''
  milestoneForm.dueAt = ''
}

async function saveMilestone(): Promise<void> {
  if (milestoneForm.name.trim() === '') {
    actionError.value = '请先填写阶段名称'
    return
  }
  const dueAt = milestoneForm.dueAt === '' ? null : new Date(milestoneForm.dueAt).toISOString()
  const editing = milestones.value.find((item) => item.milestoneId === editingMilestoneId.value)
  const result = editing === undefined
    ? await cloud.createMilestone({ name: milestoneForm.name.trim(), goal: milestoneForm.goal, doneCriteria: milestoneForm.doneCriteria, dueAt, status: 'planned', source: 'manual' })
    : await cloud.updateMilestone({ milestoneId: editing.milestoneId, expectedRevision: editing.revision, name: milestoneForm.name.trim(), goal: milestoneForm.goal, doneCriteria: milestoneForm.doneCriteria, dueAt })
  if (setError(result)) return
  // 新建后直接切到该阶段，避免“建完还停在旧阶段”的错觉
  if (editing === undefined && result.ok) selectedMilestoneId.value = result.data.milestoneId
  clearMilestoneForm()
}

async function moveMilestone(milestone: CloudMilestone, direction: -1 | 1): Promise<void> {
  const index = milestones.value.findIndex((item) => item.milestoneId === milestone.milestoneId)
  const target = index + direction
  if (index < 0 || target < 0 || target >= milestones.value.length) return
  const order = milestones.value.map((item) => item.milestoneId)
  ;[order[index], order[target]] = [order[target], order[index]]
  setError(await cloud.reorderMilestones({ order }))
}

function activeMilestoneIndex(milestoneId: string): number {
  return milestones.value.findIndex((item) => item.milestoneId === milestoneId)
}

async function milestoneAction(milestone: CloudMilestone, action: 'activate' | 'complete' | 'reopen' | 'archive' | 'restore'): Promise<void> {
  const input = { milestoneId: milestone.milestoneId, expectedRevision: milestone.revision }
  const result = action === 'activate' ? await cloud.activateMilestone(input)
    : action === 'complete' ? await cloud.completeMilestone(input)
      : action === 'reopen' ? await cloud.reopenMilestone(input)
        : action === 'archive' ? await cloud.archiveMilestone(input)
          : await cloud.restoreMilestone(input)
  setError(result)
}

async function createTask(): Promise<void> {
  const result = await cloud.createTask({
    title: taskForm.title,
    doneCriteria: taskForm.doneCriteria,
    milestoneId: taskForm.milestoneId || null,
    status: 'todo',
  })
  if (!setError(result)) {
    taskForm.title = ''
    taskForm.doneCriteria = ''
  }
}

async function taskAction(task: CloudTask, action: 'start' | 'complete' | 'reopen'): Promise<void> {
  const result = action === 'start'
    ? await cloud.startTask({ taskId: task.taskId, expectedRevision: task.revision })
    : action === 'complete'
      ? await cloud.completeTask({ taskId: task.taskId, expectedRevision: task.revision })
      : await cloud.reopenTask({ taskId: task.taskId, expectedRevision: task.revision })
  setError(result)
}

async function submitProgress(): Promise<void> {
  const result = await cloud.submitProgress({
    milestoneId: currentMilestone.value?.milestoneId ?? null,
    taskId: progressForm.taskId || null,
    summary: progressForm.summary,
  })
  if (!setError(result)) {
    progressForm.summary = ''
    progressForm.taskId = ''
  }
}

function startSupersede(item: ProgressRecord): void {
  supersedeTargetId.value = item.progressId
  supersedeDraft.value = item.summary
  supersedeError.value = ''
}

function cancelSupersede(): void {
  supersedeTargetId.value = null
  supersedeDraft.value = ''
  supersedeError.value = ''
}

async function saveSupersede(item: ProgressRecord): Promise<void> {
  const summary = supersedeDraft.value.trim()
  if (summary === '') {
    supersedeError.value = '更正后的进展内容不能为空'
    return
  }
  supersedeError.value = ''
  const result = await cloud.supersedeProgress({
    progressId: item.progressId,
    expectedRevision: item.revision,
    summary,
  })
  if (result.ok) {
    cancelSupersede()
    return
  }
  if (result.code === 'STALE_REVISION') {
    supersedeError.value = '这条进展刚被更新过，已刷新为最新内容，请确认后再提交'
    await cloud.refreshProgress()
    return
  }
  supersedeError.value = result.message
}

/** 被更正的进展可能已经不在这条列表里（别人先改了），此时直接收起表单 */
async function saveSupersedeCurrent(): Promise<void> {
  const target = supersedeTarget.value
  if (target === null) {
    cancelSupersede()
    return
  }
  await saveSupersede(target)
}

async function submitEvidence(): Promise<void> {
  const task = tasks.value.find((item) => item.taskId === evidenceForm.taskId) ?? null
  const result = await cloud.createEvidence({
    taskId: task?.taskId ?? null,
    milestoneId: task?.milestoneId ?? currentMilestone.value?.milestoneId ?? null,
    didWhat: evidenceForm.didWhat,
    foundWhat: evidenceForm.foundWhat,
    stillUnsure: evidenceForm.stillUnsure,
    completeTask: evidenceForm.completeTask,
    ...(evidenceForm.completeTask && task !== null ? { expectedTaskRevision: task.revision } : {}),
  })
  if (!setError(result)) {
    evidenceForm.didWhat = ''
    evidenceForm.foundWhat = ''
    evidenceForm.stillUnsure = ''
    evidenceForm.completeTask = false
  }
}

function statusText(status: CloudMilestone['status'] | CloudTask['status']): string {
  return ({ planned: '未开始', active: '进行中', completed: '已完成', archived: '已归档', todo: '待开始', doing: '进行中', done: '已完成' } as Record<string, string>)[status]
}

function timeText(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '时间未知' : date.toLocaleString('zh-CN', { hour12: false })
}

function dueText(value: string | null): string {
  if (value === null) return '未设置截止时间'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '截止时间未知'
    : `截止 ${date.toLocaleString('zh-CN', { hour12: false, dateStyle: 'medium', timeStyle: 'short' })}`
}

/* ------------------------------------------------------------ 带走我的项目 */

/**
 * 项目 JSON 导出（V5-C，数据层在 `domain/projectExport.ts`）。
 *
 * 三条界面规则来自数据层交付说明 §2.2：
 *   1. 云端导出必须**同时**展示 notice：这是只读投影快照，不是完整备份；
 *   2. 只传**已加载**的列表，没加载就交给导出层写 `loaded: false`——
 *      界面上不能因此说「没有任务 / 没有工作记录」；
 *   3. 文件名用短名，去掉 Windows 不允许的字符。
 */
const exportNotice = CLOUD_EXPORT_NOTICE
const exportBusy = ref(false)
const exportError = ref('')
const exportDone = ref(false)

const tasksLoaded = computed(() => cloud.tasksHydrated === true)
const materialsLoaded = computed(() => cloud.materialsHydrated === true)

function safeFileName(value: string): string {
  const cleaned = value.replace(/[\\/:*?"<>|]+/g, '-').trim()
  return cleaned === '' ? '项目' : cleaned
}

function downloadProjectJson(): void {
  const current = project.value
  if (current === null) return
  exportBusy.value = true
  exportError.value = ''
  exportDone.value = false

  try {
    const document_ = buildCloudProjectExport({
      project: current,
      // 没加载的列表不传：导出里会是 loaded: false，而不是空数组
      ...(tasksLoaded.value ? { tasks: cloud.tasks } : {}),
      evidence: cloud.evidence,
      progress: cloud.progress,
      ...(materialsLoaded.value ? { materials: cloud.materials } : {}),
      exportedAt: new Date().toISOString(),
    })

    const text = serializeProjectExport(document_)
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${safeFileName(current.short ?? current.name)}-项目导出.json`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    exportDone.value = true
  } catch {
    exportError.value = '导出没有完成，请稍后再试；当前页面内容不受影响。'
  } finally {
    exportBusy.value = false
  }
}
defineExpose({ startCreate })
</script>

<template>
  <div class="cloud-workbench">
    <!-- ==================================================== 创建云端项目 -->
    <section v-if="show('overview') && (!project || showCreate)" class="card cloud-create">
      <div class="card-h">
        <span>创建云端项目</span>
        <span class="spacer"></span>
        <button v-if="project" class="btn sm" type="button" @click="showCreate = false">返回当前项目</button>
      </div>
      <form class="card-b cloud-form" @submit.prevent="createProject">
        <label for="cloud-project-name">项目名称</label>
        <input id="cloud-project-name" v-model="projectForm.name" required maxlength="120" />
        <label for="cloud-project-short">短名 <small>（可选）</small></label>
        <input id="cloud-project-short" v-model="projectForm.short" maxlength="20" />
        <label for="cloud-project-goal">项目目标</label>
        <textarea id="cloud-project-goal" v-model="projectForm.goal" maxlength="300"></textarea>
        <label for="cloud-project-outcome">预期产出</label>
        <textarea id="cloud-project-outcome" v-model="projectForm.expectedOutcome" maxlength="300"></textarea>
        <label for="cloud-project-members">成员姓名</label>
        <input id="cloud-project-members" v-model="projectForm.members" placeholder="张三、李四" />
        <label for="cloud-project-period">研究周期</label>
        <input id="cloud-project-period" v-model="projectForm.researchPeriod" maxlength="100" />
        <label for="cloud-project-scope">项目范围</label>
        <textarea id="cloud-project-scope" v-model="projectForm.scope" maxlength="300"></textarea>
        <label for="cloud-project-out">暂不处理</label>
        <textarea id="cloud-project-out" v-model="projectForm.outOfScope" maxlength="300"></textarea>
        <p v-if="actionError" class="field-error" role="alert">{{ actionError }}</p>
        <div class="form-actions">
          <button class="btn primary" type="submit">创建云端项目</button>
        </div>
      </form>
    </section>

    <template v-if="project && !showCreate">
      <!-- ======================================================== 总览 -->
      <div v-if="show('overview')" class="stack">
        <p v-if="actionError" class="notice notice-error" role="alert">{{ actionError }}</p>

        <section class="card">
          <div class="card-h">
            项目概览
            <span class="spacer"></span>
            <span class="tag accent">{{ project.short }}</span>
          </div>
          <div class="card-b">
            <p class="goal-line">{{ project.profile.goal || '还没有填写项目目标' }}</p>
            <dl class="stat-list">
              <div class="stat-row">
                <dt>任务</dt>
                <dd><span class="mono-num">{{ project.taskStats.done }} / {{ project.taskStats.total }} 个已完成</span></dd>
              </div>
              <div class="stat-row">
                <dt>阶段</dt>
                <dd><span class="mono-num">{{ milestones.length }} 个阶段 · 当前 {{ currentMilestone?.name ?? '未设置' }}</span></dd>
              </div>
              <div class="stat-row">
                <dt>记录</dt>
                <dd><span class="mono-num">{{ cloud.evidence.length }} 条工作记录</span></dd>
              </div>
            </dl>
            <div class="form-actions">
              <button class="btn" type="button" @click="showCreate = true">新建云端项目</button>
              <button class="btn" type="button" @click="router.push('/map')">查看项目地图</button>
            </div>
          </div>
        </section>

        <section v-if="!milestones.length" class="card empty-stage">
          <div class="card-b">
            <div class="empty-state">
              <h3>还没有阶段：先建第一个</h3>
              <p>
                一个阶段是一次能收尾的工作，写完「阶段名称」和「完成标准」就够了。
                没想好怎么拆，可以让 AI 根据项目资料给几个候选，再由你逐条确认写入。
              </p>
              <div class="empty-actions">
                <button class="btn primary" type="button" @click="router.push('/plan')">去建阶段</button>
              </div>
            </div>
          </div>
        </section>

        <section class="card next-step">
          <div class="card-h">
            下一步做什么
            <span class="spacer"></span>
            <span class="meta">按当前阶段数据整理</span>
          </div>
          <div class="card-b">
            <ol v-if="nextSteps.length" class="next-step-list">
              <li v-for="hint in nextSteps" :key="hint.id">
                <div>
                  <strong>{{ hint.title }}</strong>
                  <p>{{ hint.detail }}</p>
                </div>
                <button class="btn sm" type="button" :disabled="cloud.busy" @click="runNextStep(hint)">{{ hint.actionLabel }}</button>
              </li>
            </ol>
            <p v-else class="empty">当前阶段没有待办提示，可以先记录一次进展，或去「计划」补充新任务。</p>
            <p class="next-step-note">
              这些顺序按当前阶段的任务、工作记录和进展排出，不是 AI 建议；AI 给出的下一步在「顾问」页单独生成。
            </p>
          </div>
        </section>
      </div>

      <!-- ======================================================== 计划 -->
      <div v-if="show('plan')" class="stack">
        <p v-if="actionError" class="notice notice-error" role="alert">{{ actionError }}</p>

        <section v-if="!milestones.length" class="card empty-stage">
          <div class="card-b">
            <div class="empty-state">
              <h3>还没有阶段：先建第一个</h3>
              <p>
                一个阶段是一次能收尾的工作，写完「阶段名称」和「完成标准」就够了。
                没想好怎么拆，可以让 AI 根据项目资料给几个候选，再由你逐条确认写入。
              </p>
              <div class="empty-actions">
                <button class="btn primary" type="button" @click="focusField('milestone-name')">新建阶段</button>
                <button class="btn" type="button" @click="requestMilestoneCandidates">根据项目资料生成候选</button>
              </div>
            </div>
          </div>
        </section>

        <section class="card current-stage">
          <div class="card-h">
            <span>当前阶段</span>
            <span class="spacer"></span>
            <span v-if="currentMilestone" class="tag" :class="currentMilestone.status === 'completed' ? 'ok' : currentMilestone.status === 'active' ? 'accent' : ''">
              {{ statusText(currentMilestone.status) }}
            </span>
          </div>
          <div class="card-b">
            <template v-if="currentMilestone">
              <div class="stage-head">
                <h2>{{ currentMilestone.name }}</h2>
                <div class="select-wrap stage-select-wrap">
                  <select
                    class="stage-select"
                    :value="currentMilestone.milestoneId"
                    aria-label="选择要查看的阶段"
                    @change="selectMilestone"
                  >
                    <option v-for="milestone in milestones" :key="milestone.milestoneId" :value="milestone.milestoneId">
                      {{ milestone.name }}
                    </option>
                  </select>
                </div>
              </div>
              <dl class="stage-facts">
                <div><dt>阶段目标</dt><dd>{{ currentMilestone.goal || '暂未填写' }}</dd></div>
                <div><dt>完成标准</dt><dd>{{ currentMilestone.doneCriteria || '暂未填写' }}</dd></div>
                <div><dt>截止时间</dt><dd>{{ dueText(currentMilestone.dueAt) }}</dd></div>
              </dl>
              <div class="chain-bar"><i :style="{ width: `${currentMilestone.taskStats.progress}%` }"></i></div>
              <p class="meta mono-num">{{ currentMilestone.taskStats.done }}/{{ currentMilestone.taskStats.total }} 个任务已完成（{{ currentMilestone.taskStats.progress }}%）</p>
            </template>
            <p v-else class="empty">还没有阶段，下面的「阶段管理」可以直接新建。</p>
          </div>
        </section>

        <CloudCandidatePanel ref="candidatePanel" />

        <div class="grid-2">
          <section class="card">
            <div class="card-h">
              阶段管理
              <span class="spacer"></span>
              <span class="meta mono-num">{{ milestones.length }}</span>
            </div>
            <div class="card-b">
              <form class="compact-form" @submit.prevent="saveMilestone">
                <strong class="form-title">{{ editingMilestoneId ? '编辑阶段' : '新建阶段' }}</strong>
                <input ref="milestoneNameInput" v-model="milestoneForm.name" placeholder="阶段名称" aria-label="阶段名称" maxlength="60" required />
                <textarea v-model="milestoneForm.goal" placeholder="阶段目标" aria-label="阶段目标" maxlength="300"></textarea>
                <textarea ref="milestoneCriteriaInput" v-model="milestoneForm.doneCriteria" placeholder="完成标准" aria-label="完成标准" maxlength="300"></textarea>
                <input v-model="milestoneForm.dueAt" type="datetime-local" aria-label="截止时间" />
                <div class="form-actions">
                  <button class="btn primary sm" type="submit">{{ editingMilestoneId ? '保存阶段' : '新建阶段' }}</button>
                  <button v-if="editingMilestoneId" class="btn sm" type="button" @click="clearMilestoneForm">取消</button>
                </div>
              </form>
              <div class="candidate-entry">
                <button class="btn sm" type="button" @click="requestMilestoneCandidates">根据项目资料生成候选</button>
                <span class="meta">生成结果需逐条确认后才写入项目。</span>
              </div>
              <div v-for="milestone in allMilestones" :key="milestone.milestoneId" class="milestone-row" :class="{ archived: milestone.archivedAt !== null }">
                <div class="milestone-row-main">
                  <strong>{{ milestone.name }}</strong>
                  <span class="tag">{{ statusText(milestone.status) }}</span>
                  <small class="mono-num">{{ milestone.taskStats.done }}/{{ milestone.taskStats.total }} · {{ milestone.taskStats.progress }}%</small>
                  <small>{{ dueText(milestone.dueAt) }}</small>
                </div>
                <div class="row-actions">
                  <button v-if="milestone.archivedAt === null" class="btn" type="button" :aria-label="`将${milestone.name}上移`" :disabled="isBusy('reorderMilestones') || activeMilestoneIndex(milestone.milestoneId) <= 0" @click="moveMilestone(milestone, -1)">↑</button>
                  <button v-if="milestone.archivedAt === null" class="btn" type="button" :aria-label="`将${milestone.name}下移`" :disabled="isBusy('reorderMilestones') || activeMilestoneIndex(milestone.milestoneId) < 0 || activeMilestoneIndex(milestone.milestoneId) >= milestones.length - 1" @click="moveMilestone(milestone, 1)">↓</button>
                  <button class="btn" type="button" :disabled="isBusy('updateMilestone')" @click="editMilestone(milestone)">编辑</button>
                  <button v-if="milestone.status === 'planned'" class="btn" type="button" :disabled="isBusy('milestone.activate')" @click="milestoneAction(milestone, 'activate')">开始</button>
                  <button v-if="milestone.status === 'active' || milestone.status === 'planned'" class="btn" type="button" :disabled="isBusy('completeMilestone')" @click="milestoneAction(milestone, 'complete')">完成</button>
                  <button v-if="milestone.status === 'completed'" class="btn" type="button" :disabled="isBusy('milestone.reopen')" @click="milestoneAction(milestone, 'reopen')">重开</button>
                  <button v-if="milestone.status !== 'archived'" class="btn" type="button" :disabled="isBusy('milestone.archive')" @click="milestoneAction(milestone, 'archive')">归档</button>
                  <button v-else class="btn" type="button" :disabled="isBusy('milestone.restore')" @click="milestoneAction(milestone, 'restore')">恢复</button>
                </div>
              </div>
            </div>
          </section>

          <section class="card">
            <div class="card-h">
              阶段任务
              <span class="spacer"></span>
              <span class="meta mono-num">{{ currentTasks.length }} 个</span>
            </div>
            <div class="card-b">
              <form class="compact-form" @submit.prevent="createTask">
                <input ref="taskTitleInput" v-model="taskForm.title" placeholder="任务标题" aria-label="任务标题" maxlength="200" required />
                <input v-model="taskForm.doneCriteria" placeholder="完成标准（可选）" aria-label="任务完成标准" maxlength="300" />
                <div class="select-wrap">
                  <select v-model="taskForm.milestoneId" aria-label="任务所属阶段"><option value="">待办任务</option><option v-for="milestone in milestones" :key="milestone.milestoneId" :value="milestone.milestoneId">{{ milestone.name }}</option></select>
                </div>
                <div class="form-actions">
                  <button class="btn primary sm" type="submit" :disabled="isBusy('createTask')">{{ isBusy('createTask') ? '创建中…' : '创建任务' }}</button>
                </div>
              </form>
              <p v-if="!cloud.tasksHydrated" class="field-hint">任务还没读出来，页面不会把空列表当成「没有任务」；可以刷新页面重试。</p>
              <div v-for="task in currentTasks" :key="task.taskId" class="task-row">
                <div class="task-main">
                  <strong>{{ task.title }}</strong>
                  <p v-if="task.doneCriteria">完成标准：{{ task.doneCriteria }}</p>
                  <span class="state" :class="task.status === 'done' ? 'done' : task.status === 'doing' ? 'doing' : 'todo'">
                    <i aria-hidden="true"></i>{{ statusText(task.status) }}
                  </span>
                </div>
                <div class="row-actions">
                  <button v-if="task.status === 'todo'" class="btn" type="button" :disabled="isBusy('task.start')" @click="taskAction(task, 'start')">开始</button>
                  <button v-if="task.status !== 'done'" class="btn" type="button" :disabled="isBusy('task.complete')" @click="taskAction(task, 'complete')">完成</button>
                  <button v-else class="btn" type="button" :disabled="isBusy('task.reopen')" @click="taskAction(task, 'reopen')">重开</button>
                </div>
              </div>
              <p v-if="cloud.tasksHydrated && !currentTasks.length" class="empty">当前阶段还没有任务。在上面「任务标题」里写一件几次工作能做完的事。</p>
              <div v-if="unassignedTasks.length" class="notice notice-warn unassigned">
                <div class="notice-text">
                  <b>还有 {{ unassignedTasks.length }} 个任务没有挂到阶段：</b>
                  <div v-for="task in unassignedTasks" :key="task.taskId" class="unassigned-row">
                    <span>{{ task.title }}</span>
                    <button class="btn sm" type="button" :disabled="!currentMilestone || isBusy('linkTaskToMilestone')" @click="linkUnassignedTask(task)">挂到当前阶段</button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      <!-- ======================================================== 记录 -->
      <div v-if="show('records')" class="stack">
        <label class="hint">
          <input v-model="showAllRecords" type="checkbox" />
          查看所有阶段的记录
        </label>
        <section class="card">
          <div class="card-h">
            工作记录
            <span class="spacer"></span>
            <span class="meta mono-num">{{ currentEvidence.length }} 条</span>
          </div>
          <div class="card-b">
            <form class="compact-form record-form" @submit.prevent="submitEvidence">
              <div class="select-wrap">
                <select v-model="evidenceForm.taskId" aria-label="工作记录关联任务"><option value="">关联当前阶段</option><option v-for="task in currentTasks" :key="task.taskId" :value="task.taskId">{{ task.title }}</option></select>
              </div>
              <textarea ref="evidenceDidWhatInput" v-model="evidenceForm.didWhat" placeholder="做了什么" aria-label="工作记录：做了什么" maxlength="300" required></textarea>
              <div class="form-pair">
                <textarea v-model="evidenceForm.foundWhat" placeholder="发现了什么（可选）" aria-label="工作记录：发现了什么" maxlength="500"></textarea>
                <textarea v-model="evidenceForm.stillUnsure" placeholder="仍不确定什么（可选）" aria-label="工作记录：仍不确定什么" maxlength="500"></textarea>
              </div>
              <label class="checkbox-line"><input v-model="evidenceForm.completeTask" type="checkbox" :disabled="!evidenceForm.taskId" /> 提交后确认完成所选任务</label>
              <div class="form-actions">
                <button class="btn primary" type="submit" :disabled="isBusy('createEvidence')">{{ isBusy('createEvidence') ? '保存中…' : '保存记录' }}</button>
              </div>
            </form>

            <div class="divider"></div>

            <div v-for="item in currentEvidence" :key="item.evidenceId" class="activity-row">
              <small class="mono-num">{{ timeText(item.createdAt) }}</small>
              <p>{{ item.didWhat }}</p>
              <small v-if="item.foundWhat">发现：{{ item.foundWhat }}</small>
            </div>
            <p v-if="!currentEvidence.length" class="empty">当前阶段还没有工作记录。做完一步就回来记一条，下次的 AI 建议会用到。</p>
          </div>
        </section>

        <section class="card">
          <div class="card-h">
            最近进展
            <span class="spacer"></span>
            <span class="meta mono-num">{{ currentProgress.length }} 条</span>
          </div>
          <div class="card-b">
            <form class="compact-form record-form" @submit.prevent="submitProgress">
              <div class="select-wrap">
                <select v-model="progressForm.taskId" aria-label="进展关联任务"><option value="">只关联当前阶段</option><option v-for="task in currentTasks" :key="task.taskId" :value="task.taskId">{{ task.title }}</option></select>
              </div>
              <textarea ref="progressSummaryInput" v-model="progressForm.summary" placeholder="记录这次推进了什么" aria-label="进展内容" maxlength="1000" required></textarea>
              <div class="form-actions">
                <button class="btn primary" type="submit" :disabled="isBusy('submitProgress')">{{ isBusy('submitProgress') ? '保存中…' : '保存进展' }}</button>
              </div>
            </form>

            <div class="divider"></div>

            <div v-for="item in currentProgress" :key="item.progressId" class="activity-row progress-row">
              <div class="progress-main">
                <small class="mono-num">{{ timeText(item.occurredAt) }}</small>
                <p>{{ item.summary }}</p>
              </div>
              <button
                v-if="supersedeTargetId !== item.progressId"
                class="btn sm"
                type="button"
                @click="startSupersede(item)"
              >
                更正
              </button>
            </div>

            <form
              v-if="supersedeTarget !== null"
              class="supersede-form"
              @submit.prevent="saveSupersedeCurrent"
            >
              <label :for="`supersede-${supersedeTargetId}`">更正这条进展的正文</label>
              <textarea
                :id="`supersede-${supersedeTargetId}`"
                v-model="supersedeDraft"
                maxlength="1000"
                aria-label="更正后的进展内容"
                required
              ></textarea>
              <p v-if="supersedeError" class="field-error">{{ supersedeError }}</p>
              <div class="form-actions">
                <button class="btn primary sm" type="submit" :disabled="isBusy('supersedeProgress')">
                  {{ isBusy('supersedeProgress') ? '保存中…' : '保存更正' }}
                </button>
                <button class="btn sm" type="button" @click="cancelSupersede">取消</button>
              </div>
            </form>

            <p v-if="!currentProgress.length" class="empty">{{ showAllRecords ? '这个项目还没有进展。' : '当前阶段还没有进展。' }} 写一句「这次推进了什么」，下次打开就知道从哪继续。</p>

            <details v-if="correctedProgress.length" class="corrected-history">
              <summary>已更正的进展（{{ correctedProgress.length }} 条，正文保留）</summary>
              <div v-for="item in correctedProgress" :key="item.progressId" class="activity-row">
                <small class="mono-num">{{ timeText(item.occurredAt) }} · 已更正</small>
                <p>{{ item.summary }}</p>
              </div>
            </details>
          </div>
        </section>
      </div>

      <!-- ======================================================== 顾问 -->
      <div v-if="show('advisor')" class="stack">
        <p v-if="actionError" class="notice notice-error" role="alert">{{ actionError }}</p>
        <CloudAdvisorPanel />
        <CloudChatPanel />
      </div>

      <!-- ======================================================== 资料 -->
      <div v-if="show('materials')" class="stack">
        <CloudMaterialsPanel :focus-material="focusMaterial" />
      </div>

      <!-- ==================================================== 账号与数据 -->
      <div v-if="show('account')" class="stack">
        <section class="card export-card">
          <div class="card-h">
            带走我的项目
            <span class="spacer"></span>
            <span class="tag ok">导出 JSON · 可自己留档</span>
          </div>
          <div class="card-b">
            <p class="export-lead">
              把当前项目导出成一个 JSON 文件，包含项目基本信息、阶段、任务、进展和工作记录。
              不含聊天记录，也不含材料原文。
            </p>

            <div class="notice notice-info export-notice">
              <div class="notice-text">{{ exportNotice }}</div>
            </div>

            <p v-if="!tasksLoaded || !materialsLoaded" class="field-hint">
              还没加载完的列表：
              <template v-if="!tasksLoaded">任务</template>
              <template v-if="!tasksLoaded && !materialsLoaded">、</template>
              <template v-if="!materialsLoaded">材料</template>
              会在文件里标记为「未加载」，<b>不代表项目里没有</b>；需要完整快照请刷新页面后再导出。
            </p>

            <div class="form-actions">
              <button class="btn primary" type="button" :disabled="exportBusy" @click="downloadProjectJson">
                {{ exportBusy ? '正在导出…' : '下载项目 JSON' }}
              </button>
              <span v-if="exportDone" class="export-done" role="status">已开始下载，可以在浏览器的下载列表里找到。</span>
            </div>
            <p v-if="exportError" class="field-error" role="alert">{{ exportError }}</p>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.cloud-workbench { display: block; }
.cloud-create { max-width: 640px; }
.cloud-form, .compact-form { display: grid; gap: 8px; }
.form-title { font-size: 14px; font-weight: 600; color: var(--ink); margin-bottom: 2px; }

.goal-line { font-size: 15px; line-height: 1.7; color: var(--ink-2); margin-bottom: 14px; }
.stat-list { display: grid; }
.stat-row { display: flex; gap: 16px; padding: 10px 0; border-top: 1px solid var(--line-soft); }
.stat-row:first-child { border-top: 0; }
.stat-row dt { width: 44px; flex: none; font-size: 13.5px; color: var(--ink-4); }
.stat-row dd { margin: 0; font-size: 14.5px; }

.stage-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 14px; }
.stage-head h2 { font-size: 20px; }
.stage-select-wrap { min-width: 200px; }
.stage-select { min-height: 36px; padding: 6px 34px 6px 12px; font-size: 13.5px; }

.stage-facts { display: grid; gap: 8px; margin-bottom: 16px; }
.stage-facts div { display: flex; gap: 12px; align-items: baseline; }
.stage-facts dt { width: 72px; flex: none; font-size: 13px; color: var(--ink-4); }
.stage-facts dd { margin: 0; font-size: 14.5px; color: var(--ink-2); line-height: 1.7; overflow-wrap: anywhere; }

.milestone-row { padding: 14px 0; border-top: 1px solid var(--line-soft); }
.milestone-row.archived { opacity: .62; }
.milestone-row-main { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.milestone-row-main strong { font-size: 14.5px; font-weight: 500; }
.milestone-row-main small { color: var(--ink-4); font-size: 12.5px; }
.milestone-row .row-actions { margin-top: 8px; }

.task-row { display: flex; justify-content: space-between; gap: 12px; padding: 14px 0; border-top: 1px solid var(--line-soft); }
.task-main { min-width: 0; }
.task-main strong { font-size: 14.5px; font-weight: 500; }
.task-main p { margin-top: 4px; font-size: 13px; color: var(--ink-3); line-height: 1.6; }

.record-form { max-width: 760px; }
.form-pair { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 8px; }
@media (max-width: 760px) { .form-pair { grid-template-columns: 1fr; } }
.activity-row { padding: 12px 0; border-top: 1px solid var(--line-soft); }
.activity-row:first-of-type { border-top: 0; }
.activity-row p { margin-top: 4px; font-size: 14px; color: var(--ink-2); line-height: 1.7; overflow-wrap: anywhere; }
.activity-row small { color: var(--ink-4); font-size: 12.5px; }
.progress-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.progress-main { flex: 1; min-width: 0; }

.supersede-form { margin-top: 10px; padding: 14px; background: var(--surface-2); border-radius: var(--r-md); display: grid; gap: 6px; }
.supersede-form label { margin-top: 0; }
.corrected-history { margin-top: 14px; font-size: 13px; color: var(--ink-3); }
.corrected-history summary { cursor: pointer; color: var(--accent); }

.candidate-entry {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin: 14px 0; padding: 12px 14px;
  background: var(--surface-2); border-radius: var(--r-md);
}
.unassigned { margin-top: 14px; }
.unassigned-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; }

.checkbox-line { display: flex; align-items: center; gap: 8px; font-size: 13.5px; color: var(--ink-3); margin-top: 4px; }
.checkbox-line input { width: 16px; height: 16px; accent-color: var(--accent); }

.next-step-list { display: grid; gap: 14px; padding-left: 18px; }
.next-step-list li { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; }
.next-step-list strong { font-size: 14.5px; font-weight: 500; }
.next-step-list p { margin-top: 4px; font-size: 13.5px; color: var(--ink-3); line-height: 1.65; }
.next-step-list .btn { flex: none; }
.next-step-note { margin-top: 16px; font-size: 12.5px; color: var(--ink-4); line-height: 1.6; }

.export-lead { font-size: 14.5px; color: var(--ink-2); line-height: 1.75; }
.export-notice { margin-top: 12px; }
.export-done { font-size: 13px; color: var(--ok); align-self: center; }

@media (max-width: 760px) {
  .task-row { flex-direction: column; }
  .task-row .row-actions .btn { flex: 1 1 auto; }
  .next-step-list li { flex-direction: column; align-items: stretch; }
  .next-step-list .btn { width: 100%; }
  .stage-head { flex-direction: column; align-items: stretch; }
  .stage-select-wrap { width: 100%; }
}
</style>
