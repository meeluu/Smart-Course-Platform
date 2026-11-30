import { nextTick, onBeforeUnmount, onMounted, watch } from 'vue'
import type { RouteLocationNormalizedLoaded } from 'vue-router'

/**
 * 滚动揭示
 * ----------------------------------------------------------------------------
 * 只服务一件事：内容进入视野时交代「先标题、再内容」的顺序。
 *
 * 三条边界：
 *   1. 只用 IntersectionObserver，不监听 scroll（避免每帧读布局造成卡顿）；
 *   2. 只动 transform 与 opacity；
 *   3. 系统开启「减少动态效果」时整段跳过，内容直接可见；
 *      没跑 JS 时也不会隐藏内容（隐藏类由脚本自己加）。
 */
const REVEAL_CLASS = 'reveal'
const REVEALED_CLASS = 'is-revealed'

export function useScrollReveal(route: RouteLocationNormalizedLoaded) {
  let observer: IntersectionObserver | null = null

  function prefersReduced(): boolean {
    if (typeof window.matchMedia !== 'function') return true
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  function stop(): void {
    observer?.disconnect()
    observer = null
  }

  function collect(): HTMLElement[] {
    const page = document.querySelector('.page')
    if (page === null) return []
    const nodes = page.querySelectorAll<HTMLElement>(':scope > .page-head, :scope > * > .card, :scope > .card')
    return [...nodes]
  }

  function observe(): void {
    if (prefersReduced() || typeof IntersectionObserver !== 'function') {
      stop()
      return
    }
    stop()
    const nodes = collect().filter((node) => !node.classList.contains(REVEALED_CLASS))
    if (nodes.length === 0) return

    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const target = entry.target as HTMLElement
          target.classList.add(REVEALED_CLASS)
          observer?.unobserve(target)
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    )

    const foldLimit = window.innerHeight * 1.2
    nodes.forEach((node, index) => {
      // 只给首屏附近的内容做入场；更靠下的内容保持可见，
      // 避免整页滚动都在等动画，也保证打印与整页截图不会出现空白。
      if (node.getBoundingClientRect().top > foldLimit) {
        node.classList.add(REVEALED_CLASS)
        return
      }
      node.classList.add(REVEAL_CLASS)
      // 首屏最多错峰三段，再往后一律同时进入
      node.style.transitionDelay = index < 3 ? `${index * 60}ms` : '0ms'
      observer?.observe(node)
    })
  }

  function refresh(): void {
    void nextTick(() => {
      window.requestAnimationFrame(observe)
    })
  }

  onMounted(refresh)
  watch(() => route.path, refresh)
  onBeforeUnmount(stop)

  return { refresh }
}
