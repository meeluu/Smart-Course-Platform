import type { IncomingMessage, ServerResponse } from 'node:http'
import type { FetchLike } from '../advisor/types.js'
import { createConsoleLogger, type AdvisorLogger } from '../advisor/types.js'
import type { PapersConfig } from '../config.js'
import { papersConfig as defaultPapersConfig } from '../config.js'
import { requireAuth } from '../v3/auth.js'
import { loadProject } from '../v3/domain.js'
import { invalidInput, V3Error, V3_CONTRACT_VERSION } from '../v3/errors.js'
import { requireRequestId } from '../v3/http.js'
import { lookupIdempotent, requestFingerprint, saveIdempotent } from '../v3/idempotency.js'
import { AuthRateLimiter } from '../v3/rateLimiter.js'
import type { V3Runtime } from '../v3/runtime.js'
import { sendJson } from './health.js'

/**
 * GET /api/papers/search 的 HTTP 层（契约第 29 节）
 * ----------------------------------------------------------------------------
 * 服务端代理 OpenAlex；模型不参与，不生成、不补写论文字段。
 * 上游超时 / 5xx / 429 一律降级成 200 + fallback + 中文 notice + 空数组；
 * 请求参数、访问权限和本服务故障使用相应的 HTTP 错误码。
 */

export const PAPERS_SEARCH_PATH = '/api/papers/search'
export const PUBLIC_PAPERS_SEARCH_PATH = '/api/papers/search/public'

const OPENALEX_WORKS_URL = 'https://api.openalex.org/works'
const OPENALEX_SELECT =
  'id,doi,display_name,publication_year,authorships,primary_location,cited_by_count,open_access'

const DEFAULT_LIMIT = 5
const MAX_LIMIT = 10
const MAX_QUERY_LENGTH = 200

const STATUS_BY_CODE = {
  INVALID_INPUT: 400,
  UNAUTHORIZED: 401,
  PROJECT_NOT_FOUND: 404,
  IDEMPOTENCY_CONFLICT: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
} as const

const MESSAGE_BY_CODE = {
  INVALID_INPUT: '请求内容不合法',
  UNAUTHORIZED: '登录状态已失效，请重新登录',
  PROJECT_NOT_FOUND: '项目不存在或无权访问',
  IDEMPOTENCY_CONFLICT: '重复请求的内容不一致，请刷新后重试',
  RATE_LIMITED: '检索过于频繁，请稍后重试',
  INTERNAL: '服务内部错误，请稍后重试',
} as const

const RETRYABLE_BY_CODE = {
  INVALID_INPUT: false,
  UNAUTHORIZED: false,
  PROJECT_NOT_FOUND: false,
  IDEMPOTENCY_CONFLICT: false,
  RATE_LIMITED: true,
  INTERNAL: true,
} as const

type PapersFailureCode = keyof typeof STATUS_BY_CODE

export interface Paper {
  title: string
  authors: string[]
  year: number | null
  venue: string | null
  doi: string | null
  openAccessUrl: string | null
  citedByCount: number
}

export interface PapersSuccessResponse {
  contractVersion: typeof V3_CONTRACT_VERSION
  requestId: string
  projectId: string | null
  source: 'openalex' | 'crossref' | 'fallback'
  notice: string | null
  papers: Paper[]
}

export interface PapersFailureResponse {
  contractVersion: typeof V3_CONTRACT_VERSION
  requestId: string | null
  code: PapersFailureCode
  message: string
  retryable: boolean
  retryAfterSeconds: number | null
}

export interface PapersRouteOptions {
  runtime: V3Runtime
  logger?: AdvisorLogger
  /** 测试注入；不传时用进程启动时读取的配置 */
  papersConfig?: PapersConfig
  /** 测试注入 fetch；不传时用全局 fetch */
  fetchImpl?: FetchLike
}

interface SearchParams {
  projectId: string | null
  query: string
  limit: number
  requestId: string
  sort: 'relevance' | 'citations'
  field: 'all' | 'computer-science' | 'engineering'
}

type OpenAlexFetchResult =
  | { ok: true; works: unknown[]; attempts: number }
  | { ok: false; reason: 'timeout' | 'upstream' | 'rate-limited' | 'invalid'; attempts: number }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseLimit(raw: string | null): number {
  if (raw === null || raw === '') return DEFAULT_LIMIT
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw invalidInput(`limit 必须是 1-${MAX_LIMIT} 的整数`)
  }
  return value
}

function parseSearchParams(url: URL, publicSearch: boolean): SearchParams {
  const contractVersion = url.searchParams.get('contractVersion')
  if (contractVersion !== V3_CONTRACT_VERSION) {
    throw invalidInput(`contractVersion 必须是 "${V3_CONTRACT_VERSION}"`)
  }

  const requestId = requireRequestId({ requestId: url.searchParams.get('requestId') })

  const projectId = url.searchParams.get('projectId')
  if (publicSearch && projectId !== null) throw invalidInput('公开检索无需 projectId')
  if (!publicSearch && !projectId?.trim()) {
    throw invalidInput('projectId 不能为空')
  }

  const query = url.searchParams.get('query')
  if (query === null || query.trim() === '') throw invalidInput('query 不能为空')
  const trimmedQuery = query.trim()
  if (trimmedQuery.length > MAX_QUERY_LENGTH) {
    throw invalidInput(`query 不能超过 ${MAX_QUERY_LENGTH} 字`)
  }

  const sort = url.searchParams.get('sort') ?? 'relevance'
  if (sort !== 'relevance' && sort !== 'citations') throw invalidInput('sort 不受支持')
  const field = url.searchParams.get('field') ?? 'all'
  if (field !== 'all' && field !== 'computer-science' && field !== 'engineering') {
    throw invalidInput('field 不受支持')
  }

  return {
    projectId,
    query: trimmedQuery,
    limit: parseLimit(url.searchParams.get('limit')),
    requestId,
    sort,
    field,
  }
}

async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

async function fetchOpenAlexWorks(
  params: SearchParams,
  config: PapersConfig,
  fetchImpl: FetchLike,
): Promise<OpenAlexFetchResult> {
  const url = new URL(OPENALEX_WORKS_URL)
  // 单独传递检索词，标点不会进入 OpenAlex 的 filter 语法。
  url.searchParams.set('search.title_and_abstract', params.query)
  url.searchParams.set('sort', params.sort === 'citations' ? 'cited_by_count:desc' : 'relevance_score:desc')
  if (params.field !== 'all') {
    url.searchParams.set('filter', `topics.field.id:${params.field === 'computer-science' ? '17' : '22'}`)
  }
  // 多取候选以补上预印本和正式发表版本合并后的空位。
  url.searchParams.set('per-page', String(params.limit * 3))
  if (config.mailto !== null) url.searchParams.set('mailto', config.mailto)
  url.searchParams.set('select', OPENALEX_SELECT)

  // 超时后重试一次；仍失败才降级。5xx / 429 不重试，直接降级。
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), config.timeoutMs)
    try {
      const response = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: {
          accept: 'application/json',
          ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
        },
        signal: controller.signal,
      })

      if (!response.ok) {
        return {
          ok: false,
          reason: response.status === 429 ? 'rate-limited' : 'upstream',
          attempts: attempt,
        }
      }

      const payload = await readJsonSafely(response)
      if (controller.signal.aborted) {
        if (attempt === 1) continue
        return { ok: false, reason: 'timeout', attempts: attempt }
      }
      const results = isPlainObject(payload) ? payload.results : undefined
      if (!Array.isArray(results)) {
        return { ok: false, reason: 'invalid', attempts: attempt }
      }
      return { ok: true, works: results, attempts: attempt }
    } catch {
      if (controller.signal.aborted) {
        if (attempt === 1) continue
        return { ok: false, reason: 'timeout', attempts: attempt }
      }
      // 网络错误等不重试：按上游不可用降级，不把细节带给学生
      return { ok: false, reason: 'upstream', attempts: attempt }
    } finally {
      clearTimeout(timer)
    }
  }

  return { ok: false, reason: 'timeout', attempts: 2 }
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

function asCount(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

function normalizedName(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** 映射论文并在上游的排序内合并同一论文的版本。 */
export function normalizeOpenAlexWorks(works: unknown[], limit: number): Paper[] {
  const seenDois = new Set<string>()
  const seenIds = new Set<string>()
  const seenVersions = new Map<string, { authorId: string | null; authorName: string }[]>()
  const papers: Paper[] = []

  for (const rawWork of works) {
    if (papers.length >= limit) break
    if (!isPlainObject(rawWork)) continue

    const title = asString(rawWork.display_name)
    if (title === null) continue

    const doi = asString(rawWork.doi)
    const doiKey = doi?.trim().toLowerCase().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/, '')
    const id = asString(rawWork.id)

    const authorships = Array.isArray(rawWork.authorships) ? rawWork.authorships : []
    const authors: string[] = []
    let firstAuthorId: string | null = null
    for (const rawAuthorship of authorships) {
      if (!isPlainObject(rawAuthorship)) continue
      const author = isPlainObject(rawAuthorship.author) ? rawAuthorship.author : null
      const name = author === null ? null : asString(author.display_name)
      if (name !== null && author !== null) {
        if (authors.length === 0) firstAuthorId = asString(author.id)
        authors.push(name)
      }
    }

    const titleKey = normalizedName(title)
    const firstAuthorName = normalizedName(authors[0] ?? '')
    const versions = seenVersions.get(titleKey) ?? []
    const sameVersion = versions.some(({ authorId, authorName }) =>
      firstAuthorId && authorId ? firstAuthorId === authorId : firstAuthorName !== '' && firstAuthorName === authorName,
    )
    if ((doiKey && seenDois.has(doiKey)) || (id && seenIds.has(id)) || sameVersion) continue
    if (doiKey) seenDois.add(doiKey)
    if (id) seenIds.add(id)
    if (titleKey && firstAuthorName) {
      versions.push({ authorId: firstAuthorId, authorName: firstAuthorName })
      seenVersions.set(titleKey, versions)
    }

    const primaryLocation = isPlainObject(rawWork.primary_location) ? rawWork.primary_location : null
    const source = primaryLocation !== null && isPlainObject(primaryLocation.source)
      ? primaryLocation.source
      : null
    const openAccess = isPlainObject(rawWork.open_access) ? rawWork.open_access : null

    papers.push({
      title,
      authors,
      year: typeof rawWork.publication_year === 'number' ? rawWork.publication_year : null,
      venue: source === null ? null : asString(source.display_name),
      doi,
      openAccessUrl: openAccess === null ? null : asString(openAccess.oa_url),
      citedByCount: asCount(rawWork.cited_by_count),
    })
  }

  return papers
}

function noticeForReason(reason: 'timeout' | 'upstream' | 'rate-limited' | 'invalid'): string {
  if (reason === 'timeout') return '检索响应太慢，暂时没有找到论文，请稍后重试。'
  if (reason === 'rate-limited') return '检索太频繁了，稍等一下再试。'
  if (reason === 'upstream') return '检索服务暂时不可用，请稍后重试。'
  return '检索服务返回了无法识别的内容，暂时没有找到论文，请稍后重试。'
}

async function searchCrossref(params: SearchParams, fetchImpl: FetchLike): Promise<Paper[] | null> {
  const url = new URL('https://api.crossref.org/works')
  url.searchParams.set('query.bibliographic', params.query)
  url.searchParams.set('filter', 'type:journal-article,type:proceedings-article')
  url.searchParams.set('rows', String(params.limit))
  url.searchParams.set('select', 'DOI,title,author,published,container-title,is-referenced-by-count')
  if (params.sort === 'citations') {
    url.searchParams.set('sort', 'is-referenced-by-count')
    url.searchParams.set('order', 'desc')
  }

  try {
    const response = await fetchImpl(url.toString(), {
      headers: { accept: 'application/json', 'user-agent': 'SmartCoursePlatform/0.1 (+https://course.xinxian-music.xyz)' },
      signal: AbortSignal.timeout(5_000),
    })
    if (!response.ok) return null
    const payload = await readJsonSafely(response)
    const message = isPlainObject(payload) ? payload.message : null
    if (!isPlainObject(message) || !Array.isArray(message.items)) return null

    const papers: Paper[] = []
    for (const item of message.items) {
      if (!isPlainObject(item)) continue
      const title = Array.isArray(item.title) ? asString(item.title[0]) : null
      const doi = asString(item.DOI)
      if (title === null || doi === null) continue
      const dates = isPlainObject(item.published) ? item.published['date-parts'] : null
      const year = Array.isArray(dates) && Array.isArray(dates[0]) ? dates[0][0] : null
      const authors = Array.isArray(item.author) ? item.author.flatMap((author: unknown) => {
        if (!isPlainObject(author)) return []
        const name = asString(author.name) ?? [asString(author.given), asString(author.family)].filter(Boolean).join(' ')
        return name ? [name] : []
      }) : []
      papers.push({ title, doi, authors, year: Number.isInteger(year) ? year : null,
        venue: Array.isArray(item['container-title']) ? asString(item['container-title'][0]) : null,
        openAccessUrl: null, citedByCount: asCount(item['is-referenced-by-count']) })
      if (papers.length === params.limit) break
    }
    return papers
  } catch {
    return null
  }
}

function sendPapersFailure(
  res: ServerResponse,
  code: PapersFailureCode,
  requestId: string | null,
  detail?: string,
  retryAfterSeconds: number | null = null,
): void {
  const body: PapersFailureResponse = {
    contractVersion: V3_CONTRACT_VERSION,
    requestId,
    code,
    message: detail === undefined ? MESSAGE_BY_CODE[code] : `${MESSAGE_BY_CODE[code]}：${detail}`,
    retryable: RETRYABLE_BY_CODE[code],
    retryAfterSeconds,
  }
  sendJson(res, STATUS_BY_CODE[code], body, retryAfterSeconds === null ? {} : { 'retry-after': String(retryAfterSeconds) })
}

/** 创建论文检索处理器。返回 true 表示请求已被处理 */
export function createPapersHandler(
  options: PapersRouteOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  const logger = options.logger ?? createConsoleLogger('papers')
  const config = options.papersConfig ?? defaultPapersConfig
  const fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  const publicLimiter = new AuthRateLimiter({ maxIpAttempts: 20, maxAccountAttempts: 20, windowMs: 60_000 })

  async function runSearch(params: SearchParams): Promise<PapersSuccessResponse> {
    const startedAt = Date.now()
    const upstream = await fetchOpenAlexWorks(params, config, fetchImpl)
    const backup = !upstream.ok && params.projectId === null && params.field === 'all'
      ? await searchCrossref(params, fetchImpl) : null
    const response: PapersSuccessResponse = {
      contractVersion: V3_CONTRACT_VERSION,
      requestId: params.requestId,
      projectId: params.projectId,
      source: upstream.ok ? 'openalex' : backup === null ? 'fallback' : 'crossref',
      notice: upstream.ok ? null : backup === null ? noticeForReason(upstream.reason) : 'OpenAlex 暂不可用，本次检索来自 Crossref。',
      papers: upstream.ok ? normalizeOpenAlexWorks(upstream.works, params.limit) : backup ?? [],
    }
    logger.info?.('论文检索完成', {
      requestId: params.requestId,
      resultCount: response.papers.length,
      durationMs: Date.now() - startedAt,
      source: response.source,
      ...(!upstream.ok ? { upstreamReason: upstream.reason } : {}),
    })
    return response
  }

  return async function handlePapers(req, res): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const publicSearch = url.pathname === PUBLIC_PAPERS_SEARCH_PATH
    if (url.pathname !== PAPERS_SEARCH_PATH && !publicSearch) return false
    if (req.method !== 'GET') {
      sendJson(res, 405, { status: 'error', message: `仅支持 GET ${url.pathname}` }, { allow: 'GET' })
      return true
    }

    let params: SearchParams | undefined
    try {
      params = parseSearchParams(url, publicSearch)
      if (params.projectId === null) {
        publicLimiter.reserve(options.runtime.clientIp(req), 'papers', options.runtime.now().getTime())
        sendJson(res, 200, await runSearch(params))
        return true
      }
      const db = options.runtime.getDb()
      const auth = requireAuth(db, req, options.runtime.now())
      // 只做归属校验：项目名与阶段名不进入上游检索词
      loadProject(db, auth.user.user_id, params.projectId)

      const fingerprint = requestFingerprint({
        method: 'GET',
        operation: 'papers.search',
        resource: params.projectId,
        body: {
          contractVersion: V3_CONTRACT_VERSION,
          requestId: params.requestId,
          query: params.query,
          limit: params.limit,
          ...(params.sort === 'relevance' ? {} : { sort: params.sort }),
          ...(params.field === 'all' ? {} : { field: params.field }),
        },
      })
      const nowText = options.runtime.now().toISOString()
      const replay = lookupIdempotent(
        db,
        auth.user.user_id,
        params.requestId,
        fingerprint,
        nowText,
      )
      if (replay !== null) {
        sendJson(res, replay.statusCode, replay.body)
        return true
      }

      const responseBody = await runSearch(params)
      if (responseBody.source === 'openalex') {
        const completedAt = options.runtime.now().toISOString()
        const completed = lookupIdempotent(db, auth.user.user_id, params.requestId, fingerprint, completedAt)
        if (completed !== null) {
          sendJson(res, completed.statusCode, completed.body)
          return true
        }
        saveIdempotent(db, auth.user.user_id, params.requestId, fingerprint, 200, responseBody, completedAt)
      }
      sendJson(res, 200, responseBody)
      return true
    } catch (error) {
      if (error instanceof V3Error) {
        const code = error.code
        if (code === 'RATE_LIMITED') {
          sendPapersFailure(res, code, params?.requestId ?? null, undefined, error.retryAfterSeconds)
          return true
        }
        if (code === 'INVALID_INPUT') {
          sendPapersFailure(res, 'INVALID_INPUT', params?.requestId ?? null, error.detail ?? undefined)
          return true
        }
        if (code === 'UNAUTHORIZED' || code === 'PROJECT_NOT_FOUND' || code === 'IDEMPOTENCY_CONFLICT') {
          sendPapersFailure(res, code, params?.requestId ?? null)
          return true
        }
      }
      logger.warn('处理论文检索请求时发生未预期异常', {
        detail: error instanceof Error ? error.name : 'unknown',
      })
      if (!res.headersSent) sendPapersFailure(res, 'INTERNAL', params?.requestId ?? null)
      return true
    }
  }
}
