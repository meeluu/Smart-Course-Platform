<script setup lang="ts">
import { useRouter } from 'vue-router'
import CloudProjectWorkbench from '@/components/CloudProjectWorkbench.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import { useActiveProject } from '@/composables/useActiveProject'

/**
 * 记录
 * ----------------------------------------------------------------------------
 * 写一条进展、写一条工作记录、回看更正历史。
 * 这是 AI 下一次建议的唯一依据，所以单独成页，不和其它内容抢位置。
 */
const router = useRouter()
const { isCloud, hasProject } = useActiveProject()
</script>

<template>
  <header class="page-head">
    <div class="page-head-main">
      <h1>记录</h1>
      <p>每做完一步记一条：做了什么、发现了什么。下次打开项目，AI 按这些记录给建议。</p>
    </div>
    <div class="page-head-actions">
      <button class="btn" type="button" @click="router.push('/advisor')">看 AI 建议</button>
    </div>
  </header>

  <WorkbenchView v-if="hasProject && !isCloud" section="records" />
  <CloudProjectWorkbench v-else-if="hasProject" section="records" />

  <section v-else class="card">
    <div class="card-b">
      <div class="empty-state">
        <h3>还没有项目</h3>
        <p>记录挂在项目和任务上。先在总览建一个项目。</p>
        <div class="empty-actions">
          <button class="btn primary" type="button" @click="router.push('/')">去总览</button>
        </div>
      </div>
    </div>
  </section>
</template>
