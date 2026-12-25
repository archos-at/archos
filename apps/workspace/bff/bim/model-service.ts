import 'server-only'
import { admitHandOver } from '@/lib/agent-api/acting-session'
import { fileOf } from '@/lib/documents/file-of'
import { requirePersonalShelfDoor } from '@/lib/documents/personal-shelf-door'
import { files } from '@/lib/files/client'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { captureServer } from '@/lib/analytics/posthog-server'
import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import { requireProjectAccess, type ProjectPermission } from '@/lib/authz/projects'
import { getHiddenFolderIds, isFolderVisibleTo } from '@/lib/authz/folder-access'

const BIM_WRITE: readonly ProjectPermission[] = ['project:documents:write', 'project:edit']
import { requireResourceAccess } from '@/lib/sharing/access'
import { isIfcModelsEnabled } from '@/lib/authz/feature-flags'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { contextForPage } from '@/lib/base-knowledge/context/service'
import { findDocumentForSession, getAccessibleDocument } from '@/lib/documents/access'
import { internalRead, type DocumentReader } from '@/lib/documents/document-reader'
import { personOf, UNKNOWN_AUTHOR } from '@/lib/annotations/bcf-round-trip'
import { resolvePeople } from '@/lib/sharing/directory'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import type { Document } from '@/lib/db/schema/documents'
import { findProjectInOrg } from '@/lib/projects/repository'
import type { AuthorizedSession } from '@/lib/auth/types'
import { buildComplianceBcf, type BcfExport } from './bcf'
import { partOf } from './model-shape'
import { modelShape } from './model-shape-store'
import { modelSourceFile } from './extraction-repository'
import { attachConfirmations, BIM_RULES, canonicalBimRuleId } from './rules'
import { ruleBasis } from './rule-basis'
import { revisionSeriesKey } from './revision-series'
import {
  deleteBimCheckConfirmation,
  findBimModelByDocument,
  findBimModelById,
  listBimCheckConfirmations,
  listBimModels,
  upsertBimCheckConfirmation,
  type BimModelHeader,
  type BimStoredConfirmation,
} from './repository'
import { renderSummary } from './query-summary'
import { notCarriedBy, notCarriedCaveat } from './not-carried'
import { runBimQuery, type BimMainUse, type BimQuery, type BimQueryResult } from './query'

const MODEL_LINK_SECONDS = 600

export function assertIfcModelsEnabled(session: AuthorizedSession): void {
  if (!isIfcModelsEnabled(session)) {
    throw new ForbiddenError('IFC models are not enabled for this organization')
  }
}

async function assertDocumentReadable(
  session: AuthorizedSession,
  document: Document,
  notFoundMessage: string
): Promise<void> {
  switch (document.scope) {
    case 'office_shelf':
      return
    case 'session':
      if (!document.conversationId) throw new NotFoundError(notFoundMessage)
      await requireResourceAccess(session, 'conversation', document.conversationId, 'viewer')
      return
    case 'personal':
      if (document.ownerUserId !== session.userId) throw new NotFoundError(notFoundMessage)
      requirePersonalShelfDoor(session)
      return
    case 'project': {
      if (document.projectId === null) throw new NotFoundError(notFoundMessage)
      await requireProjectAccess(session, document.projectId, 'project:view')
      if (!(await isFolderVisibleTo(session, document.projectId, document.folderId))) {
        throw new NotFoundError(notFoundMessage)
      }
      return
    }
    default: {
      const unreachable: never = document.scope
      throw new NotFoundError(`Unknown document scope: ${String(unreachable)}`)
    }
  }
}

export async function getAccessibleModel(
  session: AuthorizedSession,
  modelId: string
): Promise<BimModelHeader> {
  assertIfcModelsEnabled(session)
  const model = await findBimModelById(modelId, session.organizationId, internalRead('resolve-document'))
  if (!model) throw new NotFoundError('Model not found')

  const document = await findDocumentForSession(session, model.documentId)
  if (!document) throw new NotFoundError('Model not found')

  await assertDocumentReadable(session, document, 'Model not found')
  return model
}

export async function getModelForDocument(
  session: AuthorizedSession,
  documentId: string
): Promise<BimModelHeader | null> {
  assertIfcModelsEnabled(session)
  const document = await findDocumentForSession(session, documentId)
  if (!document) throw new NotFoundError('Document not found')
  await assertDocumentReadable(session, document, 'Document not found')
  return findBimModelByDocument(documentId, session.organizationId, internalRead('reloaded'))
}

export async function modelListReader(session: AuthorizedSession, projectId: string): Promise<DocumentReader> {
  const [project, officeShelf] = await Promise.all([
    shelfReaderFor(session, { scope: 'project', projectId }),
    shelfReaderFor(session, { scope: 'office_shelf', projectId: null }),
  ])
  return { kind: 'shelves', project, officeShelf: officeShelf }
}

export async function listAccessibleModels(
  session: AuthorizedSession,
  projectId: string,
  page: { limit?: number; offset?: number } = {}
): Promise<BimModelHeader[]> {
  assertIfcModelsEnabled(session)
  await requireProjectAccess(session, projectId, 'project:view')
  return listBimModels(session.organizationId, {
    projectId,
    includeOfficeShelf: true,
    ...page,
    hiddenFolderIds: await getHiddenFolderIds(session, projectId),
    reader: await modelListReader(session, projectId),
  })
}

async function runBimQueryAnnounced(
  request: BimQuery,
  context: { modelId: string; organizationId: string }
): Promise<BimQueryResult> {
  const announce = (ok: boolean): void => {
    if (!actingReaderIsAgent()) return
    captureServer({
      event: 'bim_query_executed',
      distinctId: null,
      organizationId: context.organizationId,
      properties: { kind: request.op, ok },
    })
  }
  try {
    const result = await runBimQuery(request, context)
    announce(true)
    return result
  } catch (error) {
    announce(false)
    throw error
  }
}

export async function queryAccessibleModel(
  session: AuthorizedSession,
  modelId: string,
  request: BimQuery
): Promise<BimQueryResult> {
  const model = await getAccessibleModel(session, modelId)
  const baseModelId = 'baseModelId' in request ? request.baseModelId : undefined
  if (typeof baseModelId === 'string' && baseModelId !== model.id) {
    await getAccessibleModel(session, baseModelId)
  }
  if (request.op === 'compare' && request.baseStateId) return comparedWithState(session, model, request, request.baseStateId)
  const result = await runBimQueryAnnounced(request, { modelId: model.id, organizationId: session.organizationId })
  if (request.op === 'compliance' && result.complianceSummary) {
    const summary = result.complianceSummary
    captureServer({
      event: 'model_check_run',
      distinctId: session.userId,
      organizationId: session.organizationId,
      properties: {
        rules: summary.rulesApplicable,
        rules_not_applicable: summary.rulesNotApplicable,
        failed: summary.rulesFailing,
        undecidable: summary.rulesUndecidable,
      },
    })
  }
  return result
}

async function comparedWithState(session: AuthorizedSession, model: BimModelHeader, request: BimQuery, baseStateId: string): Promise<BimQueryResult> {
  const { compareWithState } = await import('@/lib/cad/states/state-views')
  const result = {
    op: request.op,
    model: { id: model.id, filename: model.filename, schema: model.schemaVersion, elementCount: model.elementCount },
    caveat: notCarriedCaveat(notCarriedBy(model.summary?.header)),
    comparison: await compareWithState(session, model.documentId, baseStateId),
  }
  return { ...result, summary: renderSummary(request, result) }
}

export interface BimModelSource {
  url: string
  filename: string
  expiresInSeconds: number
}

export async function getModelSource(
  session: AuthorizedSession,
  modelId: string
): Promise<BimModelSource> {
  const model = await getAccessibleModel(session, modelId)
  const document = await getAccessibleDocument(session, model.documentId, 'read')
  const source = (await modelSourceFile(session.organizationId, model.id)) ?? fileOf(document)
  const link = await files.link(session.organizationId, source, { name: document.filename, seconds: MODEL_LINK_SECONDS, inline: true })
  await recordDocumentAccess(session, document, 'model')
  return { url: link.url, filename: document.filename, expiresInSeconds: MODEL_LINK_SECONDS }
}

/** One part of the model as it is drawn: a caller without the IFC kernel shows the building from these alone. */
export async function getModelShapePart(session: AuthorizedSession, modelId: string, part: number): Promise<Uint8Array> {
  const model = await getAccessibleModel(session, modelId)
  const document = await getAccessibleDocument(session, model.documentId, 'read')
  const shape = partOf(await modelShape({ modelId: model.id, organizationId: session.organizationId, fileId: fileOf(document) }), part)
  if (!shape) throw new NotFoundError(`This model has no part ${part} to draw`)
  admitHandOver(document.filename, shape)
  if (part === 1) await recordDocumentAccess(session, document, 'model')
  return shape
}

async function revisionSiblingIds(
  session: AuthorizedSession,
  projectId: string,
  model: { id: string; filename: string }
): Promise<string[]> {
  const series = revisionSeriesKey(model.filename)
  const models = await listBimModels(session.organizationId, {
    projectId,
    includeOfficeShelf: true,
    limit: 200,
    reader: await modelListReader(session, projectId),
  })
  const ids = models
    .filter((candidate) => revisionSeriesKey(candidate.filename) === series)
    .map((candidate) => candidate.id)
  return ids.includes(model.id) ? ids : [...ids, model.id]
}

async function confirmationsWithPeople(session: AuthorizedSession, projectId: string) {
  const confirmations = await listBimCheckConfirmations(
    session.organizationId,
    projectId,
    await modelListReader(session, projectId)
  )
  const people = await resolvePeople(session.organizationId, confirmations.map((entry) => entry.confirmedBy))
  return { confirmations, people }
}

export async function listAccessibleCheckConfirmations(
  session: AuthorizedSession,
  projectId: string
): Promise<(BimStoredConfirmation & { confirmedByName: string | null })[]> {
  assertIfcModelsEnabled(session)
  await requireProjectAccess(session, projectId, 'project:view')
  const { confirmations, people } = await confirmationsWithPeople(session, projectId)
  return confirmations.map((entry) => ({ ...entry, confirmedByName: people.get(entry.confirmedBy)?.name ?? null }))
}

function assertModelInProject(model: BimModelHeader, projectId: string): void {
  if (model.projectId !== null && model.projectId !== projectId) {
    throw new NotFoundError('Model not found in this project')
  }
}

export async function confirmAccessibleCheck(
  session: AuthorizedSession,
  projectId: string,
  input: { ruleId: string; modelId: string; note: string | null }
): Promise<void> {
  assertIfcModelsEnabled(session)
  await requireProjectAccess(session, projectId, BIM_WRITE)
  const model = await getAccessibleModel(session, input.modelId)
  assertModelInProject(model, projectId)
  const ruleId = canonicalBimRuleId(input.ruleId)
  const rule = BIM_RULES.find((candidate) => candidate.id === ruleId)
  if (rule && ruleBasis(rule, await contextForPage(session.organizationId, projectId)).kind === 'hint') {
    throw new ConflictError('The rule gives a hint at this project site, not a verdict, so there is nothing to confirm')
  }
  await upsertBimCheckConfirmation({
    organizationId: session.organizationId,
    projectId,
    ruleId,
    modelId: model.id,
    confirmedBy: session.userId,
    note: input.note,
  })
}

async function resolveModelByName(
  session: AuthorizedSession,
  projectId: string,
  name: string
): Promise<BimModelHeader> {
  const models = (
    await listBimModels(session.organizationId, {
      projectId,
      includeOfficeShelf: true,
      limit: 200,
      hiddenFolderIds: await getHiddenFolderIds(session, projectId),
      reader: await modelListReader(session, projectId),
    })
  ).filter((model) => model.status === 'ready')
  const needle = name.trim().toLowerCase()
  const model =
    models.find((entry) => entry.filename.toLowerCase() === needle) ??
    models.find((entry) => entry.filename.toLowerCase().includes(needle))
  if (!model) throw new NotFoundError('Model not found in this project')
  return model
}

export async function exportAccessibleComplianceBcf(
  session: AuthorizedSession,
  projectId: string,
  input: {
    modelId: string | null
    modelName?: string | null
    buildingClass: number | null
    mainUse: BimMainUse | null
  }
): Promise<BcfExport> {
  assertIfcModelsEnabled(session)
  await requireProjectAccess(session, projectId, 'project:view')

  const model = input.modelId
    ? await getAccessibleModel(session, input.modelId)
    : await resolveModelByName(session, projectId, input.modelName ?? '')
  assertModelInProject(model, projectId)

  const [result, { confirmations, people }, project] = await Promise.all([
    runBimQuery(
      {
        op: 'compliance',
        buildingClass: input.buildingClass,
        mainUse: input.mainUse,
      },
      { modelId: model.id, organizationId: session.organizationId }
    ),
    confirmationsWithPeople(session, projectId),
    findProjectInOrg(projectId, session.organizationId),
  ])

  const results = attachConfirmations(
    result.compliance ?? [],
    confirmations.map((entry) => ({
      ruleId: entry.ruleId,
      modelId: entry.modelId,
      confirmedBy: personOf(people, entry.confirmedBy) ?? UNKNOWN_AUTHOR,
      note: entry.note,
      confirmedAt: entry.confirmedAt.toISOString(),
    })),
    model.id,
    await revisionSiblingIds(session, projectId, model)
  )

  const root = model.summary?.spatial
  const bcf = buildComplianceBcf({
    projectId,
    projectName: project?.name ?? null,
    model: {
      id: model.id,
      filename: model.filename,
      ifcProjectGlobalId: root?.ifcType === 'IfcProject' ? root.globalId : null,
      updatedAt: model.updatedAt,
    },
    results,
    author: session.email,
  })
  captureServer({
    event: 'model_check_exported',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { format: 'bcf', topics: bcf.topics },
  })
  return bcf
}

export async function withdrawAccessibleCheck(
  session: AuthorizedSession,
  projectId: string,
  ruleId: string,
  modelId: string
): Promise<void> {
  assertIfcModelsEnabled(session)
  await requireProjectAccess(session, projectId, BIM_WRITE)
  const model = await getAccessibleModel(session, modelId)
  assertModelInProject(model, projectId)
  await deleteBimCheckConfirmation({
    organizationId: session.organizationId,
    projectId,
    ruleId: canonicalBimRuleId(ruleId),
    modelIds: await revisionSiblingIds(session, projectId, model),
  })
}
