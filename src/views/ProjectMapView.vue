<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import ProjectMindMap from '@/components/ProjectMindMap.vue'
import CloudProjectMapView from '@/components/CloudProjectMapView.vue'
import { milestoneStatusText, taskStatusText } from '@/domain/progress'
import { useWorkbenchStore } from '@/stores/workbench'
import { usePlatformStore } from '@/stores/platform'
import type { Milestone } from '@/types/platform'

/**
 * 项目地图（独立页面）
 * ----------------------------------------------------------------------------
 * 把「这个项目现在走到哪儿了」单独摊开：
 *   当前项目 → 项目地图（复用 ProjectMindMap）→ 里程碑 → 任务状态。
 *
 * 页面只做排版与空状态，地图本身不在这里重画；所有数据都读 store 的当前项目，
 * 所以切换项目后地图、里程碑、任务会一起更新。
 *
 * 页面级间距由 `.page` 统一负责，这里不写 margin-bottom，避免和容器 gap 叠加。
 */
const store = useWorkbenchStore()
const platform = usePlatformStore()
const router = useRouter()

const project = computed(() => store.current)
const tasks = computed(() => project.value?.tasks ?? [])
const milestones = computed(() => project.value?.ms ?? [])

const statusCounts = computed(() => ({
  todo: tasks.value.filter((task) => task.status === 'todo').length,
  doing: tasks.value.filter((task) => task.status === 'doing').length,
  done: tasks.value.filter((task) => task.status === 'done').length,
}))

function milestoneBadge(milestone: Milestone, index: number) {
  if (milestone.s === 'done') return { cls: 'ms-dot ms-done', text: '✓' }
  if (milestone.s === 'cur') return { cls: 'ms-dot ms-cur', text: String(index + 1) }
  return { cls: 'ms-dot ms-todo', text: String(index + 1) }
}

/** 状态 + 说明；两个一样时只显示一次，避免出现「未开始 · 未开始」 */
function milestoneSubText(milestone: Milestone): string {
  const status = milestoneStatusText(milestone.s)
  const sub = (milestone.sub ?? '').trim()
  return milestone.s === 'done' || ['', '未开始', '进行中', '已完成'].includes(sub) ? status : `${status} · ${sub}`
}

function switchProject(event: Event) {
  store.selectProject((event.target as HTMLSelectElement).value)
}
</script>

<template>
  <header class="page-head">
    <div class="page-head-main">
      <h1>项目地图</h1>
      <p>把当前项目的阶段、任务和完成度摊在一张图上看；还没读出来的部分会如实标出，不会画成「没有」。</p>
    </div>
    <div class="page-head-actions">
      <button class="btn" type="button" @click="router.push('/plan')">回计划</button>
    </div>
  </header>

  <CloudProjectMapView v-if="platform.isCloudSource" />

  <template v-else>
    <!-- 还没有项目：给出创建提示 -->
    <div v-if="!project" class="card">
      <div class="card-h">还没有项目</div>
      <div class="card-b">
        <div class="empty-state compact spacious">
          <p>还没有可以展示的项目。先到「工作台」创建项目，地图会显示这个项目的阶段与任务状态。</p>
          <div class="empty-actions">
            <button class="btn primary" @click="router.push('/')">去工作台创建项目</button>
          </div>
        </div>
      </div>
    </div>

    <template v-else>
      <!-- 当前项目：一行读完，不再单独占一张高卡 -->
      <section class="card">
        <div class="card-b project-line">
          <div class="project-pick">
            <label class="sr-only" for="map-project">当前项目</label>
            <div class="select-wrap">
              <select id="map-project" class="proj-select" :value="project.projectId" @change="switchProject">
                <option v-for="item in store.projects" :key="item.projectId" :value="item.projectId">
                  {{ item.name }}
                </option>
              </select>
            </div>
          </div>
          <p class="project-meta">
            {{ project.group }} · {{ project.members }} · {{ project.updated }}
          </p>
          <span class="tag accent mono-num">{{ milestones.length }} 个阶段</span>
        </div>
      </section>

      <!-- 地图主体：全宽，把画布留够 -->
      <section class="card">
        <div class="card-h">
          项目地图
          <span class="spacer"></span>
          <span class="meta mono-num">{{ tasks.length }} 个任务</span>
        </div>
        <div class="card-b">
          <div v-if="!tasks.length" class="empty">
            这个项目还没有任务。先到「工作台」获取下一步建议并认领一步，地图会随着任务状态一起更新。
          </div>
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
            <p v-if="!milestones.length" class="empty">
              这个项目还没有阶段。上传材料、写下项目目标或提交第一条进展后，AI 会给出阶段划分。
            </p>
            <div v-for="(milestone, index) in milestones" :key="`${index}-${milestone.t}`" class="ms-row">
              <div :class="milestoneBadge(milestone, index).cls">{{ milestoneBadge(milestone, index).text }}</div>
              <div class="ms-main">
                <div class="ms-name">{{ milestone.t }}</div>
                <div class="ms-sub">{{ milestoneSubText(milestone) }}</div>
                <div v-if="milestone.s === 'cur'" class="ms-bar"><i :style="`width:${milestone.p}%`"></i></div>
              </div>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-h">
            任务状态
            <span class="spacer"></span>
            <span class="meta mono-num">
              未开始 {{ statusCounts.todo }} · 进行中 {{ statusCounts.doing }} · 已完成 {{ statusCounts.done }}
            </span>
          </div>
          <div class="card-b">
            <p v-if="!tasks.length" class="empty">还没有任务。任务会在你认领「AI 下一步建议」后出现在这里。</p>
            <div v-for="task in tasks" :key="task.id" class="map-task">
              <div class="map-task-top">
                <span class="map-task-title">{{ task.title }}</span>
                <span class="tag" :class="task.status === 'done' ? 'ok' : task.status === 'doing' ? 'accent' : ''">
                  {{ taskStatusText(task.status) }}
                </span>
              </div>
              <div v-if="task.doneCriteria" class="map-task-done">完成标准：{{ task.doneCriteria }}</div>
            </div>
          </div>
        </section>
      </div>
    </template>
  </template>
</template>

<style scoped>
/* 当前项目：一行读完 */
.project-line {
  display: flex; align-items: center; gap: var(--s4); flex-wrap: wrap;
  padding-top: var(--s3); padding-bottom: var(--s3);
}
.project-pick { flex: 0 1 320px; min-width: 200px; }
.project-meta {
  flex: 1 1 240px; min-width: 0;
  font-size: 13px; color: var(--ink-4); line-height: 1.6; word-break: keep-all; overflow-wrap: break-word;
}

/* 阶段与任务：两列自然高度 */
.map-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--s4);
  align-items: start;
}

/* 阶段行 */
.ms-row { display: flex; align-items: flex-start; gap: var(--s3); padding: 12px 0; border-top: 1px solid var(--line-soft); }
.ms-row:first-child { border-top: 0; padding-top: 0; }
.ms-dot {
  width: 24px; height: 24px; border-radius: 50%; flex: none; margin-top: 1px;
  display: flex; align-items: center; justify-content: center;
  font-size: 12px; font-weight: 600;
}
.ms-done { background: var(--ok-soft); color: var(--ok); }
.ms-cur { background: var(--accent); color: var(--on-accent); }
.ms-todo { background: var(--surface-3); color: var(--ink-4); }
.ms-main { flex: 1; min-width: 0; }
.ms-name { font-size: 14px; font-weight: 500; line-height: 1.5; overflow-wrap: anywhere; }
.ms-sub { margin-top: 2px; font-size: 12.5px; color: var(--ink-4); line-height: 1.6; }
.ms-bar { margin-top: 8px; height: 4px; border-radius: 2px; background: var(--surface-3); overflow: hidden; }
.ms-bar i { display: block; height: 100%; border-radius: 2px; background: var(--accent); }

/* 任务行：分隔线，不套第二层卡片 */
.map-task { display: grid; gap: 5px; padding: 12px 0; border-top: 1px solid var(--line-soft); }
.map-task:first-child { border-top: 0; padding-top: 0; }
.map-task-top { display: flex; align-items: flex-start; gap: var(--s2); }
.map-task-title { flex: 1; min-width: 0; font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
.map-task-done { font-size: 12.5px; color: var(--ink-3); line-height: 1.65; }

@media (max-width: 1100px) {
  .map-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 760px) {
  .project-pick { flex: 1 1 100%; }
}
</style>
