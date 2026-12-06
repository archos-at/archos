import 'server-only'
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnprocessableError,
  UpstreamError,
} from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { restrictedCollectionBase } from '@/lib/authz/folder-access-rule'
import { getBackendUrl } from '@/lib/backend-proxy'
import type { Document } from '@/lib/db/schema/documents'
import { internalServiceHeaders } from '@/lib/internal-auth'
import { PRODUCT_NAME } from '@/lib/brand'
import { getAccessibleDocument } from './access'
import { collectionFileRef } from './collection-file-ref'
import { hasPassedScreening } from './document-reader'
import {
  isPlanFile,
  isScheduleFile,
  roomScheduleComparisonSchema,
  type RoomScheduleCompareBody,
  type RoomScheduleComparison,
} from './room-schedule-compare-wire'

const BACKEND_TIMEOUT_MS = 120_000

const compareUrl = (backendUrl: string, collectionName: string): string =>
  `${backendUrl}/v1/collections/${encodeURIComponent(collectionName)}/room-schedule-compare`

async function loadInProject(session: AuthorizedSession, projectId: string, documentId: string): Promise<Document> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  if (!hasPassedScreening(doc) || doc.projectId !== projectId || !collectionFileRef(doc)) throw new NotFoundError()
  if (doc.lifecycle !== 'active') throw new BadRequestError('An archived document is not compared', { reason: 'archived' })
  if (restrictedCollectionBase(doc.collectionName.toLowerCase()) !== null) {
    throw new UnprocessableError('Documents in a restricted folder cannot be compared by ' + PRODUCT_NAME, {
      reason: 'restricted_folder',
    })
  }
  return doc
}

async function loadAll(
  session: AuthorizedSession,
  projectId: string,
  body: RoomScheduleCompareBody
): Promise<{ plans: Document[]; schedule: Document }> {
  const ids = body.plans.map((plan) => plan.documentId)
  if (new Set(ids).size !== ids.length || ids.includes(body.scheduleId)) {
    throw new BadRequestError('Each file is named once', { reason: 'same_document' })
  }
  const schedule = await loadInProject(session, projectId, body.scheduleId)
  const plans: Document[] = []
  for (const id of ids) plans.push(await loadInProject(session, projectId, id))
  if (!isScheduleFile(schedule.filename)) {
    throw new UnprocessableError('The schedule must be an xlsx, csv or PDF file', { reason: 'not_a_schedule' })
  }
  if (plans.some((plan) => !isPlanFile(plan.filename))) {
    throw new UnprocessableError('Only a PDF plan is read', { reason: 'not_a_pdf' })
  }
  if (plans.some((plan) => plan.collectionName !== schedule.collectionName)) {
    throw new BadRequestError('All documents must be in the same collection', { reason: 'different_collection' })
  }
  return { plans, schedule }
}

async function postToBackend(session: AuthorizedSession, collectionName: string, body: object): Promise<Response> {
  try {
    return await fetch(compareUrl(getBackendUrl(), collectionName), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...internalServiceHeaders(getBackendUrl()),
        'x-organization-id': session.organizationId,
        'x-user-id': session.userId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
    })
  } catch {
    throw new UpstreamError('Could not reach the document service')
  }
}

function refusalFor(status: number): Error {
  if (status === 404) return new ConflictError('The schedule file is not stored yet', { reason: 'not_stored' })
  if (status === 400 || status === 422) return new BadRequestError('The document service refused this comparison')
  return new UpstreamError('The comparison could not be made')
}

export async function compareRoomSchedule(
  session: AuthorizedSession,
  projectId: string,
  body: RoomScheduleCompareBody
): Promise<RoomScheduleComparison> {
  const { plans, schedule } = await loadAll(session, projectId, body)
  const pagesOf = new Map(body.plans.map((plan) => [plan.documentId, plan.pages ?? null]))
  const response = await postToBackend(session, schedule.collectionName, {
    plans: plans.map((plan) => ({ document_id: plan.id, file_name: plan.filename, pages: pagesOf.get(plan.id) })),
    schedule: { document_id: schedule.id, file_name: schedule.filename },
  })
  if (!response.ok) {
    console.warn('[room schedule compare] backend refused:', response.status)
    throw refusalFor(response.status)
  }
  const parsed = roomScheduleComparisonSchema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new UpstreamError('The document service answered in a form this build does not read')
  const documents = Object.fromEntries([schedule, ...plans].map((doc) => [doc.id, doc.filename]))
  return { ...parsed.data, documents }
}
