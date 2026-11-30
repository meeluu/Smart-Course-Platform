import { readChatSegmentIds } from './chatCitations.js'
import { PROMPT_TEMPERATURE, buildChatMessages, buildMessages, buildMilestoneCandidateMessages } from './prompt.js'
import { extractModelJson } from './jsonExtract.js'
import { buildUnderstandingMessages } from '../materials/prompt.js'
import {
  AdvisorProviderError,
  silentLogger,
  type AdvisorLogger,
  type AdvisorProvider,
  type FetchLike,
  type ModelEndpoint,
} from './types.js'

export const OPENAI_COMPATIBLE_PROVIDER_NAME = 'openai-compatible'

const DEFAULT_MISSING_HINT = 'MODEL_API_URL / MODEL_API_KEY / MODEL_NAME'

export interface OpenAiCompatibleProviderOptions {
  endpoint: ModelEndpoint | null
  missingEnvNames?: string[]
  fetchImpl?: FetchLike
  materialsTimeoutMs?: number
  chatTimeoutMs?: number
  recommendationTimeoutMs?: number
  logger?: AdvisorLogger
  name?: string
}

type Message = { role: 'system' | 'user' | 'assistant'; content: string }

export function createOpenAiCompatibleProvider(options: OpenAiCompatibleProviderOptions): AdvisorProvider {
  const logger = options.logger ?? silentLogger
  const name = options.name ?? OPENAI_COMPATIBLE_PROVIDER_NAME
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  const { endpoint } = options
  const missingEnvNames = options.missingEnvNames ?? []
  const url = endpoint !== null && URL.canParse(endpoint.url) ? new URL(endpoint.url) : null
  const isDeepSeek = url?.protocol === 'https:' && url.hostname === 'api.deepseek.com'
  const completionOptions = isDeepSeek
    ? { thinking: { type: 'enabled' }, reasoning_effort: 'high' }
    : { temperature: PROMPT_TEMPERATURE }

  async function complete(
    messages: Message[],
    nativeJson: boolean,
    maxTokens: number,
    timeoutOverride?: number,
  ): Promise<string> {
    if (endpoint === null) {
      throw new AdvisorProviderError(
        `模型配置缺失，请设置：${missingEnvNames.length > 0 ? missingEnvNames.join(' / ') : DEFAULT_MISSING_HINT}`,
        'MODEL_NOT_CONFIGURED',
      )
    }

    const timeoutMs = timeoutOverride ?? endpoint.timeoutMs
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await fetchImpl(endpoint.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${endpoint.apiKey}` },
          body: JSON.stringify({
            model: endpoint.model,
            messages: attempt === 0 ? messages : messages.map((message, index) => index === 0
              ? { ...message, content: message.content + '\n请按上述格式返回一个完整、非空的 JSON 对象。' }
              : message),
            ...completionOptions,
            ...(nativeJson ? { response_format: { type: 'json_object' }, max_tokens: maxTokens } : {}),
          }),
          signal: controller.signal,
        })

        if (!response.ok) {
          logger.warn('模型服务返回非 2xx', { provider: name, status: response.status })
          throw new AdvisorProviderError(`模型服务返回 ${response.status}`, 'MODEL_UNAVAILABLE')
        }

        const choice = readFirstChoice(await readJsonSafely(response))
        const finishReason = choice?.finish_reason
        const content = isPlainObject(choice?.message) ? choice.message.content : undefined
        if (nativeJson && (finishReason === 'length' || finishReason === 'content_filter')) {
          logger.warn('模型 JSON 输出未完成', { provider: name, finishReason })
          throw new AdvisorProviderError('模型 JSON 输出未完成', 'INVALID_MODEL_OUTPUT')
        }

        if (typeof content === 'string' && content.trim() !== '') return content
        const emptyJson = nativeJson && typeof content === 'string' && finishReason === 'stop'
        if (attempt === 0 && emptyJson && !controller.signal.aborted) {
          logger.warn('模型返回空 JSON，重试一次', { provider: name })
          continue
        }
        break
      }
      logger.warn('模型最终回答为空或缺失', { provider: name })
      throw new AdvisorProviderError('模型最终回答为空或缺失', 'INVALID_MODEL_OUTPUT')
    } catch (error) {
      if (controller.signal.aborted) {
        logger.warn('模型调用超时', { provider: name, timeoutMs })
        throw new AdvisorProviderError(`模型调用超过 ${timeoutMs} 毫秒未返回`, 'MODEL_TIMEOUT')
      }
      if (error instanceof AdvisorProviderError) throw error
      logger.warn('模型请求失败', { provider: name, detail: error instanceof Error ? error.name : 'unknown' })
      throw new AdvisorProviderError('模型请求失败', 'MODEL_UNAVAILABLE')
    } finally {
      clearTimeout(timer)
    }
  }

  function parseModelJson(content: string): unknown {
    if (isDeepSeek) {
      // DeepSeek JSON 模式的 content 应当恰好是一个 JSON 对象。
      try {
        const parsed: unknown = JSON.parse(content)
        if (isPlainObject(parsed)) return parsed
      } catch {
        // 下方统一报告无效输出。
      }
    } else {
      const result = extractModelJson(content)
      if (result.ok) return result.parsed
    }

    logger.warn('模型最终回答不符合 JSON 格式', { provider: name, contentLength: content.length })
    throw new AdvisorProviderError('模型最终回答不符合 JSON 格式', 'INVALID_MODEL_OUTPUT')
  }

  return {
    name,
    async generate(request) {
      const parsed = parseModelJson(await complete(buildMessages(request), isDeepSeek, 8_192, options.recommendationTimeoutMs))
      return { suggestions: isPlainObject(parsed) ? parsed.suggestions : Array.isArray(parsed) ? parsed : undefined }
    },
    async generateChat(request) {
      const jsonMode = isDeepSeek && request.promptVersion === 'advisor-chat-v3'
      const content = await complete(buildChatMessages(request, jsonMode), jsonMode, 8_192, options.chatTimeoutMs)
      if (!jsonMode) return { answer: content.trim() }

      const parsed = parseModelJson(content)
      if (!isPlainObject(parsed) || typeof parsed.answer !== 'string' || !Array.isArray(parsed.segmentIds)) {
        throw new AdvisorProviderError('模型聊天 JSON 缺少正文或引用列表', 'INVALID_MODEL_OUTPUT')
      }
      return { answer: parsed.answer, segmentIds: readChatSegmentIds(parsed.segmentIds) }
    },
    async generateUnderstanding(request) {
      const content = await complete(buildUnderstandingMessages(request), isDeepSeek, 16_384, options.materialsTimeoutMs)
      return { draft: parseModelJson(content) }
    },
    async generateCandidates(request) {
      const parsed = parseModelJson(await complete(buildMilestoneCandidateMessages(request), isDeepSeek, 8_192))
      return { candidates: isPlainObject(parsed) ? parsed.candidates : Array.isArray(parsed) ? parsed : undefined }
    },
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 上游响应不是 JSON 时由调用方按缺少最终回答处理。 */
async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

function readFirstChoice(payload: unknown): Record<string, unknown> | null {
  if (!isPlainObject(payload) || !Array.isArray(payload.choices)) return null
  const first: unknown = payload.choices[0]
  return isPlainObject(first) ? first : null
}
