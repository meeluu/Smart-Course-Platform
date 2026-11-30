<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import ProjectMindMap from '@/components/ProjectMindMap.vue'
import { useCloudStore } from '@/stores/cloud'
import { usePlatformStore } from '@/stores/platform'
import type { TaskStatus } from '@/types/platform'

/**
 * 云端项目地图
 * ----------------------------------------------------------------------------
 * 结构与本地地图页一致：概览 → 地图主体 → 阶段/任务两列。
 * 页面级间距由 `.page` 的 section gap 负责，这里不写 margin，
 * 避免「容器 gap + 组件 margin」叠加成两种间距。
 */
const platform = usePlatformStore()
const cloud = useCloudStore()
const router = useRouter()
const project = computed(() => platform.cloudProjectView)
const emptyTitle = computed(() =>
  cloud.lastError ? '云端项目加载失败' : platform.cloudLoading ? '正在加载云端项目' : '还没有云端项目',
)
const milestones = computed(() => cloud.milestones.filter((item) => item.archivedAt === null))
const tasks = computed(() => project.value?.tasks ?? [])
const stats = computed(() => cloud.projectStats)

function statusText(status: TaskStatus): string {
  return status === 'doing' ? '进行中' : status === 'done' ? '已完成' : '未开始'
}

function statusClass(status: TaskStatus): string {
  return status === 'done' ? 'ok' : status === 'doing' ? 'accent' : ''
}
</script>

<template>
  <div v-if="!project" class="card cloud-map-state">
    <div class="card-h">{{ emptyTitle }}</div>
    <div class="card-b">
      <p v-if="cloud.lastError" class="cloud-map-error" role="alert">云端项目加载失败，请返回工作台重试。</p>
      <p v-else-if="platform.cloudLoading" class="empty">正在读取项目、阶段和任务…</p>
      <p v-else class="empty">还没有选中云端项目。先在工作台创建或选择一个项目，再回来看地图。</p>
      <button class="btn primary" type="button" @click="router.push('/')">返回工作台</button>
    </div>
  </div>

  <template v-else>
    <section class="card map-head">
      <div class="card-h">
        {{ project.name }}
        <span class="spacer"></span>
        <span class="tag accent mono-num">{{ stats.progress }}% 完成</span>
      </div>
      <div class="card-b">
        <p class="map-goal">{{ project.profile.goal || '还没有填写项目目标' }}</p>
        <p class="map-note mono-num">{{ stats.done }}/{{ stats.total }} 个任务已完成 · {{ milestones.length }} 个阶段</p>
      </div>
    </section>

    <section class="card map-body">
      <div class="card-h">项目地图</div>
      <div class="card-b">
        <div v-if="!cloud.tasksHydrated" class="empty">任务还没读出来，先不画任务节点；回工作台刷新后重试即可。</div>
        <ProjectMindMap v-else :project="project" />
      </div>
    </section>

    <div class="map-grid">
      <section class="card">
        <div class="card-h">
          阶段
          <span class="spacer"></span>
          <span class="tag mono-num">{{ milestones.length }}</span>
        </div>
        <div class="card-b">
          <p v-if="!milestones.length" class="empty">还没有阶段。回工作台在「阶段管理」里建第一个。</p>
          <div v-for="milestone in milestones" :key="milestone.milestoneId" class="map-stage">
            <div class="map-stage-top">
              <strong>{{ milestone.name }}</strong>
              <span class="tag mono-num">
                {{ milestone.taskStats.done }}/{{ milestone.taskStats.total }} · {{ milestone.taskStats.progress }}%
              </span>
            </div>
            <p>{{ milestone.goal || '暂未填写阶段目标' }}</p>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-h">
          任务状态
          <span class="spacer"></span>
          <span class="tag mono-num">{{ tasks.length }}</span>
        </div>
        <div class="card-b">
          <p v-if="cloud.tasksHydrated && !tasks.length" class="empty">还没有任务。回工作台把阶段拆成几次工作能做完的小事。</p>
          <div v-for="task in tasks" :key="task.id" class="map-task">
            <div class="map-task-top">
              <span class="map-task-title">{{ task.title }}</span>
              <span class="tag" :class="statusClass(task.status)">{{ statusText(task.status) }}</span>
            </div>
            <p v-if="task.doneCriteria" class="map-task-done">完成标准：{{ task.doneCriteria }}</p>
          </div>
        </div>
      </section>
    </div>
  </template>
</template>

<style scoped>
.cloud-map-state { width: 100%; max-width: 760px; align-self: center; }
.cloud-map-error { color: var(--warn); line-height: 1.6; margin-bottom: 12px; }

.map-goal { font-size: 15px; line-height: 1.7; color: var(--ink-2); max-width: 680px; }
.map-note { margin-top: 6px; font-size: 12.5px; color: var(--ink-4); }

.map-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--s4);
  align-items: start;
}

.map-stage { display: grid; gap: 5px; padding: 12px 0; border-top: 1px solid var(--line-soft); }
.map-stage:first-child { border-top: 0; padding-top: 0; }
.map-stage-top { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--s2); flex-wrap: wrap; }
.map-stage-top strong { font-size: 14px; font-weight: 600; line-height: 1.5; min-width: 0; overflow-wrap: anywhere; }
.map-stage p { font-size: 12.5px; color: var(--ink-3); line-height: 1.65; }

.map-task { display: grid; gap: 5px; padding: 12px 0; border-top: 1px solid var(--line-soft); }
.map-task:first-child { border-top: 0; padding-top: 0; }
.map-task-top { display: flex; align-items: flex-start; gap: var(--s2); }
.map-task-title { flex: 1; min-width: 0; font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
.map-task-done { font-size: 12.5px; color: var(--ink-3); line-height: 1.65; }

@media (max-width: 1100px) {
  .map-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
