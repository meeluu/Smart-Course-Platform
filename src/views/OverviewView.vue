<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import AmbientField from '@/components/AmbientField.vue'
import ProjectCreate from '@/components/ProjectCreate.vue'
import CloudProjectWorkbench from '@/components/CloudProjectWorkbench.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import { useActiveProject } from '@/composables/useActiveProject'
import { useWorkbenchStore } from '@/stores/workbench'

/**
 * 总览
 * ----------------------------------------------------------------------------
 * 只回答两件事：项目走到哪了、下一步做什么。
 * 其余内容按用途分到计划、记录、资料、顾问四个页面。
 */
const router = useRouter()
const store = useWorkbenchStore()
const { isCloud, hasProject, name, goal } = useActiveProject()

const cloudWorkbench = ref<{ startCreate: () => void } | null>(null)
const creating = computed(() => !isCloud.value && store.creating)

const localMeta = computed(() => {
  const current = store.current
  if (current === undefined) return ''
  return `${current.group} · ${current.members} · ${current.updated}`
})

function startCreate(): void {
  if (isCloud.value) {
    cloudWorkbench.value?.startCreate()
    return
  }
  store.showCreate()
}
</script>

<template>
  <AmbientField />
  <header class="page-head">
    <div class="page-head-main">
      <h1>{{ hasProject && !creating ? name : '总览' }}</h1>
      <p v-if="hasProject && !creating && goal">{{ goal }}</p>
      <p v-else-if="!hasProject" class="meta">
        先建一个项目，材料和成员信息可以之后再补。
        <RouterLink v-if="isCloud" to="/account">切到本地项目</RouterLink>
      </p>
      <p v-if="hasProject && !creating && !isCloud && localMeta" class="meta">{{ localMeta }}</p>
    </div>
    <div v-if="hasProject && !creating" class="page-head-actions">
      <button class="btn" type="button" @click="startCreate">新建项目</button>
      <button class="btn" type="button" @click="router.push('/map')">项目地图</button>
    </div>
  </header>

  <!-- 本地：创建项目（沿用原有创建流程） -->
  <ProjectCreate v-if="!isCloud && (!hasProject || creating)" />

  <!-- 云端：创建表单在组件内（无项目或点了「新建项目」时出现） -->
  <CloudProjectWorkbench v-if="isCloud" ref="cloudWorkbench" section="overview" />

  <!-- 本地：总览区块 -->
  <WorkbenchView v-else-if="hasProject" section="overview" />

</template>
