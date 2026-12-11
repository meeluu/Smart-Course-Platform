import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ALLOWED_ORIGIN,
  createMilestone,
  createProject,
  createTestClient,
  registerUser,
  uuid,
  type LoggedInUser,
  type TestClient,
} from './v3-support.js'
import type { FetchLike } from '../src/advisor/types.js'

/**
 * GET /api/papers/search（契约第 29 节）
 * ----------------------------------------------------------------------------
 * 全部通过注入 fetch 与临时 SQLite 运行，**不发真实 OpenAlex 请求**。
 * 覆盖正常映射、去重/过滤/截断、项目权限、参数校验、超时重试、429 降级、
 * 匿名检索与 requestId 重放。
 */

interface Json {
  [key: string]: unknown
}

const OPENALEX_MAILTO = 'papers@example.com'
const MILESTONE_NAME = '数据获取与预处理'
const QUERY = '极端风浪'

let client: TestClient
let user: LoggedInUser
let project: { projectId: string; projectRevision: number }
let fetchCalls: string[] = []
let responder: (url: string, init: RequestInit) => Promise<Response> = async () => {
  throw new Error('responder 未设置')
}

const fetchImpl: FetchLike = async (url, init) => {
  fetchCalls.push(url)
  return responder(url, init)
}

function openAlexWork(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'https://openalex.org/W1',
    doi: '10.1016/j.oceaneng.2024.118xxx',
    display_name: 'Wave height forecasting with machine learning',
    publication_year: 2024,
    cited_by_count: 37,
    authorships: [{ author: { display_name: 'Li W.' } }, { author: { display_name: 'Chen X.' } }],
    primary_location: { source: { display_name: 'Ocean Engineering' } },
    open_access: { oa_url: 'https://example.org/paper' },
    ...overrides,
  }
}

function openAlexResponse(works: unknown[]): Response {
  return new Response(JSON.stringify({ results: works }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

async function search(
  overrides: {
    query?: string
    limit?: number | string
    requestId?: string
    projectId?: string
    contractVersion?: string
    sort?: string
    field?: string
  } = {},
  cookie = user.cookie,
): Promise<{ status: number; body: Json }> {
  const params = new URLSearchParams({
    contractVersion: overrides.contractVersion ?? '3.0',
    requestId: overrides.requestId ?? uuid(),
    projectId: overrides.projectId ?? project.projectId,
    query: overrides.query ?? QUERY,
    limit: String(overrides.limit ?? 5),
    ...(overrides.sort ? { sort: overrides.sort } : {}),
    ...(overrides.field ? { field: overrides.field } : {}),
  })
  const response = await client.request(`/api/papers/search?${params.toString()}`, { cookie })
  return { status: response.status, body: (await response.json()) as Json }
}

before(async () => {
  client = await createTestClient({
    papersConfig: { mailto: OPENALEX_MAILTO, timeoutMs: 50 },
    papersFetchImpl: fetchImpl,
  })
  user = await registerUser(client, { account: `papers_${Date.now().toString().slice(-10)}` })
  project = await createProject(client, user, { name: '极端风浪分析项目' })
  await createMilestone(client, user, project.projectId, project.projectRevision, {
    name: MILESTONE_NAME,
  })
})

after(async () => {
  await client.close()
})

async function publicSearch(extra: Record<string, string> = {}): Promise<Response> {
  const params = new URLSearchParams({ contractVersion: '3.0', requestId: uuid(), query: QUERY, ...extra })
  return client.request(`/api/papers/search/public?${params.toString()}`)
}

test('公开论文检索不需要 Cookie，且不接受项目标识', async () => {
  fetchCalls = []
  responder = async () => openAlexResponse([openAlexWork()])
  const response = await publicSearch()
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('access-control-allow-origin'), ALLOWED_ORIGIN)
  const body = await response.json() as Json
  assert.equal(body.projectId, null)
  assert.equal(body.source, 'openalex')
  assert.equal(fetchCalls.length, 1)
  assert.equal((await publicSearch({ projectId: project.projectId })).status, 400)
  assert.equal((await search({}, '')).status, 401)
  assert.equal(fetchCalls.length, 1)
})

test('公开不限学科检索在 OpenAlex 限流时标注 Crossref，学科筛选仍只查 OpenAlex', async () => {
  fetchCalls = []
  responder = async (url) => {
    if (new URL(url).hostname === 'api.openalex.org') return new Response(null, { status: 429 })
    return Response.json({ message: { items: [{
      DOI: '10.1000/wave', title: ['Extreme wind wave events'],
      author: [{ given: 'Ada', family: 'Lin' }], published: { 'date-parts': [[2025]] }, 'is-referenced-by-count': 3,
    }] } })
  }
  const response = await publicSearch()
  assert.equal(response.status, 200)
  const body = await response.json() as Json
  assert.equal(body.source, 'crossref')
  assert.match(String(body.notice), /Crossref/)
  assert.deepEqual(body.papers, [{
    title: 'Extreme wind wave events', authors: ['Ada Lin'], year: 2025,
    venue: null, doi: '10.1000/wave', openAccessUrl: null, citedByCount: 3,
  }])
  const restricted = await publicSearch({ field: 'engineering' })
  assert.equal((await restricted.json() as Json).source, 'fallback')
  assert.equal(fetchCalls.length, 3)
})

test('公开检索超限请求不消耗上游额度，服务端密钥只随 OpenAlex 请求发送', async () => {
  let upstreamCalls = 0
  const publicClient = await createTestClient({
    papersConfig: { apiKey: 'test-openalex-key', mailto: null, timeoutMs: 500 },
    papersFetchImpl: async (url, init) => {
      assert.equal(new URL(url).hostname, 'api.openalex.org')
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-openalex-key')
      upstreamCalls += 1
      return openAlexResponse([])
    },
  })
  try {
    const requests = await Promise.all(Array.from({ length: 21 }, () => {
      const params = new URLSearchParams({ contractVersion: '3.0', requestId: uuid(), query: QUERY })
      return publicClient.request(`/api/papers/search/public?${params.toString()}`)
    }))
    assert.equal(upstreamCalls, 20)
    const limited = requests.filter((response) => response.status === 429)
    assert.equal(limited.length, 1)
    const body = await limited[0]?.json() as Json
    assert.equal(body.code, 'RATE_LIMITED')
    assert.ok(Number(limited[0]?.headers.get('retry-after')) > 0)
  } finally {
    await publicClient.close()
  }
})

test('正常检索返回规范化论文结果', async () => {
  fetchCalls = []
  responder = async () => openAlexResponse([openAlexWork()])

  const requestId = uuid()
  const { status, body } = await search({ limit: 2, requestId })

  assert.equal(status, 200)
  assert.equal(body.contractVersion, '3.0')
  assert.equal(body.requestId, requestId)
  assert.equal(body.projectId, project.projectId)
  assert.equal(body.source, 'openalex')
  assert.equal(body.notice, null)
  const papers = body.papers as Array<Record<string, unknown>>
  assert.equal(papers.length, 1)
  assert.deepEqual(papers[0], {
    title: 'Wave height forecasting with machine learning',
    authors: ['Li W.', 'Chen X.'],
    year: 2024,
    venue: 'Ocean Engineering',
    doi: '10.1016/j.oceaneng.2024.118xxx',
    openAccessUrl: 'https://example.org/paper',
    citedByCount: 37,
  })

  assert.equal(fetchCalls.length, 1)
  const upstreamUrl = new URL(fetchCalls[0] as string)
  assert.equal(upstreamUrl.origin + upstreamUrl.pathname, 'https://api.openalex.org/works')
  assert.equal(upstreamUrl.searchParams.get('search.title_and_abstract'), QUERY)
  assert.equal(upstreamUrl.searchParams.get('filter'), null)
  assert.equal(upstreamUrl.searchParams.get('search'), null)
  assert.equal(upstreamUrl.searchParams.get('sort'), 'relevance_score:desc')
  assert.equal(upstreamUrl.searchParams.get('per-page'), '6')
  assert.equal(upstreamUrl.searchParams.get('mailto'), OPENALEX_MAILTO)
})

/**
 * 回归：曾把「项目名 + 阶段名 + query」拼成一个 fulltext.search，
 * 中文项目名主导匹配，搜 transformer 返回的全是无关中文论文。
 */
test('检索词只含学生方向，不拼项目名与阶段名', async () => {
  fetchCalls = []
  responder = async () => openAlexResponse([openAlexWork()])

  const { status } = await search({ query: 'transformer' })

  assert.equal(status, 200)
  const upstreamUrl = new URL(fetchCalls[0] as string)
  assert.equal(upstreamUrl.searchParams.get('search.title_and_abstract'), 'transformer')
  assert.equal(upstreamUrl.searchParams.get('filter'), null)
  assert.equal(upstreamUrl.searchParams.get('search'), null)
})

test('书目主题中的标点完整进入标题与摘要查询参数', async () => {
  fetchCalls = []
  responder = async () => openAlexResponse([])

  const query = 'wave height: forecasting, LSTM AND "time series"'
  const { status, body } = await search({ query })

  assert.equal(status, 200)
  assert.equal(body.source, 'openalex')
  assert.equal(body.notice, null)
  assert.deepEqual(body.papers, [])
  const upstreamUrl = new URL(fetchCalls[0] as string)
  assert.equal(upstreamUrl.searchParams.get('search.title_and_abstract'), query)
  assert.equal(upstreamUrl.searchParams.get('filter'), null)
})

test('同 DOI 去重、无标题条目过滤、超过 limit 截断', async () => {
  fetchCalls = []
  responder = async () =>
    openAlexResponse([
      openAlexWork({ id: 'W1', doi: '10.1/dup', display_name: '第一篇' }),
      openAlexWork({ id: 'W2', doi: '10.1/dup', display_name: '重复 DOI' }),
      openAlexWork({ id: 'W3', display_name: '' }),
      openAlexWork({ id: 'W4', doi: '10.1/third', display_name: '第三篇' }),
      openAlexWork({ id: 'W5', doi: '10.1/fourth', display_name: '第四篇' }),
    ])

  const { status, body } = await search({ limit: 2 })
  const papers = body.papers as Array<Record<string, unknown>>

  assert.equal(status, 200)
  assert.deepEqual(
    papers.map((paper) => paper.title),
    ['第一篇', '第三篇'],
  )
})

test('projectId 不属于当前用户返回 404 PROJECT_NOT_FOUND', async () => {
  fetchCalls = []
  const otherUser = await registerUser(client, { account: `papers_other_${Date.now().toString().slice(-9)}` })
  const otherProject = await createProject(client, otherUser, { name: '他人项目' })

  const { status, body } = await search({ projectId: otherProject.projectId })

  assert.equal(status, 404)
  assert.equal(body.code, 'PROJECT_NOT_FOUND')
  assert.equal(fetchCalls.length, 0)
})

test('被引排序和学科过滤交给 OpenAlex，并合并同题同作者的预印本', async () => {
  fetchCalls = []
  responder = async () => openAlexResponse([
    openAlexWork({ id: 'W1', doi: '10.1/main', display_name: 'A Shared Title', cited_by_count: 100,
      authorships: [{ author: { id: 'A1', display_name: 'Li W.' } }] }),
    openAlexWork({ id: 'W2', doi: '10.1/preprint', display_name: 'A Shared Title!', cited_by_count: 70,
      authorships: [{ author: { id: 'A1', display_name: 'Li Wei' } }] }),
    openAlexWork({ id: 'W3', doi: '10.1/different', display_name: 'A Shared Title', cited_by_count: 50,
      authorships: [{ author: { id: 'A2', display_name: 'Li W.' } }] }),
  ])
  const { status, body } = await search({ limit: 2, sort: 'citations', field: 'computer-science' })
  assert.equal(status, 200)
  const url = new URL(fetchCalls[0]!)
  assert.equal(url.searchParams.get('sort'), 'cited_by_count:desc')
  assert.equal(url.searchParams.get('filter'), 'topics.field.id:17')
  assert.deepEqual((body.papers as Array<{ doi: string }>).map((paper) => paper.doi), ['10.1/main', '10.1/different'])
  assert.equal((await search({ sort: 'newest' })).status, 400)
  assert.equal((await search({ field: 'unknown' })).status, 400)
  assert.equal(fetchCalls.length, 1)
})

test('query 为空 / 超长、limit 越界返回 400 INVALID_INPUT', async () => {
  fetchCalls = []

  const empty = await search({ query: '' })
  assert.equal(empty.status, 400)
  assert.equal(empty.body.code, 'INVALID_INPUT')

  const tooLong = await search({ query: 'x'.repeat(201) })
  assert.equal(tooLong.status, 400)
  assert.equal(tooLong.body.code, 'INVALID_INPUT')

  const lowLimit = await search({ limit: 0 })
  assert.equal(lowLimit.status, 400)
  assert.equal(lowLimit.body.code, 'INVALID_INPUT')

  const highLimit = await search({ limit: 11 })
  assert.equal(highLimit.status, 400)
  assert.equal(highLimit.body.code, 'INVALID_INPUT')

  assert.equal(fetchCalls.length, 0)
})

test('上游超时重试一次后降级为 200 + fallback + 中文 notice', async () => {
  fetchCalls = []
  responder = (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        reject(new Error('aborted'))
      })
    })

  const { status, body } = await search({ query: '超时降级方向' })

  assert.equal(status, 200)
  assert.equal(body.source, 'fallback')
  assert.deepEqual(body.papers, [])
  assert.match(String(body.notice), /响应太慢/)
  assert.doesNotMatch(String(body.notice), /http|PAPERS_/)
  assert.equal(fetchCalls.length, 2)
})

test('已收到响应头但读取正文超时，仍重试一次并返回超时降级', async () => {
  fetchCalls = []
  responder = async (_url, init) => new Response(new ReadableStream({
    start(controller) {
      init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason), { once: true })
    },
  }))

  const { status, body } = await search()
  assert.equal(status, 200)
  assert.equal(body.source, 'fallback')
  assert.deepEqual(body.papers, [])
  assert.match(String(body.notice), /响应太慢/)
  assert.equal(fetchCalls.length, 2)
})

test('上游 429 降级为 200 + fallback + 中文 notice', async () => {
  fetchCalls = []
  responder = async () =>
    new Response(JSON.stringify({ error: 'rate limited' }), {
      status: 429,
      headers: { 'content-type': 'application/json' },
    })

  const input = { query: '限流降级方向', requestId: uuid() }
  const { status, body } = await search(input)

  assert.equal(status, 200)
  assert.equal(body.source, 'fallback')
  assert.deepEqual(body.papers, [])
  assert.match(String(body.notice), /检索太频繁/)
  assert.equal(fetchCalls.length, 1)

  responder = async () => openAlexResponse([openAlexWork()])
  const retried = await search(input)
  assert.equal(retried.body.source, 'openalex')
  assert.equal(fetchCalls.length, 2)
})

test('未配置联系邮箱时仍匿名检索，接受最大查询长度和返回条数', async () => {
  fetchCalls = []
  responder = async () => openAlexResponse([openAlexWork()])
  const missingClient = await createTestClient({
    papersConfig: { mailto: null, timeoutMs: 50 },
    papersFetchImpl: fetchImpl,
  })
  try {
    const missingUser = await registerUser(missingClient, {
      account: `papers_missing_${Date.now().toString().slice(-9)}`,
    })
    const missingProject = await createProject(missingClient, missingUser, { name: '缺配置项目' })
    const params = new URLSearchParams({
      contractVersion: '3.0',
      requestId: uuid(),
      projectId: missingProject.projectId,
      query: '字'.repeat(200),
      limit: '10',
    })
    const response = await missingClient.request(`/api/papers/search?${params.toString()}`, {
      cookie: missingUser.cookie,
    })
    const body = (await response.json()) as Json

    assert.equal(response.status, 200)
    assert.equal(body.source, 'openalex')
    assert.equal((body.papers as unknown[]).length, 1)
    assert.equal(fetchCalls.length, 1)
    const upstreamUrl = new URL(fetchCalls[0]!)
    assert.equal(upstreamUrl.searchParams.get('mailto'), null)
    assert.equal(upstreamUrl.searchParams.get('search.title_and_abstract'), '字'.repeat(200))
    assert.equal(upstreamUrl.searchParams.get('per-page'), '30')
  } finally {
    await missingClient.close()
  }
})

test('同一 requestId 重放不二次调用上游', async () => {
  fetchCalls = []
  responder = async () => openAlexResponse([openAlexWork({ display_name: '重放论文' })])
  const requestId = uuid()

  const first = await search({ requestId })
  const second = await search({ requestId })

  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  assert.deepEqual(second.body, first.body)
  assert.equal(fetchCalls.length, 1)
})

test('成功的 requestId 换了检索词后返回 409，保留原结果', async () => {
  fetchCalls = []
  responder = async () => openAlexResponse([openAlexWork()])
  const requestId = uuid()
  const first = await search({ requestId, query: 'wave height' })
  assert.equal(first.status, 200)

  const conflicting = await search({ requestId, query: 'tide forecast' })
  assert.equal(conflicting.status, 409)
  assert.equal(conflicting.body.code, 'IDEMPOTENCY_CONFLICT')
  assert.equal(conflicting.body.requestId, requestId)
  assert.deepEqual(await search({ requestId, query: 'wave height' }), first)
  assert.equal(fetchCalls.length, 1)
})

test('CORS：论文 GET 带白名单 Origin 返回 credentials 头，非白名单 403', async () => {
  fetchCalls = []
  responder = async () => openAlexResponse([openAlexWork()])
  const params = new URLSearchParams({
    contractVersion: '3.0',
    requestId: uuid(),
    projectId: project.projectId,
    query: QUERY,
    limit: '5',
  })
  const path = `/api/papers/search?${params.toString()}`

  const allowed = await client.request(path, { cookie: user.cookie })
  assert.equal(allowed.status, 200)
  assert.equal(allowed.headers.get('access-control-allow-origin'), ALLOWED_ORIGIN)
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true')
  assert.equal(allowed.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS')
  assert.equal((await allowed.json() as Json).source, 'openalex')

  const preflight = await fetch(`${client.baseUrl}/api/papers/search`, {
    method: 'OPTIONS',
    headers: {
      Origin: ALLOWED_ORIGIN,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'Content-Type',
    },
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), ALLOWED_ORIGIN)
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true')

  const denied = await client.request(path, { cookie: user.cookie, origin: 'https://example.com' })
  assert.equal(denied.status, 403)
  assert.equal(denied.headers.get('access-control-allow-origin'), null)
  assert.equal(fetchCalls.length, 1)
})
