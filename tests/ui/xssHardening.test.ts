import { mount } from '@vue/test-utils'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import PapersView from '@/views/PapersView.vue'
import ProjectMindMap from '@/components/ProjectMindMap.vue'
import { createProject, freshStore } from './support'

/**
 * v-html 注入面回归测试
 * ----------------------------------------------------------------------------
 * 两个组件用 v-html 渲染拼接好的 HTML（论文推荐 banner、项目地图 SVG），
 * 项目名/短名是用户输入。这里证明：输入里的 HTML 特殊字符与引号都被转义，
 * 不会变成可执行元素或属性。
 */

const PAYLOAD = '<img src="x" onerror="alert(1)">'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index],
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => map.set(key, String(value)),
  }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', createMemoryStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('v-html 渲染面：用户输入必须转义', () => {
  it('论文推荐 banner 不把项目名渲染成 HTML 元素', () => {
    const store = freshStore()
    createProject(store, PAYLOAD)
    const project = store.current
    if (project === undefined) throw new Error('缺少测试项目')

    const wrapper = mount(PapersView)
    const html = wrapper.find('.page-head').html()

    // 尖括号必须被转义：否则 <img ...> 会成为真实元素。
    // 注意：文本节点里的引号不需要转义（也不会被打断），所以断言看的是「有没有变成元素 /
    // 有没有挂上事件处理器」，而不是字面量 onerror= 是否出现。
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
    expect(wrapper.find('.page-head img').exists()).toBe(false)
    // 文本内容原样保留（含引号），只是不再被当作 HTML 解析
    expect(wrapper.find('.page-head').text()).toContain(project.name)
    wrapper.unmount()
  })

  it('项目地图 SVG 不把项目短名渲染成 HTML 元素', () => {
    const store = freshStore()
    createProject(store, PAYLOAD)
    const project = store.current
    if (project === undefined) throw new Error('缺少测试项目')

    const wrapper = mount(ProjectMindMap, { props: { project } })
    const svgHtml = wrapper.find('svg').html()

    expect(svgHtml).not.toContain('<img')
    // 文本节点里的 onerror= 只是字面文本；真正要证明的是它没被解析成属性或元素
    expect(wrapper.find('svg [onerror]').exists()).toBe(false)
    expect(svgHtml).toContain('&lt;img')
    expect(wrapper.find('svg img').exists()).toBe(false)
    // SVG 属性不受注入影响：viewBox 仍是「0 0 宽 高」四段数值。
    // 具体宽高由内容算出（不再固定 760×420），所以这里断言结构而不是魔法值。
    expect(wrapper.find('svg').attributes('viewBox')).toMatch(/^0 0 \d+ \d+$/)
    wrapper.unmount()
  })
})
