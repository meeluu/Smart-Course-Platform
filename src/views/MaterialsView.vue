<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import CloudProjectWorkbench from '@/components/CloudProjectWorkbench.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import { useActiveProject } from '@/composables/useActiveProject'

/**
 * 资料
 * ----------------------------------------------------------------------------
 * 项目基本信息、材料上传与解析、材料要点的逐条确认。
 * 只有确认过的要点才会进入 AI 依据，所以确认动作必须在这一页显眼。
 */
const router = useRouter()
const route = useRoute()
const { isCloud, hasProject } = useActiveProject()

/** 总览「去确认」会带上要打开的材料 */
const focusMaterial = computed(() => {
  const value = route.query.material
  return typeof value === 'string' ? value : undefined
})
</script>

<template>
  <header class="page-head">
    <div class="page-head-main">
      <h1>资料</h1>
      <p>项目目标、成员与材料都在这里。材料要点逐条确认之后，才会作为 AI 的依据。</p>
    </div>
    <div class="page-head-actions">
      <button class="btn" type="button" @click="router.push('/advisor')">去问顾问</button>
    </div>
  </header>

  <WorkbenchView v-if="hasProject && !isCloud" section="materials" :material="focusMaterial" />
  <CloudProjectWorkbench v-else-if="hasProject" section="materials" :focus-material="focusMaterial" />

  <section v-else class="card">
    <div class="card-b">
      <div class="empty-state">
        <h3>还没有项目</h3>
        <p>资料属于项目。先在总览建一个项目，再上传课程手册或数据说明。</p>
        <div class="empty-actions">
          <button class="btn primary" type="button" @click="router.push('/')">去总览</button>
        </div>
      </div>
    </div>
  </section>
</template>
