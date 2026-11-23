<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Project } from '@/types/platform'
import { CHINESE_NUM } from '@/stores/workbench'
import { milestoneStatusText, taskStatusText } from '@/domain/progress'

/**
 * 项目地图
 * ----------------------------------------------------------------------------
 * 三列：阶段 → 项目 → 步骤，方向始终是从左到右。
 *
 * 布局不写死画布，全部由内容算出来：
 *   1. 每个节点先按可用宽度折行，再按行数定高；
 *   2. 两列各自排完后，取较高的一列作为内容高度，另一列垂直居中；
 *   3. 画布宽高 = 内容实际边界 + 内边距，因此不会出现大块空白画布；
 *   4. 连线端点取自节点边缘中点，不穿过任何文字。
 *
 * 数据只读 `project.ms` / `project.steps`，不改结构、不改字段；
 * 桌面画 SVG，窄屏换成分层列表（同一份节点数据），不把横向大图硬塞进手机。
 */

const props = defineProps<{ project: Project }>()

/* ---------------------------------------------------------------- 尺寸常量 */

const PAD = 16
const LABEL_H = 30
const NODE_GAP = 10
const COL_GAP = 96
const COL_MS = 208
const COL_ROOT = 244
const COL_STEP = 272
const ROOT_H = 112

const TITLE_FS = 12.5
const TITLE_LH = 16
const STATUS_LH = 15
const PAD_Y = 10
const STATUS_GAP = 6

const ZOOM_MIN = 0.6
const ZOOM_MAX = 1.8
const ZOOM_STEP = 0.15

/** 首次进入的可见高度上限：超过就等比缩小，保证核心节点在一屏内 */
const FIT_MAX_H = 680
/** 最小可读宽度：再小就不缩了，改为纵向滚动 */
const FIT_MIN_W = 600

type Tone = 'done' | 'cur' | 'todo'

interface MapNode {
  key: string
  index: number
  lines: string[]
  status: string
  tone: Tone
  /** 完整文本：折行或截断后仍能通过原生 tooltip 读到 */
  full: string
  x: number
  y: number
  w: number
  h: number
  centerY: number
}

interface MapLink {
  key: string
  d: string
  live: boolean
}

/* ---------------------------------------------------------------- 文本折行 */

/** 粗略字符宽度：中日韩全角按 1em，拉丁与数字按半角估算 */
function glyphWidth(ch: string, fs: number): number {
  const code = ch.codePointAt(0) ?? 0
  if (code >= 0x2e80) return fs
  if (ch === ' ') return fs * 0.28
  if (ch >= 'A' && ch <= 'Z') return fs * 0.64
  if (ch >= 'a' && ch <= 'z') return fs * 0.52
  if (ch >= '0' && ch <= '9') return fs * 0.56
  return fs * 0.46
}

function textWidth(text: string, fs: number): number {
  return [...text].reduce((sum, ch) => sum + glyphWidth(ch, fs), 0)
}

/** 行首不放收尾标点 */
const CLOSING = '，。、；：？！）》」』】·'

/** 只做折行，不限行数 */
function breakLines(text: string, maxWidth: number, fs: number): string[] {
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  const lines: string[] = []
  let line = ''
  let width = 0

  for (const ch of chars) {
    const w = glyphWidth(ch, fs)
    if (width + w > maxWidth && line !== '') {
      if (CLOSING.includes(ch)) {
        lines.push(line + ch)
        line = ''
        width = 0
        continue
      }
      lines.push(line)
      line = ch
      width = w
      continue
    }
    line += ch
    width += w
  }

  if (line !== '') lines.push(line)
  return lines
}

/**
 * 折行并限制行数；超出时末行截断加省略号。
 * 拼接所有行即原文（中文无空格），因此文本内容不会因为折行而改变。
 */
function wrapText(text: string, maxWidth: number, fs: number, maxLines: number): string[] {
  const all = breakLines(String(text), maxWidth, fs)
  if (all.length === 0) return ['未命名']
  if (all.length <= maxLines) return all

  const kept = all.slice(0, maxLines)
  let last = kept[maxLines - 1] ?? ''
  while (last.length > 0 && textWidth(`${last}…`, fs) > maxWidth) last = last.slice(0, -1)
  kept[maxLines - 1] = `${last}…`
  return kept
}

/* ------------------------------------------------------------------ 布局 */

const layout = computed(() => {
  const project = props.project

  /* 阶段列 */
  const msNodes: MapNode[] = []
  let msCursor = 0
  project.ms.forEach((milestone, index) => {
    const title = `${CHINESE_NUM[index] ?? String(index + 1)} ${milestone.t}`
    const lines = wrapText(title, COL_MS - 26, TITLE_FS, 2)
    const h = PAD_Y * 2 + lines.length * TITLE_LH + STATUS_GAP + STATUS_LH
    msNodes.push({
      key: `ms-${index}`,
      index,
      lines,
      status: milestone.s === 'cur'
        ? `${milestoneStatusText(milestone.s)} · ${milestone.p}%`
        : milestoneStatusText(milestone.s),
      tone: milestone.s,
      full: title,
      x: 0,
      y: msCursor,
      w: COL_MS,
      h,
      centerY: 0,
    })
    msCursor += h + NODE_GAP
  })
  const msHeights = msNodes.reduce((sum, node) => sum + node.h, 0)
  const msTotal = msHeights + Math.max(0, msNodes.length - 1) * NODE_GAP

  /* 步骤列 */
  const stepNodes: MapNode[] = []
  let stepCursor = 0
  project.steps.forEach((step, index) => {
    const title = `步骤${index + 1} ${step.t}`
    const lines = wrapText(title, COL_STEP - 26, TITLE_FS, 2)
    const h = PAD_Y * 2 + lines.length * TITLE_LH + STATUS_GAP + STATUS_LH
    const status = step.status === undefined
      ? `建议：${step.owner} · AI 追踪中`
      : `${taskStatusText(step.status)} · AI 追踪中`
    stepNodes.push({
      key: `st-${step.taskId ?? index}`,
      index,
      lines,
      status,
      tone: step.status === 'done' ? 'done' : step.status === 'doing' ? 'cur' : 'todo',
      full: title,
      x: 0,
      y: stepCursor,
      w: COL_STEP,
      h,
      centerY: 0,
    })
    stepCursor += h + NODE_GAP
  })
  const stepHeights = stepNodes.reduce((sum, node) => sum + node.h, 0)
  const stepTotal = stepHeights + Math.max(0, stepNodes.length - 1) * NODE_GAP

  /* 画布：按实际内容算，不留空画布 */
  const hasMs = msNodes.length > 0
  const hasSteps = stepNodes.length > 0
  const contentH = Math.max(msTotal, stepTotal, ROOT_H)

  const xMs = PAD
  const xRoot = PAD + (hasMs ? COL_MS + COL_GAP : 0)
  const xStep = xRoot + COL_ROOT + (hasSteps ? COL_GAP : 0)
  const width = xStep + (hasSteps ? COL_STEP : 0) + PAD
  const height = LABEL_H + contentH + PAD

  /*
   * 两列都铺满同一个内容高度：节点少的那一列把间距拉开，
   * 而不是上下各留一大块空白（那看起来像「还没画完」）。
   */
  const spread = (nodes: MapNode[], x: number): void => {
    if (nodes.length === 0) return
    const sum = nodes.reduce((acc, node) => acc + node.h, 0)
    // 间距上限 46：再大就成了互不相干的散卡；多余空间上下均分
    const natural = nodes.length > 1 ? (contentH - sum) / (nodes.length - 1) : 0
    const gap = Math.min(46, Math.max(NODE_GAP, natural))
    const used = sum + Math.max(0, nodes.length - 1) * gap
    let cursor = LABEL_H + Math.max(0, (contentH - used) / 2)
    nodes.forEach((node) => {
      node.x = x
      node.y = cursor
      node.centerY = cursor + node.h / 2
      cursor += node.h + gap
    })
  }

  spread(msNodes, xMs)
  spread(stepNodes, xStep)

  const rootY = LABEL_H + (contentH - ROOT_H) / 2
  const rootCenterY = rootY + ROOT_H / 2

  /* 连线：阶段 → 项目 → 步骤，端点都在节点边缘中点 */
  const links: MapLink[] = []
  const bezier = (x1: number, y1: number, x2: number, y2: number): string => {
    const control = Math.max(28, (x2 - x1) * 0.55)
    return `M${x1} ${y1} C${x1 + control} ${y1}, ${x2 - control} ${y2}, ${x2} ${y2}`
  }

  msNodes.forEach((node) => {
    links.push({
      key: `link-${node.key}`,
      d: bezier(xMs + COL_MS, node.centerY, xRoot, rootCenterY),
      live: node.tone === 'cur',
    })
  })
  stepNodes.forEach((node) => {
    links.push({
      key: `link-${node.key}`,
      d: bezier(xRoot + COL_ROOT, rootCenterY, xStep, node.centerY),
      live: node.tone === 'cur',
    })
  })

  const done = project.tasks.filter((task) => task.status === 'done').length

  return {
    width,
    height,
    xRoot,
    rootY,
    msNodes,
    stepNodes,
    links,
    labels: {
      ms: { x: xMs + COL_MS / 2 },
      root: { x: xRoot + COL_ROOT / 2 },
      step: hasSteps ? { x: xStep + COL_STEP / 2 } : null,
    },
    // 根节点是「项目本体」：用完整名称，最多三行；短名只留给标签
    rootLines: wrapText(project.name || project.short, COL_ROOT - 40, 13.5, 3),
    rootMeta: `${done}/${project.tasks.length} 个任务完成`,
    empty: !hasMs && !hasSteps,
  }
})

const viewBox = computed(() => `0 0 ${Math.round(layout.value.width)} ${Math.round(layout.value.height)}`)

/* 默认 fit：先按高度上限算出理想宽度，再不超过容器宽、也不放得比原尺寸大太多 */
const viewport = ref<HTMLElement | null>(null)
const containerWidth = ref(0)
const fitWidth = computed(() => {
  const { width, height } = layout.value
  const byHeight = (FIT_MAX_H * width) / height
  return Math.round(Math.max(FIT_MIN_W, Math.min(width * 1.05, byHeight)))
})
const baseWidth = computed(() => {
  const fit = fitWidth.value
  return containerWidth.value > 0 ? Math.min(containerWidth.value, fit) : fit
})
const svgWidth = computed(() => `${Math.round(baseWidth.value * scale.value)}px`)

/* ------------------------------------------------------------------ 缩放 */

const scale = ref(1)

function zoomBy(delta: number): void {
  const next = Math.round((scale.value + delta) * 100) / 100
  scale.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next))
}

function resetZoom(): void {
  scale.value = 1
}

/* -------------------------------------------------------------- 移动端视图 */

const compact = ref(false)
let media: MediaQueryList | null = null

function syncCompact(event: MediaQueryListEvent): void {
  compact.value = event.matches
}

let observer: ResizeObserver | null = null

function measure(): void {
  const element = viewport.value
  if (element === null) return
  containerWidth.value = element.clientWidth
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver === 'function' && viewport.value !== null) {
    observer = new ResizeObserver(measure)
    observer.observe(viewport.value)
  }

  // 测试环境与老浏览器可能没有 matchMedia：没有就按桌面视图渲染
  if (typeof window.matchMedia !== 'function') return
  media = window.matchMedia('(max-width: 860px)')
  compact.value = media.matches
  media.addEventListener('change', syncCompact)
})

onBeforeUnmount(() => {
  media?.removeEventListener('change', syncCompact)
  observer?.disconnect()
  observer = null
})
</script>

<template>
  <div class="mindmap">
    <div class="map-bar">
      <ul class="map-legend" aria-label="图例">
        <li><i class="dot done" aria-hidden="true"></i>已完成</li>
        <li><i class="dot cur" aria-hidden="true"></i>进行中</li>
        <li><i class="dot todo" aria-hidden="true"></i>未开始</li>
      </ul>

      <div v-if="!compact" class="map-zoom">
        <button class="zoom-btn" type="button" aria-label="缩小地图" @click="zoomBy(-ZOOM_STEP)">−</button>
        <button class="zoom-btn wide" type="button" @click="resetZoom">适应画布</button>
        <button class="zoom-btn" type="button" aria-label="放大地图" @click="zoomBy(ZOOM_STEP)">＋</button>
        <span class="zoom-value mono-num" aria-live="polite">{{ Math.round(scale * 100) }}%</span>
      </div>
    </div>

    <!-- 窄屏：分层列表，阶段与步骤一个不少，也不需要横向拖拽 -->
    <ol v-if="compact" class="map-outline">
      <li v-if="layout.msNodes.length" class="outline-group">
        <h3>阶段</h3>
        <ul>
          <li v-for="node in layout.msNodes" :key="node.key" class="outline-item" :class="`tone-${node.tone}`">
            <span class="outline-title">{{ node.full }}</span>
            <span class="outline-status">{{ node.status }}</span>
          </li>
        </ul>
      </li>
      <li v-if="layout.stepNodes.length" class="outline-group">
        <h3>当前实际步骤</h3>
        <ul>
          <li v-for="node in layout.stepNodes" :key="node.key" class="outline-item" :class="`tone-${node.tone}`">
            <span class="outline-title">{{ node.full }}</span>
            <span class="outline-status">{{ node.status }}</span>
          </li>
        </ul>
      </li>
    </ol>

    <div v-else ref="viewport" class="map-viewport">
      <svg
        class="map-svg"
        :viewBox="viewBox"
        :style="{ width: svgWidth }"
        role="img"
        aria-label="项目地图"
      >
        <!-- 列标签 -->
        <g class="map-labels" aria-hidden="true">
          <text :x="layout.labels.ms.x" y="18" text-anchor="middle">阶段</text>
          <text :x="layout.labels.root.x" y="18" text-anchor="middle">项目</text>
          <text v-if="layout.labels.step" :x="layout.labels.step.x" y="18" text-anchor="middle">当前实际步骤</text>
        </g>

        <!-- 连线先画，永远在节点下面 -->
        <g class="map-links">
          <path
            v-for="link in layout.links"
            :key="link.key"
            class="link"
            :class="{ 'is-live': link.live }"
            :d="link.d"
          />
        </g>

        <!-- 阶段节点 -->
        <g
          v-for="node in layout.msNodes"
          :key="node.key"
          class="map-node"
          :class="`tone-${node.tone}`"
          :style="{ '--i': node.index }"
        >
          <title>{{ node.full }}</title>
          <rect
            v-if="node.tone === 'cur'"
            class="node-halo"
            :x="node.x - 5"
            :y="node.y - 5"
            :width="node.w + 10"
            :height="node.h + 10"
            rx="12"
          />
          <rect class="node-shell" :x="node.x" :y="node.y" :width="node.w" :height="node.h" rx="10" />
          <text class="node-title" text-anchor="middle">
            <tspan
              v-for="(line, i) in node.lines"
              :key="i"
              :x="node.x + node.w / 2"
              :y="node.y + PAD_Y + TITLE_LH * (i + 1) - 4"
            >{{ line }}</tspan>
          </text>
          <text
            class="node-status"
            :x="node.x + node.w / 2"
            :y="node.y + PAD_Y + node.lines.length * TITLE_LH + STATUS_GAP + 12"
            text-anchor="middle"
          >{{ node.status }}</text>
        </g>

        <!-- 项目本体：最高层级 -->
        <g class="map-root" :style="{ '--i': 0 }">
          <title>{{ project.name }}</title>
          <rect class="root-shell" :x="layout.xRoot" :y="layout.rootY" :width="COL_ROOT" :height="ROOT_H" rx="14" />
          <text class="root-title" text-anchor="middle">
            <tspan
              v-for="(line, i) in layout.rootLines"
              :key="i"
              :x="layout.xRoot + COL_ROOT / 2"
              :y="layout.rootY + 28 + i * 18"
            >{{ line }}</tspan>
          </text>
          <text class="root-meta" :x="layout.xRoot + COL_ROOT / 2" :y="layout.rootY + ROOT_H - 16" text-anchor="middle">
            {{ layout.rootMeta }}
          </text>
        </g>

        <!-- 步骤节点 -->
        <g
          v-for="node in layout.stepNodes"
          :key="node.key"
          class="map-node"
          :class="`tone-${node.tone}`"
          :style="{ '--i': node.index + layout.msNodes.length }"
        >
          <title>{{ node.full }}</title>
          <rect
            v-if="node.tone === 'cur'"
            class="node-halo"
            :x="node.x - 5"
            :y="node.y - 5"
            :width="node.w + 10"
            :height="node.h + 10"
            rx="12"
          />
          <rect class="node-shell" :x="node.x" :y="node.y" :width="node.w" :height="node.h" rx="10" />
          <text class="node-title" text-anchor="middle">
            <tspan
              v-for="(line, i) in node.lines"
              :key="i"
              :x="node.x + node.w / 2"
              :y="node.y + PAD_Y + TITLE_LH * (i + 1) - 4"
            >{{ line }}</tspan>
          </text>
          <text
            class="node-status"
            :x="node.x + node.w / 2"
            :y="node.y + PAD_Y + node.lines.length * TITLE_LH + STATUS_GAP + 12"
            text-anchor="middle"
          >{{ node.status }}</text>
        </g>

        <text v-if="layout.empty" x="20" y="60" class="node-status">这个项目还没有阶段和任务。</text>
      </svg>
    </div>
  </div>
</template>

<style scoped>
.mindmap { display: grid; gap: var(--s3); }

/* ---------------------------------------------------------------- 工具条 */

.map-bar {
  display: flex; align-items: center; justify-content: space-between;
  gap: var(--s3); flex-wrap: wrap;
}
.map-legend { display: flex; align-items: center; gap: 14px; list-style: none; }
.map-legend li { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-3); }
.dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.dot.done { background: var(--ok); }
.dot.cur { background: var(--accent); box-shadow: 0 0 0 3px rgba(20, 83, 154, .12); }
.dot.todo { background: var(--ink-4); opacity: .55; }

.map-zoom { display: flex; align-items: center; gap: 4px; }
.zoom-btn {
  min-width: 30px; height: 30px; padding: 0 8px;
  border: 1px solid var(--line); border-radius: var(--r-sm);
  background: var(--surface); color: var(--ink-2);
  font-size: 14px; line-height: 1;
  transition: background var(--dur-1) var(--ease), border-color var(--dur-1) var(--ease);
}
.zoom-btn.wide { font-size: 12.5px; padding: 0 10px; }
.zoom-btn:hover { background: var(--surface-2); border-color: var(--accent-line); color: var(--accent-deep); }
.zoom-value { min-width: 42px; text-align: right; font-size: 12.5px; color: var(--ink-4); }

/* ---------------------------------------------------------------- 画布 */

.map-viewport {
  display: flex; justify-content: center;
  overflow-x: auto; overflow-y: hidden; padding-bottom: 2px;
}
.map-svg { display: block; height: auto; flex: none; }

.map-labels text {
  font-size: 12px; font-weight: 600; letter-spacing: .04em;
  fill: var(--ink-4);
}

/* 连线：低对比中性线；当前路径才用品牌色 */
.link { fill: none; stroke: var(--line); stroke-width: 1.6; }
.link.is-live {
  stroke: var(--accent-line);
  stroke-width: 1.8;
  stroke-dasharray: 5 7;
  animation: link-flow 1.6s linear infinite;
}
@keyframes link-flow { to { stroke-dashoffset: -24; } }

/* 节点 */
.node-shell {
  fill: var(--surface-2);
  stroke: var(--line);
  stroke-width: 1;
  transition: fill var(--dur-1) var(--ease), stroke var(--dur-1) var(--ease);
}
.node-title { font-size: 12.5px; font-weight: 600; }
.node-status { font-size: 11.5px; }

.tone-done .node-shell { fill: var(--ok-soft); stroke: var(--ok-line); }
.tone-done .node-title { fill: var(--ok); }
.tone-done .node-status { fill: var(--ok); opacity: .78; }

.tone-cur .node-shell { fill: var(--accent-soft); stroke: var(--accent-line); }
.tone-cur .node-title { fill: var(--accent-deep); }
.tone-cur .node-status { fill: var(--accent); }

.tone-todo .node-shell { fill: var(--surface-2); stroke: var(--line); }
.tone-todo .node-title { fill: var(--ink-3); }
.tone-todo .node-status { fill: var(--ink-4); }

/* 当前节点的低频呼吸：只有一层外发光，不做闪烁 */
.node-halo {
  fill: none;
  stroke: var(--accent);
  stroke-width: 6;
  opacity: .28;
  animation: node-breathe 4.5s ease-in-out infinite;
}
@keyframes node-breathe {
  0%, 100% { opacity: .22; }
  50% { opacity: .45; }
}

/* 项目本体：唯一使用实心强调色的节点 */
.root-shell { fill: var(--accent); }
.root-title { font-size: 13.5px; font-weight: 600; fill: var(--on-accent); }
.root-meta { font-size: 11.5px; fill: rgba(255, 255, 255, .78); }

/* 有序揭示：同屏最多 12 段，40ms 一段 */
.map-node, .map-root {
  animation: node-in .45s var(--ease) both;
  animation-delay: calc(var(--i, 0) * 40ms);
}
@keyframes node-in {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: none; }
}

/* 桌面指针：轻微抬起 + 描边加深，不做缩放 */
@media (hover: hover) and (pointer: fine) {
  .map-node { transition: transform .2s var(--ease); }
  .map-node:hover { transform: translateY(-2px); }
  .map-node:hover .node-shell { stroke: var(--accent-line); }
}

/* ---------------------------------------------------------------- 窄屏列表 */

.map-outline { display: grid; gap: var(--s5); list-style: none; }
/* 平板宽度够放两列：左阶段、右步骤，顺序不乱 */
@media (min-width: 640px) {
  .map-outline { grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); align-items: start; }
}
.outline-group h3 {
  font-size: 12.5px; font-weight: 600; letter-spacing: .04em;
  color: var(--ink-4); margin-bottom: 8px;
}
.outline-group ul { display: grid; gap: 8px; list-style: none; }
.outline-item {
  display: grid; gap: 3px;
  padding: 11px 14px;
  border-radius: var(--r-sm);
  border-left: 3px solid var(--line);
  background: var(--surface-2);
}
.outline-item .outline-title { font-size: 14px; font-weight: 600; color: var(--ink-2); line-height: 1.5; }
.outline-item .outline-status { font-size: 12.5px; color: var(--ink-4); }

.outline-item.tone-done { border-left-color: var(--ok); background: var(--ok-soft); }
.outline-item.tone-done .outline-title { color: var(--ok); }

.outline-item.tone-cur { border-left-color: var(--accent); background: var(--accent-soft); }
.outline-item.tone-cur .outline-title { color: var(--accent-deep); }
.outline-item.tone-cur .outline-status { color: var(--accent); }

.outline-item.tone-todo { border-left-color: var(--line); }
.outline-item.tone-todo .outline-title { color: var(--ink-3); }

/* ---------------------------------------------------------------- 降级 */

@media (prefers-reduced-motion: reduce) {
  .map-node, .map-root { animation: none; opacity: 1; transform: none; }
  .link.is-live { animation: none; }
  .node-halo { animation: none; opacity: .3; }
  .map-node:hover { transform: none; }
}
</style>
