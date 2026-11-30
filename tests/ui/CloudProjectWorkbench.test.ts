import { mount } from '@vue/test-utils'
import { vi } from 'vitest'
import CloudProjectWorkbench from '@/components/CloudProjectWorkbench.vue'
import { clearCloudDrafts } from '@/components/cloudDrafts'

const mocked = vi.hoisted(() => ({
  platform: {
    cloudProject: {
      projectId: 'project-1',
      ownerUserId: 'user-1',
      name: '测试云端项目',
      short: '测试',
      profile: {
        goal: '验证阶段流程',
        expectedOutcome: null,
        memberNames: [],
        researchPeriod: null,
        scope: null,
        outOfScope: null,
      },
      status: 'active',
      visibility: 'private',
      projectRevision: 3,
      currentMilestoneId: 'milestone-1',
      currentMilestone: '资料整理',
      createdAt: '2026-10-21T00:00:00.000Z',
      updatedAt: '2026-10-22T00:00:00.000Z',
      archivedAt: null,
      deletedAt: null,
      milestones: [],
      taskStats: { total: 2, done: 0, doing: 0, todo: 2, progress: 0 },
    },
    cloudProjects: [{ projectId: 'project-1', name: '测试云端项目' }],
    selectCloudProject: vi.fn(),
    createCloudProject: vi.fn(),
  },
  cloud: {
    milestones: [] as Array<{
      milestoneId: string
      name: string
      goal: string
      doneCriteria: string
      dueAt: string | null
      status: 'planned' | 'active' | 'completed' | 'archived'
      orderIndex: number
      revision: number
      source: 'manual'
      createdAt: string
      updatedAt: string
      completedAt: string | null
      archivedAt: string | null
      taskStats: { total: number; done: number; doing: number; todo: number; archived: number; progress: number }
    }>,
    tasks: [] as Array<{
      taskId: string
      milestoneId: string | null
      title: string
      doneCriteria: string
      status: 'todo' | 'doing' | 'done'
      archivedAt: string | null
    }>,
    evidence: [] as Array<{ evidenceId: string; status: 'active' | 'redacted'; milestoneId: string | null; taskId: string | null; didWhat: string; foundWhat: string; createdAt: string }>,
    progress: [] as Array<{ progressId: string; status: 'active' | 'superseded'; milestoneId: string | null; taskId: string | null; summary: string; occurredAt: string; revision: number }>,
    currentMilestoneId: 'milestone-1' as string | null,
    tasksHydrated: true,
    busy: false,
    createMilestone: vi.fn(),
    updateMilestone: vi.fn(),
    reorderMilestones: vi.fn(),
    activateMilestone: vi.fn(),
    completeMilestone: vi.fn(),
    reopenMilestone: vi.fn(),
    archiveMilestone: vi.fn(),
    restoreMilestone: vi.fn(),
    createTask: vi.fn(),
    linkTaskToMilestone: vi.fn(),
    startTask: vi.fn(),
    completeTask: vi.fn(),
    reopenTask: vi.fn(),
    submitProgress: vi.fn(),
    supersedeProgress: vi.fn(),
    refreshProgress: vi.fn(async () => ({ ok: true, data: [] })),
    refreshRecordContext: vi.fn(async () => ({ ok: true, data: null })),
    createEvidence: vi.fn(),
    isActionLoading: vi.fn((_name: string): boolean => false),
    /* 材料（契约 22.8）：页面把「没读到」与「没有材料」分开，默认给一份已加载的空列表 */
    materials: [] as Array<Record<string, unknown>>,
    materialsStatus: 'ready' as 'idle' | 'loading' | 'ready' | 'error',
    materialsError: null as { code: string; message: string } | null,
    materialsHydrated: true,
    materialUpload: { status: 'idle', error: null, lastUpload: null },
    refreshMaterials: vi.fn(async () => ({ ok: true, data: [] })),
    refreshTasks: vi.fn(async () => ({ ok: true, data: [] })),
    loadMaterialSegments: vi.fn(async () => ({ ok: true, data: [] })),
    loadMaterialUnderstanding: vi.fn(async () => ({ ok: true, data: [] })),
    cachedSegments: vi.fn((): unknown[] | null => null),
    cachedUnderstanding: vi.fn((): unknown[] | null => null),
    isMaterialReadLoading: vi.fn((): boolean => false),
    uploadMaterial: vi.fn(),
    archiveMaterial: vi.fn(),
    restoreMaterial: vi.fn(),
    reparseMaterial: vi.fn(),
    /* 聊天（契约 6.4）：不落库，只有本次会话内存 */
    chat: {
      status: 'idle' as 'idle' | 'loading' | 'error',
      messages: [] as Array<Record<string, unknown>>,
      error: null as { code: string; message: string } | null,
      pendingQuestion: null as string | null,
      contextAttached: true,
    },
    sendChat: vi.fn(),
    retryChat: vi.fn(),
    clearChat: vi.fn(),
    /* AI 建议（契约 23.5）：工作台内只挂载面板，具体交互由 CloudAdvisorPanel 测试覆盖 */
    advisor: {
      status: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
      source: null as 'model' | 'fallback' | 'local-rule' | null,
      fallbackReason: null as string | null,
      error: null as { code: string; message: string } | null,
      suggestions: [] as Array<{
        id: string
        title: string
        whyNow: string
        doneCriteria: string
      }>,
    },
    buildAdvisorContext: vi.fn(() => ({ ok: true, data: {} })),
    refreshAdvisor: vi.fn(async () => ({ ok: true })),
    /* 阶段候选（契约 23.7）：具体交互由 CloudCandidatePanel 测试覆盖 */
    candidates: [] as Array<Record<string, unknown>>,
    candidatesStatus: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
    candidatesError: null as { code: string; message: string } | null,
    candidatesNotice: null as string | null,
    generateCandidates: vi.fn(async () => ({ ok: true, data: [] })),
    refreshMilestones: vi.fn(async () => undefined),
  },
  push: vi.fn(),
}))

vi.mock('@/stores/platform', () => ({
  usePlatformStore: () => mocked.platform,
}))

vi.mock('@/stores/cloud', () => ({
  useCloudStore: () => mocked.cloud,
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: mocked.push }),
}))

function milestone(
  milestoneId: string,
  name: string,
  orderIndex: number,
  archivedAt: string | null = null,
): (typeof mocked.cloud.milestones)[number] {
  return {
    milestoneId,
    name,
    goal: name + '目标',
    doneCriteria: name + '完成标准',
    dueAt: null,
    status: archivedAt === null ? 'planned' : 'archived',
    orderIndex,
    revision: 1,
    source: 'manual',
    createdAt: '2026-10-21T00:00:00.000Z',
    updatedAt: '2026-10-21T00:00:00.000Z',
    completedAt: null,
    archivedAt,
    taskStats: { total: 1, done: 0, doing: 0, todo: 1, archived: 0, progress: 0 },
  }
}

function resetState(): void {
  mocked.cloud.milestones = [
    milestone('milestone-1', '资料整理', 0),
    milestone('milestone-2', '结论验证', 1),
  ]
  mocked.cloud.tasks = [
    { taskId: 'task-1', milestoneId: 'milestone-1', title: '整理资料', doneCriteria: '', status: 'todo', archivedAt: null },
    { taskId: 'task-2', milestoneId: 'milestone-2', title: '验证结论', doneCriteria: '', status: 'todo', archivedAt: null },
  ]
  mocked.cloud.currentMilestoneId = 'milestone-1'
  mocked.cloud.progress = []
}

describe('CloudProjectWorkbench', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearCloudDrafts()
    resetState()
    mocked.cloud.isActionLoading = vi.fn(() => false)
    mocked.cloud.supersedeProgress.mockResolvedValue({ ok: true, data: {} })
    mocked.cloud.refreshProgress.mockResolvedValue({ ok: true, data: [] })
  })

  it('切换查看阶段后只展示所选阶段的任务', async () => {
    const wrapper = mount(CloudProjectWorkbench, {
      global: { stubs: { RouterLink: true } },
    })

    expect(wrapper.text()).toContain('整理资料')
    expect(wrapper.text()).not.toContain('验证结论')

    await wrapper.get('select.stage-select').setValue('milestone-2')

    expect(wrapper.text()).toContain('验证结论')
    expect(wrapper.text()).not.toContain('整理资料')
  })

  it('刚建项目时总览把建阶段作为唯一推进操作', async () => {
    mocked.cloud.milestones = []
    mocked.cloud.tasks = []
    const wrapper = mount(CloudProjectWorkbench, { props: { section: 'overview' } })
    const primary = wrapper.get('.next-step .btn.primary')
    expect(primary.text()).toBe('去建阶段')
    expect(wrapper.findAll('.next-step button')).toHaveLength(1)
    expect(wrapper.text()).not.toContain('当前阶段没有待办提示')
    expect(wrapper.text()).not.toContain('新建云端项目')
    await primary.trigger('click')
    expect(mocked.push).toHaveBeenCalledWith({ path: '/plan', query: { start: 'stage' } })
    wrapper.unmount()
  })

  it('在记录页切换阶段后保留正文并清除旧阶段的关联任务', async () => {
    mocked.cloud.createEvidence.mockResolvedValue({ ok: true, data: {} })
    const wrapper = mount(CloudProjectWorkbench, { props: { section: 'records' } })
    const recordTask = wrapper.get('select[aria-label="工作记录关联任务"]')
    await recordTask.setValue('task-1')
    const text = wrapper.get<HTMLTextAreaElement>('[aria-label="工作记录：做了什么"]')
    await text.setValue('核对了结果')
    await wrapper.get('select[aria-label="选择记录所属阶段"]').setValue('milestone-2')
    expect(text.element.value).toBe('核对了结果')
    expect((recordTask.element as HTMLSelectElement).value).toBe('')
    await recordTask.setValue('task-2')
    await wrapper.get('form.record-form').trigger('submit')
    expect(mocked.cloud.createEvidence).toHaveBeenCalledWith(expect.objectContaining({
      taskId: 'task-2', milestoneId: 'milestone-2', didWhat: '核对了结果',
    }))
    wrapper.unmount()
  })

  it('归档阶段不影响活动阶段排序按钮的边界', () => {
    mocked.cloud.milestones = [
      milestone('milestone-1', '资料整理', 0),
      milestone('milestone-archived', '旧阶段', 1, '2026-10-20T00:00:00.000Z'),
      milestone('milestone-2', '结论验证', 2),
    ]
    mocked.cloud.currentMilestoneId = 'milestone-1'

    const wrapper = mount(CloudProjectWorkbench)
    const rows = wrapper.findAll('.milestone-row')

    expect(rows[0]?.findAll('button')[0]?.attributes('disabled')).toBeDefined()
    expect(rows[0]?.findAll('button')[1]?.attributes('disabled')).toBeUndefined()
    expect(rows[2]?.findAll('button')[0]?.attributes('disabled')).toBeUndefined()
    expect(rows[2]?.findAll('button')[1]?.attributes('disabled')).toBeDefined()
  })

  it('点击阶段候选入口会调用真实的候选生成 action', async () => {
    const wrapper = mount(CloudProjectWorkbench)

    await wrapper.get('.candidate-panel .candidate-actions button').trigger('click')

    await vi.waitFor(() => {
      expect(mocked.cloud.generateCandidates).toHaveBeenCalledWith({ maxCandidates: 2 })
    })
  })

  it('没有阶段时，填写阶段信息会聚焦名称，候选生成只有一个入口', async () => {
    mocked.cloud.milestones = []
    mocked.cloud.tasks = []

    const host = document.createElement('div')
    document.body.appendChild(host)
    const wrapper = mount(CloudProjectWorkbench, { attachTo: host })
    const createEntry = wrapper.get('.empty-actions button')
    expect(createEntry.text()).toBe('填写阶段信息')
    expect(wrapper.findAll('button').filter((item) => item.text().includes('生成候选'))).toHaveLength(1)
    await createEntry.trigger('click')
    await vi.waitFor(() => {
      expect(document.activeElement?.getAttribute('aria-label')).toBe('阶段名称')
    })

    wrapper.unmount()
    host.remove()
  })

  it('页面切换后草稿仍在：分区挂载会重建组件，未提交的阶段名由模块级草稿恢复', async () => {
    const first = mount(CloudProjectWorkbench, { props: { section: 'plan' } })
    await first.get('input[aria-label="阶段名称"]').setValue('未提交的阶段草稿')
    first.unmount()

    const second = mount(CloudProjectWorkbench, { props: { section: 'materials' } })
    expect(second.text()).toContain('上传 MD / TXT')

    const third = mount(CloudProjectWorkbench, { props: { section: 'plan' } })
    expect((third.get('input[aria-label="阶段名称"]').element as HTMLInputElement).value).toBe('未提交的阶段草稿')
  })

  it('「下一步做什么」按当前阶段数据给出行动，并可直接开始任务', async () => {
    const wrapper = mount(CloudProjectWorkbench)

    expect(wrapper.get('.next-step').text()).toContain('开始任务：整理资料')

    const startButton = wrapper.findAll('.next-step-list button').find((item) => item.text() === '开始')
    mocked.cloud.startTask.mockResolvedValue({ ok: true })
    await startButton?.trigger('click')

    expect(mocked.cloud.startTask).toHaveBeenCalledWith({ taskId: 'task-1', expectedRevision: undefined })
  })

  it('阶段统计已有任务但明细还没读到时提示读取，不要求重复创建任务', () => {
    mocked.cloud.tasks = []
    mocked.cloud.tasksHydrated = false
    mocked.cloud.milestones[0]!.taskStats = { total: 1, done: 0, doing: 0, todo: 1, archived: 0, progress: 0 }
    const wrapper = mount(CloudProjectWorkbench, { props: { section: 'overview' } })
    expect(wrapper.get('.next-step').text()).toContain('读取当前阶段的任务')
    expect(wrapper.text()).not.toContain('去新建任务')
    mocked.cloud.tasksHydrated = true
  })

  it('保存进展发生版本冲突时在表单内显示错误并保留草稿', async () => {
    mocked.cloud.submitProgress.mockResolvedValue({
      ok: false, code: 'PROJECT_REVISION_MISMATCH', message: '项目内容已更新，请刷新后重试',
    })
    const wrapper = mount(CloudProjectWorkbench, { props: { section: 'records' } })
    const input = wrapper.get<HTMLTextAreaElement>('textarea[aria-label="进展内容"]')
    await input.setValue('完成数据口径核对')
    await wrapper.get('.record-form:has([aria-label="进展内容"])').trigger('submit')
    await vi.waitFor(() => expect(wrapper.get('.progress-save-error').text()).toContain('项目内容已更新'))
    expect(input.element.value).toBe('完成数据口径核对')
    const refresh = wrapper.findAll('button').find((button) => button.text() === '读取最新记录')
    expect(refresh).toBeDefined()
    await refresh?.trigger('click')
    expect(mocked.cloud.refreshRecordContext).toHaveBeenCalledOnce()
    expect(wrapper.get('.progress-save-error').text()).toContain('草稿已保留')
    expect(input.element.value).toBe('完成数据口径核对')
  })

  it('任务按钮按各自 action 键显示忙碌态', async () => {
    mocked.cloud.isActionLoading = vi.fn((name: string): boolean => name === 'task.start')

    const wrapper = mount(CloudProjectWorkbench)
    const startButton = wrapper.findAll('.task-row button').find((item) => item.text() === '开始')
    const completeButton = wrapper.findAll('.task-row button').find((item) => item.text() === '完成')

    expect(startButton?.attributes('disabled')).toBeDefined()
    expect(completeButton?.attributes('disabled')).toBeUndefined()
  })

  it('新建任务默认挂当前阶段，未挂阶段的任务可以补挂', async () => {
    mocked.cloud.tasks = [
      { taskId: 'task-9', milestoneId: null, title: '未挂阶段的任务', doneCriteria: '', status: 'todo', archivedAt: null },
    ]
    mocked.cloud.linkTaskToMilestone.mockResolvedValue({ ok: true })
    mocked.cloud.isActionLoading = vi.fn((name: string): boolean => name === 'linkTaskToMilestone')

    const wrapper = mount(CloudProjectWorkbench)
    const milestoneSelect = wrapper.get('select[aria-label="任务所属阶段"]')

    expect((milestoneSelect.element as HTMLSelectElement).value).toBe('milestone-1')
    expect(wrapper.get('.unassigned').text()).toContain('未挂阶段的任务')
    expect(wrapper.get('.unassigned button').attributes('disabled')).toBeDefined()

    mocked.cloud.isActionLoading = vi.fn((_name: string): boolean => false)
    const idle = mount(CloudProjectWorkbench)
    expect(idle.get('.unassigned button').attributes('disabled')).toBeUndefined()
    await idle.get('.unassigned button').trigger('click')

    expect(mocked.cloud.linkTaskToMilestone).toHaveBeenCalledWith({
      taskId: 'task-9',
      milestoneId: 'milestone-1',
      expectedRevision: undefined,
    })
  })

  it('进展可以更正：带上当前 revision 提交，成功后收起表单', async () => {
    mocked.cloud.progress = [
      {
        progressId: 'progress-1',
        status: 'active',
        milestoneId: 'milestone-1',
        taskId: null,
        summary: '写错了的进展',
        occurredAt: '2026-10-22T10:00:00.000Z',
        revision: 3,
      },
    ]
    mocked.cloud.supersedeProgress.mockResolvedValue({ ok: true, data: {} })
    const wrapper = mount(CloudProjectWorkbench)

    await wrapper.get('.progress-row button').trigger('click')
    const textarea = wrapper.get('textarea[aria-label="更正后的进展内容"]')
    expect((textarea.element as HTMLTextAreaElement).value).toBe('写错了的进展')

    await textarea.setValue('更正后的进展')
    await wrapper.get('.supersede-form').trigger('submit')

    expect(mocked.cloud.supersedeProgress).toHaveBeenCalledWith({
      progressId: 'progress-1',
      expectedRevision: 3,
      summary: '更正后的进展',
    })
    expect(wrapper.find('.supersede-form').exists()).toBe(false)
  })

  it('进展更正遇到版本冲突时给出中文提示并刷新列表', async () => {
    mocked.cloud.progress = [
      {
        progressId: 'progress-1',
        status: 'active',
        milestoneId: 'milestone-1',
        taskId: null,
        summary: '旧内容',
        occurredAt: '2026-10-22T10:00:00.000Z',
        revision: 3,
      },
    ]
    mocked.cloud.supersedeProgress.mockResolvedValue({
      ok: false,
      code: 'STALE_REVISION',
      message: '这条进展已被更新',
    })
    const wrapper = mount(CloudProjectWorkbench)

    await wrapper.get('.progress-row button').trigger('click')
    await wrapper.get('.supersede-form').trigger('submit')

    expect(mocked.cloud.refreshProgress).toHaveBeenCalled()
    expect(wrapper.get('.supersede-form').text()).toContain('刚被更新过')
  })

  it('已更正的进展收进历史区，不再算作当前进展', () => {
    mocked.cloud.progress = [
      {
        progressId: 'progress-1',
        status: 'superseded',
        milestoneId: 'milestone-1',
        taskId: null,
        summary: '被更正的旧正文',
        occurredAt: '2026-10-22T09:00:00.000Z',
        revision: 4,
      },
    ]

    const wrapper = mount(CloudProjectWorkbench)

    expect(wrapper.find('.progress-row').exists()).toBe(false)
    expect(wrapper.get('.corrected-history').text()).toContain('已更正的进展（1 条')
    expect(wrapper.get('.corrected-history').text()).toContain('被更正的旧正文')
  })

  it('空白项目（没有阶段）里记录的进展仍然显示，不会记完就消失', () => {
    mocked.cloud.milestones = []
    mocked.cloud.tasks = []
    mocked.cloud.currentMilestoneId = null
    mocked.cloud.progress = [
      {
        progressId: 'progress-1',
        status: 'active',
        milestoneId: null,
        taskId: null,
        summary: '空白项目里的第一条进展',
        occurredAt: '2026-10-23T01:00:00.000Z',
        revision: 1,
      },
    ]

    const wrapper = mount(CloudProjectWorkbench)

    expect(wrapper.get('.progress-row').text()).toContain('空白项目里的第一条进展')
  })

  it('不再向学生展示「时间线接口未接入」这类技术状态', () => {
    const wrapper = mount(CloudProjectWorkbench)

    expect(wrapper.text()).not.toContain('时间线读取接口仍未接入')
    expect(wrapper.text()).not.toContain('能力状态')
  })

  it('导出云端项目：同时给出只读投影说明，未加载的列表不冒充空', async () => {
    mocked.cloud.tasksHydrated = false
    mocked.cloud.materialsHydrated = true

    const createObjectURL = vi.fn((_blob: Blob) => 'blob:mock')
    const revokeObjectURL = vi.fn()
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    try {
      const wrapper = mount(CloudProjectWorkbench)
      const card = wrapper.get('.export-card')
      expect(card.text()).toContain('只读投影快照，不是完整备份')
      expect(card.text()).toContain('未加载')
      expect(card.text()).toContain('不代表项目里没有')

      await card.get('.export-card .btn.primary').trigger('click')

      expect(createObjectURL).toHaveBeenCalledTimes(1)
      const blob = createObjectURL.mock.calls[0]?.[0]
      expect(blob).toBeInstanceOf(Blob)
      const parsed = JSON.parse(await (blob as Blob).text()) as Record<string, unknown>
      const lists = parsed['lists'] as Record<string, { loaded: boolean }>
      expect(parsed['scope']).toBe('cloud-projection')
      expect(lists['tasks']?.loaded).toBe(false)
      expect(lists['materials']?.loaded).toBe(true)
      expect(click).toHaveBeenCalled()
      expect(revokeObjectURL).toHaveBeenCalled()
      expect(wrapper.get('.export-done').text()).toContain('已开始下载')
    } finally {
      click.mockRestore()
      Object.defineProperty(URL, 'createObjectURL', { value: originalCreate, configurable: true })
      Object.defineProperty(URL, 'revokeObjectURL', { value: originalRevoke, configurable: true })
      mocked.cloud.tasksHydrated = true
    }
  })

  it('未挂阶段的证据也显示在当前阶段，不会被阶段过滤掉', () => {
    mocked.cloud.milestones = []
    mocked.cloud.tasks = []
    mocked.cloud.currentMilestoneId = null
    mocked.cloud.evidence = [
      {
        evidenceId: 'evd_1',
        status: 'active',
        milestoneId: null,
        taskId: null,
        didWhat: '没挂阶段的证据',
        foundWhat: '',
        createdAt: '2026-10-23T01:00:00.000Z',
      },
    ]

    const wrapper = mount(CloudProjectWorkbench)

    expect(wrapper.text()).toContain('没挂阶段的证据')
  })
})
