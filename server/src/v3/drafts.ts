import type { IncomingMessage, ServerResponse } from 'node:http'
import { MATERIAL_UNDERSTANDING_V3_PROMPT_VERSION } from '../materials/types.js'
import type { DraftItem, UnderstandingDraft } from '../materials/types.js'
import type { MaterialsService } from '../materials/understanding.js'
import { newId } from './ids.js'
import { transaction, type V3Database } from './db.js'
import {
  assertProjectRevision,
  assertProjectWritable,
  bumpProjectRevision,
  hasValidUnderstandingSource,
  loadProject,
  profileFromJson,
  requiredText,
  toUnderstandingItemDto,
  type MaterialRow,
  type UnderstandingItemRow,
} from './domain.js'
import { V3Error, invalidInput } from './errors.js'
import {
  bodyReadError,
  readJsonBody,
  requireContractVersion,
  requireIdempotencyKey,
  requirePositiveInteger,
  requireRecord,
  requireRequestId,
  sendV3Json,
  successBody,
} from './http.js'
import { lookupIdempotent, requestFingerprint, saveIdempotent } from './idempotency.js'
import type { AuthContext } from './auth.js'
import type { V3Runtime } from './runtime.js'
import { isMaterialArchived } from './materialReads.js'

/**
 * 材料理解草稿五动作（docs/contracts.md 22.7 / v3.2）
 * ----------------------------------------------------------------------------
 * 确认、修改、移除、撤销确认、整份确认。
 * 所有写操作在单事务内完成；projectRevision 一次成功请求只 +1 一次。
 */

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  try {
    return requireRecord(await readJsonBody(req, 256 * 1024))
  } catch (error) {
    throw bodyReadError(error)
  }
}

interface DraftContext {
  db: V3Database
  runtime: V3Runtime
  auth: AuthContext
  projectId: string
  materialId: string
  body: Record<string, unknown>
  requestId: string
  idempotencyKey: string
  projectRevision: number
  materialVersion: number
  material: MaterialRow
  fingerprint: string
  nowText: string
}

function loadCurrentMaterial(
  db: V3Database,
  projectId: string,
  materialId: string,
): MaterialRow {
  const row = db
    .prepare(
      `SELECT * FROM materials
        WHERE project_id = ? AND material_id = ?
        ORDER BY material_version DESC LIMIT 1`,
    )
    .get(projectId, materialId) as MaterialRow | undefined
  if (row === undefined) throw new V3Error('RESOURCE_NOT_FOUND')
  return row
}

async function prepare(
  req: IncomingMessage,
  runtime: V3Runtime,
  auth: AuthContext,
  projectId: string,
  materialId: string,
  options: { requireItem: boolean; operation: string; resource: string; method: 'POST' | 'PATCH' },
): Promise<{ ctx: DraftContext; expectedRevision: number; itemId: string | null }> {
  const body = await readBody(req)
  requireContractVersion(body)
  const requestId = requireRequestId(body)
  const idempotencyKey = requireIdempotencyKey(body)
  if (body.projectId !== projectId) throw invalidInput('projectId 与路径不一致')
  if (body.materialId !== undefined && body.materialId !== materialId) {
    throw new V3Error('RESOURCE_NOT_FOUND')
  }
  const projectRevision = requirePositiveInteger(body.projectRevision, 'projectRevision')
  const materialVersion = requirePositiveInteger(body.materialVersion, 'materialVersion')

  let expectedRevision = 0
  let itemId: string | null = null
  if (options.requireItem) {
    if (typeof body.itemId !== 'string' || body.itemId === '') {
      throw new V3Error('RESOURCE_NOT_FOUND')
    }
    itemId = body.itemId
    expectedRevision = requirePositiveInteger(body.expectedRevision, 'expectedRevision')
  }

  const db = runtime.getDb()
  const now = runtime.now()
  const nowText = now.toISOString()
  const fingerprint = requestFingerprint({
    method: options.method,
    operation: options.operation,
    resource: options.resource,
    body,
  })

  // 契约 20.6：幂等查询先于版本校验
  const replay = lookupIdempotent(db, auth.user.user_id, idempotencyKey, fingerprint, nowText)
  if (replay !== null) {
    throw new ReplayResponse(replay.statusCode, replay.body)
  }

  const project = loadProject(db, auth.user.user_id, projectId)
  assertProjectWritable(project)
  assertProjectRevision(project, projectRevision)
  const material = loadCurrentMaterial(db, projectId, materialId)
  if (material.material_version !== materialVersion || isMaterialArchived(material)) {
    throw new V3Error('MATERIAL_VERSION_OUTDATED')
  }

  return {
    ctx: {
      db,
      runtime,
      auth,
      projectId,
      materialId,
      body,
      requestId,
      idempotencyKey,
      projectRevision,
      materialVersion,
      material,
      fingerprint,
      nowText,
    },
    expectedRevision,
    itemId,
  }
}

class ReplayResponse extends Error {
  constructor(
    readonly statusCode: number,
    readonly body: Record<string, unknown>,
  ) {
    super('replay')
  }
}

function loadItem(
  db: V3Database,
  projectId: string,
  materialId: string,
  materialVersion: number,
  itemId: string,
): UnderstandingItemRow {
  const row = db
    .prepare(
      `SELECT * FROM understanding_items
        WHERE item_id = ? AND project_id = ? AND material_id = ? AND material_version = ?`,
    )
    .get(itemId, projectId, materialId, materialVersion) as UnderstandingItemRow | undefined
  if (row === undefined) throw new V3Error('RESOURCE_NOT_FOUND')
  return row
}

function assertExpectedRevision(item: UnderstandingItemRow, expectedRevision: number): void {
  if (item.revision !== expectedRevision) {
    throw new V3Error('STALE_REVISION', {
      currentProjectRevision: null,
      currentEntityRevision: item.revision,
    })
  }
}

function finish(
  ctx: DraftContext,
  changed: boolean,
  item: UnderstandingItemRow,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const projectRevision = changed
    ? bumpProjectRevision(ctx.db, ctx.projectId, ctx.nowText)
    : loadProject(ctx.db, ctx.auth.user.user_id, ctx.projectId).project_revision

  const payload = successBody(ctx.requestId, ctx.projectId, {
    projectRevision,
    replayed: false,
    data: {
      materialId: ctx.materialId,
      materialVersion: ctx.materialVersion,
      changed,
      item: toUnderstandingItemDto(ctx.db, item, ctx.material.name),
      ...extra,
    },
  })
  saveIdempotent(
    ctx.db,
    ctx.auth.user.user_id,
    ctx.idempotencyKey,
    ctx.fingerprint,
    200,
    payload,
    ctx.nowText,
  )
  return payload
}

export type DraftAction = 'confirm' | 'edit' | 'remove' | 'undo'

export async function handleDraftItemAction(
  req: IncomingMessage,
  res: ServerResponse,
  runtime: V3Runtime,
  auth: AuthContext,
  projectId: string,
  materialId: string,
  itemId: string,
  action: DraftAction,
): Promise<void> {
  try {
    const { ctx, expectedRevision, itemId: bodyItemId } = await prepare(
      req,
      runtime,
      auth,
      projectId,
      materialId,
      {
        requireItem: true,
        method: action === 'edit' ? 'PATCH' : 'POST',
        operation: `draft.${action}`,
        resource: `${projectId}/${materialId}/${itemId}`,
      },
    )
    if (bodyItemId !== itemId) throw new V3Error('RESOURCE_NOT_FOUND')

    const response = transaction(ctx.db, () => {
      const item = loadItem(ctx.db, projectId, materialId, ctx.materialVersion, itemId)

      // undo 先校验 revision 再判断归档；其余动作归档优先
      if (action === 'undo') assertExpectedRevision(item, expectedRevision)
      if (item.status === 'archived') {
        if (action === 'remove') return finish(ctx, false, item)
        throw new V3Error('DRAFT_ITEM_ARCHIVED')
      }
      if (action !== 'undo') assertExpectedRevision(item, expectedRevision)

      if (action === 'confirm') {
        // 学生点击确认不能补足来源：必须有数据库中真实存在的片段。
        // 即使历史数据已是 confirmed，只要来源无效也拒绝返回成功。
        if (!hasValidUnderstandingSource(ctx.db, item)) {
          throw new V3Error('DRAFT_SOURCE_MISSING')
        }
        if (item.status === 'confirmed') return finish(ctx, false, item)
        ctx.db.prepare(
          `UPDATE understanding_items
              SET status = 'confirmed', confirmed_at = ?, confirmed_by_user_id = ?,
                  revision = revision + 1, updated_at = ?
            WHERE item_id = ?`,
        ).run(ctx.nowText, ctx.auth.user.user_id, ctx.nowText, itemId)
      } else if (action === 'edit') {
        const text = requiredText(ctx.body.text, 300, 'text')
        if (text === item.text) return finish(ctx, false, item)
        ctx.db.prepare(
          `UPDATE understanding_items
              SET text = ?, status = 'modified', confirmed_at = NULL, confirmed_by_user_id = NULL,
                  revision = revision + 1, updated_at = ?
            WHERE item_id = ?`,
        ).run(text, ctx.nowText, itemId)
      } else if (action === 'remove') {
        ctx.db.prepare(
          `UPDATE understanding_items
              SET status = 'archived', removed_at = ?, confirmed_at = NULL, confirmed_by_user_id = NULL,
                  revision = revision + 1, updated_at = ?
            WHERE item_id = ?`,
        ).run(ctx.nowText, ctx.nowText, itemId)
      } else {
        if (item.status !== 'confirmed') return finish(ctx, false, item)
        const nextStatus = item.text === item.original_text ? 'pending' : 'modified'
        ctx.db.prepare(
          `UPDATE understanding_items
              SET status = ?, confirmed_at = NULL, confirmed_by_user_id = NULL,
                  revision = revision + 1, updated_at = ?
            WHERE item_id = ?`,
        ).run(nextStatus, ctx.nowText, itemId)
      }

      const updated = loadItem(ctx.db, projectId, materialId, ctx.materialVersion, itemId)
      return finish(ctx, true, updated)
    })

    sendV3Json(res, 200, response)
  } catch (error) {
    if (error instanceof ReplayResponse) {
      sendV3Json(res, error.statusCode, error.body)
      return
    }
    throw error
  }
}

interface ConfirmAllEntry {
  itemId: string
  expectedRevision: number
}

function readConfirmItems(body: Record<string, unknown>): ConfirmAllEntry[] {
  if (!Array.isArray(body.items)) throw invalidInput('items 必须是数组')
  if (body.items.length < 1 || body.items.length > 500) {
    throw invalidInput('items 需要 1～500 条')
  }
  const entries = body.items.map((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw invalidInput('items 结构不合法')
    }
    const record = entry as Record<string, unknown>
    if (typeof record.itemId !== 'string' || record.itemId === '') {
      throw invalidInput('items.itemId 为必填项')
    }
    return {
      itemId: record.itemId,
      expectedRevision: requirePositiveInteger(record.expectedRevision, 'items.expectedRevision'),
    }
  })
  if (new Set(entries.map((entry) => entry.itemId)).size !== entries.length) {
    throw invalidInput('items 不能重复')
  }
  return entries
}

export async function handleConfirmAllDraft(
  req: IncomingMessage,
  res: ServerResponse,
  runtime: V3Runtime,
  auth: AuthContext,
  projectId: string,
  materialId: string,
): Promise<void> {
  try {
    const { ctx } = await prepare(req, runtime, auth, projectId, materialId, {
      requireItem: false,
      method: 'POST',
      operation: 'draft.confirm-all',
      resource: `${projectId}/${materialId}`,
    })
    const entries = readConfirmItems(ctx.body)

    // 契约 22.7.2.2：所有版本与 revision 校验通过后才进入事务
    const rows = ctx.db
      .prepare(
        `SELECT * FROM understanding_items
          WHERE project_id = ? AND material_id = ? AND material_version = ?`,
      )
      .all(projectId, materialId, ctx.materialVersion) as UnderstandingItemRow[]

    const byId = new Map(rows.map((row) => [row.item_id, row]))
    for (const entry of entries) {
      if (!byId.has(entry.itemId)) throw new V3Error('RESOURCE_NOT_FOUND')
    }

    // archived 检查先于 revision 校验，且整单拒绝
    for (const entry of entries) {
      if (byId.get(entry.itemId)?.status === 'archived') {
        throw new V3Error('DRAFT_ITEM_ARCHIVED')
      }
    }

    const activeRows = rows.filter((row) => row.status !== 'archived')
    if (activeRows.length !== entries.length) {
      throw invalidInput('整份确认需要包含当前版本的全部理解条目')
    }
    const requested = new Set(entries.map((entry) => entry.itemId))
    for (const row of activeRows) {
      if (!requested.has(row.item_id)) {
        throw invalidInput('整份确认需要包含当前版本的全部理解条目')
      }
    }

    for (const entry of entries) {
      const item = byId.get(entry.itemId) as UnderstandingItemRow
      if (item.revision !== entry.expectedRevision) {
        throw new V3Error('STALE_REVISION', {
          currentProjectRevision: null,
          currentEntityRevision: item.revision,
        })
      }
    }

    // 任一条目没有真实来源就整单失败；此时尚未进入事务、尚未写入任何字段
    for (const entry of entries) {
      if (!hasValidUnderstandingSource(ctx.db, byId.get(entry.itemId) as UnderstandingItemRow)) {
        throw new V3Error('DRAFT_SOURCE_MISSING')
      }
    }

    const response = transaction(ctx.db, () => {
      let confirmedCount = 0
      let skippedCount = 0
      for (const entry of entries) {
        const item = byId.get(entry.itemId) as UnderstandingItemRow
        if (item.status === 'confirmed') {
          skippedCount += 1
          continue
        }
        ctx.db.prepare(
          `UPDATE understanding_items
              SET status = 'confirmed', confirmed_at = ?, confirmed_by_user_id = ?,
                  revision = revision + 1, updated_at = ?
            WHERE item_id = ?`,
        ).run(ctx.nowText, ctx.auth.user.user_id, ctx.nowText, entry.itemId)
        confirmedCount += 1
      }

      const changed = confirmedCount > 0
      const projectRevision = changed
        ? bumpProjectRevision(ctx.db, projectId, ctx.nowText)
        : loadProject(ctx.db, auth.user.user_id, projectId).project_revision

      const finalRows = ctx.db
        .prepare(
          `SELECT * FROM understanding_items
            WHERE project_id = ? AND material_id = ? AND material_version = ?`,
        )
        .all(projectId, materialId, ctx.materialVersion) as UnderstandingItemRow[]
      const finalById = new Map(finalRows.map((row) => [row.item_id, row]))

      const payload = successBody(ctx.requestId, projectId, {
        projectRevision,
        replayed: false,
        data: {
          materialId,
          materialVersion: ctx.materialVersion,
          changed,
          confirmedCount,
          skippedCount,
          items: entries.map((entry) => {
            const item = finalById.get(entry.itemId) as UnderstandingItemRow
            return { itemId: item.item_id, status: item.status, revision: item.revision }
          }),
        },
      })
      saveIdempotent(
        ctx.db,
        auth.user.user_id,
        ctx.idempotencyKey,
        ctx.fingerprint,
        200,
        payload,
        ctx.nowText,
      )
      return payload
    })

    sendV3Json(res, 200, response)
  } catch (error) {
    if (error instanceof ReplayResponse) {
      sendV3Json(res, error.statusCode, error.body)
      return
    }
    throw error
  }
}

const DRAFT_KINDS = ['goalCandidates', 'outcomeCandidates', 'dataNotes', 'methodNotes', 'openQuestions'] as const

export async function handleGenerateMaterialDraft(
  req: IncomingMessage,
  res: ServerResponse,
  runtime: V3Runtime,
  auth: AuthContext,
  projectId: string,
  materialId: string,
  service: MaterialsService,
): Promise<void> {
  try {
    const { ctx } = await prepare(req, runtime, auth, projectId, materialId, {
      requireItem: false,
      method: 'POST',
      operation: 'draft.generate',
      resource: projectId + '/' + materialId,
    })
    const { db, material, materialVersion } = ctx
    if (isMaterialArchived(material)) throw new V3Error('MATERIAL_VERSION_OUTDATED')
    if (material.status !== 'parsed' || (material.type !== 'md' && material.type !== 'txt')) {
      throw new V3Error('MATERIAL_PARSE_FAILED')
    }
    const storedSegments = db.prepare(
      "SELECT segment_id AS segmentId, start_line AS startLine, end_line AS endLine, text " +
      "FROM material_segments WHERE material_id = ? AND material_version = ? " +
      "ORDER BY idx LIMIT 100",
    ).all(materialId, materialVersion) as Array<{ segmentId: string; startLine: number; endLine: number; text: string }>
    if (storedSegments.length === 0) throw invalidInput('这份材料没有可生成要点的片段')

    const originalLines = material.content_text?.replace(/\r\n?/g, '\n').split('\n')
    const segments = originalLines === undefined ? storedSegments : storedSegments.map((segment) => {
      const sourceLines: Array<{ line: number; text: string }> = []
      let nextLine = segment.startLine
      for (const text of segment.text.split('\n')) {
        while (nextLine <= segment.endLine && !originalLines[nextLine - 1]?.includes(text)) nextLine += 1
        if (nextLine > segment.endLine) break
        if (text.trim()) sourceLines.push({ line: nextLine, text })
        nextLine += 1
      }
      return { ...segment, sourceLines }
    })

    const project = loadProject(db, auth.user.user_id, projectId)
    const { goal, scope } = profileFromJson(project.profile_json)
    const result = await service.understandV3({
      requestId: ctx.requestId,
      projectId,
      projectRevision: ctx.projectRevision,
      projectName: project.name,
      projectContext: { goal, scope },
      promptVersion: MATERIAL_UNDERSTANDING_V3_PROMPT_VERSION,
      materials: [{ materialId, version: materialVersion, name: material.name, type: material.type, segments }],
    })
    if (!result.ok) throw new V3Error('INTERNAL')

    const payload = transaction(db, () => {
      const now = runtime.now()
      const nowText = now.toISOString()
      const replay = lookupIdempotent(db, auth.user.user_id, ctx.idempotencyKey, ctx.fingerprint, nowText)
      if (replay !== null) throw new ReplayResponse(replay.statusCode, replay.body)
      const currentProject = loadProject(db, auth.user.user_id, projectId)
      assertProjectWritable(currentProject)
      assertProjectRevision(currentProject, ctx.projectRevision)

      const added = result.source === 'model' ? insertGeneratedDraft(ctx, result.draft, now, new Set(segments.map((segment) => segment.segmentId))) : 0
      const response = successBody(ctx.requestId, projectId, {
        projectRevision: ctx.projectRevision,
        replayed: false,
        data: {
          added,
          notice: result.source === 'fallback'
            ? '暂时无法生成材料要点，请稍后重试。原片段和已有要点已保留。'
            : added === 0 ? '没有新的要点可加入，已有要点已保留。' : null,
        },
      })
      if (result.source === 'model') {
        saveIdempotent(db, auth.user.user_id, ctx.idempotencyKey, ctx.fingerprint, 200, response, nowText)
      }
      return response
    })
    sendV3Json(res, 200, payload)
  } catch (error) {
    if (error instanceof ReplayResponse) {
      sendV3Json(res, error.statusCode, error.body)
      return
    }
    throw error
  }
}

function draftSignature(kind: string, text: string, sources: DraftItem['sources']): string {
  return JSON.stringify([kind, text, [...new Set(sources.map((source) => source.segmentId))].sort()])
}

function insertGeneratedDraft(
  ctx: DraftContext,
  draft: UnderstandingDraft,
  now: Date,
  segmentIds: ReadonlySet<string>,
): number {
  const { db, projectId, materialId, materialVersion } = ctx
  const rows = db.prepare(
    'SELECT * FROM understanding_items WHERE project_id = ? AND material_id = ? AND material_version = ?',
  ).all(projectId, materialId, materialVersion) as UnderstandingItemRow[]
  const existing = new Set(rows.map((row) => {
    const item = toUnderstandingItemDto(db, row, ctx.material.name)
    return draftSignature(row.kind, row.original_text, item.sources)
  }))
  const insert = db.prepare(
    "INSERT INTO understanding_items " +
    "(item_id, project_id, material_id, material_version, kind, text, original_text, sources_json, " +
    "status, source, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'model', 1, ?, ?)",
  )
  const nowText = now.toISOString()
  let added = 0
  for (const kind of DRAFT_KINDS) {
    for (const item of draft[kind]) {
      const sources = item.sources.filter((source) =>
        source.materialId === materialId && source.materialVersion === materialVersion && segmentIds.has(source.segmentId))
      if (sources.length === 0) continue
      const signature = draftSignature(kind, item.text, sources)
      if (existing.has(signature)) continue
      insert.run(newId('cnd', now.getTime()), projectId, materialId, materialVersion, kind,
        item.text, item.text, JSON.stringify(sources), nowText, nowText)
      existing.add(signature)
      added += 1
    }
  }
  return added
}
