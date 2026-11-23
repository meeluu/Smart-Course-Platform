<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { normalizeProjectProfile, validateProjectProfileInput } from '@/domain/materials'
import { useCloudStore } from '@/stores/cloud'
import { useWorkbenchStore } from '@/stores/workbench'
import type { CloudProject, ProjectProfile } from '@/types/platform'

/**
 * 项目资料表单
 * ----------------------------------------------------------------------------
 * 契约 13.1 的六个字段，**逐字段结构化保存**，不拼成一段聊天文本。
 *
 * 页面职责只有三件：收集输入、调 `store.updateProjectProfile`、显示结果。
 * 不直接 fetch、不碰 projectRevision、不做任何上限判断以外的业务逻辑
 * （长度与人数上限由 store 按契约 13.1 校验并返回中文 message）。
 *
 * 表单内容与 store 的同步规则：
 *   - 切换项目时一律**以 store 为准**重建草稿（不同项目的资料互不相干）；
 *   - 只有**资料本身**变化（别处改了资料、刷新恢复、自己刚保存成功）才重建草稿；
 *   - 与资料无关的版本变化（例如认领任务、提交证据）**不动**表单，
 *     避免把用户正在填、还没保存的内容悄悄清空。
 */

const props = withDefaults(
  defineProps<{
    /**
     * 展示布局：`stack` 是原来的单列表单；`wide` 用于「项目资料」标签页，
     * 表单占主体宽度、输入区更宽松，不再挤在窄侧栏里。
     * 两者字段、id、保存逻辑完全一致。
     */
    layout?: 'stack' | 'wide'
    cloudProject?: CloudProject
  }>(),
  { layout: 'stack' },
)

const store = useWorkbenchStore()
const cloud = useCloudStore()
const profile = computed(() => props.cloudProject?.profile ?? store.basicInfo)
const projectId = computed(() => props.cloudProject?.projectId ?? store.current?.projectId)
const readOnly = computed(() => props.cloudProject?.status === 'archived')

/** 六个字段的本地草稿；`memberNames` 在输入框里是逗号分隔的一行文本 */
const draft = reactive({
  goal: '',
  expectedOutcome: '',
  memberText: '',
  researchPeriod: '',
  scope: '',
  outOfScope: '',
})

const saving = ref(false)
const savedHint = ref('')
const errorHint = ref('')

function textOf(value: string | null | undefined): string {
  return value ?? ''
}

/** 用 store 中的资料重建草稿；空值一律显示成空串 */
function syncFromStore(): void {
  const info = profile.value
  draft.goal = textOf(info?.goal)
  draft.expectedOutcome = textOf(info?.expectedOutcome)
  draft.memberText = (info?.memberNames ?? []).join('、')
  draft.researchPeriod = textOf(info?.researchPeriod)
  draft.scope = textOf(info?.scope)
  draft.outOfScope = textOf(info?.outOfScope)
}

/** store 里资料的稳定签名：只有它变化才说明"资料本身"变了 */
const storeProfileSignature = computed(() => JSON.stringify(profile.value))

/** 切换项目：以 store 为准重建，并把上一个项目的提示清掉 */
watch(
  projectId,
  () => {
    syncFromStore()
    savedHint.value = ''
    errorHint.value = ''
  },
  { immediate: true },
)

/**
 * 资料本身变化（别处改了 / 刷新恢复 / 自己刚保存成功）才重建草稿。
 * 别的本地写入只会让 `projectRevision` 变化，不会触发这里——
 * 用户未保存的输入因此不会被无关的版本变化清掉。
 */
watch(storeProfileSignature, () => {
  syncFromStore()
})

function parseMembers(text: string): string[] {
  return text
    .split(/[、,，;；\s]+/)
    .map((name) => name.trim())
    .filter((name) => name !== '')
}

/** 已经有内容的字段个数：用于「已填写 N 项」与空状态判断 */
const filledCount = computed(() => {
  const info = profile.value
  if (info === null) return 0
  const values: Array<string | null> = [
    info.goal,
    info.expectedOutcome,
    info.researchPeriod,
    info.scope,
    info.outOfScope,
  ]
  const filledText = values.filter((value) => typeof value === 'string' && value.trim() !== '').length
  return info.memberNames.length > 0 ? filledText + 1 : filledText
})

const hasAnyContent = computed(() => filledCount.value > 0)

/** 表单是否与 store 一致：全部为空说明这次保存清空了所有内容 */
async function save(): Promise<void> {
  if (saving.value || readOnly.value) return
  const target = projectId.value
  saving.value = true
  savedHint.value = ''
  errorHint.value = ''

  try {
    // 空字符串交给 store 归一为 null（契约 13.1 约定 1）；这里只负责把
    // 「成员姓名」这一行拆成数组
    const input = {
      goal: draft.goal,
      expectedOutcome: draft.expectedOutcome,
      memberNames: parseMembers(draft.memberText),
      researchPeriod: draft.researchPeriod,
      scope: draft.scope,
      outOfScope: draft.outOfScope,
    }
    const invalid = validateProjectProfileInput(input)
    if (invalid !== null) {
      errorHint.value = invalid
      return
    }
    const result = props.cloudProject
      ? await cloud.updateProject({ projectId: props.cloudProject.projectId, profile: normalizeProjectProfile(input) })
      : store.updateProjectProfile(input)
    if (projectId.value !== target) return

    if (!result.ok) {
      errorHint.value = result.message
      return
    }

    savedHint.value = hasAnyContent.value
      ? `项目资料已保存（已填写 ${filledCount.value} 项）`
      : '项目资料已保存（当前为空）'
  } finally {
    saving.value = false
  }
}

/** 供外部（例如切换项目后）强制以 store 重建 */
function resetFromStore(): void {
  syncFromStore()
  savedHint.value = ''
  errorHint.value = ''
}

defineExpose({ resetFromStore })

/** 只用于展示：当前进请求的形态（页面不显示字段名，只用来判断「是否已进建议」） */
const inRequest = computed<ProjectProfile | null>(() => props.cloudProject?.profile ?? store.projectProfile)
</script>

<template>
  <form class="profile-form" :class="{ wide: props.layout === 'wide' }" @submit.prevent="save">
    <div class="field-grid">
      <div class="field">
        <label for="profile-goal">项目目标 <small>（一句话说明要解决什么）</small></label>
        <textarea
          id="profile-goal"
          v-model="draft.goal"
          maxlength="300"
          placeholder="例如：识别西北太平洋的海洋锋面并评估其对渔场的影响"
        ></textarea>
      </div>

      <div class="field">
        <label for="profile-outcome">预期产出 <small>（交付物，能验收的那种）</small></label>
        <textarea
          id="profile-outcome"
          v-model="draft.expectedOutcome"
          maxlength="300"
          placeholder="例如：一页方法对比表 + 可交互原型 + 4 页论文初稿"
        ></textarea>
      </div>

      <div class="field">
        <label for="profile-members">成员姓名 <small>（用顿号或逗号分隔）</small></label>
        <input id="profile-members" v-model="draft.memberText" placeholder="张三、李四、王五" />
      </div>

      <div class="field">
        <label for="profile-period">研究周期</label>
        <input id="profile-period" v-model="draft.researchPeriod" maxlength="100" placeholder="例如：2026 年 9 月至 12 月" />
      </div>

      <div class="field">
        <label for="profile-scope">项目范围 <small>（已确定要覆盖的部分）</small></label>
        <textarea
          id="profile-scope"
          v-model="draft.scope"
          maxlength="300"
          placeholder="例如：仅西北太平洋，时间范围 2015-2024"
        ></textarea>
      </div>

      <div class="field">
        <label for="profile-out">暂不处理 <small>（先划清边界，避免越做越散）</small></label>
        <textarea
          id="profile-out"
          v-model="draft.outOfScope"
          maxlength="300"
          placeholder="例如：全球海域、生物化学耦合过程"
        ></textarea>
      </div>
    </div>

    <div class="form-actions profile-foot">
      <button class="btn primary" type="submit" :disabled="saving || readOnly">
        {{ saving ? '保存中…' : '保存项目资料' }}
      </button>
      <p v-if="savedHint" class="hint ok">{{ savedHint }}</p>
      <p v-else-if="errorHint" class="hint error">{{ errorHint }}</p>
      <p v-else-if="hasAnyContent" class="hint">
        已填写 {{ filledCount }} 项。这些内容会在获取建议时一起交给 AI，不会拼成聊天文本。
      </p>
      <p v-else class="hint">
        还没有填写。补上项目目标与预期产出后，AI 的建议会更贴合你的课题。
      </p>
      <p v-if="inRequest === null && hasAnyContent" class="hint error">
        资料还没有进入请求，请先保存。
      </p>
    </div>
  </form>
</template>

<style scoped>
/* 字段两列排布：宽屏两列、窄屏自动一列；控件样式全部交给全局，避免两套输入框 */
.field-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s4) var(--s5); }
.profile-form.wide .field-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
.field { min-width: 0; }
.field label { margin: 0 0 6px; }
.field textarea { min-height: 52px; }

.profile-foot { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; margin-top: var(--s5); }
.profile-foot .hint { margin: 0; }
.hint.ok { color: var(--ok); }
.hint.error { color: var(--danger); }

@media (max-width: 900px) {
  .profile-form.wide .field-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
