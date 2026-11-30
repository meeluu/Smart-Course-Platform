<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import CloudProjectWorkbench from '@/components/CloudProjectWorkbench.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import { useActiveProject } from '@/composables/useActiveProject'

/**
 * 计划
 * ----------------------------------------------------------------------------
 * 阶段与任务的结构化维护：建阶段、拆任务、改状态、处理 AI 候选。
 * 本地项目没有手工建任务的入口，任务来自认领建议，这里如实说明并给出跳转。
 */
const router = useRouter()
const route = useRoute()
const { isCloud, hasProject } = useActiveProject()
</script>

<template>
  <header class="page-head">
    <div class="page-head-main">
      <h1>计划</h1>
      <p>阶段是一次能收尾的工作，任务是几次工作能做完的事。完成标准写清楚，收尾时不用凭感觉。</p>
    </div>
    <div class="page-head-actions">
      <button class="btn" type="button" @click="router.push('/map')">项目地图</button>
    </div>
  </header>

  <WorkbenchView v-if="hasProject && !isCloud" section="plan" />
  <CloudProjectWorkbench v-else-if="hasProject" section="plan" :focus-stage="route.query.start === 'stage'" />

  <section v-else class="card">
    <div class="card-b">
      <div class="empty-state">
        <h3>还没有项目</h3>
        <p>计划的载体是项目。先去总览建一个，再回来拆阶段和任务。</p>
        <div class="empty-actions">
          <button class="btn primary" type="button" @click="router.push('/')">去总览</button>
        </div>
      </div>
    </div>
  </section>
</template>
