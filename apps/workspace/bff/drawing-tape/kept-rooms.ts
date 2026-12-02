import 'server-only'
import { ConflictError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS, isDrawingMeasureEnabled } from '@/lib/authz/feature-flags'
import { keptReadingSchema } from '@/lib/annotations/measure-shapes'
import { PERSON, requireWritableDocument, type AnnotationActor } from '@/lib/annotations/annotation-access'
import { limitReached } from '@/lib/annotations/annotation-errors'
import { announce, markEvent } from '@/lib/annotations/annotation-events'
import { traceSet } from '@/lib/annotations/annotation-notifications'
import { toMark } from '@/lib/annotations/mark-values'
import { insertDocumentAnnotations, type NewAnnotationValues } from '@/lib/annotations/repository'
import type { PagePoint } from '@/lib/annotations/measure-shapes'
import { measureOnReadDocument } from './service'
import {
  keepRoomsRequestSchema,
  type DetectedRoom,
  type KeepRoomsRequest,
  type KeepRoomsResponse,
} from './wire'

type Skipped = KeepRoomsResponse['skipped'][number]
type Kept = KeepRoomsRequest['rooms'][number]

const LABEL_DRIFT = 1e-4

const sitsAt = (room: DetectedRoom, [x, y]: PagePoint): boolean =>
  Math.abs(room.labelAt[0] - x) <= LABEL_DRIFT && Math.abs(room.labelAt[1] - y) <= LABEL_DRIFT

function markOf(page: number, room: DetectedRoom | undefined, kept: Kept): NewAnnotationValues | Skipped['reason'] {
  if (!room) return 'not-found'
  if (!sitsAt(room, kept.at)) return 'changed'
  if (!room.measurement) return 'no-number'
  const { value, unit, low, high, provenance, scaleState, scaleRatio, printed, points } = room.measurement
  const reading = keptReadingSchema.parse({ value, unit, low, high, provenance, scaleState, scaleRatio, printed })
  const [x, y] = points[0]
  return toMark({ page, shape: 'polygon', x, y, points, reading, kind: 'hint', body: kept.body.trim() })
}

function marksOf(request: KeepRoomsRequest, rooms: readonly DetectedRoom[]) {
  const marks: NewAnnotationValues[] = []
  const skipped: Skipped[] = []
  for (const kept of request.rooms) {
    const mark = markOf(request.page, rooms[kept.index], kept)
    if (typeof mark === 'string') skipped.push({ index: kept.index, reason: mark })
    else marks.push(mark)
  }
  return { marks, skipped }
}

export async function keepDetectedRooms(
  session: AuthorizedSession,
  documentId: string,
  input: KeepRoomsRequest,
  actor: AnnotationActor = PERSON
): Promise<KeepRoomsResponse> {
  const request = keepRoomsRequestSchema.parse(input)
  if (!isDrawingMeasureEnabled(session)) throw new FeatureDisabledError(FEATURE_FLAGS.drawingMeasure)
  const doc = await requireWritableDocument(session, documentId)
  if (request.versionId !== undefined && request.versionId !== (doc.publishedVersionId ?? null)) {
    throw new ConflictError('The drawing has a newer version than the one its rooms were detected on. Detect them again.', {
      field: 'versionId',
      reason: 'version-changed',
    })
  }
  const answer = await measureOnReadDocument(session, doc, { page: request.page, operation: 'rooms_detected' })
  if (!('rooms' in answer)) {
    const code = 'noNumber' in answer ? answer.noNumber.code : 'other'
    throw new UnprocessableError(`No rooms to keep on this page (${code}).`, { field: 'page', reason: 'no-rooms', code })
  }
  const { marks, skipped } = marksOf(request, answer.rooms.rooms)
  if (marks.length === 0) return { kept: 0, annotationIds: [], skipped }
  const rows = await insertDocumentAnnotations({
    organizationId: session.organizationId,
    documentId: doc.id,
    versionId: doc.publishedVersionId ?? null,
    authorKind: 'person',
    createdBy: session.userId,
    marks,
  }).catch(limitReached)
  const ids = rows.map((row) => row.id)
  announce(session, doc.id, ids, 'created', { ...actor, kind: 'person' })
  for (const row of rows) {
    markEvent(session, 'annotation_created', doc.id, { author_kind: 'person', kind: row.kind, status: row.status })
  }
  traceSet(session, doc, 'created', rows.map((row) => ({ ...row, toldOtherwise: [] })))
  return { kept: rows.length, annotationIds: ids, skipped }
}
