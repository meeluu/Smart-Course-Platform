<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * 低密度粒子背景
 * ----------------------------------------------------------------------------
 * 只放在总览页，只做背景：16 个点、透明度 5%–9%、慢速漂移，不接收指针事件。
 * 三条降级：窄屏不画、系统要求减少动态效果时不画、页面不可见时暂停。
 */
const canvas = ref<HTMLCanvasElement | null>(null)
let frame = 0
let cleanup: (() => void) | null = null

const DOTS = 16

onMounted(() => {
  const element = canvas.value
  if (element === null) return
  if (typeof window.matchMedia !== 'function') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  if (window.innerWidth < 1024) return

  const context = element.getContext('2d')
  if (context === null) return

  const dotColor = getComputedStyle(element).getPropertyValue('--accent').trim()
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const resize = (): void => {
    element.width = Math.round(window.innerWidth * dpr)
    element.height = Math.round(window.innerHeight * dpr)
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  resize()

  const dots = Array.from({ length: DOTS }, () => ({
    x: Math.random() * window.innerWidth,
    y: Math.random() * window.innerHeight,
    vx: (Math.random() - 0.5) * 0.12,
    vy: (Math.random() - 0.5) * 0.12,
    r: 0.9 + Math.random() * 1.5,
    a: 0.05 + Math.random() * 0.04,
  }))

  const paint = (): void => {
    context.clearRect(0, 0, window.innerWidth, window.innerHeight)
    context.fillStyle = dotColor
    for (const dot of dots) {
      context.beginPath()
      context.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2)
      context.globalAlpha = dot.a
      context.fill()
    }
    context.globalAlpha = 1
  }

  let last = 0
  const tick = (time: number): void => {
    // 30fps 足够，省电也省 CPU
    if (time - last >= 33) {
      last = time
      for (const dot of dots) {
        dot.x += dot.vx
        dot.y += dot.vy
        if (dot.x < -4) dot.x = window.innerWidth + 4
        if (dot.x > window.innerWidth + 4) dot.x = -4
        if (dot.y < -4) dot.y = window.innerHeight + 4
        if (dot.y > window.innerHeight + 4) dot.y = -4
      }
      paint()
    }
    frame = window.requestAnimationFrame(tick)
  }

  paint()
  frame = window.requestAnimationFrame(tick)

  const onVisibility = (): void => {
    if (document.hidden) {
      window.cancelAnimationFrame(frame)
      frame = 0
    } else if (frame === 0) {
      frame = window.requestAnimationFrame(tick)
    }
  }
  const onResize = (): void => {
    resize()
    paint()
  }

  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('resize', onResize)
  cleanup = () => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('resize', onResize)
    window.cancelAnimationFrame(frame)
    frame = 0
  }
})

onBeforeUnmount(() => {
  cleanup?.()
})
</script>

<template>
  <canvas ref="canvas" class="ambient-field" aria-hidden="true"></canvas>
</template>

<style scoped>
.ambient-field {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: -1;
  pointer-events: none;
}
</style>
