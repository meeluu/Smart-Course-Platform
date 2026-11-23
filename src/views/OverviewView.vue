<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import { useRouter } from 'vue-router'
import AmbientField from '@/components/AmbientField.vue'
import ProjectCreate from '@/components/ProjectCreate.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import { useActiveProject } from '@/composables/useActiveProject'
import { useWorkbenchStore } from '@/stores/workbench'

/**
 * 云端工作台按需加载：本地模式不会渲染它，因此首屏不必下载这份代码。
 * 它只在 `isCloud` 为真时进入渲染，动态 import 也就在那一刻才发生。
 */
const CloudProjectWorkbench = defineAsyncComponent(() => import('@/components/CloudProjectWorkbench.vue'))

/**
 * 总览
 * ----------------------------------------------------------------------------
 * 只回答两件事：项目走到哪了、下一步做什么。
 * 其余内容按用途分到计划、记录、资料、顾问四个页面。
 */
const router = useRouter()
const store = useWorkbenchStore()
const { isCloud, hasProject, name, goal, short } = useActiveProject()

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
      <p v-else-if="!hasProject" class="meta">还没有项目。先建一个，材料与成员信息之后都能补。</p>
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

  <p v-if="isCloud && !hasProject" class="meta shortcut-hint">
    还没有云端项目。也可以
    <RouterLink to="/account">切到本地项目</RouterLink>
    ，本地项目不需要账号。
  </p>
  <p v-if="isCloud && hasProject && short" class="sr-only">当前项目短名 {{ short }}</p>
</template>

<style scoped>
.shortcut-hint { margin-top: 16px; }
</style>
