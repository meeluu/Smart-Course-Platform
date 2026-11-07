<script setup lang="ts">
import { useRouter } from 'vue-router'
import CloudProjectWorkbench from '@/components/CloudProjectWorkbench.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import { useActiveProject } from '@/composables/useActiveProject'

/**
 * 顾问
 * ----------------------------------------------------------------------------
 * AI 建议、顾问给的步骤、以及就此提问。回答来源（模型 / 服务端规则 / 本地规则）
 * 仍然逐条标注，不合并、不隐瞒。
 */
const router = useRouter()
const { isCloud, hasProject } = useActiveProject()
</script>

<template>
  <header class="page-head">
    <div class="page-head-main">
      <h1>顾问</h1>
      <p>结合当前阶段、任务、进展和已确认的材料要点给下一步；回答会标明来源，可以据此判断可信度。</p>
    </div>
    <div class="page-head-actions">
      <button class="btn" type="button" @click="router.push('/papers')">论文推荐</button>
    </div>
  </header>

  <WorkbenchView v-if="hasProject && !isCloud" section="advisor" />
  <CloudProjectWorkbench v-else-if="hasProject" section="advisor" />

  <section v-else class="card">
    <div class="card-b">
      <div class="empty-state">
        <h3>还没有项目</h3>
        <p>顾问要读项目的状态才能给建议。先在总览建一个项目。</p>
        <div class="empty-actions">
          <button class="btn primary" type="button" @click="router.push('/')">去总览</button>
        </div>
      </div>
    </div>
  </section>
</template>
